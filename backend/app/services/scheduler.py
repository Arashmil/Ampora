"""Smart scheduling for movable loads (water pumps, battery charging)."""
from typing import Dict, List
from sqlalchemy.orm import Session

from ..config import CO2_KG_PER_KWH
from ..models import ApplianceInventory, Building, ForecastRecord
from .waste_detector import get_tariff_rate
from .weather import fetch_weather_forecast


def compute_hourly_schedule_scores(
    db: Session,
    building: Building,
    pump_kw: float = 4.5,
    duration_hours: int = 2,
    baseline_start_hour: int = 18,
) -> Dict:
    """
    Score every hour (0-23) using tariff rate, expected rooftop solar generation,
    and building base load. Recommend the best window and compute rupees/CO2 saved.
    """
    # Get movable load kW from inventory if available
    movable = (
        db.query(ApplianceInventory)
        .filter(ApplianceInventory.building_id == building.id, ApplianceInventory.is_movable == True)
        .first()
    )
    if movable:
        pump_kw = float(movable.rated_kw_each)

    # Get tomorrow's forecast or weather fallback
    fc_rows = (
        db.query(ForecastRecord)
        .filter(ForecastRecord.building_id == building.id, ForecastRecord.is_backtest == False)
        .order_by(ForecastRecord.timestamp)
        .all()
    )
    weather = fetch_weather_forecast(days_ahead=2)

    hourly_profile: List[Dict] = []
    for h in range(24):
        tariff = get_tariff_rate(building, h)
        # Match forecast row for hour h
        fc = next((r for r in fc_rows if r.timestamp.hour == h), None)
        if fc:
            base_kw = float(fc.predicted_kw)
            solar_kw = float(fc.solar_kw)
        else:
            w = weather[h] if h < len(weather) else {"solar_factor": 0.0}
            solar_kw = round(building.solar_capacity_kw * float(w.get("solar_factor", 0.0)), 2)
            base_kw = 12.0 if building.operating_start_hour <= h < building.operating_end_hour else 3.5

        # Excess solar available for the movable pump
        excess_solar = max(0.0, solar_kw - base_kw * 0.4)
        solar_covered_kw = min(pump_kw, excess_solar)
        grid_kw_needed = max(0.0, pump_kw - solar_covered_kw)

        hourly_cost_inr = round(grid_kw_needed * tariff, 2)
        solar_share_pct = round((solar_covered_kw / max(pump_kw, 0.1)) * 100.0, 1)

        # Lower score = better (cost + peak penalty)
        score = round(100.0 - (hourly_cost_inr * 1.5) + (solar_share_pct * 0.3), 1)
        hourly_profile.append({
            "hour": h,
            "label": f"{h:02d}:00",
            "tariff_inr": tariff,
            "expected_solar_kw": round(solar_kw, 2),
            "base_load_kw": round(base_kw, 2),
            "solar_covered_kw": round(solar_covered_kw, 2),
            "grid_kw_needed": round(grid_kw_needed, 2),
            "hourly_cost_inr": hourly_cost_inr,
            "solar_share_pct": solar_share_pct,
            "score": score,
        })

    def window_metrics(start_h: int) -> Dict:
        hrs = [(start_h + i) % 24 for i in range(duration_hours)]
        cost = sum(hourly_profile[h]["hourly_cost_inr"] for h in hrs)
        grid_kwh = sum(hourly_profile[h]["grid_kw_needed"] for h in hrs)
        solar_kwh = sum(hourly_profile[h]["solar_covered_kw"] for h in hrs)
        total_kwh = pump_kw * duration_hours
        return {
            "start_hour": start_h,
            "end_hour": (start_h + duration_hours) % 24,
            "cost_inr": round(cost, 2),
            "grid_kwh": round(grid_kwh, 2),
            "solar_kwh": round(solar_kwh, 2),
            "solar_pct": round((solar_kwh / max(total_kwh, 0.1)) * 100.0, 1),
            "co2_kg": round(grid_kwh * CO2_KG_PER_KWH, 2),
        }

    candidates = [window_metrics(h) for h in range(24)]
    best = min(candidates, key=lambda c: (c["cost_inr"], -c["solar_pct"]))
    baseline = window_metrics(baseline_start_hour)

    daily_savings = round(max(0.0, baseline["cost_inr"] - best["cost_inr"]), 2)
    monthly_savings = round(daily_savings * 30.0, 0)
    co2_saved_daily = round(max(0.0, baseline["co2_kg"] - best["co2_kg"]), 2)

    reason = (
        f"Running the {pump_kw:.1f} kW pump at {best['start_hour']:02d}:00–{best['end_hour']:02d}:00 "
        f"uses {best['solar_pct']:.0f}% free rooftop solar and avoids evening peak tariffs (Rs {get_tariff_rate(building, baseline_start_hour):.1f}/kWh), "
        f"saving Rs {daily_savings:.0f}/day (~Rs {monthly_savings:.0f}/month)."
    )

    return {
        "building_id": building.id,
        "building_name": building.name,
        "pump_kw": pump_kw,
        "duration_hours": duration_hours,
        "baseline_window": baseline,
        "recommended_window": best,
        "daily_savings_inr": daily_savings,
        "monthly_savings_inr": monthly_savings,
        "daily_co2_saved_kg": co2_saved_daily,
        "reason": reason,
        "hourly_profile": hourly_profile,
    }
