@echo off
cd /d "%~dp0"
if not exist .venv (
    echo Preparando el entorno por primera vez...
    python -m venv .venv || (echo No se encontro Python. Instalalo desde https://www.python.org/downloads/ & pause & exit /b 1)
    .venv\Scripts\python -m pip install -q -r requirements.txt
)
echo Consolidador corriendo en http://localhost:8000  (cierra esta ventana para detenerlo)
.venv\Scripts\python -m app
pause
