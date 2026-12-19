import { slice, change, convert, parsePortfolio, align, pct, stats, closeOn, pairSeries, valuePortfolio, MINOR, inFocus } from './lib.js';
import { chart } from './chart.js';
import { LAND } from './worldmap.js';

const $ = s => document.querySelector(s);
const NEG = '#ff5c5c';
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = v => v == null || !isFinite(v) ? '--' :
  v.toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) < 10 ? 4 : 2, minimumFractionDigits: 2 });
const sign = v => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
const cls = v => (v >= 0 ? 'pos' : 'neg');
const store = { get: (k, d) => localStorage.getItem(`pt.${k}`) ?? d, set: (k, v) => localStorage.setItem(`pt.${k}`, v) };

// whole-market stocks (data/market.json) are only searchable; the dashboard's own symbols win
const Q = s => state.quotes[s] || state.market[s];
const state = {
  quotes: {}, market: {}, members: {}, holdings: {}, rates: {}, meta: {}, lists: [], focus: null, demo: false, filter: 'all', idx: 'ALL STOCKS', query: '', range: store.get('range', '1Y'), pfmode: 'date',
  sel: store.get('sel', '^GSPC'), from: store.get('from', 'USD'), to: store.get('to', 'EUR'),
  base: store.get('base', 'USD'), pf: store.get('pf', ''),
};

/* ---------- sound: short, quiet two-note triangle chirp (square wave got tiring) ---------- */
let ac, sound = store.get('snd', 'on') === 'on';
export function blip(notes = [880, 1320]) {
  if (!sound) return;
  ac ||= new AudioContext();
  const t = ac.currentTime;
  notes.forEach((f, i) => {
    const o = ac.createOscillator(), g = ac.createGain(), s = t + i * 0.03;
    o.type = 'triangle'; o.frequency.setValueAtTime(f, s);
    g.gain.setValueAtTime(0.025, s); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.05);
    o.connect(g).connect(ac.destination); o.start(s); o.stop(s + 0.06);
  });
}
document.addEventListener('click', e => {
  const el = e.target.closest('button, .btn, [role=option]');
  if (!el) return;
  blip();
  if (el.matches('.btn')) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
});
$('#snd').onclick = () => {
  sound = !sound; store.set('snd', sound ? 'on' : 'off');
  $('#snd').textContent = `SND:${sound ? 'ON' : 'OFF'}`; $('#snd').setAttribute('aria-pressed', sound);
  if (sound) blip();
};
$('#snd').textContent = `SND:${sound ? 'ON' : 'OFF'}`;

/* ---------- chart ---------- */
// one price line, green when up from `base` (or from the first point), red when down
const line = (t, c, label, base = null) => {
  const up = c.at(-1) >= (base ?? c[0]);
  return { t, label, fmt, base, series: [{ c, col: up ? '#5f8' : NEG, fill: up ? 'rgba(95,255,136,.28)' : 'rgba(255,92,92,.25)' }] };
};
const tlabel = (range, t) => { const d = new Date(t * 1000); return range === '1D' ? d.toTimeString().slice(0, 5) : d.toISOString().slice(0, 10); };
const main = chart($('#chart')), fxPlot = chart($('#fx-chart')), pfPlot = chart($('#pf-chart'));

/* ---------- custom dropdown: styled menu driving a hidden native <select> ---------- */
function dropdown(sel) {
  const wrap = document.createElement('div'), btn = document.createElement('button'), menu = document.createElement('div');
  wrap.className = `dd ${sel.className}`; btn.className = 'ddb'; btn.type = 'button'; menu.className = 'menu'; menu.hidden = true;
  btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-label', sel.getAttribute('aria-label') || ''); menu.setAttribute('role', 'listbox');
  sel.hidden = true; sel.after(wrap); wrap.append(btn, menu);
  const sync = () => { btn.innerHTML = `${esc(sel.value)}<span class="caret">▾</span>`; };
  const opts = () => [...menu.querySelectorAll('[role=option]')];
  const close = (focus = true) => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (focus) btn.focus(); };
  const open = () => {
    menu.innerHTML = [...sel.options].map(o =>
      `<div role="option" tabindex="-1" data-v="${esc(o.value)}" aria-selected="${o.selected}">${esc(o.text)}</div>`).join('');
    menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
    (menu.querySelector('[aria-selected=true]') || opts()[0])?.focus({ preventScroll: false });
  };
  const pick = v => { sel.value = v; sync(); sel.dispatchEvent(new Event('change')); close(); };
  btn.onclick = () => (menu.hidden ? open() : close());
  btn.onkeydown = e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); } };
  menu.onclick = e => { const o = e.target.closest('[role=option]'); if (o) pick(o.dataset.v); };
  menu.onkeydown = e => {
    const list = opts(), i = list.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (list[i]) pick(list[i].dataset.v); }
    else if (e.key === 'Escape' || e.key === 'Tab') close(e.key === 'Escape');
    else if (e.key.length === 1) list.find(o => o.textContent.startsWith(e.key.toUpperCase()))?.focus();
  };
  document.addEventListener('click', e => { if (!menu.hidden && !wrap.contains(e.target)) close(false); });
  new MutationObserver(sync).observe(sel, { childList: true }); // options are refilled on every render
  sync();
}
document.querySelectorAll('select').forEach(dropdown);

/* ---------- tabs ---------- */
document.querySelectorAll('[data-group=range] .btn').forEach(b => b.classList.toggle('on', b.dataset.v === state.range));
document.querySelectorAll('.tabs[data-group]').forEach(g => g.addEventListener('click', e => {
  const b = e.target.closest('.btn'); if (!b) return;
  g.querySelectorAll('.btn').forEach(x => x.classList.toggle('on', x === b));
  state[g.dataset.group] = b.dataset.v;
  if (g.dataset.group === 'range') store.set('range', b.dataset.v);
  // redraw only what the tab changes; the panel glow is kept for real data refreshes
  ({ filter: () => { $('#idx-row').hidden = state.filter !== 'stock'; renderList(); }, range: () => { renderList(); renderChart(); drawMap(); renderMapList(); }, pfmode: addMode })[g.dataset.group]?.(); // other groups (electricity) handle their own
}));
$('#idx').onchange = e => { // the STK picker and a map click set the same page filter
  const v = e.target.value; state.idx = v;
  if (v === 'ALL STOCKS' || v === 'WATCHLIST') return state.focus ? setFocus(null) : renderList();
  const c = state.lists.find(l => l.n === v)?.c || Object.values(state.meta).find(m => m.tag === v)?.c;
  setFocus((c && foci(c).find(f => f.tags.length === 1 && f.tags[0] === v)) || { key: v, syms: [], tags: [v] });
};
function fillIdx() {
  const names = [...new Set(Object.values(state.market).flatMap(q => q.idx || []))];
  $('#idx').innerHTML = ['ALL STOCKS', 'WATCHLIST', ...names].map(n => `<option${n === state.idx ? ' selected' : ''}>${esc(n)}</option>`).join('');
}
$('#search').oninput = e => { state.query = e.target.value.trim().toUpperCase(); renderList(); };

/* ---------- watchlist, tape, chart ---------- */
function select(sym, back = null) { state.back = back; state.sel = sym; store.set('sel', sym); renderList(); renderChart(); }
function renderList() {
  const hit = ([s, q]) => (state.filter === 'all' || q.kind === state.filter) && F(s, q) &&
    (!state.query || s.includes(state.query) || (q.n || '').includes(state.query));
  const idx = state.focus ? 'FILTER' : state.filter === 'stock' ? state.idx : 'ALL STOCKS', inIdx = s => state.market[s]?.idx?.includes(idx);
  const rows = ['ALL STOCKS', 'WATCHLIST', 'FILTER'].includes(idx) ? Object.entries(state.quotes).filter(hit) : [];
  const more = idx === 'WATCHLIST' || (idx === 'ALL STOCKS' && !state.query) ? [] :
    Object.entries(state.market).filter(e => (idx === 'ALL STOCKS' || idx === 'FILTER' ? !state.quotes[e[0]] : inIdx(e[0])) && hit(e)).map(([s, q]) => [s, state.quotes[s] || q]);
  const LIMIT = idx === 'ALL STOCKS' ? 50 : 1000; // shortcut: a picked index lists in full; a virtual list if that gets slow
  $('#list').innerHTML = [...rows, ...more.slice(0, LIMIT)].map(([s, q]) => {
    const ch = change(q, state.range);
    return `<button class="item${s === state.sel ? ' sel' : ''}" data-s="${esc(s)}">
      <span>${esc(q.n || s)}<br><small title="${esc(state.market[s]?.idx?.join(' · ') || '')}">${esc(s)}${state.market[s]?.idx ? ` · ${esc(state.market[s].idx[0])}` : ''}</small></span><span>${fmt(q.price)}</span><span class="${cls(ch)}">${sign(ch)}</span></button>`;
  }).join('') + (more.length > LIMIT ? `<div class="dim">${more.length - LIMIT} more, keep typing</div>` : '') || '<div class="dim">No match</div>';
}
$('#list').onclick = e => { const b = e.target.closest('.item'); if (b) select(b.dataset.s); };

function renderTape() {
  const html = Object.entries(state.quotes).filter(([s, q]) => F(s, q)).map(([s, q]) => {
    const ch = change(q, '1D');
    return `<span>${esc(q.n || s)} ${fmt(q.price)} <b class="${cls(ch)}">${ch >= 0 ? '▲' : '▼'}${sign(ch)}</b></span>`;
  }).join('');
  $('#tape').innerHTML = html + html; // doubled for a seamless loop
}

function renderChart() {
  const q = Q(state.sel) || Object.values(state.quotes)[0];
  if (!q) return;
  const sym = Q(state.sel) ? state.sel : Object.keys(state.quotes)[0];
  const s = slice(q, state.range), ch = change(q, state.range);
  $('#c-title').textContent = `${q.n || sym} · ${sym} ${q.currency ? '· ' + q.currency : ''}`;
  $('#c-price').textContent = fmt(q.price);
  $('#c-chg').className = cls(ch); $('#c-chg').textContent = `${sign(ch)} ${state.range}`;
  const back = Q(state.back);
  $('#c-back').hidden = !back; if (back) $('#c-back').textContent = `← Back to ${back.n || state.back}`;
  const range = state.range;
  main.set(line(s.t, s.c, i => tlabel(range, s.t[i]), range === '1D' ? q.prev : null));
  $('#detail').innerHTML = q.kind === 'index' ? indexDetail(sym, q) : q.kind === 'fx' ? fxDetail(q) : stockDetail(sym, q);
}
$('#detail').onclick = e => { const b = e.target.closest('.item[data-s]'); if (b) select(b.dataset.s, state.sel); }; // remember the index to go back to
$('#c-back').onclick = () => select(state.back);

/* ---------- under the chart: index holdings, stock key figures, FX policy rates ---------- */
const chg = ch => (ch == null ? '<span class="dim">--</span>' : `<span class="${cls(ch)}">${sign(ch)}</span>`);
function indexDetail(sym, q) {
  const list = state.holdings[sym];
  if (!list) return `<div class="note">No holdings list for ${esc(q.n || sym)} yet. Add its largest holdings to holdings.json.</div>`;
  const max = Math.max(...list.map(h => h[1])), total = list.reduce((t, h) => t + h[1], 0);
  return `<div class="item static cols-h head"><span>Holding</span><span>Weight</span><span>Price</span><span>1D</span></div>` +
    list.map(([s, w, name]) => {
      const m = Q(s) || state.members[s], tag = Q(s) ? 'button' : 'div';
      name ||= m?.n !== s && m?.n; // headline name, ticker underneath; never the ticker twice
      return `<${tag} class="item cols-h${tag === 'div' ? ' static' : ''}" ${tag === 'button' ? `data-s="${esc(s)}"` : ''}>
        <span>${name ? `${esc(name)}<br><small>${esc(s)}</small>` : esc(s)}</span>
        <span class="wbar"><i><b style="width:${(w / max) * 100}%"></b></i>${w.toFixed(1)}%</span>
        <span>${fmt(m?.price)} <small>${esc(m?.currency || '')}</small></span>${chg(m ? pct(m.price, m.prev) : null)}</${tag}>`;
    }).join('') + `<div class="note">Top ${list.length} holdings, ${total.toFixed(0)}% of the index. Weights are approximate (holdings.json).</div>`;
}
function rangeBar(title, [lo, hi], price) {
  const at = hi > lo ? ((price - lo) / (hi - lo)) * 100 : 50;
  return `<div class="stat"><h3>${title}</h3><div class="range"><b style="left:${at}%"></b></div><div><span>${fmt(lo)}</span><span>${fmt(hi)}</span></div></div>`;
}
function stockDetail(sym, q) {
  const st = stats(q);
  const inIdx = Object.entries(state.holdings).flatMap(([i, list]) => list.filter(h => h[0] === sym).map(h => [i, h[1]]))
    .concat((state.market[sym]?.idx || []).filter(n => !(n === 'OMXS30' && state.holdings['^OMX']?.some(h => h[0] === sym))).map(n => [n, null]));
  const all = inIdx.filter(([, w]) => w == null).map(([n]) => n); // whole-market lists, no weight known
  return `<div class="stats">
    ${rangeBar('Day range', st.day, q.price)}${rangeBar('52-week range', st.year, q.price)}
    <div class="stat"><h3>Performance</h3><div class="chips">${Object.entries(st.perf).map(([k, v]) => `<span><small>${k}</small>${chg(v)}</span>`).join('')}
      <span><small>vs 52W high</small>${chg(st.year[1] ? pct(q.price, st.year[1]) : null)}</span></div></div>
    <div class="stat"><h3>Volatility 1Y</h3><span class="v">${st.vol == null ? '--' : st.vol.toFixed(1) + '%'}</span></div>
    <div class="stat"><h3>In indexes</h3>${inIdx.length ? inIdx.filter(([, w]) => w != null).map(([i, w]) =>
      `<div>${esc(state.quotes[i]?.n || i)} <span class="dim">${w.toFixed(1)}%</span></div>`).join('') +
      (all.length ? `<div>${esc(all.join(' · '))}</div>` : '') : '<span class="dim">Not in any index list</span>'}</div>
  </div>`;
}
function fxDetail(q) {
  const R = state.rates.rates || {}, pair = ['USD', q.n];
  const val = c => R[c]?.rate == null ? '--' : `${R[c].label || R[c].rate.toFixed(2)}%`;
  const diff = R.USD?.rate != null && R[q.n]?.rate != null ? R.USD.rate - R[q.n].rate : null;
  return `<div class="stats">${pair.map(c => `<div class="stat"><h3>${esc(c)} · ${esc(R[c]?.bank || 'Unknown bank')}</h3><span class="v">${esc(val(c))}</span></div>`).join('')}
    <div class="stat"><h3>Rate gap USD − ${esc(q.n)}</h3><span class="v ${diff == null ? '' : cls(diff)}">${diff == null ? '--' : `${diff >= 0 ? '+' : ''}${diff.toFixed(2)} pp`}</span></div></div>
    <div class="item static cols4 head" style="margin-top:10px"><span>Currency</span><span style="grid-column:span 2">Central bank</span><span>Policy rate</span></div>` +
    Object.keys(R).map(c => `<div class="item static cols4${pair.includes(c) ? ' sel' : ''}"><span>${esc(c)}</span><span style="grid-column:span 2;font:inherit">${esc(R[c].bank)}</span><span>${esc(val(c))}</span></div>`).join('') +
    `<div class="note">Policy rates as of ${esc(state.rates.asof || '?')}, kept by hand in rates.json.</div>`;
}

/* ---------- page filter: a clicked index (or market list) narrows every panel to it ---------- */
const F = (s, q) => !state.focus || inFocus(state.focus, s, q, state.market, state.holdings);
// what a country offers: its map indexes, its market lists, and ALL <country> when there are several
function foci(country) {
  const list = [...mapIndexes().filter(([s]) => state.meta[s]?.c === country).map(([s, q]) => ({ key: q.n, syms: [s], tags: state.meta[s].tag ? [state.meta[s].tag] : [] })),
    ...state.lists.filter(l => l.c === country).map(l => ({ key: l.n, syms: [], tags: [l.n] }))];
  if (list.length > 1) list.push({ key: `ALL ${country}`, syms: list.flatMap(f => f.syms), tags: list.flatMap(f => f.tags) });
  return list.map(f => ({ ...f, c: country }));
}
// map markers that stay lit: the filter's own indexes, or its country's when it is a market list
const focusMarks = () => state.focus && new Set(state.focus.syms.size ? state.focus.syms : mapIndexes().filter(([s]) => state.meta[s]?.c === state.focus.c).map(([s]) => s));
function setFocus(f) {
  state.focus = f && { ...f, syms: new Set(f.syms), tags: new Set(f.tags), cur: new Set() };
  if (f) {
    const members = Object.entries({ ...state.market, ...state.quotes }).filter(([s, q]) => q.kind !== 'fx' && F(s, q));
    members.forEach(([, q]) => q.currency && state.focus.cur.add(q.currency.toUpperCase())); // GBp -> GBP
    const first = f.syms.find(s => state.quotes[s]) || members.find(([, q]) => q.kind === 'stock')?.[0];
    if (first) { state.sel = first; state.back = null; store.set('sel', first); }
    state.idx = f.tags.length === 1 ? f.tags[0] : 'ALL STOCKS'; // keep the STK picker in step
  } else if (!['ALL STOCKS', 'WATCHLIST'].includes(state.idx)) state.idx = 'ALL STOCKS';
  fillIdx();
  $('#focus').hidden = !f; $('#focus').textContent = f ? `FILTER: ${f.key} ✕` : '';
  $('#focus').title = 'Clear the filter (Esc)';
  render();
}
$('#focus').onclick = () => setFocus(null);
addEventListener('keydown', e => { if (e.key === 'Escape' && state.focus && !e.target.closest('.menu, input, textarea')) setFocus(null); });

/* ---------- world map: wheel to zoom, drag to pan, double-click to reset ---------- */
const MW = LAND[0].length, MH = LAND.length;
const mapCv = $('#map'), mapCtx = mapCv.getContext('2d');
const view = { s: 1, x: 0, y: 0 }; // zoom factor and top-left corner, in map cells
const cellOf = q => [Math.floor(((q.lon + 180) / 360) * MW), Math.floor(((84 - q.lat) / 144) * MH)];
const mapIndexes = () => Object.entries(state.quotes).filter(([, q]) => q.kind === 'index' && q.lat != null);
let blinkOn = true, mapHover = null;
const blinks = q => Math.abs(change(q, state.range)) >= (state.range === '1D' ? 1 : 10); // big movers blink
function clampView() {
  view.s = Math.min(6, Math.max(1, view.s));
  view.x = Math.min(MW - MW / view.s, Math.max(0, view.x));
  view.y = Math.min(MH - MH / view.s, Math.max(0, view.y));
}
function drawMap() {
  const dpr = devicePixelRatio || 1, W = mapCv.clientWidth, H = mapCv.clientHeight;
  mapCv.width = Math.max(1, W * dpr); mapCv.height = Math.max(1, H * dpr);
  const k = (W / MW) * view.s, ctx = mapCtx; // css px per cell
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  const sx = x => (x - view.x) * k, sy = y => (y - view.y) * k, dot = Math.max(1, k * 0.7);
  ctx.fillStyle = 'rgba(95,255,136,.2)';
  const x0 = Math.floor(view.x), y0 = Math.floor(view.y), x1 = Math.ceil(view.x + MW / view.s), y1 = Math.ceil(view.y + MH / view.s);
  for (let y = y0; y < Math.min(MH, y1); y++) for (let x = x0; x < Math.min(MW, x1); x++)
    if (LAND[y][x] === '#') ctx.fillRect(sx(x), sy(y), dot, dot);
  ctx.font = '500 11px Inter, sans-serif';
  const marks = focusMarks();
  for (const [s, q] of mapIndexes()) {
    const [cx, cy] = cellOf(q), ch = change(q, state.range), col = ch >= 0 ? '95,255,136' : '255,92,92', off = marks && !marks.has(s);
    const big = s === mapHover || (blinkOn && !off && blinks(q));
    const a = off ? 0.15 : Math.min(1, 0.45 + Math.abs(ch) / (state.range === '1D' ? 2 : 20)), r = Math.min(7, Math.max(3.5, k * 1.2)) * (big ? 1.5 : 1);
    const px = sx(cx + 0.5), py = sy(cy + 0.5);
    Object.assign(ctx, { fillStyle: `rgba(${col},${a})`, shadowColor: `rgb(${col})`, shadowBlur: big ? 14 : 6 });
    ctx.fillRect(Math.round(px - r), Math.round(py - r), Math.round(2 * r), Math.round(2 * r));
    ctx.shadowBlur = 0;
    if (view.s >= 2 && !off) { ctx.fillStyle = 'rgba(234,255,240,.85)'; ctx.fillText(`${q.n} ${sign(ch)}`, px + r + 4, py + 4); }
  }
}
function mapPoint(e) { // mouse position in map cells
  const r = mapCv.getBoundingClientRect();
  return [view.x + ((e.clientX - r.left) / r.width) * (MW / view.s), view.y + ((e.clientY - r.top) / r.height) * (MH / view.s)];
}
function nearestIndex(e) {
  const [mx, my] = mapPoint(e);
  let best = null, bd = 4 / view.s + 0.8;
  for (const [s, q] of mapIndexes()) {
    const [cx, cy] = cellOf(q), d = Math.hypot(cx + 0.5 - mx, cy + 0.5 - my);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
let drag = null;
mapCv.addEventListener('wheel', e => {
  mapMenu.hidden = true;
  if (view.s <= 1 && e.deltaY > 0) return; // already fully out: let the page scroll on instead of trapping it
  e.preventDefault();
  const [mx, my] = mapPoint(e), s0 = view.s;
  view.s *= Math.exp(-e.deltaY * 0.0015); clampView();
  view.x = mx - (mx - view.x) * (s0 / view.s); view.y = my - (my - view.y) * (s0 / view.s); // keep the point under the cursor
  clampView(); drawMap();
}, { passive: false });
mapCv.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; });
addEventListener('mouseup', () => { if (drag) setTimeout(() => { drag = null; }); });
mapCv.addEventListener('dblclick', () => { Object.assign(view, { s: 1, x: 0, y: 0 }); drawMap(); });
mapCv.addEventListener('mousemove', e => {
  const tip = $('#maptip'), r = mapCv.getBoundingClientRect();
  if (drag && e.buttons) {
    const cell = r.width / (MW / view.s);
    drag.moved ||= Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4;
    view.x = drag.vx - (e.clientX - drag.x) / cell; view.y = drag.vy - (e.clientY - drag.y) / cell;
    clampView(); drawMap(); tip.hidden = true; return;
  }
  const s = nearestIndex(e);
  if (s !== mapHover) { mapHover = s; drawMap(); }
  mapCv.style.cursor = s ? 'pointer' : view.s > 1 ? 'grab' : 'default';
  if (!s) { tip.hidden = true; return; }
  const q = state.quotes[s], ch = change(q, state.range);
  tip.innerHTML = `${esc(q.n)} <b>${fmt(q.price)}</b> <span class="${cls(ch)}">${sign(ch)}</span>`;
  tip.hidden = false;
  tip.style.left = `${Math.min(e.clientX - r.left + 14, r.width - tip.offsetWidth)}px`;
  tip.style.top = `${e.clientY - r.top + 14}px`;
});
mapCv.addEventListener('mouseleave', () => { mapHover = null; $('#maptip').hidden = true; drawMap(); });
mapCv.addEventListener('click', e => {
  mapMenu.hidden = true;
  if (drag?.moved) return;
  const s = nearestIndex(e); if (!s) return;
  blip();
  const c = state.meta[s]?.c, list = c ? foci(c) : [{ key: state.quotes[s].n, syms: [s], tags: [] }];
  if (list.length === 1) return setFocus(state.focus?.key === list[0].key ? null : list[0]); // a second click clears
  showMapMenu(e, list);
});
/* a country with several indexes (Sweden: OMXS30, OMXSPI, First North) gets a pick list at the click */
const mapMenu = $('#mapmenu');
function showMapMenu(e, list) {
  const r = mapCv.getBoundingClientRect();
  mapMenu.list = list;
  mapMenu.innerHTML = list.map((f, i) => `<div role="option" tabindex="-1" data-i="${i}" aria-selected="${state.focus?.key === f.key}">${esc(f.key)}</div>`).join('');
  mapMenu.hidden = false;
  mapMenu.style.left = `${Math.max(4, Math.min(e.clientX - r.left, r.width - mapMenu.offsetWidth - 4))}px`;
  mapMenu.style.top = `${Math.max(4, Math.min(e.clientY - r.top, r.height - mapMenu.offsetHeight - 4))}px`;
  mapMenu.querySelector('[role=option]').focus({ preventScroll: true });
}
mapMenu.onclick = e => { const o = e.target.closest('[role=option]'); if (o) { mapMenu.hidden = true; setFocus(mapMenu.list[o.dataset.i]); } };
mapMenu.onkeydown = e => {
  const list = [...mapMenu.children], i = list.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus(); }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); list[i]?.click(); }
  else if (e.key === 'Escape' || e.key === 'Tab') { mapMenu.hidden = true; document.activeElement.blur(); }
};
document.addEventListener('click', e => { if (!mapMenu.hidden && e.target !== mapCv && !mapMenu.contains(e.target)) mapMenu.hidden = true; });
new ResizeObserver(drawMap).observe(mapCv);
if (!REDUCED) setInterval(() => { blinkOn = !blinkOn; if (mapIndexes().some(([, q]) => blinks(q))) drawMap(); }, 700);

function renderMapList() {
  const marks = focusMarks();
  const rows = mapIndexes().filter(([s]) => !marks || marks.has(s)).map(([s, q]) => [s, q, change(q, state.range)]).sort((a, b) => b[2] - a[2]);
  const max = Math.max(...rows.map(r => Math.abs(r[2])), 0.01);
  $('#maplist').innerHTML = rows.map(([s, q, ch]) => {
    const n = Math.round((Math.abs(ch) / max) * 10);
    return `<button class="item" data-s="${esc(s)}"><span>${esc(q.n)}</span><span class="${cls(ch)}">${'█'.repeat(n)}${'░'.repeat(10 - n)}</span><span class="${cls(ch)}">${sign(ch)}</span></button>`;
  }).join('');
}
$('#maplist').onclick = e => { const b = e.target.closest('.item'); if (b) select(b.dataset.s); };

/* ---------- FX ---------- */
const fxQuotes = () => Object.fromEntries(Object.values(state.quotes).filter(q => q.kind === 'fx').map(q => [q.n, q]));
function rates(field = 'price') {
  const r = { USD: 1 };
  for (const [cur, q] of Object.entries(fxQuotes())) r[cur] = q[field];
  return r;
}
function fillSelect(sel, value, list) {
  sel.innerHTML = list.map(c => `<option${c === value ? ' selected' : ''}>${esc(c)}</option>`).join('');
}
function renderFx() {
  const now = rates(), prev = rates('prev'), curs = Object.keys(now);
  if (!curs.includes(state.from)) state.from = 'USD';
  if (!curs.includes(state.to)) state.to = curs.find(c => c !== state.from) || 'USD';
  // with a page filter, only its currencies are compared (SEK for OMXS30); the saved pick is untouched
  const fc = state.focus ? curs.filter(c => c !== state.from && state.focus.cur.has(c)) : [];
  const to = fc.length && !fc.includes(state.to) ? fc[0] : state.to;
  fillSelect($('#fx-from'), state.from, curs); fillSelect($('#fx-to'), to, curs);
  const amt = Number($('#fx-amt').value) || 0;
  $('#fx-out').textContent = fmt(convert(amt, state.from, to, now));
  const fx = fxQuotes(), y1 = c => c === 'USD' ? null : fx[c].y1;
  $('#fx-table').innerHTML = `<div class="item static cols4 head"><span>1 ${esc(state.from)} IN</span><span>RATE</span><span>1D</span><span>1Y</span></div>` +
    curs.filter(c => c !== state.from && (!fc.length || fc.includes(c))).map(c => {
      const d1 = pct(convert(1, state.from, c, now), convert(1, state.from, c, prev));
      const first = pairSeries(y1(state.from), y1(c))[0]; // 1 FROM in C, one year ago
      const yr = first ? pct(convert(1, state.from, c, now), first.v) : 0;
      return `<button class="item cols4${c === to ? ' sel' : ''}" data-c="${esc(c)}"><span>${esc(c)}</span><span>${fmt(convert(1, state.from, c, now))}</span><span class="${cls(d1)}">${sign(d1)}</span><span class="${cls(yr)}">${sign(yr)}</span></button>`;
    }).join('');
  // pair history: 1 FROM in TO over 1Y
  const pair = pairSeries(y1(state.from), y1(to)), dates = pair.map(r => r.date);
  $('#fx-label').textContent = `${state.from}/${to} · 1Y`;
  fxPlot.set(line(dates, pair.map(r => r.v), i => dates[i]));
}
$('#fx-from').onchange = e => { state.from = e.target.value; store.set('from', state.from); renderFx(); renderPortfolio(); };
$('#fx-to').onchange = e => { state.to = e.target.value; store.set('to', state.to); renderFx(); };
$('#fx-amt').oninput = renderFx;
$('#fx-table').onclick = e => { const b = e.target.closest('.item[data-c]'); if (b) { state.to = b.dataset.c; store.set('to', state.to); renderFx(); } };

/* ---------- portfolio ---------- */
function renderPortfolio() {
  const now = rates(), curs = Object.keys(now);
  if (!curs.includes(state.base)) state.base = 'USD';
  fillSelect($('#pf-base'), state.base, curs);
  const all = parsePortfolio(state.pf).holdings, holdings = all.filter(h => Q(h.sym) ? F(h.sym, Q(h.sym)) : !state.focus);
  if (!holdings.length) {
    $('#pf-sum').innerHTML = `<span class="dim">${all.length ? `No holdings in ${esc(state.focus.key)}.` : 'No holdings yet. Press + Add stock, Import / edit or Load CSV.'}</span>`;
    $('#pf-table').innerHTML = ''; pfPlot.set(null); return;
  }
  const { rows: valued, total, day, pl } = valuePortfolio(holdings, { ...state.market, ...state.quotes }, state.base, now);
  const rowsHtml = valued.map(({ h, q, value, gain, missing }) => {
    if (missing) {
      return `<div class="item static cols6"><span>${esc(h.sym)}</span><span>${h.shares}</span><span class="neg">${missing}</span><span></span><span></span><span></span></div>`;
    }
    const dch = change(q, '1D');
    return `<button class="item cols6" data-s="${esc(h.sym)}"><span>${esc(h.sym)}</span><span>${h.shares}</span><span>${fmt(q.price)}</span><span>${fmt(value)}</span><span class="${cls(dch)}">${sign(dch)}</span><span class="${gain == null ? 'dim' : cls(gain)}">${gain == null ? '--' : fmt(gain)}</span></button>`;
  });
  $('#pf-table').innerHTML = `<div class="item static cols6 head"><span>SYM</span><span>QTY</span><span>PRICE</span><span>VALUE</span><span>1D</span><span>P/L</span></div>${rowsHtml.join('')}`;
  const dayPct = pct(total, total - day);
  $('#pf-sum').innerHTML = `<span class="big">${fmt(total)} ${esc(state.base)}</span>
    <span class="${cls(day)}">DAY ${fmt(day)} (${sign(dayPct)})</span>
    ${pl != null ? `<span class="${cls(pl)}">P/L ${fmt(pl)}</span>` : ''}`;
  // shortcut: history uses today's FX rates for every day; use historical FX if currency moves matter.
  const tracked = valued.filter(r => !r.missing), rows = align(tracked.map(r => r.q.y1)), dates = rows.map(r => r.date);
  pfPlot.set(line(dates, rows.map(r => r.values.reduce((s, v, i) => s + v * tracked[i].h.shares * tracked[i].k, 0)), i => dates[i]));
}
$('#pf-table').onclick = e => { const b = e.target.closest('.item[data-s]'); if (b) select(b.dataset.s); };
$('#pf-base').onchange = e => { state.base = e.target.value; store.set('base', state.base); renderPortfolio(); };
$('#pf-edit').onclick = () => { $('#pf-editor').hidden = !$('#pf-editor').hidden; $('#pf-text').value = state.pf; };
function savePortfolio(text) {
  const { errors } = parsePortfolio(text);
  $('#pf-err').textContent = errors.length ? `SKIPPED ${errors.join(' | ')}` : '';
  state.pf = text; store.set('pf', text); renderPortfolio();
}
/* + Add stock: one holding at a time; a purchase date is turned into that day's close */
function addMode() {
  const el = $('#pf-when'), date = state.pfmode === 'date';
  el.value = ''; el.type = date ? 'date' : 'number';
  el.placeholder = date ? '' : 'Total paid'; el.setAttribute('aria-label', date ? 'Purchase date' : 'Total paid, in the stock\'s currency');
}
$('#pf-add').onclick = () => {
  const f = $('#pf-addform'); f.hidden = !f.hidden; $('#pf-add').setAttribute('aria-expanded', !f.hidden);
  if (!f.hidden) $('#pf-sym').focus();
};
/* ticker suggestions in the dashboard's own menu style (a native <datalist> popup can't be styled) */
const symIn = $('#pf-sym'), symMenu = $('#pf-syms');
const symOpts = () => [...symMenu.querySelectorAll('[role=option]')];
const symShow = open => { symMenu.hidden = !open; symIn.setAttribute('aria-expanded', open); };
const symPick = v => { symIn.value = v; symShow(false); $('#pf-qty').focus(); };
symIn.oninput = () => {
  const t = symIn.value.trim().toUpperCase();
  const hits = t ? Object.entries({ ...state.quotes, ...state.market }).filter(([s, q]) => q.kind === 'stock' && (s.includes(t) || (q.n || '').toUpperCase().includes(t))).slice(0, 8) : [];
  symMenu.innerHTML = hits.map(([s, q]) => `<div role="option" tabindex="-1" data-v="${esc(s)}">${esc(q.n || s)} <small class="dim">${esc(s)}</small></div>`).join('');
  symShow(hits.length > 0);
};
symIn.onkeydown = e => { if (e.key === 'ArrowDown' && !symMenu.hidden) { e.preventDefault(); symOpts()[0]?.focus(); } else if (e.key === 'Escape') symShow(false); };
symMenu.onclick = e => { const o = e.target.closest('[role=option]'); if (o) symPick(o.dataset.v); };
symMenu.onkeydown = e => {
  const list = symOpts(), i = list.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); (e.key === 'ArrowUp' && i === 0 ? symIn : list[Math.min(i + (e.key === 'ArrowDown' ? 1 : -1), list.length - 1)]).focus(); }
  else if (e.key === 'Enter') { e.preventDefault(); if (list[i]) symPick(list[i].dataset.v); }
  else if (e.key === 'Escape') { symShow(false); symIn.focus(); }
};
document.addEventListener('click', e => { if (!symMenu.parentNode.contains(e.target)) symShow(false); });
$('#pf-addform').onsubmit = e => {
  e.preventDefault();
  const sym = $('#pf-sym').value.trim().toUpperCase(), qty = Number($('#pf-qty').value), when = $('#pf-when').value, q = Q(sym);
  const err = m => { $('#pf-adderr').textContent = m; };
  if (!sym || /[,;\s]/.test(sym) || !(qty > 0)) return err('Enter a ticker and a quantity above 0.');
  let cost = null;
  if (when && state.pfmode === 'date') {
    cost = closeOn(q, when);
    if (cost == null) return err(q ? 'No price for that date (only the last year is available).' : `${sym} has no price data. Add it to symbols.json, or enter the total paid.`);
  } else if (when) {
    if (!(Number(when) >= 0)) return err('Enter the total paid as a number.');
    cost = (Number(when) / qty) * (MINOR[q?.currency] ? 100 : 1); // London prices are in pence
  }
  err('');
  savePortfolio(`${state.pf.trimEnd()}${state.pf.trim() ? '\n' : ''}${sym},${qty}${cost == null ? '' : `,${+cost.toFixed(4)}`}`);
  e.target.reset(); addMode(); $('#pf-sym').focus();
};
$('#pf-save').onclick = () => savePortfolio($('#pf-text').value);
$('#pf-file').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const text = await f.text();
  $('#pf-text').value = text; $('#pf-editor').hidden = false; savePortfolio(text); e.target.value = '';
};

/* ---------- data ---------- */
// Random-walk data so the page works before the first fetch; always labelled DEMO.
function demoData(symbols) {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  const walk = (n, start, vol) => { let v = start; return Array.from({ length: n }, () => (v *= 1 + rnd() * vol)); };
  const nowS = Math.floor(Date.now() / 1000), quotes = {};
  for (const [kind, key] of [['index', 'indexes'], ['stock', 'stocks'], ['fx', 'fx']]) {
    for (const e of symbols[key] || []) {
      const start = kind === 'fx' ? 1 + Math.abs(rnd()) * 10 : 100 + Math.abs(rnd()) * 400;
      const y = walk(252, start, 0.03), d = walk(78, y[y.length - 1], 0.004);
      quotes[e.s] = { ...e, kind, currency: kind === 'fx' ? e.n : 'USD', price: d[d.length - 1], prev: y[y.length - 1],
        y1: { t: y.map((_, i) => nowS - (251 - i) * 86400), c: y }, d1: { t: d.map((_, i) => nowS - (77 - i) * 300), c: d } };
      delete quotes[e.s].s;
    }
  }
  return quotes;
}

async function load() {
  if (!state.rates.rates) { // hand-kept reference files, loaded once
    const get = f => fetch(f).then(r => r.json()).catch(() => ({}));
    let syms;
    [state.holdings, state.rates, syms] = await Promise.all([get('holdings.json'), get('rates.json'), get('symbols.json')]);
    delete state.holdings._note;
    state.meta = Object.fromEntries((syms.indexes || []).map(e => [e.s, e])); state.lists = syms.lists || [];
  }
  try {
    const r = await fetch('data/quotes.json', { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const data = await r.json();
    const changed = JSON.stringify(Object.keys(data.quotes)) !== JSON.stringify(Object.keys(state.quotes)) || data.generated !== state.generated;
    Object.assign(state, { quotes: data.quotes, members: data.members || {}, demo: false, generated: data.generated });
    const age = (Date.now() - new Date(data.generated)) / 60000;
    $('#status').innerHTML = `Yahoo Finance · updated ${new Date(data.generated).toLocaleString('en-GB', { hour12: false })}` +
      (age > 120 ? ' <span class="neg">stale</span>' : '') + (data.failed?.length ? ` <span class="dim">(${data.failed.length} missing)</span>` : '');
    const m = await fetch('data/market.json').then(r => (r.ok ? r.json() : null)).catch(() => null);
    const mChanged = m && m.generated !== state.marketGenerated;
    if (mChanged) {
      Object.assign(state, { market: m.quotes, marketGenerated: m.generated });
      fillIdx();
    }
    if (changed || mChanged) { render(); document.querySelectorAll('#v-mk .panel').forEach(p => p.classList.add('glitch')); }
  } catch {
    if (state.demo || state.generated) return; // keep real data through a failed refresh
    state.quotes = demoData(await (await fetch('symbols.json')).json()); state.demo = true;
    for (const [s] of Object.values(state.holdings).flat()) { // demo prices for index holdings
      const p = 20 + ((s.length * 37 + s.charCodeAt(0) * 13) % 400);
      state.members[s] ||= { n: s, currency: 'USD', price: p, prev: p * (1 + ((s.charCodeAt(1) % 7) - 3) / 100) };
    }
    $('#status').innerHTML = '<span class="neg">Demo data, no feed.</span> <span class="dim">Run scripts/fetch.py</span>';
    render();
  }
}

function render() { renderList(); renderTape(); renderChart(); drawMap(); renderMapList(); renderFx(); renderPortfolio(); }

/* ---------- views: markets and electricity share one page; #el in the URL picks electricity ---------- */
function showView() {
  const v = location.hash === '#el' ? 'el' : 'mk';
  document.querySelectorAll('[data-for]').forEach(e => { e.hidden = e.dataset.for !== v; });
  document.querySelectorAll('#views .btn').forEach(b => { const on = b.dataset.view === v; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
  document.title = v === 'el' ? 'PIXEL-TERMINAL · ELECTRICITY' : 'PIXEL-TERMINAL';
  if (v === 'el') import('./el.js'); // loaded on first visit only
}
addEventListener('hashchange', showView);
showView();

/* ---------- clock, cursor-lit background, boot ---------- */
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('en-GB', { hour12: false }); }, 1000);
document.querySelectorAll('.panel').forEach(p => p.addEventListener('animationend', e => { if (e.animationName === 'refresh') p.classList.remove('glitch'); }));

if (!REDUCED) { // the background (dot grid + glow) follows the cursor; panels stay still
  let tx = innerWidth / 2, ty = innerHeight / 3, x = tx, y = ty;
  let running = false;
  addEventListener('mousemove', e => { tx = e.clientX; ty = e.clientY; if (!running) { running = true; requestAnimationFrame(tick); } });
  function tick() {
    x += (tx - x) * 0.12; y += (ty - y) * 0.12;
    const s = document.body.style;
    s.setProperty('--gx', `${x}px`); s.setProperty('--gy', `${y}px`);
    s.setProperty('--bx', `${((x / innerWidth) - 0.5) * -24}px`); s.setProperty('--by', `${((y / innerHeight) - 0.5) * -24}px`);
    // stop once caught up: these vars restyle the whole page and re-blur every panel
    if (Math.abs(tx - x) + Math.abs(ty - y) > 0.5) requestAnimationFrame(tick); else running = false;
  }
}

const boot = $('#boot');
const endBoot = () => boot.classList.add('gone');
boot.onclick = endBoot;
if (REDUCED) endBoot();
else {
  const lines = ['PIXEL_TERMINAL', 'Connecting to market feed…', 'Ready'];
  let i = 0;
  const step = () => { boot.innerHTML += `<div>${lines[i++]}</div>`; if (i < lines.length) setTimeout(step, 180); else setTimeout(endBoot, 350); };
  step();
}

load();
setInterval(load, 5 * 60 * 1000);
