from datetime import date

import pytest

from app.planificador import plan, simular

INICIO = date(2026, 12, 2)


def deuda(id, saldo, tasa, minimo, tipo="tarjeta", iva=False):
    return {"id": id, "nombre": id, "tipo": tipo, "saldo": saldo, "tasa": tasa, "pagoMinimo": minimo, "iva": iva}


def test_prestamo_sin_interes_se_liquida_exacto():
    r = simular([deuda("p", 12000, 0, 1000, "prestamo")], 1000, "avalancha", INICIO)
    assert r["completo"] and r["meses"] == 12
    assert r["totalIntereses"] == 0 and r["totalPagado"] == 12000
    assert r["fechaFin"] == "2027-12"


def test_interes_mensual_e_iva():
    # 12% anual = 1% mensual; con IVA 1.16%
    sin_iva = simular([deuda("t", 1000, 12, 2000, "prestamo")], 2000, "minimos", INICIO)
    con_iva = simular([deuda("t", 1000, 12, 2000, "prestamo", iva=True)], 2000, "minimos", INICIO)
    assert sin_iva["totalIntereses"] == pytest.approx(10.0)
    assert con_iva["totalIntereses"] == pytest.approx(11.6)
    assert sin_iva["meses"] == 1


def test_avalancha_paga_menos_intereses_que_bola_de_nieve():
    ds = [deuda("chica_barata", 3000, 20, 150), deuda("grande_cara", 20000, 70, 1000)]
    r = plan(ds, 4000, INICIO)
    av, bn, mi = (r["estrategias"][k] for k in ("avalancha", "bola_nieve", "minimos"))
    assert av["orden"] == ["grande_cara", "chica_barata"]
    assert bn["orden"] == ["chica_barata", "grande_cara"]
    assert av["totalIntereses"] < bn["totalIntereses"] < mi["totalIntereses"] or not mi["completo"]
    # bola de nieve liquida primero la deuda chica
    liq = {d["id"]: d["mesLiquidada"] for d in bn["deudas"]}
    assert liq["chica_barata"] < liq["grande_cara"]


def test_pago_liberado_se_suma_a_la_siguiente():
    ds = [deuda("a", 1000, 0, 500), deuda("b", 10000, 0, 500)]
    r = simular(ds, 1000, "bola_nieve", INICIO)
    # Meses 1-2: solo alcanza para los mínimos; "a" se liquida en el mes 2
    assert r["calendario"][0]["pagos"] == {"a": 500, "b": 500}
    assert r["calendario"][1]["pagos"] == {"a": 500, "b": 500}
    # Desde el mes 3, los 500 que iban a "a" se suman a "b"
    assert r["calendario"][2]["pagos"] == {"a": 0, "b": 1000}
    assert r["meses"] == 11


def test_sobrante_va_a_la_prioritaria_y_se_derrama():
    ds = [deuda("a", 300, 0, 100), deuda("b", 5000, 0, 100)]
    r = simular(ds, 1000, "bola_nieve", INICIO)
    # 800 de sobrante: 200 liquidan "a" y los 600 restantes van a "b"
    assert r["calendario"][0]["pagos"] == {"a": 300, "b": 700}


def test_presupuesto_insuficiente():
    r = plan([deuda("a", 5000, 30, 400), deuda("b", 5000, 30, 300)], 500, INICIO)
    assert not r["suficiente"] and r["minimoRequerido"] == 700 and r["estrategias"] == {}


def test_minimo_que_no_cubre_intereses_nunca_termina():
    r = simular([deuda("t", 100000, 60, 1000)], 1000, "minimos", INICIO)  # interés mensual 5000 > 1000
    assert not r["completo"] and r["meses"] is None and len(r["calendario"]) == 600


def test_sin_deudas():
    r = plan([deuda("a", 0, 30, 100)], 1000, INICIO)
    assert r["suficiente"] and r["estrategias"] == {}


def test_cambio_de_anio_en_fechas():
    r = simular([deuda("p", 3000, 0, 1000, "prestamo")], 1000, "avalancha", date(2026, 11, 15))
    assert [m["fecha"] for m in r["calendario"]] == ["2026-12", "2027-01", "2027-02"]


# Tabla "Cuánto pagarías" de un estado de cuenta real: saldo $15,318.97, mínimo $1,573.32,
# tasa ordinaria 99.90% fija (+ IVA). El banco reporta los intereses sin IVA.
TARJETA_EDO = {"id": "t", "nombre": "t", "tipo": "tarjeta", "saldo": 15318.97, "tasa": 99.90,
               "pagoMinimo": 1573.32, "iva": True, "limite": 14000}


def test_tarjeta_paga_antes_de_cobrar_interes():
    # El saldo del estado de cuenta ya trae los intereses: si se paga completo, no hay más
    r = simular([deuda("t", 1000, 60, 2000, iva=True)], 2000, "minimos", INICIO)
    assert r["meses"] == 1 and r["totalIntereses"] == 0


def test_tarjeta_pago_minimo_reproduce_tabla_del_banco():
    r = simular([TARJETA_EDO], 1573.32, "minimos", INICIO)
    assert r["meses"] == 167                                     # banco: 167 meses
    assert r["totalIntereses"] / 1.16 == pytest.approx(70679.91, rel=0.03)  # banco: $70,679.91
    pagos = [m["pagos"]["t"] for m in r["calendario"]]
    assert pagos[0] == 1573.32 and pagos[1] < pagos[0]           # el mínimo baja con el saldo
    assert min(pagos[:-1]) == pytest.approx(0.0125 * 14000)       # sin bajar del 1.25% del límite


def test_tarjeta_sin_limite_usa_minimo_fijo():
    d = {**TARJETA_EDO, "limite": None}
    pagos = [m["pagos"]["t"] for m in simular([d], 1573.32, "minimos", INICIO)["calendario"]]
    assert pagos[0] == pagos[5] == 1573.32
