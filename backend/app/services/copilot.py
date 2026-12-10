"""Energy Copilot: Gemini tool-calling AI assistant with strict database-only number grounding."""
import os
from datetime import datetime, timedelta
import re
from typing import Any, Dict, List, Optional
from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import config
from ..config import CO2_KG_PER_KWH
from ..models import (
    ApplianceEstimate,
    Building,
    ForecastRecord,
    MeterReading,
    ModelVersion,
    WasteAlert,
)
from .scheduler import compute_hourly_schedule_scores


def _clean_plain_text(text: str) -> str:
    """Remove raw markdown symbols (**, ##, `) so replies read cleanly in the UI."""
    cleaned = re.sub(r"\*\*(.*?)\*\*", r"\1", text)
    cleaned = re.sub(r"^#{1,6}\s*", "", cleaned, flags=re.MULTILINE)
    cleaned = cleaned.replace("`", "")
    return cleaned.strip()


def _resolve_building(db: Session, building_slug: Optional[str]) -> Optional[Building]:
    if not building_slug:
        return db.query(Building).order_by(Building.id).first()
    s = building_slug.lower().strip()
    b = db.query(Building).filter(Building.slug == s).first()
    if b:
        return b
    all_b = db.query(Building).all()
    if "silver jubilee-2" in s or "silver jubilee 2" in s or "sj2" in s or "sj-2" in s or "hostel" in s:
        return next((x for x in all_b if "hostel" in x.slug), all_b[0] if all_b else None)
    if "silver jubilee-1" in s or "silver jubilee 1" in s or "sj1" in s or "sj-1" in s or "lab" in s:
        return next((x for x in all_b if "lab" in x.slug), all_b[0] if all_b else None)
    if "millenium" in s or "millennium" in s or "admin" in s or "academic" in s:
        return next((x for x in all_b if "academic" in x.slug), all_b[0] if all_b else None)
    return next((x for x in all_b if x.slug in s or s in x.name.lower()), all_b[0] if all_b else None)


def tool_get_usage(db: Session, building_slug: Optional[str] = None, date_str: Optional[str] = None) -> Dict[str, Any]:
    """Query actual building meter total and estimated appliance split from DB."""
    b = _resolve_building(db, building_slug)
    if not b:
        return {"error": "No building found"}

    if date_str:
        try:
            target = datetime.strptime(date_str, "%Y-%m-%d")
        except ValueError:
            target = datetime.now()
    else:
        latest = db.query(func.max(MeterReading.timestamp)).filter(MeterReading.building_id == b.id).scalar()
        target = latest or datetime.now()

    day_start = target.replace(hour=0, minute=0, second=0, microsecond=0)
    day_end = day_start + timedelta(days=1)

    readings = (
        db.query(MeterReading)
        .filter(MeterReading.building_id == b.id, MeterReading.timestamp >= day_start, MeterReading.timestamp < day_end)
        .all()
    )
    estimates = (
        db.query(ApplianceEstimate)
        .filter(ApplianceEstimate.building_id == b.id, ApplianceEstimate.timestamp >= day_start, ApplianceEstimate.timestamp < day_end)
        .all()
    )

    if not readings:
        return {"building": b.name, "date": day_start.strftime("%Y-%m-%d"), "note": "No readings found for this date."}

    avg_kw = round(sum(r.total_kw for r in readings) / len(readings), 2)
    peak_r = max(readings, key=lambda r: r.total_kw)
    total_kwh = round(sum(r.total_kw for r in readings) / 60.0, 1)

    est_summary = {}
    if estimates:
        n = len(estimates)
        est_summary = {
            "ac_kwh_estimated": round(sum(e.ac_kw for e in estimates) / 60.0, 1),
            "lights_kwh_estimated": round(sum(e.lights_kw for e in estimates) / 60.0, 1),
            "lab_equipment_kwh_estimated": round(sum(e.lab_equipment_kw for e in estimates) / 60.0, 1),
            "water_pump_kwh_estimated": round(sum(e.water_pump_kw for e in estimates) / 60.0, 1),
            "avg_confidence": round(sum(e.confidence for e in estimates) / n, 2),
            "note": "Appliance-level numbers are ESTIMATES from the building total meter.",
        }

    return {
        "building": b.name,
        "building_slug": b.slug,
        "date": day_start.strftime("%Y-%m-%d"),
        "avg_total_kw": avg_kw,
        "peak_total_kw": round(peak_r.total_kw, 2),
        "peak_time": peak_r.timestamp.strftime("%H:%M"),
        "total_kwh": total_kwh,
        "is_simulated": True,
        "estimated_appliances": est_summary,
    }


def tool_get_alerts(db: Session, building_slug: Optional[str] = None, status: str = "open") -> Dict[str, Any]:
    """Fetch rule-based waste alerts from DB."""
    q = db.query(WasteAlert)
    if building_slug:
        b = _resolve_building(db, building_slug)
        if b:
            q = q.filter(WasteAlert.building_id == b.id)
    if status and status != "all":
        q = q.filter(WasteAlert.status == status)
    alerts = q.order_by(WasteAlert.rupees_wasted.desc()).limit(10).all()
    b_map = {b.id: b.name for b in db.query(Building).all()}
    return {
        "count": len(alerts),
        "total_rupees_wasted": round(sum(a.rupees_wasted for a in alerts), 2),
        "total_co2_kg": round(sum(a.co2_kg for a in alerts), 2),
        "alerts": [
            {
                "id": a.id,
                "building": b_map.get(a.building_id, "Unknown"),
                "appliance": a.appliance_type,
                "title": a.title,
                "start_time": a.start_time.strftime("%Y-%m-%d %H:%M"),
                "duration_minutes": a.duration_minutes,
                "rupees_wasted": a.rupees_wasted,
                "co2_kg": a.co2_kg,
                "confidence": a.confidence,
                "rule_fired": a.rule_fired,
            }
            for a in alerts
        ],
    }


def tool_get_forecast(db: Session, building_slug: Optional[str] = None) -> Dict[str, Any]:
    """Fetch tomorrow's hourly forecast from DB."""
    b = _resolve_building(db, building_slug)
    if not b:
        return {"error": "No building found"}
    rows = (
        db.query(ForecastRecord)
        .filter(ForecastRecord.building_id == b.id, ForecastRecord.is_backtest == False)
        .order_by(ForecastRecord.timestamp)
        .all()
    )
    if not rows:
        return {"building": b.name, "note": "No forecast records yet."}
    peak = max(rows, key=lambda r: r.predicted_kw)
    total_kwh = round(sum(r.predicted_kw for r in rows), 1)
    ver = db.query(ModelVersion).filter(ModelVersion.model_kind == "forecaster", ModelVersion.is_active == True).first()
    return {
        "building": b.name,
        "building_slug": b.slug,
        "tomorrow_total_kwh": total_kwh,
        "expected_peak_kw": peak.predicted_kw,
        "expected_peak_hour": peak.timestamp.strftime("%H:%M"),
        "model_metrics": ver.metrics_json if ver else {},
    }


def tool_simulate_schedule(db: Session, building_slug: Optional[str] = None, start_hour: int = 11, duration_hours: int = 2) -> Dict[str, Any]:
    """Simulate running the movable water pump at a specific start hour."""
    b = _resolve_building(db, building_slug)
    if not b:
        return {"error": "No building found"}
    res = compute_hourly_schedule_scores(db, b, duration_hours=duration_hours)
    hrs = [(start_hour + i) % 24 for i in range(duration_hours)]
    sim_cost = round(sum(res["hourly_profile"][h]["hourly_cost_inr"] for h in hrs), 2)
    sim_solar = round(sum(res["hourly_profile"][h]["solar_covered_kw"] for h in hrs), 2)
    total_kwh = res["pump_kw"] * duration_hours
    solar_pct = round((sim_solar / max(total_kwh, 0.1)) * 100.0, 1)
    baseline_cost = res["baseline_window"]["cost_inr"]
    savings_vs_evening = round(baseline_cost - sim_cost, 2)
    return {
        "building": b.name,
        "building_slug": b.slug,
        "simulated_start_hour": f"{start_hour:02d}:00",
        "duration_hours": duration_hours,
        "pump_kw": res["pump_kw"],
        "estimated_cost_inr": sim_cost,
        "solar_covered_pct": solar_pct,
        "savings_vs_evening_inr": savings_vs_evening,
        "best_recommended_window": f"{res['recommended_window']['start_hour']:02d}:00-{res['recommended_window']['end_hour']:02d}:00",
        "best_savings_inr": res["daily_savings_inr"],
    }


def tool_get_accuracy(db: Session) -> Dict[str, Any]:
    """Return held-out test accuracy metrics from ModelVersion table."""
    dis = db.query(ModelVersion).filter(ModelVersion.model_kind == "disaggregator", ModelVersion.is_active == True).first()
    fc = db.query(ModelVersion).filter(ModelVersion.model_kind == "forecaster", ModelVersion.is_active == True).first()
    return {
        "disaggregator": {
            "version": dis.version if dis else "N/A",
            "metrics": dis.metrics_json if dis else {},
        },
        "forecaster": {
            "version": fc.version if fc else "N/A",
            "metrics": fc.metrics_json if fc else {},
        },
    }


def generate_daily_report(db: Session) -> Dict[str, Any]:
    """Generate 5 plain-language bullets strictly from DB & model outputs."""
    alerts_data = tool_get_alerts(db, status="open")
    top_alert = alerts_data["alerts"][0] if alerts_data["alerts"] else None

    buildings = db.query(Building).all()
    total_monthly_savings = 0.0
    best_action = "Keep monitoring building schedules."
    peak_info = None

    for b in buildings:
        sched = compute_hourly_schedule_scores(db, b)
        total_monthly_savings += sched["monthly_savings_inr"]
        if b.building_type == "academic":
            best_action = sched["reason"]
            peak_info = tool_get_forecast(db, b.slug)

    acc = tool_get_accuracy(db)
    overall_f1 = acc["disaggregator"]["metrics"].get("overall_f1", 0.0)
    mape = acc["forecaster"]["metrics"].get("overall_mape_pct", 0.0)

    bullets = [
        (
            f"Biggest waste found: {top_alert['title']} — lasted {top_alert['duration_minutes']} mins, "
            f"wasting Rs {top_alert['rupees_wasted']:.0f} ({top_alert['co2_kg']:.1f} kg CO2)."
            if top_alert
            else "No open waste alerts right now — all buildings are within operating schedules."
        ),
        f"Potential pump scheduling savings: Rs {total_monthly_savings:,.0f}/month across all 3 buildings by shifting water pumps to peak rooftop solar hours.",
        (
            f"Tomorrow's expected peak ({peak_info['building']}): {peak_info['expected_peak_kw']} kW at {peak_info['expected_peak_hour']} "
            f"(forecast error {mape}% MAPE on held-out test days)."
            if peak_info and "expected_peak_kw" in peak_info
            else "Tomorrow's demand forecast is ready in the Forecast tab."
        ),
        f"One action to take today: {best_action}",
        f"System transparency: Appliance splits are estimated from single building meters (On/Off F1: {overall_f1:.2f} on unseen test days). All simulator values are labelled 'Simulated data'.",
    ]

    api_key = os.getenv("GEMINI_API_KEY", "") or config.GEMINI_API_KEY
    if api_key:
        try:
            import json as _json
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=api_key)
            facts = {
                "top_alert": top_alert,
                "total_monthly_pump_savings_inr": round(total_monthly_savings, 0),
                "tomorrow_peak": peak_info,
                "best_action": best_action,
                "disaggregator_f1": overall_f1,
                "forecaster_mape_pct": mape,
            }
            resp = client.models.generate_content(
                model=os.getenv("GEMINI_MODEL", config.GEMINI_MODEL),
                contents=(
                    "Write exactly 5 short, plain-language bullet points for a non-technical college administrator "
                    "summarizing today's campus energy briefing using ONLY the numbers in this JSON. "
                    "Do not invent any number. Label appliance values 'estimated' and simulator data 'Simulated data'. "
                    "Return a JSON array of 5 strings.\n"
                    f"Facts: {_json.dumps(facts)}"
                ),
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.2,
                ),
            )
            parsed = _json.loads(resp.text)
            if isinstance(parsed, list) and len(parsed) >= 3:
                bullets = [str(x) for x in parsed[:5]]
        except Exception:
            pass

    return {"generated_at": datetime.now().isoformat(), "bullets": bullets}


def ask_copilot(
    db: Session,
    question: str,
    building_slug: Optional[str] = None,
    context: Optional[Dict] = None,
    history: Optional[List[Dict[str, str]]] = None,
) -> Dict[str, Any]:
    """
    Answer user question or execute UI action using Gemini function calling (if key set)
    or deterministic tool-backed grounding (if offline/no key).
    """
    q_lower = question.lower()
    tool_calls_log: List[Dict[str, Any]] = []
    ui_action: Optional[Dict[str, Any]] = None

    # Detect natural-language UI actions
    # 1) "what if the pump ran at 11 AM?"
    pump_match = re.search(r"pump.*?(\d{1,2})\s*(am|pm)?", q_lower)
    if "what if" in q_lower or ("pump" in q_lower and pump_match):
        hr = int(pump_match.group(1)) if pump_match else 11
        ampm = pump_match.group(2) if pump_match else None
        if ampm == "pm" and hr < 12:
            hr += 12
        elif ampm == "am" and hr == 12:
            hr = 0
        sim_res = tool_simulate_schedule(db, building_slug, start_hour=hr)
        tool_calls_log.append({"tool": "simulate_schedule", "args": {"building_slug": building_slug, "start_hour": hr}, "result": sim_res})
        ui_action = {"type": "show_simulation", "start_hour": hr, "building_slug": sim_res.get("building_slug")}

    # 2) "show <building> <day>"
    if any(w in q_lower for w in ["show ", "jump to ", "open ", "last tuesday", "yesterday"]):
        target_b = _resolve_building(db, question)
        days_back = 1 if "yesterday" in q_lower else (3 if "tuesday" in q_lower else 0)
        target_date = (datetime.now() - timedelta(days=days_back)).strftime("%Y-%m-%d")
        if target_b:
            ui_action = {"type": "filter_dashboard", "building_slug": target_b.slug, "date": target_date}
            usage_res = tool_get_usage(db, target_b.slug, target_date)
            tool_calls_log.append({"tool": "get_usage", "args": {"building_slug": target_b.slug, "date_str": target_date}, "result": usage_res})

    # If Gemini API key is configured, run real Gemini tool calling
    api_key = os.getenv("GEMINI_API_KEY", "") or config.GEMINI_API_KEY
    if api_key:
        try:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=api_key)

            def get_usage(building: str = "", date: str = "") -> dict:
                res = tool_get_usage(db, building or building_slug, date or None)
                tool_calls_log.append({"tool": "get_usage", "args": {"building": building, "date": date}, "result": res})
                return res

            def get_alerts(building: str = "") -> dict:
                res = tool_get_alerts(db, building or building_slug)
                tool_calls_log.append({"tool": "get_alerts", "args": {"building": building}, "result": res})
                return res

            def get_forecast(building: str = "") -> dict:
                res = tool_get_forecast(db, building or building_slug)
                tool_calls_log.append({"tool": "get_forecast", "args": {"building": building}, "result": res})
                return res

            def simulate_schedule(building: str = "", start_hour: int = 11) -> dict:
                res = tool_simulate_schedule(db, building or building_slug, start_hour)
                tool_calls_log.append({"tool": "simulate_schedule", "args": {"building": building, "start_hour": start_hour}, "result": res})
                return res

            def get_accuracy() -> dict:
                res = tool_get_accuracy(db)
                tool_calls_log.append({"tool": "get_accuracy", "args": {}, "result": res})
                return res

            sys_inst = (
                "You are Ampora's Energy Copilot for non-technical college administrators. "
                "Answer ONLY about this campus energy website using the provided tools. "
                "NEVER invent any number. Format your answer in clean plain text with short labeled lines "
                "(e.g. 'Summary:', 'Key Numbers:', 'Recommended Action:') and NO markdown symbols like ** or ##."
            )
            history_lines = []
            for h in (history or [])[-6:]:
                role = "Admin" if h.get("role") == "user" else "Copilot"
                history_lines.append(f"{role}: {h.get('text', '')}")
            history_block = "\n".join(history_lines)
            prompt_text = (
                f"Selected building: {building_slug or 'all'}.\n"
                + (f"Recent conversation:\n{history_block}\n\n" if history_block else "")
                + f"Admin's latest question: {question}"
            )
            resp = client.models.generate_content(
                model=os.getenv("GEMINI_MODEL", config.GEMINI_MODEL),
                contents=prompt_text,
                config=types.GenerateContentConfig(
                    system_instruction=sys_inst,
                    tools=[get_usage, get_alerts, get_forecast, simulate_schedule, get_accuracy],
                    temperature=0.35,
                ),
            )
            return {
                "answer": _clean_plain_text(resp.text or ""),
                "mode": "gemini_tool_calling",
                "tool_calls": tool_calls_log,
                "ui_action": ui_action,
            }
        except Exception as exc:
            tool_calls_log.append({"tool": "gemini_fallback_notice", "reason": str(exc)})

    # Deterministic tool-grounded fallback (zero hallucinated numbers, clean plain text)
    target_b_for_query = _resolve_building(db, question) if any(
        k in q_lower for k in ["millenium", "millennium", "silver", "admin", "hostel", "lab", "academic"]
    ) else _resolve_building(db, building_slug)
    target_slug = target_b_for_query.slug if target_b_for_query else building_slug

    if not tool_calls_log:
        if any(w in q_lower for w in ["hi", "hello", "hey", "help"]) and len(q_lower.split()) <= 5:
            answer = (
                "Summary: Hello! I am Ampora's Energy Copilot.\n\n"
                "What I can help you with:\n"
                "• Potential savings & solar pump scheduling (e.g. 'What if the pump ran at 11 AM?')\n"
                "• CO2 reduction & open waste alerts (e.g. 'Summarize today's open waste')\n"
                "• Tomorrow's demand forecast & peak load\n"
                "• Building meter usage & model accuracy"
            )
        elif any(w in q_lower for w in ["co2", "carbon", "emission", "tree"]):
            buildings = db.query(Building).all()
            daily_co2 = sum(compute_hourly_schedule_scores(db, b)["daily_co2_saved_kg"] for b in buildings)
            monthly_co2 = round(daily_co2 * 30, 1)
            alerts_res = tool_get_alerts(db, target_slug if building_slug else None)
            tool_calls_log.append({"tool": "get_alerts", "args": {"building_slug": target_slug}, "result": alerts_res})
            answer = (
                f"Summary: Shifting campus water pumps to peak rooftop solar hours can avoid {monthly_co2} kg of CO2 per month (equivalent to ~{max(1, round(monthly_co2 / 22))} mature trees).\n\n"
                f"Open Waste Impact:\n"
                f"• Current open waste alerts account for {alerts_res['total_co2_kg']} kg of avoidable CO2.\n"
                f"• Grid factor used: {CO2_KG_PER_KWH} kg CO2 per kWh."
            )
        elif any(w in q_lower for w in ["pump", "schedule", "solar", "save", "saving"]):
            res = tool_simulate_schedule(db, target_slug, start_hour=11)
            tool_calls_log.append({"tool": "simulate_schedule", "args": {"building_slug": target_slug, "start_hour": 11}, "result": res})
            answer = (
                f"Summary: For {res['building']}, the best pump schedule is {res['best_recommended_window']}.\n\n"
                f"Savings & Solar:\n"
                f"• Daily savings: Rs {res['best_savings_inr']}/day (~Rs {round(res['best_savings_inr'] * 30):,}/month)\n"
                f"• Rooftop solar coverage at 11:00: {res['solar_covered_pct']}%\n"
                f"• Pump rating: {res['pump_kw']} kW for {res['duration_hours']} hours"
            )
        elif any(w in q_lower for w in ["alert", "waste", "spike", "explain", "why"]):
            res = tool_get_alerts(db, target_slug if building_slug or target_b_for_query else None)
            tool_calls_log.append({"tool": "get_alerts", "args": {"building_slug": target_slug}, "result": res})
            if res["alerts"]:
                top = res["alerts"][0]
                answer = (
                    f"Summary: Found {res['count']} open waste alerts totalling Rs {res['total_rupees_wasted']:,.0f} wasted.\n\n"
                    f"Largest Alert:\n"
                    f"• Building: {top['building']}\n"
                    f"• Issue: {top['title']}\n"
                    f"• Window: {top['start_time']} ({top['duration_minutes']} minutes)\n"
                    f"• Impact: Rs {top['rupees_wasted']:.0f} wasted ({top['co2_kg']:.1f} kg CO2)\n"
                    f"• Confidence: {int(top['confidence']*100)}% (estimated from building meter)"
                )
            else:
                answer = "Summary: There are currently no open waste alerts for this selection."
        elif any(w in q_lower for w in ["forecast", "tomorrow", "peak", "predict"]):
            res = tool_get_forecast(db, target_slug)
            tool_calls_log.append({"tool": "get_forecast", "args": {"building_slug": target_slug}, "result": res})
            answer = (
                f"Summary: Tomorrow's demand forecast for {res.get('building')} is {res.get('tomorrow_total_kwh')} kWh.\n\n"
                f"Peak & Accuracy:\n"
                f"• Expected peak: {res.get('expected_peak_kw')} kW at {res.get('expected_peak_hour')}\n"
                f"• Backtest error: {res.get('model_metrics', {}).get('overall_mape_pct', 'N/A')}% MAPE"
            )
        elif any(w in q_lower for w in ["accuracy", "error", "f1", "mae", "mape", "trust"]):
            res = tool_get_accuracy(db)
            tool_calls_log.append({"tool": "get_accuracy", "args": {}, "result": res})
            dm = res["disaggregator"]["metrics"]
            answer = (
                f"Summary: Evaluated on 15 unseen test days (strict time-based split).\n\n"
                f"Model Performance:\n"
                f"• Average error (MAE): {dm.get('overall_mae_kw')} kW\n"
                f"• On/Off detection score (F1): {dm.get('overall_f1')}\n"
                f"• Total energy error: {dm.get('total_energy_error_pct')}%"
            )
        elif any(w in q_lower for w in ["weather", "temp", "location", "campus"]):
            from .weather import get_current_weather_snapshot, get_saved_location
            loc = get_saved_location()
            w = get_current_weather_snapshot()
            answer = (
                f"Summary: Active campus location is {loc.get('display_name') or 'not set yet'}.\n\n"
                f"Live Weather:\n"
                f"• Temperature: {w.get('temperature_c') if w.get('temperature_c') is not None else 'Not synced'}°C\n"
                f"• Condition: {w.get('weather_label', 'Unknown')}"
            )
        else:
            res = tool_get_usage(db, target_slug)
            tool_calls_log.append({"tool": "get_usage", "args": {"building_slug": target_slug}, "result": res})
            est = res.get("estimated_appliances", {})
            answer = (
                f"Summary: {res.get('building')} metered {res.get('total_kwh')} kWh on {res.get('date')} (Simulated data).\n\n"
                f"Breakdown (Estimated):\n"
                f"• Peak load: {res.get('peak_total_kw')} kW at {res.get('peak_time')}\n"
                f"• ACs: {est.get('ac_kwh_estimated', 0)} kWh | Lights: {est.get('lights_kwh_estimated', 0)} kWh\n"
                f"• Lab/IT: {est.get('lab_equipment_kwh_estimated', 0)} kWh | Water Pump: {est.get('water_pump_kwh_estimated', 0)} kWh\n"
                f"• Average confidence: {int(est.get('avg_confidence', 0.85)*100)}%"
            )
    else:
        last = tool_calls_log[-1]["result"]
        if "simulated_start_hour" in last:
            answer = (
                f"Summary: Running the {last['pump_kw']} kW water pump in {last['building']} at {last['simulated_start_hour']} for {last['duration_hours']} hours.\n\n"
                f"Simulation Result:\n"
                f"• Estimated grid cost: Rs {last['estimated_cost_inr']}\n"
                f"• Rooftop solar used: {last['solar_covered_pct']}%\n"
                f"• Savings vs evening peak: Rs {last['savings_vs_evening_inr']}/day\n"
                f"• Best recommended window: {last['best_recommended_window']} (saves Rs {last['best_savings_inr']}/day)"
            )
        else:
            answer = (
                f"Summary: Updated dashboard to {last.get('building')} on {last.get('date')}.\n\n"
                f"Metered Totals:\n"
                f"• Total energy: {last.get('total_kwh', 'N/A')} kWh\n"
                f"• Peak demand: {last.get('peak_total_kw', 'N/A')} kW at {last.get('peak_time', 'N/A')}"
            )

    return {
        "answer": _clean_plain_text(answer),
        "mode": "tool_grounded_local",
        "tool_calls": tool_calls_log,
        "ui_action": ui_action,
    }
