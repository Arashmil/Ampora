"""One-command launcher for Ampora (FastAPI backend + Next.js frontend)."""
import os
import shutil
import signal
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND_DIR = ROOT / "backend"
FRONTEND_DIR = ROOT / "frontend"


def _free_port_windows(port: int):
    """Terminate any stale process listening on the given port on Windows."""
    if os.name != "nt":
        return
    try:
        out = subprocess.check_output(
            ["powershell", "-NoProfile", "-Command", f"(Get-NetTCPConnection -LocalPort {port} -State Listen -ErrorAction SilentlyContinue).OwningProcess"],
            text=True,
        ).strip()
        for line in out.splitlines():
            pid = line.strip()
            if pid.isdigit() and int(pid) != os.getpid():
                subprocess.run(["taskkill", "/F", "/T", "/PID", pid], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except Exception:
        pass


def main():
    env = os.environ.copy()
    extra_paths = [
        str(Path.home() / ".local" / "bin"),
        r"C:\Program Files\nodejs",
    ]
    env["PATH"] = os.pathsep.join(extra_paths + [env.get("PATH", "")])

    _free_port_windows(8000)
    _free_port_windows(3000)

    backend_py = BACKEND_DIR / ".venv" / ("Scripts" if os.name == "nt" else "bin") / "python.exe"
    if not backend_py.exists():
        backend_py = BACKEND_DIR / ".venv" / "bin" / "python"
    if not backend_py.exists():
        backend_py = Path(sys.executable)

    npm_bin = shutil.which("npm.cmd" if os.name == "nt" else "npm", path=env["PATH"])
    if not npm_bin and os.name == "nt":
        candidate = Path(r"C:\Program Files\nodejs\npm.cmd")
        if candidate.exists():
            npm_bin = str(candidate)
    if not npm_bin:
        print("Error: Node.js / npm not found. Please ensure C:\\Program Files\\nodejs is installed.")
        sys.exit(1)

    print("Starting Ampora Backend (FastAPI on http://127.0.0.1:8000)...")
    backend_proc = subprocess.Popen(
        [str(backend_py), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000"],
        cwd=str(BACKEND_DIR),
        env=env,
    )

    # Wait for backend health before starting Next.js so browser never hits ECONNREFUSED
    for _ in range(40):
        try:
            with urllib.request.urlopen("http://127.0.0.1:8000/api/health", timeout=1) as resp:
                if resp.status == 200:
                    break
        except Exception:
            if backend_proc.poll() is not None:
                break
            time.sleep(0.5)

    print("Starting Ampora Frontend (Next.js on http://127.0.0.1:3000)...")
    frontend_proc = subprocess.Popen(
        [npm_bin, "run", "dev"],
        cwd=str(FRONTEND_DIR),
        env=env,
    )

    print("\nAmpora is running!")
    print("  Dashboard: http://localhost:3000")
    print("  API Docs:  http://localhost:8000/docs")
    print("Press Ctrl+C to stop both services.\n")

    def shutdown(sig=None, frame=None):
        print("\nShutting down Ampora...")
        for p in (frontend_proc, backend_proc):
            try:
                p.terminate()
            except Exception:
                pass
        sys.exit(0)

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)

    while True:
        if backend_proc.poll() is not None or frontend_proc.poll() is not None:
            shutdown()
        time.sleep(1)


if __name__ == "__main__":
    main()
