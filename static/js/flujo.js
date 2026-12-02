/* ---------- Ingresos y egresos (cuenta T) ---------- */
const CATEGORIAS = {
  ingreso: ['Sueldo', 'Freelance / honorarios', 'Rendimientos', 'Ventas', 'Bonos y aguinaldo', 'Otros ingresos'],
  egreso: ['Vivienda', 'Comida', 'Transporte', 'Servicios (luz, agua, internet)', 'Salud', 'Educación',
    'Entretenimiento', 'Ropa', 'Suscripciones', 'Pago de deudas', 'Ahorro e inversión', 'Otros gastos'],
};
let editTransId = null;

const mesActual = () => today().slice(0, 7);
const mesDe = t => t.fecha.slice(0, 7);
function mesSeleccionado() {
  const i = document.getElementById('fMes');
  if (!i.value) i.value = mesActual();
  return i.value;
}
function sumarMes(ym, n) {
  const [y, m] = ym.split('-').map(Number), t = y * 12 + m - 1 + n;
  return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`;
}
function moverMes(n) {
  document.getElementById('fMes').value = sumarMes(mesSeleccionado(), n);
  renderFlujo();
}
function totalesMes(ym) {
  const txs = state.transacciones.filter(t => mesDe(t) === ym);
  const ingresos = txs.filter(t => t.tipo === 'ingreso').reduce((a, t) => a + t.monto, 0);
  const egresos = txs.filter(t => t.tipo === 'egreso').reduce((a, t) => a + t.monto, 0);
  return { txs, ingresos, egresos, saldo: ingresos - egresos };
}

// Promedio de lo que sobra al mes; lo usa el plan de deudas como sugerencia
function promedioDisponible() {
  const meses = [...new Set(state.transacciones.map(mesDe))].sort();
  if (!meses.length) return null;
  const completos = meses.filter(m => m < mesActual());
  const usar = (completos.length ? completos : meses).slice(-3);
  const monto = usar.reduce((a, m) => a + totalesMes(m).saldo, 0) / usar.length;
  return { monto, meses: usar.length };
}

function sugerirCategorias() {
  const tipo = document.getElementById('tTipo').value;
  const usadas = state.transacciones.filter(t => t.tipo === tipo).map(t => t.categoria);
  const todas = [...new Set([...usadas, ...CATEGORIAS[tipo]])];
  document.getElementById('tCategorias').innerHTML = todas.map(c => `<option value="${esc(c)}">`).join('');
}

function renderFlujo() {
  const ym = mesSeleccionado();
  const { txs, ingresos, egresos, saldo } = totalesMes(ym);
  const ahorro = ingresos > 0 ? saldo / ingresos : null;
  sugerirCategorias();

  document.getElementById('fKpis').innerHTML = `
    <div class="kpi"><div class="lbl">Ingresos de ${fMes(ym)}</div><div class="val">${money(ingresos)}</div>
      <div class="sub">${txs.filter(t => t.tipo === 'ingreso').length} registro(s)</div></div>
    <div class="kpi"><div class="lbl">Egresos de ${fMes(ym)}</div><div class="val">${money(egresos)}</div>
      <div class="sub">${txs.filter(t => t.tipo === 'egreso').length} registro(s)</div></div>
    <div class="kpi"><div class="lbl">${saldo >= 0 ? 'Te sobró' : 'Te faltó'}</div><div class="val ${cls(saldo)}">${signed(saldo)}</div>
      <div class="sub">${saldo >= 0 ? 'superávit' : 'déficit'} del mes</div></div>
    <div class="kpi"><div class="lbl">Tasa de ahorro</div><div class="val ${ahorro != null && ahorro < 0 ? 'neg' : ''}">${ahorro == null ? '—' : pct(ahorro, 0)}</div>
      <div class="sub">de tus ingresos (meta sana: 10–20%)</div></div>`;

  const lado = tipo => {
    const items = txs.filter(t => t.tipo === tipo).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.creado - b.creado);
    const total = items.reduce((a, t) => a + t.monto, 0);
    return `<h3>${tipo === 'ingreso' ? 'Ingresos' : 'Egresos'}</h3>
      ${items.length ? items.map(t => `<div class="t-item">
        <div class="det" title="${esc(t.descripcion)}">${esc(t.categoria)}${t.descripcion ? ` <small>· ${esc(t.descripcion)}</small>` : ''}<br>
          <small>${fDate(t.fecha)}</small></div>
        <span class="monto">${money(t.monto)}</span>
        <span><button class="link" onclick="editarTrans('${t.id}')" title="Editar">✎</button><button class="link danger" onclick="borrarTrans('${t.id}')" title="Eliminar">✕</button></span>
      </div>`).join('') : '<p class="muted" style="text-align:center">Sin registros</p>'}
      <div class="t-total"><span>Total</span><span>${money(total)}</span></div>`;
  };
  document.getElementById('cuentaT').innerHTML = `
    <div class="cuenta-t"><div>${lado('ingreso')}</div><div>${lado('egreso')}</div></div>
    <div class="t-saldo">${saldo >= 0 ? 'Saldo a favor' : 'Saldo en contra'}: <b class="${cls(saldo)}">${signed(saldo)}</b></div>`;

  const porCat = {};
  txs.filter(t => t.tipo === 'egreso').forEach(t => { porCat[t.categoria] = (porCat[t.categoria] || 0) + t.monto; });
  const cats = Object.entries(porCat).sort((a, b) => b[1] - a[1]);
  const maxCat = cats.length ? cats[0][1] : 1;
  document.getElementById('fCategorias').innerHTML = cats.length ? cats.map(([c, v]) => `<div class="barra-cat">
      <span>${esc(c)}</span>
      <div class="pista"><div class="relleno" style="width:${(v / maxCat * 100).toFixed(1)}%"></div></div>
      <span class="cifra">${money(v)} <span class="muted">${pct(v / egresos, 0)}</span></span></div>`).join('')
    : '<p class="muted">Registra egresos para ver en qué se va tu dinero.</p>';

  const meses = Array.from({ length: 12 }, (_, i) => sumarMes(ym, -i));
  const filas = meses.map(m => ({ m, ...totalesMes(m) })).filter(x => x.txs.length);
  const prom = promedioDisponible();
  document.getElementById('fHistorial').innerHTML = filas.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Mes</th><th>Ingresos</th><th>Egresos</th><th>Saldo</th><th>Ahorro</th></tr></thead>
      <tbody>${filas.map(x => `<tr style="cursor:pointer" onclick="irAMes('${x.m}')">
        <td>${x.m === ym ? '<b>' + fMes(x.m) + '</b>' : fMes(x.m)}</td><td>${money(x.ingresos)}</td><td>${money(x.egresos)}</td>
        <td class="${cls(x.saldo)}">${signed(x.saldo)}</td><td>${x.ingresos ? pct(x.saldo / x.ingresos, 0) : '—'}</td></tr>`).join('')}</tbody>
    </table></div>
    ${prom ? `<p class="muted" style="margin:8px 0 0">En promedio te ${prom.monto >= 0 ? 'sobran' : 'faltan'} <b>${money(Math.abs(prom.monto))}</b> al mes
      (últimos ${prom.meses} mes${prom.meses > 1 ? 'es' : ''}). Ese monto aparece como sugerencia en el plan de deudas.</p>` : ''}`
    : '<p class="muted">Aún no hay meses con registros.</p>';
}

function irAMes(ym) { document.getElementById('fMes').value = ym; renderFlujo(); }

function guardarTrans(e) {
  e.preventDefault();
  const data = {
    tipo: document.getElementById('tTipo').value,
    fecha: document.getElementById('tFecha').value,
    categoria: document.getElementById('tCategoria').value.trim(),
    descripcion: document.getElementById('tDescripcion').value.trim(),
    monto: parseFloat(document.getElementById('tMonto').value),
  };
  const id = editTransId;
  accion(() => id ? api('PUT', `/api/transacciones/${id}`, data) : api('POST', '/api/transacciones', data)).then(ok => {
    if (!ok) return;
    cancelarEdicionTrans();
    if (data.fecha.slice(0, 7) !== mesSeleccionado()) irAMes(data.fecha.slice(0, 7));
  });
}
function editarTrans(id) {
  const t = state.transacciones.find(x => x.id === id);
  editTransId = id;
  document.getElementById('tTipo').value = t.tipo;
  document.getElementById('tFecha').value = t.fecha;
  document.getElementById('tCategoria').value = t.categoria;
  document.getElementById('tDescripcion').value = t.descripcion;
  document.getElementById('tMonto').value = t.monto;
  document.getElementById('fFormTitulo').textContent = 'Editar registro';
  document.getElementById('tGuardar').textContent = 'Guardar cambios';
  document.getElementById('tCancelar').hidden = false;
  sugerirCategorias();
  document.getElementById('fTrans').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function cancelarEdicionTrans() {
  editTransId = null;
  ['tCategoria', 'tDescripcion', 'tMonto'].forEach(i => { document.getElementById(i).value = ''; });
  document.getElementById('fFormTitulo').textContent = 'Registrar ingreso o egreso';
  document.getElementById('tGuardar').textContent = 'Guardar';
  document.getElementById('tCancelar').hidden = true;
}
function borrarTrans(id) {
  if (confirm('¿Eliminar este registro?')) accion(() => api('DELETE', `/api/transacciones/${id}`));
}

renderers.push(renderFlujo);
