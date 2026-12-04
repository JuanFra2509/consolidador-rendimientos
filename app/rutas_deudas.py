"""Rutas de deudas, sus movimientos y el plan de pagos."""
import time
import uuid

from fastapi import APIRouter, HTTPException

from . import calculos, planificador
from .db import Database
from .models import CalculoPrestamoIn, CalculoTarjetaIn, Deuda, DeudaIn, LoteMovDeudaIn, MovDeuda, MovDeudaIn, PlanIn


def deuda_dict(row) -> dict:
    return {"id": row["id"], "nombre": row["nombre"], "institucion": row["institucion"],
            "tipo": row["tipo"], "saldo": row["saldo"], "fecha": row["fecha"], "tasa": row["tasa"],
            "pagoMinimo": row["pago_minimo"], "iva": bool(row["iva"]), "limite": row["limite"],
            "diaPago": row["dia_pago"], "numPagos": row["num_pagos"], "pagosHechos": row["pagos_hechos"]}


def mov_deuda_dict(row) -> dict:
    return {"id": row["id"], "deudaId": row["deuda_id"], "tipo": row["tipo"],
            "fecha": row["fecha"], "monto": row["monto"], "creado": row["creado"]}


def _fila(d: dict) -> dict:
    return {**d, "fecha": str(d["fecha"]), "iva": int(d["iva"])}


SQL_INSERT = ("INSERT INTO deudas (id, nombre, institucion, tipo, saldo, fecha, tasa, pago_minimo, iva, limite, "
              "dia_pago, num_pagos, pagos_hechos) VALUES (:id, :nombre, :institucion, :tipo, :saldo, :fecha, :tasa, "
              ":pagoMinimo, :iva, :limite, :diaPago, :numPagos, :pagosHechos)")
SQL_INSERT_MOV = ("INSERT INTO movimientos_deuda (id, deuda_id, tipo, fecha, monto, creado) "
                  "VALUES (:id, :deudaId, :tipo, :fecha, :monto, :creado)")


def crear_router(db: Database) -> APIRouter:
    r = APIRouter(prefix="/api")

    def fecha_deuda(con, deuda_id: str) -> str:
        row = con.execute("SELECT fecha FROM deudas WHERE id = ?", (deuda_id,)).fetchone()
        if not row:
            raise HTTPException(404, "La deuda no existe")
        return row["fecha"]

    @r.post("/deudas", response_model=Deuda, status_code=201)
    def crear(data: DeudaIn):
        d = {"id": uuid.uuid4().hex, **data.model_dump()}
        with db.conexion() as con:
            con.execute(SQL_INSERT, _fila(d))
        return d

    @r.put("/deudas/{deuda_id}", response_model=Deuda)
    def editar(deuda_id: str, data: DeudaIn):
        d = {"id": deuda_id, **data.model_dump()}
        with db.conexion() as con:
            fecha_deuda(con, deuda_id)
            primero = con.execute("SELECT MIN(fecha) f FROM movimientos_deuda WHERE deuda_id = ?",
                                  (deuda_id,)).fetchone()["f"]
            if primero and primero < str(data.fecha):
                raise HTTPException(400, f"Hay registros desde {primero}; la fecha del saldo inicial no puede ser posterior")
            con.execute("UPDATE deudas SET nombre=:nombre, institucion=:institucion, tipo=:tipo, saldo=:saldo, "
                        "fecha=:fecha, tasa=:tasa, pago_minimo=:pagoMinimo, iva=:iva, limite=:limite, "
                        "dia_pago=:diaPago, num_pagos=:numPagos, pagos_hechos=:pagosHechos WHERE id=:id", _fila(d))
        return d

    @r.delete("/deudas/{deuda_id}", status_code=204)
    def borrar(deuda_id: str):
        with db.conexion() as con:
            fecha_deuda(con, deuda_id)
            con.execute("DELETE FROM deudas WHERE id = ?", (deuda_id,))

    @r.post("/movimientos-deuda", response_model=MovDeuda, status_code=201)
    def crear_mov(data: MovDeudaIn):
        m = {"id": uuid.uuid4().hex, **data.model_dump(), "fecha": str(data.fecha),
             "creado": int(time.time() * 1000)}
        with db.conexion() as con:
            if m["fecha"] < fecha_deuda(con, data.deudaId):
                raise HTTPException(400, "La fecha no puede ser anterior al saldo inicial de la deuda")
            con.execute(SQL_INSERT_MOV, m)
        return m

    @r.post("/movimientos-deuda/lote", response_model=list[MovDeuda], status_code=201)
    def crear_lote(data: LoteMovDeudaIn):
        """Registra varios movimientos a la vez (p. ej. el pago del mes de todos los préstamos de una institución)."""
        ahora = int(time.time() * 1000)
        movs = [{"id": uuid.uuid4().hex, **m.model_dump(), "fecha": str(m.fecha), "creado": ahora + i}
                for i, m in enumerate(data.movimientos)]
        with db.conexion() as con:  # todo o nada
            for m in movs:
                if m["fecha"] < fecha_deuda(con, m["deudaId"]):
                    raise HTTPException(400, "La fecha no puede ser anterior al saldo inicial de una de las deudas")
            con.executemany(SQL_INSERT_MOV, movs)
        return movs

    @r.delete("/movimientos-deuda/{mov_id}", status_code=204)
    def borrar_mov(mov_id: str):
        with db.conexion() as con:
            if con.execute("DELETE FROM movimientos_deuda WHERE id = ?", (mov_id,)).rowcount == 0:
                raise HTTPException(404, "El registro no existe")

    @r.post("/plan-deudas")
    def plan(data: PlanIn):
        """Compara avalancha, bola de nieve y solo mínimos con los saldos enviados."""
        return planificador.plan([d.model_dump() for d in data.deudas], data.presupuesto, data.inicio)

    @r.post("/calcular-tasa/prestamo")
    def calcular_prestamo(data: CalculoPrestamoIn):
        try:
            return calculos.tasa_prestamo(data.montoPrestado, data.cuota, data.numPagos, data.pagosHechos)
        except ValueError as e:
            raise HTTPException(400, str(e))

    @r.post("/calcular-tasa/tarjeta")
    def calcular_tarjeta(data: CalculoTarjetaIn):
        return calculos.tasa_tarjeta(data.intereses, data.saldo)

    return r
