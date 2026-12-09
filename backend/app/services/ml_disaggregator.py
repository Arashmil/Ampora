"""ML Appliance Disaggregation, Event Detection, Unknown Load Detection & Accuracy Evaluation."""
from datetime import datetime, timedelta
from typing import Dict, List, Tuple
import joblib
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from sklearn.metrics import f1_score, mean_absolute_error
from sklearn.multioutput import MultiOutputRegressor
from sqlalchemy.orm import Session

from ..config import MODEL_DIR
from ..models import (
    ApplianceEstimate,
    ApplianceInventory,
    Building,
    GroundTruth,
    MeterReading,
    ModelVersion,
    UnknownLoad,
)

APPLIANCES = ["ac_kw", "lights_kw", "lab_equipment_kw", "water_pump_kw"]
MODEL_PATH = MODEL_DIR / "disaggregator.joblib"


def _build_features(df: pd.DataFrame) -> pd.DataFrame:
    """Build causal time-series + weather features from building-level meter readings."""
    df = df.sort_values(["building_id", "timestamp"]).copy()
    g = df.groupby("building_id")["total_kw"]

    df["roll_mean_5"] = g.transform(lambda s: s.rolling(5, min_periods=1).mean())
    df["roll_mean_15"] = g.transform(lambda s: s.rolling(15, min_periods=1).mean())
    df["roll_mean_60"] = g.transform(lambda s: s.rolling(60, min_periods=1).mean())
    df["roll_std_15"] = g.transform(lambda s: s.rolling(15, min_periods=1).std().fillna(0.0))
    df["diff_1"] = g.diff(1).fillna(0.0)
    df["diff_5"] = g.diff(5).fillna(0.0)
    df["diff_15"] = g.diff(15).fillna(0.0)

    ts = pd.to_datetime(df["timestamp"])
    hour = ts.dt.hour + ts.dt.minute / 60.0
    df["hour_sin"] = np.sin(2 * np.pi * hour / 24.0)
    df["hour_cos"] = np.cos(2 * np.pi * hour / 24.0)
    df["weekday"] = ts.dt.weekday
    df["is_weekend"] = (df["weekday"] >= 5).astype(int)
    df["temperature_c"] = df["temperature_c"].fillna(26.0)
    return df


FEATURE_COLS = [
    "building_id",
    "total_kw",
    "roll_mean_5",
    "roll_mean_15",
    "roll_mean_60",
    "roll_std_15",
    "diff_1",
    "diff_5",
    "diff_15",
    "hour_sin",
    "hour_cos",
    "weekday",
    "is_weekend",
    "temperature_c",
]


def _match_jump_to_inventory(delta_kw: float, inventory: List[ApplianceInventory]) -> Tuple[str, bool]:
    """Match a sudden kW jump/drop to the building's appliance inventory."""
    abs_d = abs(delta_kw)
    direction = "ON" if delta_kw > 0 else "OFF"
    best_match = None
    best_err = 999.0

    for item in inventory:
        for units in (1, 2, 3):
            expected = item.rated_kw_each * units
            err = abs(abs_d - expected)
            if err <= max(0.35, 0.15 * expected) and err < best_err:
                best_err = err
                best_match = f"{'+' if delta_kw > 0 else '-'}{abs_d:.1f} kW -> {units}x {item.label} {direction}"

    if best_match:
        return best_match, True
    return f"{'+' if delta_kw > 0 else '-'}{abs_d:.1f} kW unexplained jump", False


def train_and_evaluate_disaggregator(
    db: Session,
    version_tag: str = "v1.0",
    force: bool = False,
) -> Dict:
    """
    Train LightGBM multi-output disaggregator on first 45 days (time-based split),
    evaluate on held-out last 15 days, and populate ApplianceEstimate + UnknownLoad.
    """
    existing_ver = db.query(ModelVersion).filter(ModelVersion.model_kind == "disaggregator", ModelVersion.is_active == True).first()
    if existing_ver and not force and db.query(ApplianceEstimate).count() > 0:
        return existing_ver.metrics_json

    # Load meter + ground truth joined by building_id & timestamp (sampled every 5 mins for fast training)
    meter_q = db.query(
        MeterReading.building_id,
        MeterReading.timestamp,
        MeterReading.total_kw,
        MeterReading.temperature_c,
    ).filter(MeterReading.source == "simulator").all()

    gt_q = db.query(
        GroundTruth.building_id,
        GroundTruth.timestamp,
        GroundTruth.ac_kw,
        GroundTruth.lights_kw,
        GroundTruth.lab_equipment_kw,
        GroundTruth.water_pump_kw,
    ).all()

    df_m = pd.DataFrame(meter_q, columns=["building_id", "timestamp", "total_kw", "temperature_c"])
    df_gt = pd.DataFrame(gt_q, columns=["building_id", "timestamp"] + APPLIANCES)

    df = pd.merge(df_m, df_gt, on=["building_id", "timestamp"], how="inner")
    df = _build_features(df)

    # Strict time-based split: first 75% (45 days) train, last 25% (15 days) test
    min_ts = df["timestamp"].min()
    max_ts = df["timestamp"].max()
    split_ts = min_ts + (max_ts - min_ts) * 0.75

    train_df = df[df["timestamp"] < split_ts]
    test_df = df[df["timestamp"] >= split_ts]

    # Subsample training set to every 3rd minute for fast startup (< 4s) while keeping full test set
    train_sub = train_df.iloc[::3]
    X_train = train_sub[FEATURE_COLS].values
    y_train = train_sub[APPLIANCES].values

    X_test = test_df[FEATURE_COLS].values
    y_test = test_df[APPLIANCES].values

    base = LGBMRegressor(
        n_estimators=120,
        learning_rate=0.08,
        num_leaves=31,
        random_state=42,
        n_jobs=-1,
        verbose=-1,
    )
    model = MultiOutputRegressor(base)
    model.fit(X_train, y_train)

    y_pred = np.clip(model.predict(X_test), 0.0, None)

    # Normalize predictions so sum is close to building total_kw (conservation constraint)
    pred_sum = y_pred.sum(axis=1, keepdims=True)
    total_arr = test_df["total_kw"].values.reshape(-1, 1)
    scale = np.where(pred_sum > 0.2, total_arr / pred_sum, 1.0)
    # Blend 70% conserved, 30% raw to avoid amplifying noise
    y_pred = np.round(y_pred * (0.7 * scale + 0.3), 3)

    # Compute real held-out test metrics
    mae_per_app = {}
    f1_per_app = {}
    for idx, col in enumerate(APPLIANCES):
        mae_per_app[col] = round(float(mean_absolute_error(y_test[:, idx], y_pred[:, idx])), 3)
        y_true_on = (y_test[:, idx] > 0.5).astype(int)
        y_pred_on = (y_pred[:, idx] > 0.5).astype(int)
        f1_per_app[col] = round(float(f1_score(y_true_on, y_pred_on, zero_division=1)), 3)

    true_total_kwh = float(y_test.sum() / 60.0)
    pred_total_kwh = float(y_pred.sum() / 60.0)
    total_energy_error_pct = round(abs(pred_total_kwh - true_total_kwh) / max(true_total_kwh, 1.0) * 100.0, 2)
    overall_mae = round(float(np.mean(list(mae_per_app.values()))), 3)
    overall_f1 = round(float(np.mean(list(f1_per_app.values()))), 3)

    metrics = {
        "train_start": min_ts.isoformat(),
        "train_end": split_ts.isoformat(),
        "test_start": split_ts.isoformat(),
        "test_end": max_ts.isoformat(),
        "test_rows": int(len(test_df)),
        "mae_kw": mae_per_app,
        "f1_on_off": f1_per_app,
        "overall_mae_kw": overall_mae,
        "overall_f1": overall_f1,
        "total_energy_error_pct": total_energy_error_pct,
    }

    # Check if retraining should replace active model
    if existing_ver and force:
        prev_mae = existing_ver.metrics_json.get("overall_mae_kw", 999.0)
        if overall_mae > prev_mae + 0.05:
            # New model did NOT improve; record it as inactive and keep current
            db.add(
                ModelVersion(
                    version=version_tag,
                    model_kind="disaggregator",
                    metrics_json=metrics,
                    is_active=False,
                    notes=f"Candidate {version_tag} MAE {overall_mae} kW did not beat active {prev_mae} kW.",
                )
            )
            db.commit()
            return {"replaced": False, "active_version": existing_ver.version, "candidate_metrics": metrics}

    # Save model artifact
    joblib.dump(model, MODEL_PATH)

    if existing_ver:
        existing_ver.is_active = False

    db.add(
        ModelVersion(
            version=version_tag,
            model_kind="disaggregator",
            metrics_json=metrics,
            is_active=True,
            notes="Time-based 45d train / 15d held-out test split.",
        )
    )

    # Populate ApplianceEstimate for the test window (last 15 days) + detect events & unknown loads
    if db.query(ApplianceEstimate).count() == 0 or force:
        if force:
            db.query(ApplianceEstimate).delete()
            db.query(UnknownLoad).delete()

        inventories = {
            b.id: db.query(ApplianceInventory).filter(ApplianceInventory.building_id == b.id).all()
            for b in db.query(Building).all()
        }

        test_df = test_df.copy()
        for idx, col in enumerate(APPLIANCES):
            test_df[f"pred_{col}"] = y_pred[:, idx]

        # Confidence inversely related to local prediction error vs total_kw
        err_ratio = np.abs(y_pred.sum(axis=1) - test_df["total_kw"].values) / np.maximum(test_df["total_kw"].values, 1.0)
        confs = np.clip(0.95 - 0.5 * err_ratio, 0.55, 0.96)
        test_df["confidence"] = np.round(confs, 3)

        # Event detection on jumps >= 1.2 kW
        est_rows = []
        unknown_candidates: List[Dict] = []
        rows_dict = test_df.to_dict("records")
        for r in rows_dict:
            evt_str = None
            d1 = r["diff_1"]
            if abs(d1) >= 1.2:
                inv = inventories.get(r["building_id"], [])
                evt_str, matched = _match_jump_to_inventory(d1, inv)
                if not matched and d1 >= 2.5:
                    unknown_candidates.append({
                        "building_id": r["building_id"],
                        "detected_at": r["timestamp"],
                        "delta_kw": round(float(d1), 2),
                    })

            est_rows.append({
                "building_id": int(r["building_id"]),
                "timestamp": r["timestamp"].to_pydatetime() if hasattr(r["timestamp"], "to_pydatetime") else r["timestamp"],
                "ac_kw": float(r["pred_ac_kw"]),
                "lights_kw": float(r["pred_lights_kw"]),
                "lab_equipment_kw": float(r["pred_lab_equipment_kw"]),
                "water_pump_kw": float(r["pred_water_pump_kw"]),
                "confidence": float(r["confidence"]),
                "detected_event": evt_str,
                "model_version": version_tag,
            })

        chunk = 20000
        for start in range(0, len(est_rows), chunk):
            db.bulk_insert_mappings(ApplianceEstimate, est_rows[start : start + chunk])

        # Deduplicate unknown loads within 3 hours per building
        last_seen: Dict[int, datetime] = {}
        for uc in unknown_candidates:
            bid = uc["building_id"]
            ts = uc["detected_at"].to_pydatetime() if hasattr(uc["detected_at"], "to_pydatetime") else uc["detected_at"]
            if bid not in last_seen or (ts - last_seen[bid]) > timedelta(hours=3):
                last_seen[bid] = ts
                db.add(
                    UnknownLoad(
                        building_id=bid,
                        detected_at=ts,
                        delta_kw=uc["delta_kw"],
                        duration_minutes=45,
                        status="unlabelled",
                    )
                )
    db.commit()
    return {"replaced": True, "active_version": version_tag, "metrics": metrics}
