"""Virtual Meter service: streams live readings every 2 seconds per building with speed control & Demo Mode."""
import asyncio
import json
import math
from datetime import datetime, timedelta
from typing import AsyncGenerator, Dict
import numpy as np
from sqlalchemy.orm import Session
from ..config import CO2_KG_PER_KWH
from ..database import SessionLocal
from ..models import ApplianceEstimate, Building, MeterReading, WasteAlert
from .weather import get_current_weather_snapshot


class VirtualMeterState:
    def __init__(self):
        self.speed_multiplier: int = 1  # 1x, 5x, 30x, 60x
        self.demo_mode: bool = False
        self.demo_step: int = 0
        self.paused: bool = False
        self.rng = np.random.default_rng(101)
        self.sim_time: datetime = datetime.now().replace(second=0, microsecond=0)

    def set_speed(self, speed: int):
        self.speed_multiplier = max(1, min(120, speed))

    def start_demo(self):
        self.demo_mode = True
        self.demo_step = 0
        # Start demo at 22:00 yesterday so night waste -> morning solar -> afternoon peak plays out fast
        self.sim_time = datetime.now().replace(hour=22, minute=0, second=0, microsecond=0) - timedelta(days=1)

    def stop_demo(self):
        self.demo_mode = False
        self.sim_time = datetime.now().replace(second=0, microsecond=0)


meter_state = VirtualMeterState()


def _generate_live_point(b: Building, ts: datetime, demo_step: int, demo_mode: bool) -> Dict:
    """Generate one realistic live building meter reading + estimated split driven by live campus weather."""
    h = ts.hour + ts.minute / 60.0
    is_weekend = ts.weekday() >= 5
    live_w = get_current_weather_snapshot()
    raw_temp = live_w.get("temperature_c")
    raw_cloud = live_w.get("solar_cloud_multiplier")
    base_temp = float(raw_temp) if raw_temp is not None else 26.5
    cloud_mult = float(raw_cloud) if raw_cloud is not None else 0.9
    temp_c = round(base_temp + float(meter_state.rng.normal(0, 0.12)), 2)
    solar_factor = (math.sin(math.pi * (h - 6.0) / 12.0) ** 1.3 * cloud_mult) if 6 <= h <= 18 else 0.0
    solar_kw = round(b.solar_capacity_kw * solar_factor, 2)

    btype = b.building_type
    in_hours = (b.operating_start_hour <= h < b.operating_end_hour) and (not is_weekend or btype == "hostel")

    # Baseline appliance estimates
    if btype == "academic":
        ac_kw = round(max(0.0, (12.0 * max(0.2, (temp_c - 23.0) / 10.0) if in_hours else 0.0)), 2)
        lights_kw = round(4.1 if in_hours else 0.35, 2)
        lab_kw = round(4.4 if in_hours else 0.4, 2)
        pump_kw = 4.5 if (6 <= h < 7.25 or 17.5 <= h < 18.25) else 0.0
        # Demo scripted waste: AC left on at night in Academic Block during steps 3-18
        if demo_mode and 3 <= demo_step <= 18:
            ac_kw = 9.0
    elif btype == "hostel":
        evening = h >= 18 or h < 7
        ac_kw = round(8.5 if evening else 3.0, 2)
        lights_kw = round(5.0 if (h >= 18 or h < 6.5) else 1.1, 2)
        lab_kw = round(2.3 if (h >= 19 or h < 1) else 0.8, 2)
        pump_kw = 5.0 if (5.5 <= h < 7 or 18 <= h < 19.25) else 0.0
        # Demo scripted waste: Hostel pump running too long during steps 20-35
        if demo_mode and 20 <= demo_step <= 35:
            pump_kw = 5.0
    else:  # lab
        ac_kw = round(14.5 if in_hours else 3.6, 2)
        lights_kw = round(3.5 if in_hours else 0.5, 2)
        lab_kw = round(12.5 if in_hours else 2.2, 2)
        pump_kw = 5.5 if (7 <= h < 8 or 16 <= h < 17) else 0.0
        # Demo scripted waste: Lab lights left on during steps 10-25
        if demo_mode and 10 <= demo_step <= 25:
            lights_kw = 3.6

    noise = float(meter_state.rng.normal(0, 0.25))
    total_kw = round(max(0.0, ac_kw + lights_kw + lab_kw + pump_kw + noise), 2)

    return {
        "building_id": b.id,
        "building_name": b.name,
        "building_slug": b.slug,
        "timestamp": ts.isoformat(),
        "total_kw": total_kw,
        "temperature_c": temp_c,
        "solar_kw": solar_kw,
        "is_simulated": True,
        "estimated_split": {
            "ac_kw": ac_kw,
            "lights_kw": lights_kw,
            "lab_equipment_kw": lab_kw,
            "water_pump_kw": pump_kw,
            "confidence": 0.88,
            "label": "estimated",
        },
        "demo_mode": demo_mode,
        "demo_step": demo_step,
        "speed_multiplier": meter_state.speed_multiplier,
    }


async def live_meter_stream() -> AsyncGenerator[str, None]:
    """SSE generator emitting one reading per building every 2 seconds."""
    while True:
        if not meter_state.paused:
            step_minutes = meter_state.speed_multiplier if not meter_state.demo_mode else max(15, meter_state.speed_multiplier * 5)
            meter_state.sim_time = meter_state.sim_time + timedelta(minutes=step_minutes)
            if meter_state.demo_mode:
                meter_state.demo_step += 1
                if meter_state.demo_step > 45:
                    meter_state.demo_step = 0

            db: Session = SessionLocal()
            try:
                buildings = db.query(Building).order_by(Building.id).all()
                payload = []
                for b in buildings:
                    pt = _generate_live_point(b, meter_state.sim_time, meter_state.demo_step, meter_state.demo_mode)
                    # Persist lightweight live reading so charts & DB stay in sync
                    db.add(
                        MeterReading(
                            building_id=b.id,
                            timestamp=meter_state.sim_time,
                            total_kw=pt["total_kw"],
                            temperature_c=pt["temperature_c"],
                            solar_kw=pt["solar_kw"],
                            is_simulated=True,
                            source="virtual_meter_demo" if meter_state.demo_mode else "virtual_meter",
                        )
                    )
                    est = pt["estimated_split"]
                    db.add(
                        ApplianceEstimate(
                            building_id=b.id,
                            timestamp=meter_state.sim_time,
                            ac_kw=est["ac_kw"],
                            lights_kw=est["lights_kw"],
                            lab_equipment_kw=est["lab_equipment_kw"],
                            water_pump_kw=est["water_pump_kw"],
                            confidence=est["confidence"],
                            model_version="live-v1",
                        )
                    )
                    # In Demo mode, inject a live waste alert at specific steps so judges see it appear
                    if meter_state.demo_mode and meter_state.demo_step == 5 and b.building_type == "academic":
                        db.add(
                            WasteAlert(
                                building_id=b.id,
                                appliance_type="ac",
                                title="Live Demo: AC units left ON after hours",
                                description="Estimated 6 AC units (~9.0 kW) running outside operating hours (8 AM - 6 PM).",
                                rule_fired="estimated_ac_kw > 2.0 AND outside_operating_hours AND duration >= 30m",
                                start_time=meter_state.sim_time - timedelta(minutes=45),
                                end_time=meter_state.sim_time,
                                duration_minutes=45,
                                avg_kw=9.0,
                                kwh_wasted=6.75,
                                rupees_wasted=round(6.75 * 6.5, 2),
                                co2_kg=round(6.75 * CO2_KG_PER_KWH, 2),
                                confidence=0.91,
                                status="open",
                                is_simulated=True,
                            )
                        )
                    payload.append(pt)
                db.commit()
                yield f"data: {json.dumps({'readings': payload, 'sim_time': meter_state.sim_time.isoformat(), 'demo_mode': meter_state.demo_mode, 'speed': meter_state.speed_multiplier})}\n\n"
            finally:
                db.close()
        await asyncio.sleep(2.0)
