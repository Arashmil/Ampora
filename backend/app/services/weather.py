"""Automatic Campus Location Detection & Live Open-Meteo Weather Automation."""
from datetime import datetime, timedelta
import json
import math
import re
import time
from typing import Any, Dict, List, Optional
from urllib.parse import unquote, urlparse, parse_qs
import httpx

from ..config import CAMPUS_LAT, CAMPUS_LON, DATA_DIR

CACHE_PATH = DATA_DIR / "weather_cache.json"
LOCATION_PATH = DATA_DIR / "campus_location.json"

_MEM_CACHE: Dict[str, Any] = {
    "ts": 0.0,
    "lat": None,
    "lon": None,
    "rows": [],
    "current": None,
}

WMO_LABELS = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Foggy",
    48: "Foggy",
    51: "Light drizzle",
    61: "Light rain",
    63: "Moderate rain",
    65: "Heavy rain",
    80: "Rain showers",
    95: "Thunderstorm",
}


def get_saved_location() -> Dict[str, Any]:
    """Return persisted campus location or indicate that location is not set yet."""
    if LOCATION_PATH.exists():
        try:
            data = json.loads(LOCATION_PATH.read_text(encoding="utf-8"))
            if data.get("lat") is not None and data.get("lon") is not None:
                return {**data, "needs_location": False}
        except Exception:
            pass
    return {
        "lat": None,
        "lon": None,
        "city": None,
        "region": None,
        "country": None,
        "display_name": None,
        "source": "unset",
        "needs_location": True,
    }


def save_location(loc: Dict[str, Any]) -> Dict[str, Any]:
    LOCATION_PATH.write_text(json.dumps(loc, indent=2), encoding="utf-8")
    # Invalidate weather cache so next fetch uses the new coordinates immediately
    _MEM_CACHE["ts"] = 0.0
    _MEM_CACHE["current"] = None
    return loc


def _extract_coords_from_text_or_url(query: str) -> tuple[Optional[tuple[float, float]], str]:
    """
    Extract (lat, lon) or fallback place name from Google Maps/OSM links (including shortlinks)
    or plain 'lat, lon' strings. Returns ((lat, lon) | None, extracted_place_query).
    """
    q = query.strip()
    extracted_place = q
    if q.startswith("http://") or q.startswith("https://"):
        try:
            with httpx.Client(timeout=5.0, follow_redirects=True) as client:
                resp = client.get(q, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
                q = str(resp.url)
                # Also inspect meta/og:url or embedded @lat,lon in HTML if shortlink didn't expand in URL
                if "@" not in q and "!3d" not in q and resp.text:
                    m_html = re.search(r"@(-?\d+\.\d+),(-?\d+\.\d+)", resp.text) or re.search(r"!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)", resp.text)
                    if m_html:
                        lat, lon = float(m_html.group(1)), float(m_html.group(2))
                        if -90 <= lat <= 90 and -180 <= lon <= 180:
                            return (lat, lon), q
        except Exception:
            pass

        # Extract place name from /maps/place/Name+Here/ or ?q=Name+Here
        m_place = re.search(r"/maps/place/([^/@]+)", q)
        if m_place:
            extracted_place = unquote(m_place.group(1).replace("+", " "))
        else:
            qs = parse_qs(urlparse(q).query)
            for key in ("q", "query", "destination"):
                if key in qs and qs[key]:
                    extracted_place = qs[key][0]
                    break

    # Match @lat,lon, !3dlat!4dlon, ?q=lat,lon, or plain "lat, lon"
    for pat in [
        r"@(-?\d+\.\d+),(-?\d+\.\d+)",
        r"!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)",
        r"[?&](?:q|ll|query|center)=(-?\d+\.\d+),(-?\d+\.\d+)",
        r"^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$",
    ]:
        m = re.search(pat, q)
        if m:
            lat, lon = float(m.group(1)), float(m.group(2))
            if -90 <= lat <= 90 and -180 <= lon <= 180:
                return (lat, lon), extracted_place
    return None, extracted_place


def resolve_manual_location(query: str) -> Dict[str, Any]:
    """
    Resolve a manually entered address, city name, coordinates, or Google Maps/OSM link
    into exact coordinates + readable display name.
    """
    q = query.strip()
    if not q:
        raise ValueError("Please enter an address, city, coordinates, or map link.")

    coords, search_query = _extract_coords_from_text_or_url(q)
    if coords:
        lat, lon = coords
        city = f"{lat:.4f}, {lon:.4f}"
        region = ""
        country = ""
        display_name = city
        try:
            with httpx.Client(timeout=4.0) as client:
                r = client.get(
                    f"https://nominatim.openstreetmap.org/reverse?format=json&lat={lat}&lon={lon}",
                    headers={"User-Agent": "AmporaEnergy/1.0"},
                )
                if r.status_code == 200:
                    data = r.json()
                    addr = data.get("address", {})
                    city = addr.get("city") or addr.get("town") or addr.get("village") or addr.get("suburb") or addr.get("state_district") or city
                    region = addr.get("state", "")
                    country = addr.get("country", "")
                    display_name = ", ".join([p for p in [city, region, country] if p]) or data.get("display_name", city)
        except Exception:
            pass
        return save_location({
            "lat": round(lat, 4),
            "lon": round(lon, 4),
            "city": city,
            "region": region,
            "country": country,
            "display_name": display_name,
            "entered_query": q,
            "source": "manual_link_or_coords",
            "detected_at": datetime.now().isoformat(),
        })

    # Geocode plain-text address (or place extracted from Google Maps URL) via Nominatim, then Open-Meteo
    try:
        with httpx.Client(timeout=4.0) as client:
            r = client.get(
                "https://nominatim.openstreetmap.org/search",
                params={"q": search_query, "format": "json", "limit": 1, "addressdetails": 1},
                headers={"User-Agent": "AmporaEnergy/1.0"},
            )
            if r.status_code == 200 and r.json():
                hit = r.json()[0]
                addr = hit.get("address", {})
                city = addr.get("city") or addr.get("town") or addr.get("village") or addr.get("state_district") or search_query
                region = addr.get("state", "")
                country = addr.get("country", "")
                display_name = ", ".join([p for p in [city, region, country] if p]) or hit.get("display_name", search_query)
                return save_location({
                    "lat": round(float(hit["lat"]), 4),
                    "lon": round(float(hit["lon"]), 4),
                    "city": city,
                    "region": region,
                    "country": country,
                    "display_name": display_name,
                    "entered_query": q,
                    "source": "manual_address",
                    "detected_at": datetime.now().isoformat(),
                })
    except Exception:
        pass

    try:
        with httpx.Client(timeout=4.0) as client:
            r = client.get(
                "https://geocoding-api.open-meteo.com/v1/search",
                params={"name": search_query, "count": 1, "language": "en", "format": "json"},
            )
            if r.status_code == 200 and r.json().get("results"):
                hit = r.json()["results"][0]
                city = hit.get("name", search_query)
                region = hit.get("admin1", "")
                country = hit.get("country", "")
                display_name = ", ".join([p for p in [city, region, country] if p])
                return save_location({
                    "lat": round(float(hit["latitude"]), 4),
                    "lon": round(float(hit["longitude"]), 4),
                    "city": city,
                    "region": region,
                    "country": country,
                    "display_name": display_name,
                    "entered_query": q,
                    "source": "manual_geocoding",
                    "detected_at": datetime.now().isoformat(),
                })
    except Exception:
        pass

    raise ValueError(f"Could not resolve location '{q}'. Try a city name, full address, or Google Maps link.")


def _synthetic_hourly_weather(start_dt: datetime, hours: int) -> List[Dict[str, Any]]:
    """Deterministic diurnal temperature & solar radiation curve for offline mode."""
    rows = []
    for i in range(hours):
        ts = start_dt + timedelta(hours=i)
        h = ts.hour + ts.minute / 60.0
        seasonal = 1.5 * math.sin(2 * math.pi * ts.timetuple().tm_yday / 365.0)
        temp = 26.5 + seasonal + 5.5 * math.sin(2 * math.pi * (h - 9.0) / 24.0)
        solar_factor = math.sin(math.pi * (h - 6.0) / 12.0) ** 1.3 if 6 <= h <= 18 else 0.0
        rows.append({
            "timestamp": ts.strftime("%Y-%m-%dT%H:00"),
            "temperature_c": round(temp, 2),
            "solar_factor": round(solar_factor, 3),
            "source": "cached_offline",
        })
    return rows


def fetch_weather_forecast(days_ahead: int = 2, force: bool = False) -> List[Dict[str, Any]]:
    """Fetch live current weather + hourly forecast from Open-Meteo for the detected campus location."""
    loc = get_saved_location()
    if loc.get("needs_location") or loc.get("lat") is None or loc.get("lon") is None:
        _MEM_CACHE["current"] = {
            "temperature_c": None,
            "weather_label": "Set campus location",
            "solar_cloud_multiplier": 0.9,
            "source": "awaiting_location",
            "synced_at": datetime.now().isoformat(),
        }
        return _synthetic_hourly_weather(datetime.now().replace(minute=0, second=0, microsecond=0), days_ahead * 24)

    lat, lon = loc["lat"], loc["lon"]
    now_epoch = time.time()
    same_coords = (_MEM_CACHE.get("lat") == lat and _MEM_CACHE.get("lon") == lon)
    if not force and same_coords and _MEM_CACHE["rows"] and (now_epoch - float(_MEM_CACHE["ts"])) < 600:
        return list(_MEM_CACHE["rows"])
    url = (
        f"https://api.open-meteo.com/v1/forecast"
        f"?latitude={lat}&longitude={lon}"
        f"&current=temperature_2m,relative_humidity_2m,apparent_temperature,cloud_cover,wind_speed_10m,weather_code"
        f"&hourly=temperature_2m,shortwave_radiation"
        f"&forecast_days={days_ahead}&timezone=auto"
    )
    try:
        with httpx.Client(timeout=3.5) as client:
            resp = client.get(url)
            resp.raise_for_status()
            data = resp.json()

        cur = data.get("current", {})
        if cur:
            code = int(cur.get("weather_code", 0))
            cloud = float(cur.get("cloud_cover", 0))
            _MEM_CACHE["current"] = {
                "temperature_c": round(float(cur.get("temperature_2m", 26.0)), 1),
                "apparent_temperature_c": round(float(cur.get("apparent_temperature", 26.0)), 1),
                "humidity_pct": int(cur.get("relative_humidity_2m", 55)),
                "cloud_cover_pct": int(cloud),
                "wind_kmh": round(float(cur.get("wind_speed_10m", 8.0)), 1),
                "weather_label": WMO_LABELS.get(code, "Clear"),
                "solar_cloud_multiplier": round(max(0.25, 1.0 - 0.65 * (cloud / 100.0)), 2),
                "synced_at": datetime.now().isoformat(),
                "source": "open-meteo",
            }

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
            CACHE_PATH.write_text(json.dumps({"rows": rows, "current": _MEM_CACHE["current"]}, indent=2), encoding="utf-8")
            _MEM_CACHE["ts"] = now_epoch
            _MEM_CACHE["lat"] = lat
            _MEM_CACHE["lon"] = lon
            _MEM_CACHE["rows"] = rows
            return rows
    except Exception:
        pass

    if CACHE_PATH.exists():
        try:
            cached = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
            if isinstance(cached, dict) and cached.get("rows"):
                _MEM_CACHE["ts"] = now_epoch
                _MEM_CACHE["rows"] = cached["rows"]
                _MEM_CACHE["current"] = cached.get("current")
                return cached["rows"]
            if isinstance(cached, list) and cached:
                _MEM_CACHE["ts"] = now_epoch
                _MEM_CACHE["rows"] = cached
                return cached
        except Exception:
            pass

    now = datetime.now().replace(minute=0, second=0, microsecond=0)
    rows = _synthetic_hourly_weather(now, days_ahead * 24)
    _MEM_CACHE["current"] = {
        "temperature_c": rows[0]["temperature_c"],
        "apparent_temperature_c": rows[0]["temperature_c"],
        "humidity_pct": 55,
        "cloud_cover_pct": 15,
        "wind_kmh": 7.5,
        "weather_label": "Offline Estimate",
        "solar_cloud_multiplier": 0.9,
        "synced_at": datetime.now().isoformat(),
        "source": "cached_offline",
    }
    CACHE_PATH.write_text(json.dumps({"rows": rows, "current": _MEM_CACHE["current"]}, indent=2), encoding="utf-8")
    _MEM_CACHE["ts"] = now_epoch
    _MEM_CACHE["rows"] = rows
    return rows


def get_current_weather_snapshot() -> Dict[str, Any]:
    """Return current weather snapshot (fetching if cache is empty/stale or location changed)."""
    loc = get_saved_location()
    if loc.get("needs_location") or loc.get("lat") is None or loc.get("lon") is None:
        return {
            "temperature_c": None,
            "weather_label": "Set campus location",
            "solar_cloud_multiplier": 0.9,
            "source": "awaiting_location",
            "synced_at": datetime.now().isoformat(),
        }
    if (
        not _MEM_CACHE["current"]
        or _MEM_CACHE.get("lat") != loc["lat"]
        or _MEM_CACHE.get("lon") != loc["lon"]
    ):
        fetch_weather_forecast(days_ahead=2, force=True)
    return _MEM_CACHE["current"] or {
        "temperature_c": 26.5,
        "weather_label": "Syncing...",
        "solar_cloud_multiplier": 0.9,
        "source": "cached_offline",
        "synced_at": datetime.now().isoformat(),
    }
