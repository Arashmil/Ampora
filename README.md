# Ampora — Campus Energy Intelligence

Single-meter appliance estimation, explainable waste detection, LightGBM demand forecasting, smart solar pump scheduling, and a database-grounded AI Energy Copilot.

## One-Command Start

From `d:\Ampora` in Command Prompt or PowerShell:

```bat
start.bat
```

Or directly with the project's virtual environment Python:

```bat
backend\.venv\Scripts\python.exe run.py
```

- **Dashboard**: http://localhost:3000
- **Backend API & Docs**: http://localhost:8000/docs

### Optional: Enable Gemini API Tool Calling
Set `GEMINI_API_KEY` before running `start.bat` to use live Gemini function calling. Without an API key, the Energy Copilot runs in local tool-grounded mode using the exact same database/model queries (never inventing numbers).
