"""Permite iniciar con: python -m app"""
import os
import webbrowser
from threading import Timer

import uvicorn

if __name__ == "__main__":
    puerto = int(os.environ.get("PUERTO", "8000"))
    if os.environ.get("NO_ABRIR") != "1":
        Timer(1.5, lambda: webbrowser.open(f"http://localhost:{puerto}")).start()
    uvicorn.run("app.main:app", host="127.0.0.1", port=puerto)
