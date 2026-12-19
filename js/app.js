import { slice, change, convert, parsePortfolio, align, pct } from './lib.js';
import { LAND } from './worldmap.js';

const $ = s => document.querySelector(s);
const G = '#33ff66', G2 = '#1fae45', G3 = '#0d4d1f', NEG = '#ff4d4d';
const PX = 2; // screen pixels per canvas pixel
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = v => v == null || !isFinite(v) ? '--' :
  v.toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) < 10 ? 4 : 2, minimumFractionDigits: 2 });
const sign = v => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
const cls = v => (v >= 0 ? 'pos' : 'neg');
const store = { get: (k, d) => localStorage.getItem(`pt.${k}`) ?? d, set: (k, v) => localStorage.setItem(`pt.${k}`, v) };

const state = {
  quotes: {}, demo: false, filter: 'all', query: '', range: '1Y', mapRange: '1D',
  sel: store.get('sel', '^GSPC'), from: store.get('from', 'USD'), to: store.get('to', 'EUR'),
  base: store.get('base', 'USD'), pf: store.get('pf', ''),
};

/* ---------- sound: square-wave arpeggio on every click ---------- */
let ac, sound = store.get('snd', 'on') === 'on';
function blip(notes = [660, 990, 1320, 1980]) {
  if (!sound) return;
  ac ||= new AudioContext();
  const t = ac.currentTime;
  notes.forEach((f, i) => {
    const o = ac.createOscillator(), g = ac.createGain(), s = t + i * 0.035;
    o.type = 'square'; o.frequency.setValueAtTime(f, s);
    g.gain.setValueAtTime(0.05, s); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.07);
    o.connect(g).connect(ac.destination); o.start(s); o.stop(s + 0.08);
  });
}
document.addEventListener('click', e => {
  const el = e.target.closest('button, .btn, select, canvas');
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

/* ---------- pixel plot ---------- */
class Plot {
  constructor(cv, label = (t, v) => fmt(v)) {
    this.cv = cv; this.ctx = cv.getContext('2d'); this.t = []; this.c = []; this.hx = null; this.label = label;
    cv.addEventListener('mousemove', e => {
      const r = cv.getBoundingClientRect();
      this.hx = Math.floor((e.clientX - r.left) / PX); this.draw(1);
    });
    cv.addEventListener('mouseleave', () => { this.hx = null; this.draw(1); });
    new ResizeObserver(() => this.draw(1)).observe(cv);
  }
  set(t, c, base = null) {
    this.t = t; this.c = c; this.base = base;
    if (REDUCED) return this.draw(1);
    const t0 = performance.now();
    const step = now => { const p = Math.min(1, (now - t0) / 600); this.draw(p); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  draw(p) {
    const { cv, ctx, c } = this;
    const W = cv.width = Math.max(10, Math.floor(cv.clientWidth / PX));
    const H = cv.height = Math.max(10, Math.floor(cv.clientHeight / PX));
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = G3; // dotted grid
    for (let y = 4; y < H; y += 12) for (let x = 0; x < W; x += 3) ctx.fillRect(x, y, 1, 1);
    for (let x = 6; x < W; x += 24) for (let y = 0; y < H; y += 3) ctx.fillRect(x, y, 1, 1);
    if (c.length < 2) {
      ctx.fillStyle = G2; ctx.font = '8px "Press Start 2P"'; ctx.fillText('NO DATA', 4, 14); return;
    }
    const lo = Math.min(...c), hi = Math.max(...c), pad = (hi - lo) * 0.08 || 1;
    const top = 12, bot = H - 4;
    const X = i => Math.round((i * (W - 1)) / (c.length - 1));
    const Y = v => Math.round(bot - ((v - lo + pad) / (hi - lo + 2 * pad)) * (bot - top));
    const up = c[c.length - 1] >= (this.base ?? c[0]);
    const col = up ? G : NEG, maxX = Math.floor((W - 1) * p);
    if (this.base != null && this.base > lo - pad && this.base < hi + pad) { // previous-close line
      ctx.fillStyle = G2; const by = Y(this.base);
      for (let x = 0; x < W; x += 4) ctx.fillRect(x, by, 2, 1);
    }
    // line (Bresenham between points) + dithered area underneath
    const ys = new Array(W).fill(null);
    for (let i = 1; i < c.length; i++) {
      let x0 = X(i - 1), y0 = Y(c[i - 1]); const x1 = X(i), y1 = Y(c[i]);
      const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      for (;;) {
        if (x0 <= maxX) { ctx.fillStyle = col; ctx.fillRect(x0, y0, 1, 1); if (ys[x0] == null || y0 < ys[x0]) ys[x0] = y0; }
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += 1; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    }
    ctx.fillStyle = up ? 'rgba(51,255,102,.35)' : 'rgba(255,77,77,.35)';
    ys.forEach((y, x) => { if (y != null) for (let yy = y + 2; yy < H; yy++) if ((x + yy) % 2 === 0) ctx.fillRect(x, yy, 1, 1); });
    ctx.font = '8px "Press Start 2P"'; ctx.fillStyle = G2;
    ctx.fillText(fmt(hi), 2, 9); ctx.fillText(fmt(lo), 2, H - 2);
    if (this.hx != null && p === 1) { // crosshair readout
      const i = Math.max(0, Math.min(c.length - 1, Math.round((this.hx / (W - 1)) * (c.length - 1)))), x = X(i), y = Y(c[i]);
      ctx.fillStyle = G2; for (let yy = 0; yy < H; yy += 2) ctx.fillRect(x, yy, 1, 1);
      ctx.fillStyle = '#fff'; ctx.fillRect(x - 1, y - 1, 3, 3);
      const txt = this.label(this.t[i], c[i]), w = ctx.measureText(txt).width + 6;
      const tx = Math.min(Math.max(0, x - w / 2), W - w);
      ctx.fillStyle = '#020a04'; ctx.fillRect(tx, 0, w, 11); ctx.fillStyle = G; ctx.fillText(txt, tx + 3, 9);
    }
  }
}
const tlabel = range => (t, v) => {
  const d = new Date(t * 1000);
  return `${range === '1D' ? d.toTimeString().slice(0, 5) : d.toISOString().slice(0, 10)} ${fmt(v)}`;
};
const main = new Plot($('#chart')), fxPlot = new Plot($('#fx-chart')), pfPlot = new Plot($('#pf-chart'));

/* ---------- tabs ---------- */
document.querySelectorAll('.tabs').forEach(g => g.addEventListener('click', e => {
  const b = e.target.closest('.btn'); if (!b) return;
  g.querySelectorAll('.btn').forEach(x => x.classList.toggle('on', x === b));
  state[{ filter: 'filter', range: 'range', maprange: 'mapRange' }[g.dataset.group]] = b.dataset.v;
  g.closest('.panel').classList.remove('glitch'); void g.offsetWidth; g.closest('.panel').classList.add('glitch');
  render();
}));
$('#search').oninput = e => { state.query = e.target.value.trim().toUpperCase(); renderList(); };

/* ---------- watchlist, tape, chart ---------- */
function select(sym) { state.sel = sym; store.set('sel', sym); renderList(); renderChart(); }
function renderList() {
  const rows = Object.entries(state.quotes).filter(([s, q]) =>
    (state.filter === 'all' || q.kind === state.filter) &&
    (!state.query || s.includes(state.query) || (q.n || '').includes(state.query)));
  $('#list').innerHTML = rows.map(([s, q]) => {
    const ch = change(q, state.range);
    return `<button class="item${s === state.sel ? ' sel' : ''}" data-s="${esc(s)}">
      <span>${esc(q.n || s)}<br><small>${esc(s)}</small></span><span>${fmt(q.price)}</span><span class="${cls(ch)}">${sign(ch)}</span></button>`;
  }).join('') || '<div class="dim">NO MATCH</div>';
}
$('#list').onclick = e => { const b = e.target.closest('.item'); if (b) select(b.dataset.s); };

function renderTape() {
  const html = Object.entries(state.quotes).map(([s, q]) => {
    const ch = change(q, '1D');
    return `<span>${esc(q.n || s)} ${fmt(q.price)} <b class="${cls(ch)}">${ch >= 0 ? '▲' : '▼'}${sign(ch)}</b></span>`;
  }).join('');
  $('#tape').innerHTML = html + html; // doubled for a seamless loop
}

function renderChart() {
  const q = state.quotes[state.sel] || Object.values(state.quotes)[0];
  if (!q) return;
  const sym = state.quotes[state.sel] ? state.sel : Object.keys(state.quotes)[0];
  const s = slice(q, state.range), ch = change(q, state.range);
  $('#c-title').textContent = `> ${q.n || sym} [${sym}] ${q.currency || ''}`;
  $('#c-price').textContent = fmt(q.price);
  $('#c-chg').className = cls(ch); $('#c-chg').textContent = `${sign(ch)} ${state.range}`;
  main.label = tlabel(state.range);
  main.set(s.t, s.c, state.range === '1D' ? q.prev : null);
}

/* ---------- world map ---------- */
const MW = LAND[0].length, MH = LAND.length, CELL = 3;
const mapCv = $('#map'), mapCtx = mapCv.getContext('2d');
mapCv.width = MW * CELL; mapCv.height = MH * CELL;
const cellOf = q => [Math.floor(((q.lon + 180) / 360) * MW), Math.floor(((84 - q.lat) / 144) * MH)];
let blinkOn = true, mapHover = null;
function drawMap() {
  mapCtx.clearRect(0, 0, mapCv.width, mapCv.height);
  mapCtx.fillStyle = G3;
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (LAND[y][x] === '#') mapCtx.fillRect(x * CELL, y * CELL, 2, 2);
  for (const [s, q] of mapIndexes()) {
    const [cx, cy] = cellOf(q), ch = change(q, state.mapRange);
    const a = Math.min(1, 0.35 + Math.abs(ch) / (state.mapRange === '1D' ? 2 : 20));
    mapCtx.fillStyle = ch >= 0 ? `rgba(51,255,102,${a})` : `rgba(255,77,77,${a})`;
    const big = s === mapHover || (blinkOn && Math.abs(ch) >= (state.mapRange === '1D' ? 1 : 10));
    const r = big ? 2 : 1;
    mapCtx.fillRect((cx - r) * CELL, (cy - r) * CELL, (2 * r + 1) * CELL - 1, (2 * r + 1) * CELL - 1);
  }
}
const mapIndexes = () => Object.entries(state.quotes).filter(([, q]) => q.kind === 'index' && q.lat != null);
function nearestIndex(e) {
  const r = mapCv.getBoundingClientRect();
  const mx = ((e.clientX - r.left) / r.width) * MW, my = ((e.clientY - r.top) / r.height) * MH;
  let best = null, bd = 4;
  for (const [s, q] of mapIndexes()) {
    const [cx, cy] = cellOf(q), d = Math.hypot(cx + 0.5 - mx, cy + 0.5 - my);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
mapCv.addEventListener('mousemove', e => {
  const s = nearestIndex(e), tip = $('#maptip');
  if (s !== mapHover) { mapHover = s; drawMap(); }
  if (!s) { tip.hidden = true; return; }
  const q = state.quotes[s], ch = change(q, state.mapRange), r = mapCv.getBoundingClientRect();
  tip.innerHTML = `${esc(q.n)} ${fmt(q.price)} <span class="${cls(ch)}">${sign(ch)}</span>`;
  tip.hidden = false;
  tip.style.left = `${Math.min(e.clientX - r.left + 12, r.width - tip.offsetWidth)}px`;
  tip.style.top = `${e.clientY - r.top + 12}px`;
});
mapCv.addEventListener('mouseleave', () => { mapHover = null; $('#maptip').hidden = true; drawMap(); });
mapCv.addEventListener('click', e => { const s = nearestIndex(e); if (s) select(s); });
if (!REDUCED) setInterval(() => { blinkOn = !blinkOn; drawMap(); }, 600);

function renderMapList() {
  const rows = mapIndexes().map(([s, q]) => [s, q, change(q, state.mapRange)]).sort((a, b) => b[2] - a[2]);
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
  fillSelect($('#fx-from'), state.from, curs); fillSelect($('#fx-to'), state.to, curs);
  const amt = Number($('#fx-amt').value) || 0;
  $('#fx-out').textContent = fmt(convert(amt, state.from, state.to, now));
  const fx = fxQuotes(), y1 = c => c === 'USD' ? null : fx[c].y1;
  $('#fx-table').innerHTML = `<div class="item static cols4 head"><span>1 ${esc(state.from)} IN</span><span>RATE</span><span>1D</span><span>1Y</span></div>` +
    curs.filter(c => c !== state.from).map(c => {
      const d1 = pct(convert(1, state.from, c, now), convert(1, state.from, c, prev));
      const [a, b] = [y1(state.from), y1(c)];
      const first = align([a, b].filter(Boolean))[0];
      let yr = 0;
      if (first) { // value of 1 FROM in C, one year ago
        const v = first.values; let i = 0;
        const fr = a ? v[i++] : 1, to = b ? v[i] : 1;
        yr = pct(convert(1, state.from, c, now), to / fr);
      }
      return `<button class="item cols4${c === state.to ? ' sel' : ''}" data-c="${esc(c)}"><span>${esc(c)}</span><span>${fmt(convert(1, state.from, c, now))}</span><span class="${cls(d1)}">${sign(d1)}</span><span class="${cls(yr)}">${sign(yr)}</span></button>`;
    }).join('');
  // pair history: 1 FROM in TO over 1Y
  const parts = [y1(state.from), y1(state.to)];
  const rows = align(parts.filter(Boolean));
  const series = rows.map(r => { let i = 0; const fr = parts[0] ? r.values[i++] : 1, to = parts[1] ? r.values[i] : 1; return to / fr; });
  $('#fx-label').textContent = `${state.from}/${state.to} · 1Y`;
  fxPlot.label = (t, v) => `${t} ${fmt(v)}`;
  fxPlot.set(rows.map(r => r.date), series);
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
  const { holdings } = parsePortfolio(state.pf);
  if (!holdings.length) {
    $('#pf-sum').innerHTML = '<span class="dim">NO HOLDINGS. PRESS IMPORT / EDIT OR LOAD CSV.</span>';
    $('#pf-table').innerHTML = ''; pfPlot.set([], []); return;
  }
  let total = 0, day = 0, pl = 0, plKnown = false;
  const tracked = [];
  const rowsHtml = holdings.map(h => {
    const q = state.quotes[h.sym];
    const toBase = v => convert(v, q.currency || 'USD', state.base, now);
    if (!q || toBase(1) == null) {
      return `<div class="item static cols6"><span>${esc(h.sym)}</span><span>${h.shares}</span><span class="neg">${q ? 'NO FX' : 'NO DATA'}</span><span></span><span></span><span></span></div>`;
    }
    const value = toBase(h.shares * q.price), dch = change(q, '1D');
    const gain = h.cost != null ? toBase(h.shares * (q.price - h.cost)) : null;
    total += value; day += toBase(h.shares * (q.price - q.prev));
    if (gain != null) { pl += gain; plKnown = true; }
    tracked.push({ h, q, k: toBase(1) });
    return `<button class="item cols6" data-s="${esc(h.sym)}"><span>${esc(h.sym)}</span><span>${h.shares}</span><span>${fmt(q.price)}</span><span>${fmt(value)}</span><span class="${cls(dch)}">${sign(dch)}</span><span class="${gain == null ? 'dim' : cls(gain)}">${gain == null ? '--' : fmt(gain)}</span></button>`;
  });
  $('#pf-table').innerHTML = `<div class="item static cols6 head"><span>SYM</span><span>QTY</span><span>PRICE</span><span>VALUE</span><span>1D</span><span>P/L</span></div>${rowsHtml.join('')}`;
  const dayPct = pct(total, total - day);
  $('#pf-sum').innerHTML = `<span class="big">${fmt(total)} ${esc(state.base)}</span>
    <span class="${cls(day)}">DAY ${fmt(day)} (${sign(dayPct)})</span>
    ${plKnown ? `<span class="${cls(pl)}">P/L ${fmt(pl)}</span>` : ''}`;
  // shortcut: history uses today's FX rates for every day; use historical FX if currency moves matter.
  const rows = align(tracked.map(x => x.q.y1));
  pfPlot.label = (t, v) => `${t} ${fmt(v)}`;
  pfPlot.set(rows.map(r => r.date), rows.map(r => r.values.reduce((s, v, i) => s + v * tracked[i].h.shares * tracked[i].k, 0)));
}
$('#pf-table').onclick = e => { const b = e.target.closest('.item[data-s]'); if (b) select(b.dataset.s); };
$('#pf-base').onchange = e => { state.base = e.target.value; store.set('base', state.base); renderPortfolio(); };
$('#pf-edit').onclick = () => { $('#pf-editor').hidden = !$('#pf-editor').hidden; $('#pf-text').value = state.pf; };
function savePortfolio(text) {
  const { errors } = parsePortfolio(text);
  $('#pf-err').textContent = errors.length ? `SKIPPED ${errors.join(' | ')}` : '';
  state.pf = text; store.set('pf', text); renderPortfolio();
}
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
  try {
    const r = await fetch('data/quotes.json', { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const data = await r.json();
    const changed = JSON.stringify(Object.keys(data.quotes)) !== JSON.stringify(Object.keys(state.quotes)) || data.generated !== state.generated;
    Object.assign(state, { quotes: data.quotes, demo: false, generated: data.generated });
    const age = (Date.now() - new Date(data.generated)) / 60000;
    $('#status').innerHTML = `FEED: YAHOO FINANCE · UPDATED ${new Date(data.generated).toLocaleString('en-GB', { hour12: false })}` +
      (age > 120 ? ' <span class="neg">STALE</span>' : '') + (data.failed?.length ? ` <span class="dim">(${data.failed.length} MISSING)</span>` : '');
    if (changed) { render(); document.querySelectorAll('.panel').forEach(p => p.classList.add('glitch')); }
  } catch {
    if (state.demo) return;
    state.quotes = demoData(await (await fetch('symbols.json')).json()); state.demo = true;
    $('#status').innerHTML = '<span class="neg">DEMO DATA - NO FEED.</span> <span class="dim">RUN scripts/fetch.py</span>';
    render();
  }
}

function render() { renderList(); renderTape(); renderChart(); drawMap(); renderMapList(); renderFx(); renderPortfolio(); }

/* ---------- clock, cursor effects, boot ---------- */
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('en-GB', { hour12: false }); }, 1000);
document.querySelectorAll('.panel').forEach(p => p.addEventListener('animationend', () => p.classList.remove('glitch')));

if (!REDUCED) {
  const dots = Array.from({ length: 6 }, () => $('#trail').appendChild(document.createElement('i')));
  const pos = dots.map(() => ({ x: -20, y: -20 }));
  let mx = -20, my = -20, hovered = null;
  document.addEventListener('mousemove', e => {
    mx = e.clientX; my = e.clientY;
    const p = e.target.closest('.panel');
    if (hovered && hovered !== p) hovered.style.transform = '';
    hovered = p;
    if (p) {
      const r = p.getBoundingClientRect(), dx = (mx - r.left) / r.width - 0.5, dy = (my - r.top) / r.height - 0.5;
      p.style.setProperty('--mx', `${mx - r.left}px`); p.style.setProperty('--my', `${my - r.top}px`);
      p.style.transform = `perspective(1200px) rotateY(${dx * 2}deg) rotateX(${-dy * 2}deg)`;
    }
  });
  (function tick() {
    pos.forEach((d, i) => {
      const lead = i ? pos[i - 1] : { x: mx, y: my };
      d.x += (lead.x - d.x) * 0.45; d.y += (lead.y - d.y) * 0.45;
      // snap to an 8px grid for the pixel look
      dots[i].style.transform = `translate(${Math.round(d.x / 8) * 8 + 8}px, ${Math.round(d.y / 8) * 8 + 8}px)`;
      dots[i].style.opacity = String(0.7 - i * 0.1);
    });
    requestAnimationFrame(tick);
  })();
}

const boot = $('#boot');
const endBoot = () => boot.classList.add('gone');
boot.onclick = endBoot;
if (REDUCED) endBoot();
else {
  const lines = ['PIXEL-TERMINAL BIOS v1.0', 'MEM CHECK ........ 640K OK', 'LINK: YAHOO FINANCE', 'LOADING MARKET FEED ...', 'READY_'];
  let i = 0;
  const step = () => { boot.textContent += `${lines[i++]}\n`; if (i < lines.length) setTimeout(step, 220); else setTimeout(endBoot, 400); };
  step();
}

load();
setInterval(load, 5 * 60 * 1000);
