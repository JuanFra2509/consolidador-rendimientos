#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if [ ! -d .venv ]; then
  echo "Preparando el entorno por primera vez..."
  python3 -m venv .venv
  .venv/bin/python -m pip install -q -r requirements.txt
fi
echo "Consolidador corriendo en http://localhost:8000  (Ctrl+C para detenerlo)"
exec .venv/bin/python -m app
