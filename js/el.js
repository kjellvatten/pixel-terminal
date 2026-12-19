import { flowSummary, slotNow } from './lib.js';

const $ = s => document.querySelector(s);
const AREAS = { SE1: 'Luleå', SE2: 'Sundsvall', SE3: 'Stockholm', SE4: 'Malmö' };
const COL = { SE1: '#4fc3f7', SE2: '#4dd0b0', SE3: '#c6e86b', SE4: '#ffb347' }; // north to south, cool to warm
const COUNTRY = { NO: 'Norway', FI: 'Finland', DK: 'Denmark', DE: 'Germany', PL: 'Poland', LT: 'Lithuania' };
const ore = v => (v * 100).toFixed(1);
const mw = v => `${v >= 0 ? '+' : ''}${Math.round(v).toLocaleString('en-US')}`;
const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
const store = { get: (k, d) => localStorage.getItem(`pt.${k}`) ?? d, set: (k, v) => localStorage.setItem(`pt.${k}`, v) };
const state = { data: null, day: 0, sel: store.get('elsel', 'SE3') };

/* ---------- multi-line chart with a hover readout of every series ---------- */
function chart(cv) {
  const p = { cv, ctx: cv.getContext('2d'), hx: null, opt: null };
  p.draw = () => {
    const { ctx, opt } = p, dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    cv.width = Math.max(1, W * dpr); cv.height = Math.max(1, H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = 'rgba(95,255,136,.1)';
    for (let y = H / 4; y < H; y += H / 4) for (let x = 0; x < W; x += 6) ctx.fillRect(x, Math.round(y), 1.5, 1.5);
    ctx.font = '500 11px Inter, sans-serif';
    if (!opt?.series.length || opt.t.length < 2) { ctx.fillStyle = '#7a9'; ctx.fillText(opt?.empty || 'No data', 8, 20); return; }
    const all = opt.series.flatMap(s => s.c).concat(opt.zero ? [0] : []);
    const lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * 0.1 || 1, top = 22, bot = H - 18, n = opt.t.length;
    const X = i => (i * (W - 2)) / (n - 1) + 1, Y = v => bot - ((v - lo + pad) / (hi - lo + 2 * pad)) * (bot - top);
    ctx.fillStyle = 'rgba(207,233,214,.5)';
    for (let i = 0; i < n; i += Math.ceil(n / 6)) ctx.fillText(opt.label(i), Math.min(X(i), W - 30), H - 4); // time axis
    if (opt.zero) { ctx.strokeStyle = 'rgba(207,233,214,.3)'; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(0, Y(0)); ctx.lineTo(W, Y(0)); ctx.stroke(); ctx.setLineDash([]); }
    if (opt.now >= 0) { ctx.strokeStyle = 'rgba(234,255,240,.45)'; ctx.beginPath(); ctx.moveTo(X(opt.now), top - 8); ctx.lineTo(X(opt.now), bot); ctx.stroke(); }
    for (const s of opt.series) {
      ctx.beginPath(); s.c.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
      Object.assign(ctx, { strokeStyle: s.col, globalAlpha: s.dim ? 0.3 : 1, lineWidth: s.dim ? 1.5 : 2.5, lineJoin: 'round', shadowColor: s.col, shadowBlur: s.dim ? 0 : 10 });
      ctx.stroke();
    }
    Object.assign(ctx, { globalAlpha: 1, shadowBlur: 0, fillStyle: 'rgba(207,233,214,.5)' });
    ctx.fillText(opt.fmt(hi), 6, 14); ctx.fillText(opt.fmt(lo), 6, bot - 4);
    if (p.hx == null) return;
    const i = Math.max(0, Math.min(n - 1, Math.round(((p.hx - 1) / (W - 2)) * (n - 1)))), x = X(i);
    ctx.strokeStyle = 'rgba(207,233,214,.3)'; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, bot); ctx.stroke(); ctx.setLineDash([]);
    const parts = [[opt.label(i), '#eafff0'], ...opt.series.map(s => [`${s.name ? s.name + ' ' : ''}${opt.fmt(s.c[i])}`, s.col])];
    const w = parts.reduce((s, [t]) => s + ctx.measureText(t).width + 12, 8), tx = Math.min(Math.max(0, x - w / 2), W - w);
    ctx.fillStyle = 'rgba(10,20,13,.92)'; ctx.strokeStyle = 'rgba(95,255,136,.35)';
    ctx.beginPath(); ctx.roundRect(tx, 0, w, 18, 9); ctx.fill(); ctx.stroke();
    let cx = tx + 8;
    for (const [t, c] of parts) { ctx.fillStyle = c; ctx.fillText(t, cx, 13); cx += ctx.measureText(t).width + 12; }
  };
  cv.addEventListener('mousemove', e => { p.hx = e.clientX - cv.getBoundingClientRect().left; p.draw(); });
  cv.addEventListener('mouseleave', () => { p.hx = null; p.draw(); });
  new ResizeObserver(p.draw).observe(cv);
  return p;
}
const pchart = chart($('#pchart')), fchart = chart($('#fchart'));

/* ---------- prices ---------- */
// today and tomorrow; after midnight an older file still holds yesterday, which is dropped
const days = () => {
  const all = Object.keys(state.data.prices).sort(), today = new Date().toLocaleDateString('sv-SE');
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
  const list = days(), key = list[state.day], d = state.data.prices[key];
  document.querySelector('[data-group=day] [data-v="1"]').hidden = list.length < 2;
  if (state.day >= list.length) state.day = 0;
  $('#legend').innerHTML = Object.keys(AREAS).map(a => `<span style="color:${COL[a]}">● ${a}</span>`).join('');
  pchart.opt = d && {
    t: d.t, label: i => hhmm(d.t[i]), fmt: v => ore(v), now: state.day ? -1 : slotNow(d.t),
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
  const s = flowSummary(f.borders), hours = 24 / f.t.length; // MW per slot -> MWh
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
  fchart.opt = s.total && { t: f.t, label: i => f.t[i], fmt: mw, now: -1, zero: true, series: [{ c: s.total, col: '#5f8' }] };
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
  state.day = +b.dataset.v;
  b.parentNode.querySelectorAll('.btn').forEach(x => x.classList.toggle('on', x === b));
  renderPrices();
};
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('en-GB', { hour12: false }); }, 1000);
setInterval(() => { if (state.data) { renderTiles(); if (!state.day) renderPrices(); } }, 60e3); // move "now" along
setInterval(load, 10 * 60e3);
load();
