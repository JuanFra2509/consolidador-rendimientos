# Consolidador de Rendimientos

App web local para dar seguimiento a cuánto rinde tu dinero en distintas instituciones
(Mercado Pago, Banco Azteca, Nu, etc.): capturas el saldo que ves cada cierto tiempo y te
calcula la ganancia por periodo, por día, el acumulado, la tasa anual real y proyecciones a metas.

Todo corre en tu computadora. Los datos se guardan en `data/rendimientos.db` (SQLite),
nunca se suben a internet ni a Git.

## Requisitos

- [Python 3.10 o superior](https://www.python.org/downloads/)
  (en Windows marca **"Add python.exe to PATH"** durante la instalación).

## Cómo iniciarla

- **Windows:** doble clic en `iniciar.bat`.
- **macOS / Linux:** ejecuta `./iniciar.sh`.

La primera vez prepara el entorno (tarda un minuto). Después se abre el navegador en
<http://localhost:8000>. Para detenerla, cierra la ventana de la terminal.

### Traer tus datos de la versión anterior (la que guardaba en el navegador)

1. Abre el `index.html` anterior y pulsa **Exportar respaldo**.
2. Inicia esta versión y pulsa **Importar respaldo** con ese archivo.

## Respaldos

- Botón **Exportar respaldo** → descarga un `.json` con todo.
- O simplemente copia el archivo `data/rendimientos.db`.

## Cómo funcionan los cálculos

| Concepto | Cálculo |
|---|---|
| Ganancia del periodo | saldo capturado − saldo anterior − depósitos + retiros del periodo |
| Acumulado | saldo actual − capital neto invertido |
| Tasa anual estimada | ganancia ÷ (capital × días invertido) × 365 — pondera depósitos hechos a medio camino |
| Proyección | interés compuesto diario a tasa fija, con aportación opcional cada 30 días |

## Estructura

```
app/            Servidor (FastAPI + SQLite)
  main.py       Rutas de la API y archivos estáticos
  db.py         Esquema y conexión a la base de datos
  models.py     Validación de datos
static/         Interfaz (HTML, CSS, JS sin dependencias)
tests/          Pruebas de la API
data/           Tu base de datos (ignorada por Git)
```

## Desarrollo

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
pytest
python -m app                      # o: uvicorn app.main:app --reload
```

Variables opcionales: `PUERTO` (por defecto 8000), `CONSOLIDADOR_DB` (ruta de la base de datos),
`NO_ABRIR=1` (no abrir el navegador al iniciar).

La documentación interactiva de la API está en <http://localhost:8000/docs>.

## Siguientes etapas

- [ ] Planes de pago para saldar deudas (bola de nieve / avalancha).
