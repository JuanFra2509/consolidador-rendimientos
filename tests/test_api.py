import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture
def client(tmp_path):
    return TestClient(create_app(tmp_path / "test.db"))


def nueva_inversion(client, **extra):
    data = {"nombre": "Mercado Pago", "institucion": "Mercado Pago", "monto": 10000,
            "fecha": "2026-11-01", "tasa": 14, **extra}
    r = client.post("/api/inversiones", json=data)
    assert r.status_code == 201, r.text
    return r.json()


def test_inicio_vacio_y_pagina(client):
    assert client.get("/api/datos").json() == {"inversiones": [], "movimientos": [], "deudas": [],
                                               "movimientosDeuda": [], "transacciones": []}
    assert "Consolidador" in client.get("/").text


def test_crear_editar_y_borrar_inversion(client):
    inv = nueva_inversion(client)
    r = client.put(f"/api/inversiones/{inv['id']}", json={**inv, "nombre": "MP Rendimientos"})
    assert r.json()["nombre"] == "MP Rendimientos"
    assert client.delete(f"/api/inversiones/{inv['id']}").status_code == 204
    assert client.get("/api/datos").json()["inversiones"] == []


def test_movimientos_y_borrado_en_cascada(client):
    inv = nueva_inversion(client)
    r = client.post("/api/movimientos", json={"invId": inv["id"], "tipo": "saldo",
                                              "fecha": "2026-11-08", "monto": 10026.5})
    assert r.status_code == 201
    assert len(client.get("/api/datos").json()["movimientos"]) == 1
    client.delete(f"/api/inversiones/{inv['id']}")
    assert client.get("/api/datos").json()["movimientos"] == []


def test_validaciones(client):
    inv = nueva_inversion(client)
    antes = client.post("/api/movimientos", json={"invId": inv["id"], "tipo": "saldo",
                                                  "fecha": "2026-10-01", "monto": 1})
    assert antes.status_code == 400
    tipo = client.post("/api/movimientos", json={"invId": inv["id"], "tipo": "otro",
                                                 "fecha": "2026-11-02", "monto": 1})
    assert tipo.status_code == 422
    negativo = client.post("/api/inversiones", json={"nombre": "x", "institucion": "y",
                                                     "monto": -5, "fecha": "2026-11-01"})
    assert negativo.status_code == 422
    assert client.post("/api/movimientos", json={"invId": "no-existe", "tipo": "saldo",
                                                 "fecha": "2026-11-02", "monto": 1}).status_code == 404


def test_no_mover_fecha_inicial_despues_de_registros(client):
    inv = nueva_inversion(client)
    client.post("/api/movimientos", json={"invId": inv["id"], "tipo": "saldo",
                                          "fecha": "2026-11-05", "monto": 10010})
    r = client.put(f"/api/inversiones/{inv['id']}", json={**inv, "fecha": "2026-11-10"})
    assert r.status_code == 400


def test_importar_respaldo_de_version_navegador(client):
    nueva_inversion(client, nombre="Se reemplaza")
    respaldo = {
        "inversiones": [{"id": "a1", "nombre": "Banco Azteca", "institucion": "Banco Azteca",
                         "monto": 20000, "fecha": "2026-11-05", "tasa": None}],
        "movimientos": [{"id": "m1", "invId": "a1", "tipo": "saldo", "fecha": "2026-11-12",
                         "monto": 20045, "creado": 1}],
    }
    r = client.post("/api/importar", json=respaldo)
    assert r.status_code == 200
    datos = client.get("/api/datos").json()
    assert [i["nombre"] for i in datos["inversiones"]] == ["Banco Azteca"]
    exportado = client.get("/api/exportar")
    assert "attachment" in exportado.headers["content-disposition"]
    assert exportado.json() == datos


def test_importar_rechaza_registros_huerfanos(client):
    inv = nueva_inversion(client)
    r = client.post("/api/importar", json={"inversiones": [], "movimientos": [
        {"id": "m1", "invId": "zzz", "tipo": "saldo", "fecha": "2026-11-12", "monto": 1, "creado": 1}]})
    assert r.status_code == 400
    assert client.get("/api/datos").json()["inversiones"][0]["id"] == inv["id"]


def test_interfaz_sin_cache(client):
    assert client.get("/").headers["cache-control"] == "no-cache"
    assert client.get("/static/js/comun.js").headers["cache-control"] == "no-cache"
    assert "cache-control" not in client.get("/api/datos").headers
