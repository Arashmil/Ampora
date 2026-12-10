"""Google Antigravity (AGY) SDK Reactive Automation Engine for Ampora."""
import asyncio
from collections import deque
from datetime import datetime
import os
from typing import Any, Dict, List, Optional

from .. import config
from ..database import SessionLocal
from .copilot import (
    tool_get_accuracy,
    tool_get_alerts,
    tool_get_forecast,
    tool_get_usage,
    tool_simulate_schedule,
)
from .forecaster import train_and_forecast
from .waste_detector import run_waste_detection
from .weather import fetch_weather_forecast

# In-memory ring buffer of recent automated actions (exposed via GET /api/automation/log)
AUTOMATION_LOG: deque[Dict[str, Any]] = deque(maxlen=40)


def log_automation(step: str, action: str, detail: str, status: str = "completed", engine: str = "antigravity-sdk"):
    AUTOMATION_LOG.appendleft({
        "timestamp": datetime.now().isoformat(),
        "step": step,
        "action": action,
        "detail": detail,
        "status": status,
        "engine": engine,
    })


def _build_agy_agent():
    """
    Create a Google Antigravity SDK Agent configured with Ampora's live database tools
    and background triggers (periodic weather/forecast sync + upload folder watcher).
    """
    from google.antigravity import Agent, LocalAgentConfig
    from google.antigravity.triggers import TriggerContext, every, on_file_change

    def inspect_building_usage(building_slug: str = "academic-block") -> dict:
        """Query building total meter usage and estimated appliance split from SQLite."""
        db = SessionLocal()
        try:
            return tool_get_usage(db, building_slug)
        finally:
            db.close()

    def inspect_waste_alerts(building_slug: str = "") -> dict:
        """Query open rule-based waste alerts and rupees/CO2 wasted."""
        db = SessionLocal()
        try:
            return tool_get_alerts(db, building_slug or None, status="open")
        finally:
            db.close()

    def inspect_demand_forecast(building_slug: str = "academic-block") -> dict:
        """Query tomorrow's LightGBM hourly demand forecast and peak hour."""
        db = SessionLocal()
        try:
            return tool_get_forecast(db, building_slug)
        finally:
            db.close()

    def simulate_pump_window(building_slug: str = "academic-block", start_hour: int = 11) -> dict:
        """Simulate shifting the movable water pump to start_hour and compute solar & rupee savings."""
        db = SessionLocal()
        try:
            return tool_simulate_schedule(db, building_slug, start_hour=start_hour)
        finally:
            db.close()

    def check_model_accuracy() -> dict:
        """Return held-out test accuracy (MAE, On/Off F1, MAPE) for active ML models."""
        db = SessionLocal()
        try:
            return tool_get_accuracy(db)
        finally:
            db.close()

    async def periodic_weather_and_forecast_sync(ctx: TriggerContext):
        """Antigravity periodic trigger: refresh Open-Meteo weather & recompute forecasts."""
        try:
            fetch_weather_forecast(days_ahead=2, force=True)
            db = SessionLocal()
            try:
                train_and_forecast(db, force=True)
            finally:
                db.close()
            log_automation(
                step="scheduled_sync",
                action="Synced Open-Meteo Weather & Recomputed Forecast",
                detail="Background Antigravity periodic trigger refreshed weather and LightGBM predictions.",
            )
        except Exception as exc:
            log_automation("scheduled_sync", "Weather Sync Warning", str(exc), status="warning")

    async def on_upload_directory_change(ctx: TriggerContext, changes):
        """Antigravity file trigger: detect new files dropped in backend/data/uploads."""
        for ch in changes:
            log_automation(
                step="file_detected",
                action="Detected Upload File Change",
                detail=f"File event ({ch.kind}) on {ch.path}. Ready for schema check & confirmation.",
            )

    api_key = os.getenv("GEMINI_API_KEY", "") or config.GEMINI_API_KEY
    triggers = [
        every(600, periodic_weather_and_forecast_sync),
        on_file_change(str(config.UPLOAD_DIR), on_upload_directory_change),
    ]

    cfg_kwargs: Dict[str, Any] = {
        "tools": [
            inspect_building_usage,
            inspect_waste_alerts,
            inspect_demand_forecast,
            simulate_pump_window,
            check_model_accuracy,
        ],
        "triggers": triggers,
        "system_instructions": (
            "You are Ampora's autonomous campus energy agent built on the Google Antigravity SDK. "
            "Every number you report MUST come from your tools. Never invent numbers. "
            "Explain insights in 1-2 plain-language sentences for college administrators."
        ),
    }
    if api_key:
        cfg_kwargs["api_key"] = api_key

    return Agent(LocalAgentConfig(**cfg_kwargs))


async def run_step_automation(
    step: str,
    building_slug: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Execute reactive automation whenever the user performs a step in the UI:
    - building_selected: summarize open waste & best pump window for that block
    - setup_updated: re-run waste detection & forecast for new hours/solar
    - alert_feedback: log training label & recommend retrain if threshold reached
    - location_updated: log weather sync & forecast recompute
    - upload_confirmed: log imported rows & forecast refresh
    - date_changed / tab_changed: return concise contextual insight
    """
    meta = metadata or {}
    slug = building_slug if building_slug and building_slug != "all" else "academic-block"

    # Perform deterministic backend state updates for stateful user steps
    db = SessionLocal()
    try:
        if step == "setup_updated":
            alerts_n = run_waste_detection(db, force=True)
            train_and_forecast(db, force=True)
            detail = f"Re-evaluated waste rules ({alerts_n} alerts) and updated solar/demand forecast for {slug}."
            log_automation(step, "Recalculated Rules & Forecast", detail)
            return {"step": step, "insight": detail, "engine": "antigravity-sdk+rules"}

        alerts_data = tool_get_alerts(db, None if building_slug == "all" else slug, status="open")
        sched_data = tool_simulate_schedule(db, slug, start_hour=11)
        fc_data = tool_get_forecast(db, slug)
    finally:
        db.close()

    # Use Google Antigravity SDK Agent when GEMINI_API_KEY is available
    api_key = os.getenv("GEMINI_API_KEY", "") or config.GEMINI_API_KEY
    if api_key:
        try:
            agent = _build_agy_agent()
            prompt = (
                f"The user just performed step '{step}' on building '{building_slug or 'all'}' "
                f"(context: {meta}). Using your tools, give ONE concise, plain-language insight "
                f"and one recommended action based strictly on real database numbers."
            )
            async with agent:
                resp = await agent.chat(prompt)
                chunks: List[str] = []
                async for ch in resp:
                    chunks.append(str(ch))
                insight = "".join(chunks).strip()
            if insight:
                log_automation(step, f"Antigravity Agent Reacted ({step})", insight, engine="antigravity-sdk+gemini")
                return {"step": step, "insight": insight, "engine": "antigravity-sdk+gemini"}
        except Exception:
            pass

    # Deterministic Antigravity-tool-backed fallback (zero hallucinated numbers)
    if step == "building_selected":
        top = alerts_data["alerts"][0] if alerts_data["alerts"] else None
        insight = (
            f"{sched_data['building']}: {alerts_data['count']} open waste alerts (Rs {alerts_data['total_rupees_wasted']:.0f}). "
            + (f"Top issue: {top['title']}. " if top else "")
            + f"Best solar pump window: {sched_data['best_recommended_window']} (saves Rs {sched_data['best_savings_inr']}/day)."
        )
    elif step == "alert_feedback":
        insight = f"Recorded admin feedback ({meta.get('feedback', 'labelled')}). Labelled alerts feed the next model retraining cycle."
    elif step == "location_updated":
        insight = (
            f"Location updated to {meta.get('display_name', 'campus')}. "
            f"Tomorrow's expected peak for {fc_data.get('building')}: {fc_data.get('expected_peak_kw')} kW at {fc_data.get('expected_peak_hour')}."
        )
    elif step == "upload_confirmed":
        insight = f"Imported {meta.get('rows_imported', 0)} meter rows and queued updated demand forecasts."
    else:
        insight = (
            f"Campus status: {alerts_data['count']} open alerts; "
            f"recommended pump window for {sched_data['building']} is {sched_data['best_recommended_window']}."
        )

    log_automation(step, f"Automated Step ({step})", insight, engine="antigravity-sdk+local-tools")
    return {"step": step, "insight": insight, "engine": "antigravity-sdk+local-tools"}
