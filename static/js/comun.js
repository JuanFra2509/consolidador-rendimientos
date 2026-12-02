const SERIES = 8;
let state = { inversiones: [], movimientos: [], deudas: [], movimientosDeuda: [], transacciones: [] };

/* ---------- API ---------- */
async function api(metodo, ruta, cuerpo) {
  let r;
  try {
    r = await fetch(ruta, { method: metodo, headers: cuerpo ? { 'Content-Type': 'application/json' } : {},
      body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  } catch (e) {
    throw new Error('No hay conexión con el servidor. ¿Sigue abierta la ventana de “iniciar”?');
  }
  if (!r.ok) {
    let msg = `Error ${r.status}`;
    try {
      const j = await r.json();
      msg = typeof j.detail === 'string' ? j.detail : 'Revisa los datos capturados.';
    } catch (e) {}
    throw new Error(msg);
  }
  return r.status === 204 ? null : r.json();
}
async function recargar() {
  state = await api('GET', '/api/datos');
  renderTodo();
}
// Ejecuta una acción contra el servidor, recarga y muestra cualquier error
async function accion(fn) {
  try { const r = await fn(); await recargar(); return r ?? true; }
  catch (e) { alert(e.message); return false; }
}
const fmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const money = v => fmt.format(v);
const pct = (v, d = 2) => (isFinite(v) ? (v * 100).toFixed(d) : '0.00') + '%';
const signed = v => (v > 0 ? '+' : '') + money(v);
const signedPct = (v, d) => (v > 0 ? '+' : '') + pct(v, d);
const cls = v => v > 0.004 ? 'pos' : v < -0.004 ? 'neg' : '';
const toDay = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const fromDay = n => new Date(n * 864e5).toISOString().slice(0, 10);
const fDate = s => new Date(toDay(s) * 864e5).toLocaleDateString('es-MX', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const color = i => `var(--s${(i % SERIES) + 1})`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function exportar() {
  const a = document.createElement('a');
  a.href = '/api/exportar'; a.click();
}
function importar(input) {
  const f = input.files[0]; if (!f) return;
  f.text().then(t => {
    let d;
    try { d = JSON.parse(t); } catch (e) { d = null; }
    if (!d || !d.inversiones || !d.movimientos) { alert('El archivo no es un respaldo válido.'); return; }
    if (!confirm('Esto reemplazará los datos actuales. ¿Continuar?')) return;
    accion(() => api('POST', '/api/importar', d));
  }).finally(() => input.value = '');
}

/* ---------- Pestañas ---------- */
const PESTANAS = ['inversiones', 'deudas', 'flujo'];
function mostrarPestana() {
  const actual = PESTANAS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'inversiones';
  document.querySelectorAll('[data-pestana]').forEach(el => { el.hidden = el.dataset.pestana !== actual; });
  document.querySelectorAll('nav.tabs a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + actual));
  renderTodo();
  window.dispatchEvent(new Event('resize')); // las gráficas toman el ancho real al hacerse visibles
}
window.addEventListener('hashchange', mostrarPestana);

// Cada sección registra su función de dibujo aquí
const renderers = [];
function renderTodo() { renderers.forEach(fn => fn()); }

function iniciar() {
  document.querySelectorAll('input[type=date]').forEach(i => { if (!i.value) i.value = today(); });
  mostrarPestana();
  recargar().catch(e => alert(e.message));
}
