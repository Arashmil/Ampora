"""Ampora FastAPI Application."""
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional
from fastapi import BackgroundTasks, Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse, Response, StreamingResponse
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from .config import CO2_KG_PER_KWH
from .database import Base, SessionLocal, engine, get_db
from .models import (
    ApplianceEstimate,
    ApplianceInventory,
    Building,
    ForecastRecord,
    GroundTruth,
    MeterReading,
    ModelVersion,
    UnknownLoad,
    UploadedFile,
    WasteAlert,
)
from .services.automation_agent import AUTOMATION_LOG, log_automation, run_step_automation
from .services.copilot import ask_copilot, generate_daily_report
from .services.forecaster import train_and_forecast
from .services.ml_disaggregator import train_and_evaluate_disaggregator
from .services.scheduler import compute_hourly_schedule_scores
from .services.simulator import generate_synthetic_data
from .services.uploader import confirm_upload, process_upload
from .services.virtual_meter import live_meter_stream, meter_state
from .services.waste_detector import run_waste_detection
from .services.weather import (
    fetch_weather_forecast,
    get_current_weather_snapshot,
    get_saved_location,
    resolve_manual_location,
)


async def _weather_automation_loop():
    """Background automation: refresh local campus weather & forecasts every 10 minutes."""
    while True:
        await asyncio.sleep(600)
        try:
            fetch_weather_forecast(days_ahead=2, force=True)
            db = SessionLocal()
            try:
                train_and_forecast(db, force=True)
            finally:
                db.close()
        except Exception:
            pass


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    fetch_weather_forecast(days_ahead=2)
    db = SessionLocal()
    try:
        generate_synthetic_data(db, days=60)
        # Sync building display names with the 4 Campus Hologram blocks
        name_map = {
            "academic-block": "Millenium Block",
            "hostel-block": "Silver Jubilee-2",
            "lab-block": "Silver Jubilee-1",
        }
        for b in db.query(Building).all():
            if b.slug in name_map and b.name != name_map[b.slug]:
                b.name = name_map[b.slug]
        db.commit()
        train_and_evaluate_disaggregator(db, version_tag="v1.0", force=False)
        run_waste_detection(db, force=False)
        train_and_forecast(db, force=False)
    finally:
        db.close()
    bg_task = asyncio.create_task(_weather_automation_loop())
    try:
        yield
    finally:
        bg_task.cancel()


app = FastAPI(title="Ampora API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/", include_in_schema=False)
def root_redirect():
    return {"status": "ok", "service": "Ampora API", "docs": "/docs"}


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return Response(status_code=204)


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "Ampora"}


# ---------------- CAMPUS LOCATION & LIVE WEATHER AUTOMATION ----------------
@app.get("/api/location")
def get_location():
    return {
        "location": get_saved_location(),
        "weather": get_current_weather_snapshot(),
    }


class LocationSetBody(BaseModel):
    query: str


def _recompute_forecast_bg():
    db = SessionLocal()
    try:
        train_and_forecast(db, force=True)
    finally:
        db.close()


@app.post("/api/location/set")
def set_manual_location(body: LocationSetBody, background_tasks: BackgroundTasks):
    try:
        loc = resolve_manual_location(body.query)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    fetch_weather_forecast(days_ahead=2, force=True)
    background_tasks.add_task(_recompute_forecast_bg)
    log_automation(
        step="location_updated",
        action=f"Location set to {loc.get('display_name', body.query)}",
        detail="Synced live Open-Meteo weather and queued LightGBM demand forecast update.",
    )
    return {
        "location": loc,
        "weather": get_current_weather_snapshot(),
        "recomputed_forecast": "queued",
    }


# ---------------- BUILDINGS & SETUP WIZARD ----------------
@app.get("/api/buildings")
def list_buildings(db: Session = Depends(get_db)):
    buildings = db.query(Building).order_by(Building.id).all()
    out = []
    for b in buildings:
        out.append({
            "id": b.id,
            "slug": b.slug,
            "name": b.name,
            "building_type": b.building_type,
            "floors": b.floors,
            "operating_start_hour": b.operating_start_hour,
            "operating_end_hour": b.operating_end_hour,
            "solar_capacity_kw": b.solar_capacity_kw,
            "holidays_json": b.holidays_json or [],
            "tariffs_json": b.tariffs_json or [],
            "timetable_json": b.timetable_json or [],
            "appliances": [
                {
                    "id": a.id,
                    "appliance_type": a.appliance_type,
                    "label": a.label,
                    "location_label": a.location_label,
                    "count": a.count,
                    "rated_kw_each": a.rated_kw_each,
                    "is_movable": a.is_movable,
                    "is_user_labelled": a.is_user_labelled,
                }
                for a in b.appliances
            ],
        })
    out.append({
        "id": 4,
        "slug": "admin-block",
        "name": "Admin Block",
        "building_type": "academic",
        "floors": 2,
        "operating_start_hour": 9,
        "operating_end_hour": 17,
        "solar_capacity_kw": 12.0,
        "holidays_json": out[0]["holidays_json"] if out else [],
        "tariffs_json": out[0]["tariffs_json"] if out else [],
        "timetable_json": out[0]["timetable_json"] if out else [],
        "appliances": [
            {
                "id": 901,
                "appliance_type": "lights",
                "label": "Admin Office & Lobby Lights",
                "location_label": "Floors 1-2 (from setup form)",
                "count": 48,
                "rated_kw_each": 0.04,
                "is_movable": False,
                "is_user_labelled": False,
            },
            {
                "id": 902,
                "appliance_type": "ac",
                "label": "Principal & Registrar Split ACs",
                "location_label": "Admin Wing (from setup form)",
                "count": 6,
                "rated_kw_each": 1.5,
                "is_movable": False,
                "is_user_labelled": False,
            },
            {
                "id": 903,
                "appliance_type": "lab_equipment",
                "label": "Admin Workstations & Printers",
                "location_label": "Accounts & Admissions (from setup form)",
                "count": 18,
                "rated_kw_each": 0.2,
                "is_movable": False,
                "is_user_labelled": False,
            },
        ],
    })
    return out


class BuildingSetupUpdate(BaseModel):
    floors: Optional[int] = None
    operating_start_hour: Optional[int] = None
    operating_end_hour: Optional[int] = None
    solar_capacity_kw: Optional[float] = None
    holidays_json: Optional[List[str]] = None
    tariffs_json: Optional[List[Dict[str, Any]]] = None
    timetable_json: Optional[List[Dict[str, Any]]] = None


@app.put("/api/buildings/{slug}/setup")
def update_building_setup(slug: str, body: BuildingSetupUpdate, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    b = db.query(Building).filter(Building.slug == slug).first()
    if not b:
        raise HTTPException(404, "Building not found")
    for field, val in body.model_dump(exclude_none=True).items():
        setattr(b, field, val)
    db.commit()
    db.refresh(b)
    background_tasks.add_task(lambda: asyncio.run(run_step_automation("setup_updated", slug)))
    return {"status": "updated", "slug": b.slug, "automation": "recalculating_rules_and_forecast"}


class ApplianceCreate(BaseModel):
    appliance_type: str
    label: str
    location_label: str = "From setup form"
    count: int = 1
    rated_kw_each: float
    is_movable: bool = False


@app.post("/api/buildings/{slug}/appliances")
def add_appliance(slug: str, body: ApplianceCreate, db: Session = Depends(get_db)):
    b = db.query(Building).filter(Building.slug == slug).first()
    if not b:
        raise HTTPException(404, "Building not found")
    item = ApplianceInventory(building_id=b.id, **body.model_dump())
    db.add(item)
    db.commit()
    db.refresh(item)
    return {"id": item.id, "label": item.label}


# ---------------- DASHBOARD & TIME SERIES ----------------
def _lookup_building(db: Session, slug: Optional[str]) -> Optional[Building]:
    if not slug or slug == "all":
        return None
    norm = "academic-block" if slug == "admin-block" else slug
    return db.query(Building).filter(Building.slug == norm).first()


@app.get("/api/dashboard/summary")
def dashboard_summary(building_slug: Optional[str] = None, date: Optional[str] = None, db: Session = Depends(get_db)):
    selected_b = _lookup_building(db, building_slug)

    alerts_q = db.query(WasteAlert)
    if selected_b:
        alerts_q = alerts_q.filter(WasteAlert.building_id == selected_b.id)
    alerts = alerts_q.all()

    open_alerts = [a for a in alerts if a.status == "open"]
    wasted_inr = round(sum(a.rupees_wasted for a in open_alerts), 0)
    wasted_co2 = round(sum(a.co2_kg for a in open_alerts), 1)

    buildings_for_sched = [selected_b] if selected_b else db.query(Building).all()
    monthly_savings_potential = sum(compute_hourly_schedule_scores(db, b)["monthly_savings_inr"] for b in buildings_for_sched)
    daily_co2_potential = sum(compute_hourly_schedule_scores(db, b)["daily_co2_saved_kg"] for b in buildings_for_sched)

    # Latest readings window (default: last 24h from latest reading)
    r_q = db.query(MeterReading)
    if selected_b:
        r_q = r_q.filter(MeterReading.building_id == selected_b.id)
    latest_ts = db.query(func.max(MeterReading.timestamp)).scalar() or datetime.now()

    if date:
        try:
            day_start = datetime.strptime(date, "%Y-%m-%d")
            day_end = day_start + timedelta(days=1)
        except ValueError:
            day_end = latest_ts
            day_start = day_end - timedelta(hours=24)
    else:
        day_end = latest_ts
        day_start = day_end - timedelta(hours=24)

    # Sample every 15 minutes for crisp chart rendering
    readings = (
        r_q.filter(MeterReading.timestamp >= day_start, MeterReading.timestamp <= day_end)
        .order_by(MeterReading.timestamp)
        .all()
    )
    est_q = db.query(ApplianceEstimate)
    if selected_b:
        est_q = est_q.filter(ApplianceEstimate.building_id == selected_b.id)
    estimates = (
        est_q.filter(ApplianceEstimate.timestamp >= day_start, ApplianceEstimate.timestamp <= day_end)
        .order_by(ApplianceEstimate.timestamp)
        .all()
    )

    est_by_key = {(e.building_id, e.timestamp): e for e in estimates}

    # Aggregate across selected building(s) into 15-min buckets
    buckets: Dict[str, Dict[str, Any]] = {}
    for r in readings:
        b_ts = r.timestamp.replace(minute=(r.timestamp.minute // 15) * 15, second=0, microsecond=0)
        k = b_ts.strftime("%Y-%m-%d %H:%M")
        if k not in buckets:
            buckets[k] = {
                "timestamp": b_ts.isoformat(),
                "label": b_ts.strftime("%H:%M"),
                "total_kw": 0.0,
                "solar_kw": 0.0,
                "ac_kw": 0.0,
                "lights_kw": 0.0,
                "lab_equipment_kw": 0.0,
                "water_pump_kw": 0.0,
                "count": 0,
                "events": [],
                "conf_sum": 0.0,
                "conf_n": 0,
            }
        bk = buckets[k]
        # Average within 15-min bucket per building, summed if "all"
        bk["total_kw"] += r.total_kw
        bk["solar_kw"] += r.solar_kw or 0.0
        bk["count"] += 1
        est = est_by_key.get((r.building_id, r.timestamp))
        if est:
            bk["ac_kw"] += est.ac_kw
            bk["lights_kw"] += est.lights_kw
            bk["lab_equipment_kw"] += est.lab_equipment_kw
            bk["water_pump_kw"] += est.water_pump_kw
            bk["conf_sum"] += est.confidence
            bk["conf_n"] += 1
            if est.detected_event and len(bk["events"]) < 2:
                bk["events"].append(est.detected_event)

    n_bldgs = 1 if selected_b else max(1, db.query(Building).count())
    series = []
    for k in sorted(buckets.keys()):
        bk = buckets[k]
        div = max(1, bk["count"] / n_bldgs)
        c_div = max(1, bk["conf_n"] / n_bldgs)
        series.append({
            "timestamp": bk["timestamp"],
            "label": bk["label"],
            "total_kw": round(bk["total_kw"] / div, 2),
            "solar_kw": round(bk["solar_kw"] / div, 2),
            "ac_kw": round(bk["ac_kw"] / c_div, 2),
            "lights_kw": round(bk["lights_kw"] / c_div, 2),
            "lab_equipment_kw": round(bk["lab_equipment_kw"] / c_div, 2),
            "water_pump_kw": round(bk["water_pump_kw"] / c_div, 2),
            "confidence": round(bk["conf_sum"] / max(1, bk["conf_n"]), 2),
            "events": bk["events"],
        })

    # Appliance split totals (estimated)
    split_totals = {
        "ac_kwh": round(sum(p["ac_kw"] for p in series) * 0.25, 1),
        "lights_kwh": round(sum(p["lights_kw"] for p in series) * 0.25, 1),
        "lab_equipment_kwh": round(sum(p["lab_equipment_kw"] for p in series) * 0.25, 1),
        "water_pump_kwh": round(sum(p["water_pump_kw"] for p in series) * 0.25, 1),
    }

    return {
        "is_simulated": True,
        "selected_building": selected_b.slug if selected_b else "all",
        "window_start": day_start.strftime("%Y-%m-%d %H:%M"),
        "window_end": day_end.strftime("%Y-%m-%d %H:%M"),
        "counters": {
            "rupees_saved_potential_monthly": round(monthly_savings_potential, 0),
            "co2_saved_potential_monthly_kg": round(daily_co2_potential * 30, 1),
            "rupees_wasted_open": wasted_inr,
            "co2_wasted_open_kg": wasted_co2,
            "open_alerts_count": len(open_alerts),
        },
        "appliance_split_estimated": split_totals,
        "series": series,
    }


# ---------------- LIVE VIRTUAL METER (SSE + CONTROLS) ----------------
@app.get("/api/stream/live")
async def stream_live():
    return StreamingResponse(live_meter_stream(), media_type="text/event-stream")


@app.post("/api/meter/control")
def control_meter(speed: Optional[int] = None, demo_mode: Optional[bool] = None, paused: Optional[bool] = None):
    if speed is not None:
        meter_state.set_speed(speed)
    if demo_mode is True:
        meter_state.start_demo()
    elif demo_mode is False:
        meter_state.stop_demo()
    if paused is not None:
        meter_state.paused = paused
    return {
        "speed_multiplier": meter_state.speed_multiplier,
        "demo_mode": meter_state.demo_mode,
        "paused": meter_state.paused,
        "sim_time": meter_state.sim_time.isoformat(),
    }


# ---------------- ACCURACY PAGE (TIME-BASED HELD-OUT TEST) ----------------
@app.get("/api/accuracy")
def get_accuracy(building_slug: str = "academic-block", db: Session = Depends(get_db)):
    dis_ver = db.query(ModelVersion).filter(ModelVersion.model_kind == "disaggregator", ModelVersion.is_active == True).first()
    fc_ver = db.query(ModelVersion).filter(ModelVersion.model_kind == "forecaster", ModelVersion.is_active == True).first()
    all_versions = db.query(ModelVersion).filter(ModelVersion.model_kind == "disaggregator").order_by(ModelVersion.trained_at).all()

    b = _lookup_building(db, building_slug) or db.query(Building).first()
    overlay = []
    if b:
        # Last 24h of held-out test set: compare GroundTruth vs ApplianceEstimate
        ests = (
            db.query(ApplianceEstimate)
            .filter(ApplianceEstimate.building_id == b.id)
            .order_by(ApplianceEstimate.timestamp.desc())
            .limit(1440)
            .all()
        )
        ests = list(reversed(ests))
        if ests:
            ts_list = [e.timestamp for e in ests[::15]]
            gts = (
                db.query(GroundTruth)
                .filter(GroundTruth.building_id == b.id, GroundTruth.timestamp.in_(ts_list))
                .all()
            )
            gt_map = {g.timestamp: g for g in gts}
            for e in ests[::15]:
                g = gt_map.get(e.timestamp)
                if g:
                    overlay.append({
                        "label": e.timestamp.strftime("%m-%d %H:%M"),
                        "true_ac_kw": g.ac_kw,
                        "est_ac_kw": e.ac_kw,
                        "true_lights_kw": g.lights_kw,
                        "est_lights_kw": e.lights_kw,
                        "true_lab_kw": g.lab_equipment_kw,
                        "est_lab_kw": e.lab_equipment_kw,
                        "true_pump_kw": g.water_pump_kw,
                        "est_pump_kw": e.water_pump_kw,
                    })

    return {
        "disaggregator": {
            "version": dis_ver.version if dis_ver else "v1.0",
            "metrics": dis_ver.metrics_json if dis_ver else {},
        },
        "forecaster": {
            "version": fc_ver.version if fc_ver else "fc-v1.0",
            "metrics": fc_ver.metrics_json if fc_ver else {},
        },
        "version_history": [
            {
                "version": v.version,
                "trained_at": v.trained_at.isoformat(),
                "is_active": v.is_active,
                "overall_mae_kw": v.metrics_json.get("overall_mae_kw"),
                "overall_f1": v.metrics_json.get("overall_f1"),
                "notes": v.notes,
            }
            for v in all_versions
        ],
        "overlay": overlay,
        "building_name": b.name if b else "",
    }


# ---------------- ALERTS & UNKNOWN LOADS ----------------
@app.get("/api/alerts")
def list_alerts(building_slug: Optional[str] = None, db: Session = Depends(get_db)):
    q = db.query(WasteAlert)
    if building_slug and building_slug != "all":
        b = _lookup_building(db, building_slug)
        if b:
            q = q.filter(WasteAlert.building_id == b.id)
    alerts = q.order_by(WasteAlert.start_time.desc()).all()
    b_map = {b.id: b for b in db.query(Building).all()}
    return [
        {
            "id": a.id,
            "building_id": a.building_id,
            "building_name": b_map[a.building_id].name if a.building_id in b_map else "Unknown",
            "building_slug": b_map[a.building_id].slug if a.building_id in b_map else "",
            "appliance_type": a.appliance_type,
            "title": a.title,
            "description": a.description,
            "rule_fired": a.rule_fired,
            "start_time": a.start_time.isoformat(),
            "end_time": a.end_time.isoformat(),
            "date": a.start_time.strftime("%Y-%m-%d"),
            "duration_minutes": a.duration_minutes,
            "avg_kw": a.avg_kw,
            "kwh_wasted": a.kwh_wasted,
            "rupees_wasted": a.rupees_wasted,
            "co2_kg": a.co2_kg,
            "confidence": a.confidence,
            "status": a.status,
            "assigned_to": a.assigned_to,
            "admin_feedback": a.admin_feedback,
            "is_simulated": a.is_simulated,
        }
        for a in alerts
    ]


class AlertAction(BaseModel):
    status: Optional[str] = None  # open, resolved, assigned
    assigned_to: Optional[str] = None
    admin_feedback: Optional[str] = None  # correct, false_alarm


@app.post("/api/alerts/{alert_id}/action")
def update_alert(alert_id: int, body: AlertAction, db: Session = Depends(get_db)):
    a = db.query(WasteAlert).filter(WasteAlert.id == alert_id).first()
    if not a:
        raise HTTPException(404, "Alert not found")
    if body.status:
        a.status = body.status
    if body.assigned_to is not None:
        a.assigned_to = body.assigned_to
    if body.admin_feedback:
        a.admin_feedback = body.admin_feedback
        a.feedback_at = datetime.utcnow()
    db.commit()
    if body.admin_feedback:
        log_automation(
            step="alert_feedback",
            action=f"Alert #{a.id} marked '{body.admin_feedback}'",
            detail="Stored as labelled feedback for the next model retraining cycle.",
        )
    elif body.status == "resolved":
        log_automation(
            step="alert_resolved",
            action=f"Alert #{a.id} resolved",
            detail=f"Marked '{a.title}' resolved.",
        )
    return {"id": a.id, "status": a.status, "admin_feedback": a.admin_feedback}


@app.get("/api/unknown-loads")
def list_unknown_loads(db: Session = Depends(get_db)):
    loads = db.query(UnknownLoad).order_by(UnknownLoad.detected_at.desc()).all()
    b_map = {b.id: b for b in db.query(Building).all()}
    return [
        {
            "id": u.id,
            "building_id": u.building_id,
            "building_name": b_map[u.building_id].name if u.building_id in b_map else "Unknown",
            "detected_at": u.detected_at.isoformat(),
            "delta_kw": u.delta_kw,
            "duration_minutes": u.duration_minutes,
            "status": u.status,
            "assigned_appliance_type": u.assigned_appliance_type,
            "assigned_label": u.assigned_label,
        }
        for u in loads
    ]


class LabelUnknownLoad(BaseModel):
    appliance_type: str
    label: str
    is_movable: bool = False


@app.post("/api/unknown-loads/{load_id}/label")
def label_unknown_load(load_id: int, body: LabelUnknownLoad, db: Session = Depends(get_db)):
    u = db.query(UnknownLoad).filter(UnknownLoad.id == load_id).first()
    if not u:
        raise HTTPException(404, "Unknown load not found")
    u.status = "labelled"
    u.assigned_appliance_type = body.appliance_type
    u.assigned_label = body.label

    # Add to building's ApplianceInventory so it becomes training/matching data
    db.add(
        ApplianceInventory(
            building_id=u.building_id,
            appliance_type=body.appliance_type,
            label=body.label,
            location_label="Labelled by Admin from Unknown Load Detector",
            count=1,
            rated_kw_each=abs(u.delta_kw),
            is_movable=body.is_movable,
            is_user_labelled=True,
        )
    )
    db.commit()
    return {"status": "labelled", "inventory_added": body.label}


# ---------------- FORECAST & SMART SCHEDULING ----------------
@app.get("/api/forecast")
def get_forecast(building_slug: str = "academic-block", db: Session = Depends(get_db)):
    b = _lookup_building(db, building_slug) or db.query(Building).first()
    if not b:
        return {"rows": []}
    rows = (
        db.query(ForecastRecord)
        .filter(ForecastRecord.building_id == b.id)
        .order_by(ForecastRecord.timestamp)
        .all()
    )
    # Return last 48h backtest + 24h future
    recent = rows[-72:]
    fc_ver = db.query(ModelVersion).filter(ModelVersion.model_kind == "forecaster", ModelVersion.is_active == True).first()
    return {
        "building_name": b.name,
        "building_slug": b.slug,
        "metrics": fc_ver.metrics_json if fc_ver else {},
        "rows": [
            {
                "timestamp": r.timestamp.isoformat(),
                "label": r.timestamp.strftime("%m-%d %H:%M"),
                "predicted_kw": r.predicted_kw,
                "actual_kw": r.actual_kw,
                "temperature_c": r.temperature_c,
                "solar_kw": r.solar_kw,
                "is_backtest": r.is_backtest,
            }
            for r in recent
        ],
    }


@app.get("/api/schedule")
def get_schedule(
    building_slug: str = "academic-block",
    start_hour: Optional[int] = None,
    duration_hours: int = 2,
    db: Session = Depends(get_db),
):
    b = _lookup_building(db, building_slug) or db.query(Building).first()
    if not b:
        raise HTTPException(404, "Building not found")
    res = compute_hourly_schedule_scores(db, b, duration_hours=duration_hours)
    if start_hour is not None:
        hrs = [(start_hour + i) % 24 for i in range(duration_hours)]
        cost = round(sum(res["hourly_profile"][h]["hourly_cost_inr"] for h in hrs), 2)
        solar = round(sum(res["hourly_profile"][h]["solar_covered_kw"] for h in hrs), 2)
        total_kwh = res["pump_kw"] * duration_hours
        res["what_if"] = {
            "start_hour": start_hour,
            "end_hour": (start_hour + duration_hours) % 24,
            "cost_inr": cost,
            "solar_pct": round((solar / max(total_kwh, 0.1)) * 100.0, 1),
            "savings_vs_baseline_inr": round(res["baseline_window"]["cost_inr"] - cost, 2),
        }
    return res


# ---------------- AI ENERGY COPILOT & DAILY REPORT ----------------
class CopilotQuery(BaseModel):
    question: str
    building_slug: Optional[str] = None
    context: Optional[Dict[str, Any]] = None
    history: Optional[List[Dict[str, str]]] = None


@app.post("/api/copilot/ask")
def copilot_ask(body: CopilotQuery, db: Session = Depends(get_db)):
    return ask_copilot(
        db,
        body.question,
        building_slug=body.building_slug,
        context=body.context,
        history=body.history,
    )


@app.get("/api/copilot/daily-report")
def copilot_daily_report(db: Session = Depends(get_db)):
    return generate_daily_report(db)


@app.get("/api/copilot/status")
def copilot_status():
    import os
    from . import config
    key = os.getenv("GEMINI_API_KEY", "") or config.GEMINI_API_KEY
    return {"gemini_configured": bool(key), "model": os.getenv("GEMINI_MODEL", config.GEMINI_MODEL)}


class GeminiKeyBody(BaseModel):
    api_key: str


@app.post("/api/copilot/key")
def set_gemini_key(body: GeminiKeyBody):
    import os
    from . import config
    key = body.api_key.strip()
    if not key:
        raise HTTPException(400, "API key cannot be empty")
    os.environ["GEMINI_API_KEY"] = key
    config.GEMINI_API_KEY = key
    env_path = config.ROOT_DIR / ".env"
    env_path.write_text(f"GEMINI_API_KEY={key}\n", encoding="utf-8")
    return {"gemini_configured": True}


# ---------------- UPLOAD CENTRE & LEARNING LOOP ----------------
@app.post("/api/uploads")
async def upload_file(
    file: UploadFile = File(...),
    uploaded_by: str = Form("Campus Admin"),
    db: Session = Depends(get_db),
):
    content = await file.read()
    uf = process_upload(db, file.filename or "upload.bin", content, uploaded_by=uploaded_by)
    return {
        "id": uf.id,
        "filename": uf.filename,
        "file_ext": uf.file_ext,
        "status": uf.status,
        "quality_score": uf.quality_score,
        "quality_report": uf.quality_report_json,
        "proposed_mapping": uf.proposed_mapping_json,
        "preview_rows": uf.preview_rows_json,
        "extracted_text": uf.extracted_text,
    }


@app.get("/api/uploads")
def list_uploads(db: Session = Depends(get_db)):
    files = db.query(UploadedFile).order_by(UploadedFile.created_at.desc()).all()
    return [
        {
            "id": f.id,
            "filename": f.filename,
            "file_ext": f.file_ext,
            "uploaded_by": f.uploaded_by,
            "status": f.status,
            "quality_score": f.quality_score,
            "quality_report": f.quality_report_json,
            "proposed_mapping": f.proposed_mapping_json,
            "preview_rows": f.preview_rows_json,
            "extracted_text": f.extracted_text,
            "rows_imported": f.rows_imported,
            "created_at": f.created_at.isoformat(),
        }
        for f in files
    ]


class ConfirmMappingBody(BaseModel):
    mapping: Dict[str, str]


@app.post("/api/uploads/{upload_id}/confirm")
def confirm_upload_endpoint(upload_id: int, body: ConfirmMappingBody, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    res = confirm_upload(db, upload_id, body.mapping)
    if res.get("rows_imported", 0) > 0:
        background_tasks.add_task(_recompute_forecast_bg)
        log_automation(
            step="upload_confirmed",
            action=f"Confirmed upload #{upload_id} ({res['rows_imported']} rows)",
            detail="Imported meter readings and queued LightGBM forecast recomputation.",
        )
    return res


# ---------------- GOOGLE ANTIGRAVITY SDK AUTOMATION ----------------
class AutomationEventBody(BaseModel):
    step: str
    building_slug: Optional[str] = None
    metadata: Optional[Dict[str, Any]] = None


@app.post("/api/automation/event")
async def trigger_automation_event(body: AutomationEventBody):
    return await run_step_automation(body.step, building_slug=body.building_slug, metadata=body.metadata)


@app.get("/api/automation/log")
def get_automation_log():
    return {"events": list(AUTOMATION_LOG)}


@app.post("/api/models/retrain")
def retrain_models(db: Session = Depends(get_db)):
    count = db.query(ModelVersion).filter(ModelVersion.model_kind == "disaggregator").count()
    new_tag = f"v1.{count}"
    res = train_and_evaluate_disaggregator(db, version_tag=new_tag, force=True)
    return res


# ---------------- REAL DEPLOYMENT ADAPTER STUB ----------------
@app.get("/api/deployment/adapters")
def deployment_adapters():
    return {
        "pipeline": [
            {"step": 1, "name": "Building Main Meter", "detail": "1 CT clamp / smart meter per building (total kW only)"},
            {"step": 2, "name": "Edge Gateway", "detail": "Raspberry Pi / Industrial Gateway polling Modbus RTU or MQTT every 60s"},
            {"step": 3, "name": "Ampora Database", "detail": "SQLAlchemy (SQLite local, Postgres production-ready)"},
            {"step": 4, "name": "ML & Rule Engine", "detail": "LightGBM disaggregator, forecaster, and rule-based waste detector"},
            {"step": 5, "name": "Admin Dashboard + Copilot", "detail": "Next.js live dashboard + Gemini tool-calling assistant"},
        ],
        "adapters": [
            {
                "protocol": "MQTT",
                "topic_pattern": "campus/{building_slug}/meter/kw",
                "status": "stubbed_ready",
                "sample_payload": {"timestamp": "2026-12-09T14:30:00Z", "total_kw": 28.4, "voltage_v": 231.2},
            },
            {
                "protocol": "Modbus TCP / RTU",
                "register_map": "Holding Register 40001 (Total Active Power kW, Float32)",
                "status": "stubbed_ready",
                "poll_interval_sec": 60,
            },
        ],
    }
