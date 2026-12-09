"""LightGBM hourly next-day demand forecaster with held-out backtesting."""
from datetime import datetime, timedelta
from typing import Dict
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from sklearn.metrics import mean_absolute_percentage_error, root_mean_squared_error
from sqlalchemy.orm import Session

from ..models import Building, ForecastRecord, MeterReading, ModelVersion
from .weather import fetch_weather_forecast


def train_and_forecast(db: Session, force: bool = False) -> Dict:
    """
    Aggregate 1-min readings to hourly, train LightGBM forecaster on first 50 days,
    backtest on last 10 days (MAPE/RMSE), and generate tomorrow's 24-hour forecast.
    """
    existing = db.query(ModelVersion).filter(ModelVersion.model_kind == "forecaster", ModelVersion.is_active == True).first()
    if existing and not force and db.query(ForecastRecord).count() > 0:
        return existing.metrics_json

    if force:
        db.query(ForecastRecord).delete()

    buildings = db.query(Building).all()
    weather = fetch_weather_forecast(days_ahead=2)

    all_preds = []
    all_actuals = []
    per_building_metrics = {}

    for b in buildings:
        rows = (
            db.query(MeterReading.timestamp, MeterReading.total_kw, MeterReading.temperature_c, MeterReading.solar_kw)
            .filter(MeterReading.building_id == b.id, MeterReading.source == "simulator")
            .order_by(MeterReading.timestamp)
            .all()
        )
        if not rows:
            continue

        df = pd.DataFrame(rows, columns=["timestamp", "total_kw", "temperature_c", "solar_kw"])
        df["hour_ts"] = pd.to_datetime(df["timestamp"]).dt.floor("h")
        hourly = df.groupby("hour_ts", as_index=False).agg({
            "total_kw": "mean",
            "temperature_c": "mean",
            "solar_kw": "mean",
        }).sort_values("hour_ts")

        holidays = set(b.holidays_json or [])
        hourly["hour"] = hourly["hour_ts"].dt.hour
        hourly["weekday"] = hourly["hour_ts"].dt.weekday
        hourly["is_weekend"] = (hourly["weekday"] >= 5).astype(int)
        hourly["is_holiday"] = hourly["hour_ts"].dt.strftime("%Y-%m-%d").isin(holidays).astype(int)
        hourly["timetable_load"] = np.where(
            (hourly["hour"] >= b.operating_start_hour) & (hourly["hour"] < b.operating_end_hour) & (hourly["is_weekend"] == 0),
            1.0,
            0.2 if b.building_type != "hostel" else 0.85,
        )
        hourly["lag_24h"] = hourly["total_kw"].shift(24).bfill()
        hourly["lag_168h"] = hourly["total_kw"].shift(168).bfill()
        hourly["roll_24h"] = hourly["total_kw"].rolling(24, min_periods=1).mean()

        feat_cols = ["hour", "weekday", "is_weekend", "is_holiday", "timetable_load", "temperature_c", "lag_24h", "lag_168h", "roll_24h"]

        # Time-based split: last 10 days (240 hours) for backtest
        split_idx = max(48, len(hourly) - 240)
        train_df = hourly.iloc[:split_idx]
        test_df = hourly.iloc[split_idx:]

        model = LGBMRegressor(n_estimators=100, learning_rate=0.08, num_leaves=23, random_state=42, verbose=-1)
        model.fit(train_df[feat_cols], train_df["total_kw"])

        preds = np.clip(model.predict(test_df[feat_cols]), 0.5, None)
        actuals = test_df["total_kw"].values

        # Filter out near-zero power-cut hours for stable MAPE
        mask = actuals > 1.0
        mape = round(float(mean_absolute_percentage_error(actuals[mask], preds[mask]) * 100.0), 2) if mask.any() else 0.0
        rmse = round(float(root_mean_squared_error(actuals, preds)), 2)

        all_preds.extend(preds.tolist())
        all_actuals.extend(actuals.tolist())
        per_building_metrics[b.slug] = {"mape_pct": mape, "rmse_kw": rmse}

        # Store backtest rows
        fc_rows = []
        for ts, p, a, temp, sol in zip(test_df["hour_ts"], preds, actuals, test_df["temperature_c"], test_df["solar_kw"]):
            fc_rows.append({
                "building_id": b.id,
                "timestamp": ts.to_pydatetime(),
                "predicted_kw": round(float(p), 2),
                "actual_kw": round(float(a), 2),
                "temperature_c": round(float(temp), 2),
                "solar_kw": round(float(sol), 2),
                "model_version": "fc-v1.0",
                "is_backtest": True,
            })

        # Generate next 24 hours forecast using Open-Meteo / cached weather
        last_ts = hourly["hour_ts"].iloc[-1].to_pydatetime()
        recent_24 = hourly["total_kw"].iloc[-24:].values
        recent_168 = hourly["total_kw"].iloc[-168:].values if len(hourly) >= 168 else recent_24
        roll_mean = float(np.mean(recent_24))

        for i in range(1, 25):
            fts = last_ts + timedelta(hours=i)
            w_idx = min(i - 1, len(weather) - 1)
            w_temp = float(weather[w_idx]["temperature_c"]) if weather else 27.0
            w_sol = round(b.solar_capacity_kw * float(weather[w_idx]["solar_factor"]), 2) if weather else 0.0
            is_wknd = int(fts.weekday() >= 5)
            is_hol = int(fts.strftime("%Y-%m-%d") in holidays)
            tt_load = 1.0 if (b.operating_start_hour <= fts.hour < b.operating_end_hour and not is_wknd) else (0.85 if b.building_type == "hostel" else 0.2)
            lag24 = float(recent_24[(i - 1) % len(recent_24)])
            lag168 = float(recent_168[(i - 1) % len(recent_168)])

            X_fut = pd.DataFrame([{
                "hour": fts.hour,
                "weekday": fts.weekday(),
                "is_weekend": is_wknd,
                "is_holiday": is_hol,
                "timetable_load": tt_load,
                "temperature_c": w_temp,
                "lag_24h": lag24,
                "lag_168h": lag168,
                "roll_24h": roll_mean,
            }])
            p_fut = round(float(max(0.5, model.predict(X_fut)[0])), 2)
            fc_rows.append({
                "building_id": b.id,
                "timestamp": fts,
                "predicted_kw": p_fut,
                "actual_kw": None,
                "temperature_c": w_temp,
                "solar_kw": w_sol,
                "model_version": "fc-v1.0",
                "is_backtest": False,
            })

        db.bulk_insert_mappings(ForecastRecord, fc_rows)

    arr_a = np.array(all_actuals)
    arr_p = np.array(all_preds)
    mask = arr_a > 1.0
    overall_mape = round(float(mean_absolute_percentage_error(arr_a[mask], arr_p[mask]) * 100.0), 2) if mask.any() else 0.0
    overall_rmse = round(float(root_mean_squared_error(arr_a, arr_p)), 2)

    metrics = {
        "overall_mape_pct": overall_mape,
        "overall_rmse_kw": overall_rmse,
        "per_building": per_building_metrics,
        "backtest_days": 10,
    }

    if existing:
        existing.is_active = False
    db.add(
        ModelVersion(
            version="fc-v1.0",
            model_kind="forecaster",
            metrics_json=metrics,
            is_active=True,
            notes="LightGBM hourly forecaster backtested on last 10 days.",
        )
    )
    db.commit()
    return metrics
