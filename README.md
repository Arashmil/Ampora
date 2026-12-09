# Ampora — Campus Energy Intelligence

Single-meter appliance estimation, explainable waste detection, LightGBM demand forecasting, smart solar pump scheduling, and a database-grounded AI Energy Copilot.

## Project Structure

```text
Ampora/
├── vercel.json          # Vercel Services config (routes /api/* -> backend, /* -> frontend)
├── frontend/            # Next.js 15 dashboard (App Router, Tailwind CSS, Recharts)
├── backend/             # FastAPI + SQLAlchemy + LightGBM/scikit-learn API
│   ├── main.py          # Vercel & Uvicorn entrypoint (exports app)
│   ├── pyproject.toml   # Python dependencies
│   └── app/             # API routes, models, and ML/copilot services
├── run.py               # Local one-command launcher (FastAPI + Next.js)
├── start.bat            # Windows launcher wrapper
└── .env.example         # Environment variable template
```

## Deploy to Vercel

Ampora is configured as a multi-service project using **Vercel Services** (Beta) in `vercel.json`:
- `frontend` (`frontend/`) serves the Next.js UI on `/*`.
- `backend` (`backend/`, entrypoint `main:app`) serves all `/api/*` endpoints.

1. Import the `Arashmil/Ampora` repository in Vercel (leave the Root Directory as `.` so `vercel.json` is detected).
2. Add optional environment variables in Vercel Project Settings:
   - `GEMINI_API_KEY` — enables live Gemini function calling in the Energy Copilot (without it, the Copilot runs in local tool-grounded mode).
   - `DATABASE_URL` — Postgres connection string (e.g., Neon or Supabase). If omitted, the backend uses an ephemeral SQLite database in `/tmp/ampora-data` on Vercel.
   - `CAMPUS_LAT` / `CAMPUS_LON` — campus coordinates for Open-Meteo weather (defaults to `12.9716`, `77.5946`).
3. Deploy.

## Local Development

From `d:\Ampora` in Command Prompt or PowerShell:

```bat
start.bat
```

Or directly with the project's virtual environment Python:

```bat
backend\.venv\Scripts\python.exe run.py
```

Or using Vercel CLI locally:

```bash
vercel dev
```

- **Dashboard**: http://localhost:3000
- **Backend API & Docs**: http://localhost:8000/docs
