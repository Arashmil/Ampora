"""Ampora backend configuration."""
import os
import tempfile
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BASE_DIR.parent
load_dotenv(ROOT_DIR / ".env")
load_dotenv(BASE_DIR / ".env")

IS_VERCEL = bool(os.getenv("VERCEL") or os.getenv("VERCEL_ENV"))

# Vercel serverless filesystem is read-only outside /tmp
DATA_DIR = (Path(tempfile.gettempdir()) / "ampora-data") if IS_VERCEL else (BASE_DIR / "data")
DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR = DATA_DIR / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MODEL_DIR = DATA_DIR / "models"
MODEL_DIR.mkdir(parents=True, exist_ok=True)

# Postgres-ready via SQLAlchemy: set DATABASE_URL env var to switch to Postgres
_raw_db_url = os.getenv(
    "DATABASE_URL",
    f"sqlite:///{(DATA_DIR / 'campuswatt.db').as_posix()}",
)
if _raw_db_url.startswith("postgres://"):
    _raw_db_url = _raw_db_url.replace("postgres://", "postgresql://", 1)
DATABASE_URL = _raw_db_url

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")

# Default campus location (Bengaluru, India) for Open-Meteo weather
CAMPUS_LAT = float(os.getenv("CAMPUS_LAT", "12.9716"))
CAMPUS_LON = float(os.getenv("CAMPUS_LON", "77.5946"))

# Grid emission factor (kg CO2 per kWh)
CO2_KG_PER_KWH = 0.82

# Default Time-of-Day electricity tariffs (INR per kWh)
DEFAULT_TARIFFS = [
    {"start_hour": 0, "end_hour": 6, "rate_inr": 5.5, "label": "Off-Peak Night"},
    {"start_hour": 6, "end_hour": 9, "rate_inr": 7.0, "label": "Morning Standard"},
    {"start_hour": 9, "end_hour": 17, "rate_inr": 8.5, "label": "Daytime Standard"},
    {"start_hour": 17, "end_hour": 22, "rate_inr": 11.0, "label": "Evening Peak"},
    {"start_hour": 22, "end_hour": 24, "rate_inr": 6.5, "label": "Late Night"},
]
