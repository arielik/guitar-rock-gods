"""Starts Guitar Rock Gods and opens it in the browser. Run it with: ./start.sh, or uv run run.py"""

import argparse
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = 8000


def say(es: str, en: str) -> None:
    print(f"\n{es}\n{en}\n", flush=True)


def answers(port: int) -> bool:
    """Whether this program is already running there."""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/status", timeout=1) as r:
            return b"guitar-rock-gods" in r.read()
    except OSError:
        return False


def taken(port: int) -> bool:
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) == 0


def show(url: str) -> None:
    # Hand tracking and sound are tested in Chrome, so prefer it on a Mac that has it.
    if sys.platform == "darwin" and Path("/Applications/Google Chrome.app").exists() and subprocess.run(["open", "-a", "Google Chrome", url], check=False).returncode == 0:
        return
    webbrowser.open(url)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    try:
        import uvicorn

        sys.path.insert(0, str(ROOT / "backend"))
        from grg.app import create_app
    except ImportError as e:
        say(f"Falta instalar ({e.name}). Corré primero: ./setup.sh", f"Not installed yet ({e.name}). First run: ./setup.sh")
        return 1

    port = args.port
    if answers(port):
        say(f"Ya está abierto en http://localhost:{port}", f"It is already open at http://localhost:{port}")
        if not args.no_browser:
            show(f"http://localhost:{port}")
        return 0
    if taken(port):
        free = next((p for p in range(port + 1, port + 20) if not taken(p)), None)
        if free is None:
            say("No hay puertos libres. Cerrá otros programas y probá de nuevo.", "No free port. Close other programs and try again.")
            return 1
        port = free

    url = f"http://localhost:{port}"
    if not (ROOT / "web/index.html").is_file():
        say("Falta la carpeta web/. Bajá el proyecto de nuevo con git pull.", "The web/ folder is missing. Get the project again with git pull.")
        return 1

    def ready() -> None:
        for _ in range(100):
            if answers(port):
                say(f"Listo: {url}   (para cerrar: Ctrl+C)", f"Ready: {url}   (to stop: Ctrl+C)")
                if not args.no_browser:
                    show(url)
                return
            time.sleep(0.1)

    threading.Thread(target=ready, daemon=True).start()
    os.chdir(ROOT)
    uvicorn.run(create_app(), host="127.0.0.1", port=port, log_level="warning", timeout_graceful_shutdown=2)
    return 0


if __name__ == "__main__":
    sys.exit(main())
