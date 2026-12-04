"""Servidor local del Consolidador financiero."""
import os
import time
import uuid
from datetime import date
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import rutas_deudas, rutas_flujo
from .db import Database
from .models import Datos, Inversion, InversionIn, Movimiento, MovimientoIn

RAIZ = Path(__file__).resolve().parent.parent
DB_POR_DEFECTO = RAIZ / "data" / "rendimientos.db"


def _inversion(row) -> dict:
    return {k: row[k] for k in ("id", "nombre", "institucion", "monto", "fecha", "tasa")}


def _movimiento(row) -> dict:
    return {"id": row["id"], "invId": row["inv_id"], "tipo": row["tipo"],
            "fecha": row["fecha"], "monto": row["monto"], "creado": row["creado"]}


def create_app(ruta_db: Path | str | None = None) -> FastAPI:
    db = Database(ruta_db or os.environ.get("CONSOLIDADOR_DB", DB_POR_DEFECTO))
    app = FastAPI(title="Consolidador financiero")

    def fecha_inversion(con, inv_id: str) -> str:
        row = con.execute("SELECT fecha FROM inversiones WHERE id = ?", (inv_id,)).fetchone()
        if not row:
            raise HTTPException(404, "La inversión no existe")
        return row["fecha"]

    def leer_todo() -> dict:
        with db.conexion() as con:
            inv = con.execute("SELECT * FROM inversiones ORDER BY rowid").fetchall()
            mov = con.execute("SELECT * FROM movimientos ORDER BY fecha, creado").fetchall()
            deu = con.execute("SELECT * FROM deudas ORDER BY rowid").fetchall()
            mdeu = con.execute("SELECT * FROM movimientos_deuda ORDER BY fecha, creado").fetchall()
            tra = con.execute("SELECT * FROM transacciones ORDER BY fecha, creado").fetchall()
        return {"inversiones": [_inversion(r) for r in inv],
                "movimientos": [_movimiento(r) for r in mov],
                "deudas": [rutas_deudas.deuda_dict(r) for r in deu],
                "movimientosDeuda": [rutas_deudas.mov_deuda_dict(r) for r in mdeu],
                "transacciones": [rutas_flujo.transaccion_dict(r) for r in tra]}

    @app.get("/api/datos", response_model=Datos)
    def datos():
        return leer_todo()

    @app.post("/api/inversiones", response_model=Inversion, status_code=201)
    def crear_inversion(data: InversionIn):
        inv = {"id": uuid.uuid4().hex, **data.model_dump(), "fecha": data.fecha.isoformat()}
        with db.conexion() as con:
            con.execute("INSERT INTO inversiones VALUES (:id, :nombre, :institucion, :monto, :fecha, :tasa)", inv)
        return inv

    @app.put("/api/inversiones/{inv_id}", response_model=Inversion)
    def editar_inversion(inv_id: str, data: InversionIn):
        inv = {"id": inv_id, **data.model_dump(), "fecha": data.fecha.isoformat()}
        with db.conexion() as con:
            fecha_inversion(con, inv_id)
            primero = con.execute("SELECT MIN(fecha) f FROM movimientos WHERE inv_id = ?", (inv_id,)).fetchone()["f"]
            if primero and primero < inv["fecha"]:
                raise HTTPException(400, f"Hay registros desde {primero}; la fecha de depósito no puede ser posterior")
            con.execute("UPDATE inversiones SET nombre=:nombre, institucion=:institucion, monto=:monto, "
                        "fecha=:fecha, tasa=:tasa WHERE id=:id", inv)
        return inv

    @app.delete("/api/inversiones/{inv_id}", status_code=204)
    def borrar_inversion(inv_id: str):
        with db.conexion() as con:
            fecha_inversion(con, inv_id)
            con.execute("DELETE FROM inversiones WHERE id = ?", (inv_id,))

    @app.post("/api/movimientos", response_model=Movimiento, status_code=201)
    def crear_movimiento(data: MovimientoIn):
        mov = {"id": uuid.uuid4().hex, **data.model_dump(), "fecha": data.fecha.isoformat(),
               "creado": int(time.time() * 1000)}
        with db.conexion() as con:
            if mov["fecha"] < fecha_inversion(con, data.invId):
                raise HTTPException(400, "La fecha no puede ser anterior al depósito inicial")
            con.execute("INSERT INTO movimientos VALUES (:id, :invId, :tipo, :fecha, :monto, :creado)", mov)
        return mov

    @app.delete("/api/movimientos/{mov_id}", status_code=204)
    def borrar_movimiento(mov_id: str):
        with db.conexion() as con:
            if con.execute("DELETE FROM movimientos WHERE id = ?", (mov_id,)).rowcount == 0:
                raise HTTPException(404, "El registro no existe")

    @app.get("/api/exportar")
    def exportar():
        nombre = f"rendimientos-respaldo-{date.today().isoformat()}.json"
        return JSONResponse(leer_todo(), headers={"Content-Disposition": f'attachment; filename="{nombre}"'})

    @app.post("/api/importar", response_model=Datos)
    def importar(data: Datos):
        """Reemplaza todos los datos con un respaldo (también acepta el de la versión de navegador)."""
        ids = {i.id for i in data.inversiones}
        ids_deuda = {d.id for d in data.deudas}
        huerfanos = ([m.id for m in data.movimientos if m.invId not in ids] +
                     [m.id for m in data.movimientosDeuda if m.deudaId not in ids_deuda])
        if huerfanos:
            raise HTTPException(400, f"{len(huerfanos)} registro(s) apuntan a inversiones inexistentes")
        with db.conexion() as con:
            for tabla in ("movimientos", "inversiones", "movimientos_deuda", "deudas", "transacciones"):
                con.execute(f"DELETE FROM {tabla}")
            con.executemany("INSERT INTO inversiones VALUES (?, ?, ?, ?, ?, ?)",
                            [(i.id, i.nombre, i.institucion, i.monto, i.fecha.isoformat(), i.tasa)
                             for i in data.inversiones])
            con.executemany("INSERT INTO movimientos VALUES (?, ?, ?, ?, ?, ?)",
                            [(m.id, m.invId, m.tipo, m.fecha.isoformat(), m.monto, m.creado)
                             for m in data.movimientos])
            con.executemany(rutas_deudas.SQL_INSERT,
                            [rutas_deudas._fila(d.model_dump()) for d in data.deudas])
            con.executemany(rutas_deudas.SQL_INSERT_MOV,
                            [{**m.model_dump(), "fecha": str(m.fecha)} for m in data.movimientosDeuda])
            con.executemany(rutas_flujo.SQL_INSERT,
                            [{**t.model_dump(), "fecha": str(t.fecha)} for t in data.transacciones])
        return leer_todo()

    app.include_router(rutas_deudas.crear_router(db))
    app.include_router(rutas_flujo.crear_router(db))

    @app.middleware("http")
    async def sin_cache_en_interfaz(request, call_next):
        """Obliga al navegador a revisar si hay una versión nueva de la interfaz (tras un git pull)."""
        respuesta = await call_next(request)
        if request.url.path == "/" or request.url.path.startswith("/static/"):
            respuesta.headers["Cache-Control"] = "no-cache"
        return respuesta

    app.mount("/static", StaticFiles(directory=RAIZ / "static"), name="static")

    @app.get("/", include_in_schema=False)
    def inicio():
        return FileResponse(RAIZ / "static" / "index.html")

    return app


app = create_app()
