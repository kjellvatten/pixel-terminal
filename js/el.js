import { flowSummary, slotNow } from './lib.js';
import { chart } from './chart.js';
import { renderGrid } from './grid.js';

const $ = s => document.querySelector(s);
const AREAS = { SE1: 'Luleå', SE2: 'Sundsvall', SE3: 'Stockholm', SE4: 'Malmö' };
const COL = { SE1: '#4fc3f7', SE2: '#4dd0b0', SE3: '#c6e86b', SE4: '#ffb347' }; // north to south, cool to warm
const COUNTRY = { NO: 'Norway', FI: 'Finland', DK: 'Denmark', DE: 'Germany', PL: 'Poland', LT: 'Lithuania' };
const ore = v => (v * 100).toFixed(1);
const mw = v => `${v >= 0 ? '+' : ''}${Math.round(v).toLocaleString('en-US')}`;
const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
const store = { get: (k, d) => localStorage.getItem(`pt.${k}`) ?? d, set: (k, v) => localStorage.setItem(`pt.${k}`, v) };
const state = { data: null, day: 0, sel: store.get('elsel', 'SE3') };

const pchart = chart($('#pchart')), fchart = chart($('#fchart'));

/* ---------- prices ---------- */
// today and tomorrow; after midnight an older file still holds yesterday, which is dropped
const days = () => {
  const all = Object.keys(state.data.prices).sort(), today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
  return all.some(k => k >= today) ? all.filter(k => k >= today) : all;
};
const hhmm = s => s.slice(11, 16);

function renderTiles() {
  const today = state.data.prices[days()[0]];
  $('#tiles').innerHTML = today ? Object.entries(AREAS).map(([a, city]) => {
    const c = today[a], i = slotNow(today.t), lo = Math.min(...c), hi = Math.max(...c), now = c[i] ?? null;
    const pos = now == null ? 0 : ((now - lo) / (hi - lo || 1)) * 100;
    return `<button class="panel tile${a === state.sel ? ' sel' : ''}" data-a="${a}" aria-pressed="${a === state.sel}" style="--c:${COL[a]}">
      <h2><b>${a}</b> ${city}</h2>
      <div class="big">${now == null ? '--' : ore(now)}<small> öre</small></div>
      <div class="range"><b style="left:${pos}%"></b></div>
      <div><span>L ${ore(lo)}</span><span>Ø ${ore(avg(c))}</span><span>H ${ore(hi)}</span></div>
    </button>`;
  }).join('') : '<div class="panel note">No prices for today yet.</div>';
}

function renderPrices() {
  const list = days();
  if (state.day >= list.length) state.day = 0; // after midnight "tomorrow" may be gone
  const key = list[state.day], d = state.data.prices[key];
  document.querySelectorAll('[data-group=day] .btn').forEach(b => { b.classList.toggle('on', +b.dataset.v === state.day); if (+b.dataset.v) b.hidden = list.length < 2; });
  $('#legend').innerHTML = Object.keys(AREAS).map(a => `<span style="color:${COL[a]}">● ${a}</span>`).join('');
  pchart.opt = d && {
    t: d.t, axis: true, label: i => hhmm(d.t[i]), fmt: v => ore(v), now: state.day ? -1 : slotNow(d.t),
    series: Object.keys(AREAS).map(a => ({ name: a, c: d[a], col: COL[a], dim: a !== state.sel })),
  };
  pchart.draw();
  $('#pnote').textContent = list.length < 2
    ? "Tomorrow's prices are published around 13:00 and appear here after the next update."
    : `${key}: ${state.sel} averages ${ore(avg(d[state.sel]))} öre/kWh, from ${ore(Math.min(...d[state.sel]))} to ${ore(Math.max(...d[state.sel]))}.`;
}

/* ---------- flows: every row is clickable (chart below shows it) and hoverable (details) ---------- */
let rows = [], perSlot = 1; // perSlot: hours per data slot, to turn MW into MWh
const gwh = c => (c.reduce((a, v) => a + v, 0) * perSlot) / 1000;

function renderFlows() {
  const f = state.data.flows;
  if (!f) { $('#f-list').innerHTML = '<div class="note">No flow data from Svenska kraftnät.</div>'; fchart.set(null); return; }
  const s = flowSummary(f.borders);
  perSlot = 1 / Math.round(f.t.length / 24); // 23- and 25-hour days still round to 15 min or 1 h
  const tot = s.total ? gwh(s.total) : 0;
  $('#f-title').textContent = `Import / export · ${f.date}`;
  $('#f-sum').innerHTML = `<span class="big ${tot >= 0 ? 'pos' : 'neg'}">${tot >= 0 ? '+' : ''}${tot.toFixed(1)}</span>
    <span class="dim">GWh net ${tot >= 0 ? 'export' : 'import'} that day</span>`;
  rows = [...(s.total ? [{ k: 'total', name: 'All borders (net)', c: s.total, pos: 'export', neg: 'import' }] : []),
    ...Object.entries(s.countries).map(([k, c]) => ({ k, name: COUNTRY[k] || k, c, pos: `export to ${COUNTRY[k] || k}`, neg: `import from ${COUNTRY[k] || k}` })),
    ...Object.entries(s.internal).map(([k, c]) => ({ k, name: k.replace('-', ' → '), c, inner: true, pos: 'southbound', neg: 'northbound' }))];
  if (!rows.some(r => r.k === state.flow)) state.flow = rows[0]?.k;
  const peak = Math.max(1, ...rows.filter(r => r.k !== 'total').map(r => Math.abs(avg(r.c))));
  $('#f-list').innerHTML = `<div class="item static head flows"><span>Border</span><span></span><span>Avg MW</span></div>` + rows.map((r, i) => {
    const v = avg(r.c), w = Math.min(50, (Math.abs(v) / peak) * 50);
    return `${r.inner && !rows[i - 1].inner ? '<div class="note">Inside Sweden (positive = southbound)</div>' : ''}
      <button class="item flows${r.k === state.flow ? ' sel' : ''}" data-k="${r.k}" aria-pressed="${r.k === state.flow}"><span>${r.name}</span>
      <span class="flowbar"><b class="${v >= 0 ? '' : 'imp'}" style="width:${w}%;${v >= 0 ? 'left:50%' : 'right:50%'}"></b></span>
      <span class="${v >= 0 ? 'pos' : 'neg'}">${mw(v)}</span></button>`;
  }).join('');
  renderFlowChart();
}

function renderFlowChart() {
  const f = state.data.flows, r = rows.find(x => x.k === state.flow);
  $('#f-label').textContent = !r ? '' : r.k === 'total' ? "Sweden's net exchange, MW (above zero = export)"
    : `${r.name}, MW (above zero = ${r.pos})`;
  fchart.set(r && { t: f.t, axis: true, label: i => f.t[i], fmt: mw, now: -1, zero: true, series: [{ c: r.c, col: r.inner ? '#4fc3f7' : '#5f8' }] });
}

// hover card for a border: average, range, energy, how much of the day it ran each way, busiest slot
function flowTip(r) {
  const f = state.data.flows, e = gwh(r.c), out = r.c.filter(v => v > 0).length / r.c.length;
  const pk = r.c.reduce((b, v, i) => (Math.abs(v) > Math.abs(r.c[b]) ? i : b), 0);
  return `<b>${r.name}</b><br>
    Avg <span class="${avg(r.c) >= 0 ? 'pos' : 'neg'}">${mw(avg(r.c))} MW</span> · low ${mw(Math.min(...r.c))} · high ${mw(Math.max(...r.c))}<br>
    ${e >= 0 ? '+' : ''}${e.toFixed(1)} GWh net ${e >= 0 ? r.pos : r.neg}<br>
    ${r.pos[0].toUpperCase() + r.pos.slice(1)} ${Math.round(out * 100)}% of the day<br>
    <span class="dim">Peak ${mw(r.c[pk])} MW at ${f.t[pk]}</span>`;
}
const tip = $('#f-tip'), flowPanel = $('#p-flow');
$('#f-list').addEventListener('mousemove', e => {
  const b = e.target.closest('.item[data-k]'), r = b && rows.find(x => x.k === b.dataset.k);
  if (!r) { tip.hidden = true; return; }
  if (tip.dataset.k !== r.k) { tip.innerHTML = flowTip(r); tip.dataset.k = r.k; }
  tip.hidden = false;
  const box = flowPanel.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
  tip.style.left = `${Math.min(x + 14, box.width - tip.offsetWidth - 8)}px`;
  tip.style.top = `${y + 18}px`;
});
$('#f-list').addEventListener('mouseleave', () => { tip.hidden = true; tip.dataset.k = ''; });
$('#f-list').onclick = e => {
  const b = e.target.closest('.item[data-k]'); if (!b) return;
  state.flow = b.dataset.k;
  document.querySelectorAll('#f-list .item[data-k]').forEach(x => { const on = x === b; x.classList.toggle('sel', on); x.setAttribute('aria-pressed', on); });
  renderFlowChart();
};

/* ---------- data ---------- */
function demo() {
  const base = new Date(); base.setHours(0, 0, 0, 0);
  const t = Array.from({ length: 96 }, (_, i) => new Date(base.getTime() + i * 9e5).toISOString());
  const curve = (lvl, k) => t.map((_, i) => +(lvl * (1 + 0.5 * Math.sin((i - 28) / 15) + 0.25 * Math.sin(i / 4 + k)) + 0.02).toFixed(3));
  const day = { t, SE1: curve(0.15, 1), SE2: curve(0.16, 2), SE3: curve(0.6, 3), SE4: curve(0.9, 4) };
  const flow = (lvl, k) => t.map((_, i) => Math.round(lvl + 600 * Math.sin(i / 12 + k)));
  return {
    prices: { [base.toISOString().slice(0, 10)]: day },
    flows: { date: 'demo', t: t.map((_, i) => `${String(i >> 2).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`),
      borders: { 'SE1-FI': flow(900, 0), 'SE3-FI': flow(400, 1), 'SE1-NO4': flow(-300, 2), 'SE3-NO1': flow(-800, 3),
        'SE3-DK1': flow(300, 4), 'SE4-DK2': flow(500, 5), 'SE4-DE-LU': flow(400, 6), 'SE4-PL': flow(300, 1), 'SE4-LT': flow(500, 2),
        'SE2-SE3': flow(5200, 0), 'SE3-SE4': flow(2400, 1), 'SE1-SE2': flow(2600, 2) } },
    europe: { date: 'demo', borders: Object.fromEntries([['NO-DK', 900], ['NO-NL', 600], ['NO-GB', 1000], ['NO-DE', 800], ['FI-EE', 700],
      ['EE-LV', 400], ['LV-LT', 600], ['LT-PL', -200], ['DK-DE', 1200], ['DK-NL', 300], ['DE-NL', -900], ['DE-PL', 500], ['DE-CZ', 1100],
      ['DE-AT', 1500], ['DE-CH', 900], ['DE-FR', -2200], ['DE-BE', 300], ['FR-BE', 1800], ['FR-GB', 2500], ['FR-ES', 1500], ['FR-IT', 3000],
      ['FR-CH', 2100], ['NL-BE', 700], ['NL-GB', 500], ['AT-IT', 400], ['CH-IT', 2000], ['ES-PT', -600], ['PL-CZ', -300], ['CZ-AT', 900]]
      .map(([k, lvl], i) => [k, Array.from({ length: 24 }, (_, h) => Math.round(lvl + 0.6 * Math.abs(lvl) * Math.sin(h / 4 + i)))])) },
  };
}

async function load() {
  try {
    const r = await fetch('data/el.json', { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    state.data = await r.json();
    $('#el-status').innerHTML = `elprisetjustnu.se · Svenska kraftnät · Energy-Charts · updated ${new Date(state.data.generated).toLocaleString('en-GB', { hour12: false })}`;
  } catch {
    if (state.data) return; // keep what is shown through a failed refresh
    state.data = demo();
    $('#el-status').innerHTML = '<span class="neg">Demo data, no feed.</span> <span class="dim">Run scripts/fetch_el.py</span>';
  }
  renderTiles(); renderPrices(); renderFlows(); renderGrid(state.data);
}

$('#tiles').onclick = e => {
  const b = e.target.closest('.tile'); if (!b) return;
  state.sel = b.dataset.a; store.set('elsel', state.sel); renderTiles(); renderPrices();
};
document.querySelector('[data-group=day]').onclick = e => {
  const b = e.target.closest('.btn'); if (!b) return;
  state.day = +b.dataset.v; renderPrices();
};
setInterval(() => { if (state.data) { renderTiles(); if (!state.day) renderPrices(); } }, 60e3); // move "now" along
setInterval(load, 10 * 60e3);
load();
