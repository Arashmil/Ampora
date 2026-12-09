"""Rule-based, explainable waste detector."""
from datetime import timedelta
from typing import List
import pandas as pd
from sqlalchemy.orm import Session

from ..config import CO2_KG_PER_KWH
from ..models import ApplianceEstimate, Building, WasteAlert


def get_tariff_rate(building: Building, hour: int) -> float:
    for slot in (building.tariffs_json or []):
        if slot["start_hour"] <= hour < slot["end_hour"]:
            return float(slot["rate_inr"])
    return 8.0


def run_waste_detection(db: Session, force: bool = False) -> int:
    """Scan estimated appliance usage for rule-based waste events."""
    if db.query(WasteAlert).count() > 0 and not force:
        return db.query(WasteAlert).count()

    if force:
        db.query(WasteAlert).delete()

    buildings = db.query(Building).all()
    created = 0

    for b in buildings:
        rows = (
            db.query(ApplianceEstimate)
            .filter(ApplianceEstimate.building_id == b.id)
            .order_by(ApplianceEstimate.timestamp)
            .all()
        )
        if not rows:
            continue

        df = pd.DataFrame([
            {
                "timestamp": r.timestamp,
                "ac_kw": r.ac_kw,
                "lights_kw": r.lights_kw,
                "water_pump_kw": r.water_pump_kw,
                "confidence": r.confidence,
            }
            for r in rows
        ])
        df["hour"] = df["timestamp"].dt.hour
        df["weekday"] = df["timestamp"].dt.weekday
        df["date_str"] = df["timestamp"].dt.strftime("%Y-%m-%d")
        holidays = set(b.holidays_json or [])
        df["is_holiday"] = df["date_str"].isin(holidays)

        if b.building_type != "hostel":
            df["outside_hours"] = (
                (df["hour"] < b.operating_start_hour)
                | (df["hour"] >= b.operating_end_hour)
                | (df["weekday"] >= 5)
                | (df["is_holiday"])
            )
        else:
            df["outside_hours"] = False

        # Rule 1: AC ON outside operating hours (>= 2.5 kW for >= 30 mins)
        if b.building_type != "hostel":
            ac_thresh = 4.5 if b.building_type == "lab" else 2.2
            df["ac_waste"] = df["outside_hours"] & (df["ac_kw"] > ac_thresh)
            created += _extract_segments(
                db, b, df, "ac_waste", "ac_kw", "ac",
                title=f"ACs left running outside operating hours in {b.name}",
                rule=f"estimated_ac_kw > {ac_thresh} kW AND outside_operating_hours AND duration >= 30 min",
                min_mins=30,
            )

            # Rule 2: Lights ON outside operating hours (>= 1.8 kW for >= 45 mins)
            df["lights_waste"] = df["outside_hours"] & (df["lights_kw"] > 1.8)
            created += _extract_segments(
                db, b, df, "lights_waste", "lights_kw", "lights",
                title=f"Lights left ON in empty {b.name}",
                rule="estimated_lights_kw > 1.8 kW AND outside_operating_hours AND duration >= 45 min",
                min_mins=45,
            )

        # Rule 3: Water pump running continuously too long (> 120 mins)
        df["pump_on"] = df["water_pump_kw"] > 2.5
        created += _extract_segments(
            db, b, df, "pump_on", "water_pump_kw", "water_pump",
            title=f"Water pump running unusually long in {b.name} (possible dry run or stuck valve)",
            rule="estimated_water_pump_kw > 2.5 kW AND continuous_duration > 120 min",
            min_mins=125,
        )

    db.commit()
    return created


def _extract_segments(
    db: Session,
    b: Building,
    df: pd.DataFrame,
    flag_col: str,
    kw_col: str,
    app_type: str,
    title: str,
    rule: str,
    min_mins: int,
) -> int:
    count = 0
    s = df[flag_col].astype(int)
    groups = (s != s.shift()).cumsum()
    for _, grp in df[s == 1].groupby(groups):
        if len(grp) < 2:
            continue
        start_ts = grp["timestamp"].iloc[0].to_pydatetime()
        end_ts = grp["timestamp"].iloc[-1].to_pydatetime()
        dur_mins = int((end_ts - start_ts).total_seconds() / 60) + 1
        if dur_mins < min_mins:
            continue

        avg_kw = float(grp[kw_col].mean())
        kwh_wasted = round(avg_kw * (dur_mins / 60.0), 2)
        mid_hour = int(grp["hour"].iloc[len(grp) // 2])
        rate = get_tariff_rate(b, mid_hour)
        rupees_wasted = round(kwh_wasted * rate, 2)
        co2_kg = round(kwh_wasted * CO2_KG_PER_KWH, 2)
        conf = round(float(grp["confidence"].mean()), 2)

        desc = (
            f"Estimated {app_type.replace('_', ' ')} load averaged {avg_kw:.1f} kW "
            f"for {dur_mins} minutes ({start_ts.strftime('%b %d %H:%M')} - {end_ts.strftime('%H:%M')}), "
            f"wasting ~{kwh_wasted:.1f} kWh (Rs {rupees_wasted:.0f})."
        )
        db.add(
            WasteAlert(
                building_id=b.id,
                appliance_type=app_type,
                title=title,
                description=desc,
                rule_fired=rule,
                start_time=start_ts,
                end_time=end_ts,
                duration_minutes=dur_mins,
                avg_kw=round(avg_kw, 2),
                kwh_wasted=kwh_wasted,
                rupees_wasted=rupees_wasted,
                co2_kg=co2_kg,
                confidence=conf,
                status="open",
                is_simulated=True,
            )
        )
        count += 1
    return count
