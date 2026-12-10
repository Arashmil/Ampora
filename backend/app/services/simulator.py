"""Seeded 60-day 1-minute synthetic campus energy data generator."""
from datetime import datetime, timedelta
import numpy as np
from sqlalchemy.orm import Session
from ..config import DEFAULT_TARIFFS
from ..models import (
    ApplianceInventory,
    Building,
    GroundTruth,
    MeterReading,
)


def seed_buildings(db: Session) -> list[Building]:
    """Create the 3 campus buildings and their setup inventories if not present."""
    existing = db.query(Building).all()
    if existing:
        return existing

    now = datetime.now().replace(second=0, microsecond=0)
    holidays = [
        (now - timedelta(days=45)).strftime("%Y-%m-%d"),
        (now - timedelta(days=20)).strftime("%Y-%m-%d"),
        (now - timedelta(days=8)).strftime("%Y-%m-%d"),  # Recent holiday with waste event
    ]

    academic_tt = [
        {"day": d, "start_hour": 8, "end_hour": 17, "occupancy_pct": 85 if d < 5 else 15}
        for d in range(7)
    ]
    hostel_tt = [
        {"day": d, "start_hour": 0, "end_hour": 24, "occupancy_pct": 90}
        for d in range(7)
    ]
    lab_tt = [
        {"day": d, "start_hour": 8, "end_hour": 19, "occupancy_pct": 80 if d < 5 else 25}
        for d in range(7)
    ]

    specs = [
        {
            "slug": "academic-block",
            "name": "Millenium Block",
            "building_type": "academic",
            "floors": 4,
            "operating_start_hour": 8,
            "operating_end_hour": 18,
            "solar_capacity_kw": 35.0,
            "holidays_json": holidays,
            "tariffs_json": DEFAULT_TARIFFS,
            "timetable_json": academic_tt,
            "appliances": [
                ("ac", "Split & Cassette ACs", "Classrooms & Staff Rooms (from setup form)", 18, 1.5, False),
                ("lights", "LED Tube & Corridor Lights", "Floors 1-4 (from setup form)", 120, 0.04, False),
                ("lab_equipment", "Projectors & Computer Podiums", "Lecture Halls (from setup form)", 24, 0.25, False),
                ("water_pump", "Overhead Tank Pump", "Ground Pump Room (from setup form)", 1, 4.5, True),
            ],
        },
        {
            "slug": "hostel-block",
            "name": "Silver Jubilee-2",
            "building_type": "hostel",
            "floors": 5,
            "operating_start_hour": 0,
            "operating_end_hour": 24,
            "solar_capacity_kw": 25.0,
            "holidays_json": holidays,
            "tariffs_json": DEFAULT_TARIFFS,
            "timetable_json": hostel_tt,
            "appliances": [
                ("ac", "Common Room & Mess ACs", "Ground & Study Hall (from setup form)", 10, 1.5, False),
                ("lights", "Corridor & Room Lights", "Floors 1-5 (from setup form)", 180, 0.035, False),
                ("lab_equipment", "Study Room PCs & Wi-Fi Racks", "Study Wing (from setup form)", 15, 0.2, False),
                ("water_pump", "Hostel Sump & Roof Pump", "Pump Shed (from setup form)", 2, 5.0, True),
            ],
        },
        {
            "slug": "lab-block",
            "name": "Silver Jubilee-1",
            "building_type": "lab",
            "floors": 3,
            "operating_start_hour": 8,
            "operating_end_hour": 20,
            "solar_capacity_kw": 30.0,
            "holidays_json": holidays,
            "tariffs_json": DEFAULT_TARIFFS,
            "timetable_json": lab_tt,
            "appliances": [
                ("ac", "Precision & Lab ACs", "Server & Chem Labs (from setup form)", 14, 1.8, False),
                ("lights", "High-Bay & Bench Lights", "Floors 1-3 (from setup form)", 95, 0.045, False),
                ("lab_equipment", "Workstations, Centrifuges & Fume Hoods", "Floors 1-3 (from setup form)", 35, 0.65, False),
                ("water_pump", "Chiller & RO Water Pump", "Utility Yard (from setup form)", 1, 5.5, True),
            ],
        },
    ]

    buildings = []
    for s in specs:
        apps = s.pop("appliances")
        b = Building(**s)
        db.add(b)
        db.flush()
        for app_type, label, loc, count, rated, movable in apps:
            db.add(
                ApplianceInventory(
                    building_id=b.id,
                    appliance_type=app_type,
                    label=label,
                    location_label=loc,
                    count=count,
                    rated_kw_each=rated,
                    is_movable=movable,
                )
            )
        buildings.append(b)
    db.commit()
    for b in buildings:
        db.refresh(b)
    return buildings


def generate_synthetic_data(db: Session, days: int = 60) -> int:
    """
    Generate 60 days of 1-minute simulated meter + hidden ground-truth data.
    Includes: timetable effects, hot afternoons, pump schedules, holidays,
    exam week, a power cut, 5 waste events, and an unknown load event.
    """
    existing_count = db.query(MeterReading).count()
    if existing_count > 0:
        return existing_count

    buildings = seed_buildings(db)
    rng = np.random.default_rng(42)

    end_ts = datetime.now().replace(second=0, microsecond=0)
    total_mins = days * 1440
    start_ts = end_ts - timedelta(minutes=total_mins - 1)

    # Precompute time arrays
    offsets = np.arange(total_mins, dtype=np.int64)
    timestamps = [start_ts + timedelta(minutes=int(m)) for m in offsets]
    day_idx = offsets // 1440  # 0 .. 59
    min_of_day = offsets % 1440
    hours = min_of_day / 60.0
    weekdays = np.array([ts.weekday() for ts in timestamps])
    date_strs = np.array([ts.strftime("%Y-%m-%d") for ts in timestamps])

    # Shared outdoor temperature & solar curve
    seasonal = 1.5 * np.sin(2 * np.pi * (day_idx + 120) / 365.0)
    daily_temp_noise = np.repeat(rng.normal(0, 1.4, size=days), 1440)
    temp_c = 26.5 + seasonal + daily_temp_noise + 5.5 * np.sin(2 * np.pi * (hours - 9.0) / 24.0)
    temp_c = np.round(temp_c + rng.normal(0, 0.15, size=total_mins), 2)

    solar_factor = np.where(
        (hours >= 6.0) & (hours <= 18.0),
        np.sin(np.pi * (hours - 6.0) / 12.0) ** 1.3,
        0.0,
    )
    # Cloud variation per day
    cloud_factor = np.repeat(rng.uniform(0.75, 1.0, size=days), 1440)
    solar_factor = solar_factor * cloud_factor

    holiday_set = set(buildings[0].holidays_json or [])
    is_holiday = np.array([d in holiday_set for d in date_strs])
    is_weekend = weekdays >= 5
    is_exam_week = (day_idx >= 35) & (day_idx <= 41)

    # Power cut on day 48 from 14:10 to 14:55 across campus
    is_power_cut = (day_idx == 48) & (min_of_day >= 14 * 60 + 10) & (min_of_day <= 14 * 60 + 55)

    total_inserted = 0

    for b in buildings:
        btype = b.building_type

        # 1) AC load (discrete 1.5 kW or 1.8 kW units + temperature dependence)
        if btype == "academic":
            in_hours = (hours >= 8.0) & (hours < 18.0) & (~is_weekend) & (~is_holiday)
            exam_ext = is_exam_week & (hours >= 18.0) & (hours < 21.0) & (~is_holiday)
            active = in_hours | exam_ext
            temp_factor = np.clip((temp_c - 23.0) / 10.0, 0.15, 1.0)
            units = np.where(active, np.round(14 * temp_factor + rng.normal(0, 0.6, total_mins)), 0)
            units = np.clip(units, 0, 18)
            ac_kw = units * 1.5
            # Waste event 1: Day 58 night (00:30 - 05:15) 6 ACs left ON (9.0 kW)
            waste_ac1 = (day_idx == days - 2) & (min_of_day >= 30) & (min_of_day <= 315)
            ac_kw = np.where(waste_ac1, 9.0, ac_kw)
            # Waste event 2: Day 52 (holiday) 5 ACs running 10:00 - 15:30 (7.5 kW)
            waste_ac2 = (day_idx == days - 8) & (min_of_day >= 600) & (min_of_day <= 930)
            ac_kw = np.where(waste_ac2, 7.5, ac_kw)

        elif btype == "hostel":
            # Hostel ACs peak in afternoon & evening/night common rooms
            evening = (hours >= 18.0) | (hours < 7.0)
            afternoon = (hours >= 12.0) & (hours < 17.0)
            temp_factor = np.clip((temp_c - 24.0) / 9.0, 0.2, 1.0)
            units = np.where(evening, np.round(7 * temp_factor), np.where(afternoon, np.round(4 * temp_factor), 1))
            units = np.clip(units + rng.integers(-1, 2, total_mins), 0, 10)
            ac_kw = units * 1.5
        else:  # lab
            in_hours = (hours >= 8.0) & (hours < 20.0) & (~is_holiday) & ((~is_weekend) | (hours < 15.0))
            temp_factor = np.clip((temp_c - 22.0) / 10.0, 0.3, 1.0)
            # Server room keeps 2 ACs 24/7
            units = np.where(in_hours, np.round(11 * temp_factor), 2)
            units = np.clip(units + rng.integers(-1, 2, total_mins), 2, 14)
            ac_kw = units * 1.8
            # Waste event 3: Day 55 night (21:30 - 23:55) 7 lab ACs left ON
            waste_ac3 = (day_idx == days - 5) & (min_of_day >= 21 * 60 + 30) & (min_of_day <= 23 * 60 + 55)
            ac_kw = np.where(waste_ac3, 12.6, ac_kw)

        # 2) Lights load
        if btype == "academic":
            in_hours = (hours >= 8.0) & (hours < 18.0) & (~is_weekend) & (~is_holiday)
            exam_ext = is_exam_week & (hours >= 18.0) & (hours < 22.0)
            lights_kw = np.where(in_hours | exam_ext, 4.2 + rng.normal(0, 0.25, total_mins), 0.35)
            # Waste event 4: Day 57 night (22:00 - 05:00 next day) lights left ON (3.8 kW)
            waste_lights = ((day_idx == days - 3) & (min_of_day >= 22 * 60)) | ((day_idx == days - 2) & (min_of_day <= 300))
            lights_kw = np.where(waste_lights, 3.8, lights_kw)
        elif btype == "hostel":
            night = (hours >= 18.0) | (hours < 6.5)
            lights_kw = np.where(night, 5.2 + rng.normal(0, 0.3, total_mins), 1.1 + rng.normal(0, 0.15, total_mins))
        else:  # lab
            in_hours = (hours >= 8.0) & (hours < 20.0) & (~is_holiday)
            lights_kw = np.where(in_hours, 3.6 + rng.normal(0, 0.2, total_mins), 0.5)

        lights_kw = np.clip(lights_kw, 0.0, 8.0)

        # 3) Lab / IT Equipment load
        if btype == "academic":
            in_hours = (hours >= 8.5) & (hours < 17.5) & (~is_weekend) & (~is_holiday)
            lab_kw = np.where(in_hours, 4.5 + rng.normal(0, 0.4, total_mins), 0.4)
        elif btype == "hostel":
            peak = (hours >= 19.0) | (hours < 1.0)
            lab_kw = np.where(peak, 2.4 + rng.normal(0, 0.25, total_mins), 0.8 + rng.normal(0, 0.1, total_mins))
        else:  # lab
            in_hours = (hours >= 9.0) & (hours < 19.0) & (~is_holiday) & (~is_weekend)
            # Cyclic centrifuge / equipment bursts
            burst = ((min_of_day % 90) < 35).astype(float) * 4.5
            lab_kw = np.where(in_hours, 11.5 + burst + rng.normal(0, 0.7, total_mins), 2.2)
            # Unknown load event: Day 59 (10:00 - 13:30) +3.8 kW persistent unknown jump
            unknown_evt = (day_idx == days - 1) & (min_of_day >= 10 * 60) & (min_of_day <= 13 * 60 + 30)
            lab_kw = np.where(unknown_evt, lab_kw + 3.8, lab_kw)

        lab_kw = np.clip(lab_kw, 0.0, 25.0)

        # 4) Water pump load (movable scheduled load, sharp step on/off)
        if btype == "academic":
            pump_on = ((min_of_day >= 6 * 60) & (min_of_day < 7 * 60 + 15)) | (
                (min_of_day >= 17 * 60 + 30) & (min_of_day < 18 * 60 + 15)
            )
            pump_kw = np.where(pump_on, 4.5, 0.0)
        elif btype == "hostel":
            pump_on = ((min_of_day >= 5 * 60 + 30) & (min_of_day < 7 * 60)) | (
                (min_of_day >= 18 * 60) & (min_of_day < 19 * 60 + 15)
            )
            pump_kw = np.where(pump_on, 5.0, 0.0)
            # Waste event 5: Day 56 pump running dry/long for 3.5 hours (13:00 - 16:30)
            waste_pump = (day_idx == days - 4) & (min_of_day >= 13 * 60) & (min_of_day <= 16 * 60 + 30)
            pump_kw = np.where(waste_pump, 5.0, pump_kw)
        else:  # lab
            pump_on = ((min_of_day >= 7 * 60) & (min_of_day < 8 * 60)) | (
                (min_of_day >= 16 * 60) & (min_of_day < 17 * 60)
            )
            pump_kw = np.where(pump_on, 5.5, 0.0)

        # Apply power cut (0 kW everywhere)
        ac_kw = np.where(is_power_cut, 0.0, np.round(ac_kw, 3))
        lights_kw = np.where(is_power_cut, 0.0, np.round(lights_kw, 3))
        lab_kw = np.where(is_power_cut, 0.0, np.round(lab_kw, 3))
        pump_kw = np.where(is_power_cut, 0.0, np.round(pump_kw, 3))

        noise_kw = np.where(is_power_cut, 0.0, np.round(rng.normal(0, 0.28, total_mins), 3))
        total_kw = np.clip(ac_kw + lights_kw + lab_kw + pump_kw + noise_kw, 0.0, 120.0)
        total_kw = np.round(total_kw, 3)

        solar_kw = np.round(b.solar_capacity_kw * solar_factor, 3)

        # Bulk insert in chunks of 20,000 for speed & low memory
        chunk = 20000
        for start in range(0, total_mins, chunk):
            end = min(start + chunk, total_mins)
            meter_rows = [
                {
                    "building_id": b.id,
                    "timestamp": timestamps[i],
                    "total_kw": float(total_kw[i]),
                    "temperature_c": float(temp_c[i]),
                    "solar_kw": float(solar_kw[i]),
                    "is_simulated": True,
                    "source": "simulator",
                }
                for i in range(start, end)
            ]
            gt_rows = [
                {
                    "building_id": b.id,
                    "timestamp": timestamps[i],
                    "ac_kw": float(ac_kw[i]),
                    "lights_kw": float(lights_kw[i]),
                    "lab_equipment_kw": float(lab_kw[i]),
                    "water_pump_kw": float(pump_kw[i]),
                    "noise_kw": float(noise_kw[i]),
                }
                for i in range(start, end)
            ]
            db.bulk_insert_mappings(MeterReading, meter_rows)
            db.bulk_insert_mappings(GroundTruth, gt_rows)
            total_inserted += (end - start)
        db.commit()

    return total_inserted
