import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture
def client(tmp_path):
    return TestClient(create_app(tmp_path / "test.db"))


TARJETA = {"nombre": "Tarjeta Oro", "institucion": "Banco X", "tipo": "tarjeta", "saldo": 15000,
           "fecha": "2026-11-01", "tasa": 60, "pagoMinimo": 900, "iva": True, "limite": 30000, "diaPago": 15}


def test_crud_deuda_y_movimientos(client):
    d = client.post("/api/deudas", json=TARJETA).json()
    assert d["pagoMinimo"] == 900 and d["iva"] is True
    r = client.post("/api/movimientos-deuda", json={"deudaId": d["id"], "tipo": "pago",
                                                    "fecha": "2026-11-15", "monto": 2000})
    assert r.status_code == 201
    editada = client.put(f"/api/deudas/{d['id']}", json={**TARJETA, "iva": False, "limite": None}).json()
    assert editada["iva"] is False
    datos = client.get("/api/datos").json()
    assert datos["deudas"][0]["iva"] is False and datos["deudas"][0]["limite"] is None
    assert datos["movimientosDeuda"][0]["deudaId"] == d["id"]
    client.delete(f"/api/deudas/{d['id']}")
    assert client.get("/api/datos").json()["movimientosDeuda"] == []


def test_validaciones_deuda(client):
    d = client.post("/api/deudas", json=TARJETA).json()
    assert client.post("/api/deudas", json={**TARJETA, "tipo": "hipoteca"}).status_code == 422
    assert client.post("/api/movimientos-deuda", json={"deudaId": d["id"], "tipo": "pago",
                                                       "fecha": "2026-10-01", "monto": 1}).status_code == 400
    assert client.post("/api/movimientos-deuda", json={"deudaId": "nope", "tipo": "pago",
                                                       "fecha": "2026-12-01", "monto": 1}).status_code == 404


def test_transacciones(client):
    t = client.post("/api/transacciones", json={"tipo": "ingreso", "fecha": "2026-12-01",
                                                "categoria": " Sueldo ", "monto": 25000}).json()
    assert t["categoria"] == "Sueldo" and t["descripcion"] == ""
    e = client.put(f"/api/transacciones/{t['id']}", json={"tipo": "ingreso", "fecha": "2026-12-01",
                                                         "categoria": "Sueldo", "descripcion": "Quincena",
                                                         "monto": 12500}).json()
    assert e["monto"] == 12500 and e["creado"] == t["creado"]
    assert client.post("/api/transacciones", json={"tipo": "egreso", "fecha": "2026-12-01",
                                                   "categoria": "Renta", "monto": 0}).status_code == 422
    client.delete(f"/api/transacciones/{t['id']}")
    assert client.get("/api/datos").json()["transacciones"] == []


def test_respaldo_completo_ida_y_vuelta(client):
    d = client.post("/api/deudas", json=TARJETA).json()
    client.post("/api/movimientos-deuda", json={"deudaId": d["id"], "tipo": "cargo",
                                                "fecha": "2026-11-20", "monto": 500})
    client.post("/api/transacciones", json={"tipo": "egreso", "fecha": "2026-12-01",
                                            "categoria": "Renta", "monto": 8000})
    respaldo = client.get("/api/exportar").json()
    client.delete(f"/api/deudas/{d['id']}")
    assert client.post("/api/importar", json=respaldo).status_code == 200
    assert client.get("/api/datos").json() == respaldo


def test_plan_endpoint(client):
    deudas = [{"id": "t", "nombre": "Tarjeta", "tipo": "tarjeta", "saldo": 10000, "tasa": 60, "pagoMinimo": 600}]
    r = client.post("/api/plan-deudas", json={"deudas": deudas, "presupuesto": 2000, "inicio": "2026-12-02"}).json()
    assert r["suficiente"] and set(r["estrategias"]) == {"avalancha", "bola_nieve", "minimos"}
    assert r["estrategias"]["avalancha"]["calendario"][0]["fecha"] == "2027-01"
