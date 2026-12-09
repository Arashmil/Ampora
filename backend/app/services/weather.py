"""Open-Meteo weather client with offline cache fallback."""
import json
import math
import time
from datetime import datetime, timedelta
from typing import Dict, List
import httpx
from ..config import CAMPUS_LAT, CAMPUS_LON, DATA_DIR

CACHE_PATH = DATA_DIR / "weather_cache.json"
_MEM_CACHE: Dict[str, object] = {"ts": 0.0, "rows": []}


def _synthetic_hourly_weather(start_dt: datetime, hours: int) -> List[Dict]:
    """Deterministic diurnal temperature & solar radiation curve for offline mode."""
    rows = []
    for i in range(hours):
        ts = start_dt + timedelta(hours=i)
        h = ts.hour + ts.minute / 60.0
        # Peak temp around 14:30 (29-34 C), trough around 05:00 (21-23 C)
        seasonal = 1.5 * math.sin(2 * math.pi * ts.timetuple().tm_yday / 365.0)
        temp = 26.5 + seasonal + 5.5 * math.sin(2 * math.pi * (h - 9.0) / 24.0)
        # Solar irradiance bell curve 6 AM to 6 PM
        if 6 <= h <= 18:
            solar_factor = math.sin(math.pi * (h - 6.0) / 12.0) ** 1.3
        else:
            solar_factor = 0.0
        rows.append({
            "timestamp": ts.strftime("%Y-%m-%dT%H:00"),
            "temperature_c": round(temp, 2),
            "solar_factor": round(solar_factor, 3),
            "source": "cached_offline",
        })
    return rows


def fetch_weather_forecast(days_ahead: int = 2) -> List[Dict]:
    """Fetch hourly forecast from Open-Meteo; fall back to local cache or synthetic curve."""
    now_epoch = time.time()
    if _MEM_CACHE["rows"] and (now_epoch - float(_MEM_CACHE["ts"])) < 900:
        return list(_MEM_CACHE["rows"])  # type: ignore

    url = (
        f"https://api.open-meteo.com/v1/forecast"
        f"?latitude={CAMPUS_LAT}&longitude={CAMPUS_LON}"
        f"&hourly=temperature_2m,shortwave_radiation"
        f"&forecast_days={days_ahead}&timezone=auto"
    )
    try:
        with httpx.Client(timeout=2.0) as client:
            resp = client.get(url)
            resp.raise_for_status()
            data = resp.json()
        hourly = data.get("hourly", {})
        times = hourly.get("time", [])
        temps = hourly.get("temperature_2m", [])
        rads = hourly.get("shortwave_radiation", [])
        rows = []
        for t, temp, rad in zip(times, temps, rads):
            solar_factor = min(1.0, max(0.0, (rad or 0.0) / 850.0))
            rows.append({
                "timestamp": t,
                "temperature_c": round(float(temp), 2),
                "solar_factor": round(solar_factor, 3),
                "source": "open-meteo",
            })
        if rows:
            CACHE_PATH.write_text(json.dumps(rows, indent=2), encoding="utf-8")
            _MEM_CACHE["ts"] = now_epoch
            _MEM_CACHE["rows"] = rows
            return rows
    except Exception:
        pass

    if CACHE_PATH.exists():
        try:
            cached = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
            if cached:
                _MEM_CACHE["ts"] = now_epoch
                _MEM_CACHE["rows"] = cached
                return cached
        except Exception:
            pass

    now = datetime.now().replace(minute=0, second=0, microsecond=0)
    rows = _synthetic_hourly_weather(now, days_ahead * 24)
    CACHE_PATH.write_text(json.dumps(rows, indent=2), encoding="utf-8")
    _MEM_CACHE["ts"] = now_epoch
    _MEM_CACHE["rows"] = rows
    return rows
