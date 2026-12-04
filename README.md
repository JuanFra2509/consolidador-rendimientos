# Consolidador Financiero

Herramienta de finanzas personales que corre en tu computadora. Tiene tres secciones:

- **Inversiones:** registra el saldo que ves en Mercado Pago, Banco Azteca, Nu, etc. y calcula
  la ganancia por periodo, por día, el acumulado, la tasa anual real y proyecciones a metas.
- **Deudas:** tarjetas de crédito y préstamos personales. Registra pagos, compras y saldos del
  estado de cuenta, y genera un plan de pagos comparando *avalancha*, *bola de nieve* y *solo mínimos*.
- **Ingresos y egresos:** cuenta T mensual con categorías, tasa de ahorro e historial. Lo que te
  sobra en promedio se sugiere como presupuesto para el plan de deudas.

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
| Interés de deuda | saldo × tasa anual ÷ 12 × 1.16 (IVA, si aplica), cada mes |
| Tarjeta: orden | el saldo del estado de cuenta ya incluye los intereses del mes: primero se paga y el interés se cobra sobre lo que queda |
| Tarjeta: pago mínimo | primer mes, el del estado de cuenta; después intereses + IVA + 1.5% del capital, sin bajar del 1.25% del límite (validado contra la tabla “Cuánto pagarías” de un estado de cuenta) |
| Avalancha | paga mínimos de todo y el sobrante va a la deuda con **tasa más alta** |
| Bola de nieve | paga mínimos de todo y el sobrante va a la deuda con **saldo más pequeño** |
| Intereses registrados | diferencia entre el saldo del estado de cuenta y el saldo esperado (inicial + cargos − pagos) |
| Mensualidad de préstamo | primero cubre el interés del mes (saldo × tasa mensual) y el resto baja el capital |
| Plazo del préstamo | pagos restantes = total − pagos hechos − mensualidades registradas; el plan termina en la última |
| Calcular tasa (préstamo) | tasa mensual que hace que las cuotas igualen lo prestado; ya incluye IVA |
| Grupo por institución | varias deudas de la misma institución (p. ej. préstamos de Mercado Pago) se muestran con saldo total, pago mensual combinado y lo que falta pagar; el pago del mes se registra en todas a la vez |
| Calcular tasa (tarjeta) | intereses + IVA del mes ÷ saldo del corte anterior × 12 |

## Estructura

```
app/                 Servidor (FastAPI + SQLite)
  main.py            Inversiones, respaldo y archivos estáticos
  rutas_deudas.py    Deudas, pagos y plan de pagos
  rutas_flujo.py     Ingresos y egresos
  planificador.py    Simulación de avalancha / bola de nieve / mínimos
  calculos.py        Calculadora de tasa real (préstamos y tarjetas)
  db.py              Esquema y conexión a la base de datos
  models.py          Validación de datos
static/              Interfaz (HTML, CSS, JS sin dependencias)
  js/comun.js        API, formatos, pestañas, respaldo
  js/graficas.js     Gráfica de líneas reutilizable
  js/inversiones.js  Pestaña de inversiones
  js/deudas.js       Pestaña de deudas y plan de pagos
  js/flujo.js        Pestaña de ingresos y egresos
tests/               Pruebas de la API, el planificador y la calculadora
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

- [x] Deudas (tarjetas y préstamos) con plan de pagos avalancha / bola de nieve.
- [x] Ingresos y egresos con cuenta T.
- [ ] Simulador de consolidación de deudas (¿conviene un préstamo para juntarlas?).
- [ ] Patrimonio neto: inversiones − deudas, con su evolución.
- [ ] Compras a meses sin intereses.
- [ ] Movimientos recurrentes (copiar gastos fijos del mes anterior).
