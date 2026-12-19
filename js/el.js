import { flowSummary, slotNow } from './lib.js';
import { chart } from './chart.js';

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

/* ---------- flows ---------- */
function renderFlows() {
  const f = state.data.flows;
  if (!f) { $('#f-list').innerHTML = '<div class="note">No flow data from Svenska kraftnät.</div>'; fchart.opt = null; fchart.draw(); return; }
  const s = flowSummary(f.borders), hours = 1 / Math.round(f.t.length / 24); // MW per slot -> MWh; 23- and 25-hour days still round to 15 min or 1 h
  const gwh = c => (c.reduce((a, v) => a + v, 0) * hours) / 1000;
  const tot = s.total ? gwh(s.total) : 0;
  $('#f-title').textContent = `Import / export · ${f.date}`;
  $('#f-sum').innerHTML = `<span class="big ${tot >= 0 ? 'pos' : 'neg'}">${tot >= 0 ? '+' : ''}${tot.toFixed(1)}</span>
    <span class="dim">GWh net ${tot >= 0 ? 'export' : 'import'} that day</span>`;
  const rows = [...Object.entries(s.countries).map(([k, c]) => [COUNTRY[k] || k, c]),
    ...Object.entries(s.internal).map(([k, c]) => [k.replace('-', ' → '), c])];
  const peak = Math.max(1, ...rows.map(([, c]) => Math.abs(avg(c))));
  $('#f-list').innerHTML = `<div class="item static head flows"><span>Border</span><span></span><span>Avg MW</span></div>` + rows.map(([name, c], i) => {
    const v = avg(c), w = (Math.abs(v) / peak) * 50;
    return `${i === Object.keys(s.countries).length ? '<div class="note">Inside Sweden (positive = southbound)</div>' : ''}
      <div class="item static flows"><span>${name}</span>
      <span class="flowbar"><b class="${v >= 0 ? '' : 'imp'}" style="width:${w}%;${v >= 0 ? 'left:50%' : `right:50%`}"></b></span>
      <span class="${v >= 0 ? 'pos' : 'neg'}">${mw(v)}</span></div>`;
  }).join('');
  fchart.opt = s.total && { t: f.t, axis: true, label: i => f.t[i], fmt: mw, now: -1, zero: true, series: [{ c: s.total, col: '#5f8' }] };
  fchart.draw();
}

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
  };
}

async function load() {
  try {
    const r = await fetch('data/el.json', { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    state.data = await r.json();
    $('#status').innerHTML = `elprisetjustnu.se · Svenska kraftnät · updated ${new Date(state.data.generated).toLocaleString('en-GB', { hour12: false })}`;
  } catch {
    if (state.data) return; // keep what is shown through a failed refresh
    state.data = demo();
    $('#status').innerHTML = '<span class="neg">Demo data, no feed.</span> <span class="dim">Run scripts/fetch_el.py</span>';
  }
  renderTiles(); renderPrices(); renderFlows();
}

$('#tiles').onclick = e => {
  const b = e.target.closest('.tile'); if (!b) return;
  state.sel = b.dataset.a; store.set('elsel', state.sel); renderTiles(); renderPrices();
};
document.querySelector('[data-group=day]').onclick = e => {
  const b = e.target.closest('.btn'); if (!b) return;
  state.day = +b.dataset.v; renderPrices();
};
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('en-GB', { hour12: false }); }, 1000);
setInterval(() => { if (state.data) { renderTiles(); if (!state.day) renderPrices(); } }, 60e3); // move "now" along
setInterval(load, 10 * 60e3);
load();
