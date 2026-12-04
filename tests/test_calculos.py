import sqlite3
from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.calculos import tasa_prestamo, tasa_tarjeta
from app.db import Database
from app.main import create_app
from app.planificador import simular


def amortizar(capital, r, cuota, pagos):
    for _ in range(pagos):
        capital = capital * (1 + r) - cuota
    return capital


def test_tasa_prestamo_reproduce_las_cuotas():
    r = tasa_prestamo(10000, 1000, 12)
    mensual = r["tasaMensual"] / 100
    assert r["tasaMensual"] == pytest.approx(2.92, abs=0.01)
    assert r["tasaAnual"] == pytest.approx(r["tasaMensual"] * 12, abs=0.01)
    assert amortizar(10000, mensual, 1000, 12) == pytest.approx(0, abs=0.5)
    assert r["interesesTotales"] == 2000 and r["iva"] is False


def test_capital_pendiente_tras_pagos_hechos():
    r = tasa_prestamo(10000, 1000, 12, pagos_hechos=5)
    restante = amortizar(10000, r["tasaMensual"] / 100, 1000, 5)
    assert r["capitalPendiente"] == pytest.approx(restante, abs=0.5)
    assert r["pagosRestantes"] == 7 and r["totalRestante"] == 7000
    assert r["interesesRestantes"] == pytest.approx(7000 - r["capitalPendiente"], abs=0.01)


def test_prestamo_sin_intereses_y_datos_imposibles():
    assert tasa_prestamo(12000, 1000, 12)["tasaAnual"] == 0
    with pytest.raises(ValueError):
        tasa_prestamo(12000, 900, 12)


def test_tasa_muy_alta_se_resuelve():
    r = tasa_prestamo(1000, 1000, 3)  # más de 100% mensual
    assert amortizar(1000, r["tasaMensual"] / 100, 1000, 3) == pytest.approx(0, abs=0.5)


def test_tasa_tarjeta():
    r = tasa_tarjeta(580, 10000)
    assert r["tasaAnual"] == pytest.approx(69.6) and r["tasaMensual"] == pytest.approx(5.8)


def test_plan_respeta_plazo_del_prestamo():
    calc = tasa_prestamo(10000, 1000, 12, pagos_hechos=4)
    d = {"id": "p", "nombre": "p", "tipo": "prestamo", "saldo": calc["capitalPendiente"],
         "tasa": calc["tasaAnual"], "pagoMinimo": 1000, "iva": False, "pagosRestantes": 8}
    r = simular([d], 1000, "minimos", date(2026, 12, 4))
    assert r["completo"] and r["meses"] == 8
    assert r["totalPagado"] == pytest.approx(8000, abs=1)
    assert r["totalIntereses"] == pytest.approx(calc["interesesRestantes"], abs=1)


def test_ultima_cuota_liquida_el_resto():
    d = {"id": "p", "nombre": "p", "tipo": "prestamo", "saldo": 3000, "tasa": 0, "pagoMinimo": 1000,
         "iva": False, "pagosRestantes": 2}
    r = simular([d], 5000, "minimos", date(2026, 12, 4))
    assert [m["pagos"]["p"] for m in r["calendario"]] == [1000, 2000]


def test_migra_base_de_datos_existente(tmp_path):
    ruta = tmp_path / "vieja.db"
    con = sqlite3.connect(ruta)
    con.execute("""CREATE TABLE deudas (id TEXT PRIMARY KEY, nombre TEXT NOT NULL, institucion TEXT NOT NULL,
        tipo TEXT NOT NULL, saldo REAL NOT NULL, fecha TEXT NOT NULL, tasa REAL NOT NULL, pago_minimo REAL NOT NULL,
        iva INTEGER NOT NULL DEFAULT 1, limite REAL, dia_pago INTEGER)""")
    con.execute("INSERT INTO deudas VALUES ('d1','Vieja','X','tarjeta',1000,'2026-11-01',50,100,1,NULL,NULL)")
    con.commit(); con.close()
    Database(ruta)
    Database(ruta)  # abrir dos veces no debe fallar
    client = TestClient(create_app(ruta))
    d = client.get("/api/datos").json()["deudas"][0]
    assert d["nombre"] == "Vieja" and d["numPagos"] is None and d["pagosHechos"] is None


@pytest.fixture
def client(tmp_path):
    return TestClient(create_app(tmp_path / "t.db"))


PRESTAMO = {"nombre": "Mercado Crédito", "institucion": "Mercado Pago", "tipo": "prestamo", "saldo": 6500,
            "fecha": "2026-12-01", "tasa": 70, "pagoMinimo": 1000, "iva": False, "numPagos": 12, "pagosHechos": 5}


def test_api_guarda_plazo_y_valida(client):
    d = client.post("/api/deudas", json=PRESTAMO).json()
    assert d["numPagos"] == 12 and d["pagosHechos"] == 5
    guardada = client.get("/api/datos").json()["deudas"][0]
    assert guardada["numPagos"] == 12 and guardada["pagosHechos"] == 5
    assert client.post("/api/deudas", json={**PRESTAMO, "pagosHechos": 13}).status_code == 422
    respaldo = client.get("/api/exportar").json()
    assert client.post("/api/importar", json=respaldo).json()["deudas"][0]["pagosHechos"] == 5


def test_api_calculadoras(client):
    r = client.post("/api/calcular-tasa/prestamo", json={"montoPrestado": 10000, "cuota": 1000,
                                                          "numPagos": 12, "pagosHechos": 5})
    assert r.status_code == 200 and r.json()["pagosRestantes"] == 7
    malo = client.post("/api/calcular-tasa/prestamo", json={"montoPrestado": 12000, "cuota": 900, "numPagos": 12})
    assert malo.status_code == 400 and "Revisa" in malo.json()["detail"]
    t = client.post("/api/calcular-tasa/tarjeta", json={"intereses": 580, "saldo": 10000}).json()
    assert t["tasaAnual"] == 69.6


def test_calculadora_con_caratula_mercado_pago():
    # Carátula real: $4,000 a 12 mensualidades de $538.87 (total $6,466.44), 82% anual sin IVA.
    # Mercado Pago cobra por días reales (primer periodo de 36 días), por eso el costo real
    # equivalente mensual sale algo arriba de 82% + IVA = 95.12%.
    r = tasa_prestamo(4000, 538.87, 12)
    assert r["interesesTotales"] == pytest.approx(2466.44, abs=0.01)
    assert 95.12 < r["tasaAnual"] < 101
    assert amortizar(4000, r["tasaMensual"] / 100, 538.87, 12) == pytest.approx(0, abs=1)


def test_lote_de_pagos_es_todo_o_nada(client):
    a = client.post("/api/deudas", json={**PRESTAMO, "nombre": "Préstamo 1"}).json()
    b = client.post("/api/deudas", json={**PRESTAMO, "nombre": "Préstamo 2", "fecha": "2026-12-03"}).json()
    ok = client.post("/api/movimientos-deuda/lote", json={"movimientos": [
        {"deudaId": a["id"], "tipo": "pago", "fecha": "2026-12-05", "monto": 538.87},
        {"deudaId": b["id"], "tipo": "pago", "fecha": "2026-12-05", "monto": 412.10}]})
    assert ok.status_code == 201 and len(ok.json()) == 2
    malo = client.post("/api/movimientos-deuda/lote", json={"movimientos": [
        {"deudaId": a["id"], "tipo": "pago", "fecha": "2026-12-02", "monto": 1},
        {"deudaId": b["id"], "tipo": "pago", "fecha": "2026-12-02", "monto": 1}]})  # b inicia el 3
    assert malo.status_code == 400
    assert len(client.get("/api/datos").json()["movimientosDeuda"]) == 2
    assert client.post("/api/movimientos-deuda/lote", json={"movimientos": []}).status_code == 422
