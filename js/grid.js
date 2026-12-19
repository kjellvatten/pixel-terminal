// European power flow map on the electricity view: land as pixel dots, a node per country (per zone in Sweden),
// a line per border with dots running in the net direction. Hover for both directions and the net; click to chart it.
// Wheel zooms, drag pans, double-click resets, like the markets map.
import { EU, BOX } from './europemap.js';
import { gridBorders, borderEnergy } from './lib.js';
import { chart } from './chart.js';
import { blip } from './app.js';

const $ = s => document.querySelector(s);
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const NODES = { // [lon, lat, name]; placed near each area's middle, nudged apart where neighbours crowd
  SE1: [20.3, 66.6, 'SE1 Luleå'], SE2: [16.2, 63.2, 'SE2 Sundsvall'], SE3: [15.3, 59.4, 'SE3 Stockholm'], SE4: [13.9, 56.2, 'SE4 Malmö'],
  NO: [9.0, 61.3, 'Norway'], FI: [26.2, 62.6, 'Finland'], DK: [9.4, 56.1, 'Denmark'], EE: [25.6, 58.7, 'Estonia'],
  LV: [25.3, 56.9, 'Latvia'], LT: [23.8, 55.3, 'Lithuania'], PL: [19.4, 52.1, 'Poland'], DE: [10.4, 51.0, 'Germany'],
  NL: [5.6, 52.4, 'Netherlands'], BE: [4.5, 50.6, 'Belgium'], LU: [6.1, 49.6, 'Luxembourg'], FR: [2.4, 46.8, 'France'],
  GB: [-1.8, 53.0, 'Great Britain'], IE: [-8.0, 53.2, 'Ireland'], ES: [-3.7, 40.0, 'Spain'], PT: [-8.0, 39.6, 'Portugal'],
  CH: [8.1, 46.8, 'Switzerland'], AT: [14.6, 47.6, 'Austria'], CZ: [15.4, 49.8, 'Czechia'], SK: [19.6, 48.7, 'Slovakia'],
  HU: [19.3, 47.1, 'Hungary'], SI: [14.8, 46.1, 'Slovenia'], HR: [16.2, 45.2, 'Croatia'], IT: [11.5, 43.4, 'Italy'],
  RO: [25.0, 45.8, 'Romania'], BY: [28.0, 53.6, 'Belarus'], UA: [30.5, 49.5, 'Ukraine'], RS: [20.8, 44.0, 'Serbia'],
  GR: [22.0, 39.6, 'Greece'], RU: [31.0, 59.5, 'Russia'], BG: [25.2, 42.7, 'Bulgaria'], ME: [19.3, 42.8, 'Montenegro'],
};
const MW = EU[0].length, MH = EU.length;
const cell = n => [(NODES[n][0] - BOX.lon0) / BOX.dlon, (BOX.lat0 - NODES[n][1]) / BOX.dlat];
const isSE = n => n.startsWith('SE');
const name = n => NODES[n]?.[2] || n;
const gwh = v => `${v.toFixed(1)}`;
const signed = v => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;

const cv = $('#gmap'), ctx = cv.getContext('2d'), tip = $('#g-tip'), wrap = $('#g-wrap'), gchart = chart($('#gchart'));
const view = { s: 1, x: 0, y: 0 };
const st = { lines: [], nodes: {}, filter: 'SE', sel: null, hover: null, t0: performance.now() };

/* ---------- data ---------- */
export function renderGrid(data) {
  const all = gridBorders(data.flows, data.europe);
  st.lines = Object.entries(all).map(([k, c]) => {
    const [a, ...rest] = k.split('-'), b = rest.join('-');
    return { k, a, b, c, ...borderEnergy(c) };
  }).filter(l => NODES[l.a] && NODES[l.b]);
  st.nodes = {};
  for (const l of st.lines) {
    for (const [n, out, inn] of [[l.a, l.ab, l.ba], [l.b, l.ba, l.ab]]) {
      const v = (st.nodes[n] ||= { out: 0, in: 0 });
      // inside Sweden a zone's exchange with another zone is not export, so only foreign borders add up
      if (inner(l)) continue;
      v.out += out; v.in += inn;
    }
  }
  st.max = Math.max(1, ...st.lines.map(l => Math.abs(l.net)));
  const sv = data.flows?.date, eu = data.europe?.date;
  $('#g-title').textContent = `Power flows · ${sv ? `Sweden ${sv}` : ''}${sv && eu ? ' · ' : ''}${eu ? `Europe ${eu}` : ''}`;
  $('#g-note').innerHTML = data.europe ? 'Sweden: Svenska kraftnät. Europe: <a href="https://www.energy-charts.info" target="_blank" rel="noopener">Energy-Charts</a> (Fraunhofer ISE, CC BY 4.0), whole day.'
    : 'Only Swedish borders so far: the European feed (Energy-Charts) has not loaded yet.';
  if (!st.lines.some(l => l.k === st.sel)) st.sel = null;
  renderSide(); draw();
}

/* ---------- side panel: filter, chart of the chosen border, list of borders ---------- */
const inner = l => isSE(l.a) && isSE(l.b);
const touches = (l, f) => !f || (f === 'SE' ? isSE(l.a) || isSE(l.b) : l.a === f || l.b === f);
function renderSide() {
  const rows = st.lines.filter(l => touches(l, st.filter)).sort((x, y) => inner(x) - inner(y) || Math.abs(y.net) - Math.abs(x.net)); // borders abroad first, then inside Sweden
  if (!rows.some(l => l.k === st.sel)) st.sel = rows[0]?.k ?? null;
  document.querySelectorAll('#g-filter .btn').forEach(b => b.classList.toggle('on', b.dataset.f === (st.filter || '')));
  const node = st.filter && st.filter !== 'SE' ? st.filter : null, nv = node && st.nodes[node];
  $('#g-node').hidden = !nv;
  if (nv) $('#g-node').innerHTML = `<b>${name(node)}</b> exported <span class="pos">${gwh(nv.out)}</span> and imported <span class="neg">${gwh(nv.in)}</span> GWh: net <span class="${nv.out >= nv.in ? 'pos' : 'neg'}">${signed(nv.out - nv.in)}</span> GWh ${nv.out >= nv.in ? 'export' : 'import'}${isSE(node) ? ' (borders abroad)' : ''}.`;
  $('#g-list').innerHTML = `<div class="item static head gflows"><span>Border</span><span>→ GWh</span><span>← GWh</span><span>Net</span></div>` + rows.map(l => {
    // read each row from the filtered node's side, so "→" is always out of it
    const flip = node ? l.b === node : st.filter === 'SE' && !isSE(l.a);
    const [a, b, ab, ba] = flip ? [l.b, l.a, l.ba, l.ab] : [l.a, l.b, l.ab, l.ba];
    return `<button class="item gflows${l.k === st.sel ? ' sel' : ''}" data-k="${l.k}" aria-pressed="${l.k === st.sel}">
      <span>${a} ⇄ ${b}</span><span>${gwh(ab)}</span><span>${gwh(ba)}</span><span class="${ab >= ba ? 'pos' : 'neg'}">${signed(ab - ba)}</span></button>`;
  }).join('') || '<div class="note">No borders.</div>';
  renderChart();
}
function renderChart() {
  const l = st.lines.find(x => x.k === st.sel);
  $('#g-label').textContent = l ? `${name(l.a)} → ${name(l.b)}, MW (above zero = toward ${name(l.b)}) · ${gwh(l.ab)} GWh that way, ${gwh(l.ba)} back, net ${signed(l.net)}` : '';
  const step = 24 / (l?.c.length || 24), lab = i => { const m = Math.round(i * step * 60); return `${String(m / 60 | 0).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  gchart.set(l && { t: l.c, axis: true, label: lab, fmt: v => `${v >= 0 ? '+' : ''}${Math.round(v)}`, now: -1, zero: true, series: [{ c: l.c, col: isSE(l.a) || isSE(l.b) ? '#5f8' : '#4fc3f7' }] });
}
function pick(k, sound) {
  st.sel = k;
  const l = st.lines.find(x => x.k === k);
  if (l && !touches(l, st.filter)) st.filter = null; // a border outside the filter widens it to all of Europe
  if (sound) blip();
  renderSide(); draw();
}
$('#g-list').onclick = e => { const b = e.target.closest('.item[data-k]'); if (b) pick(b.dataset.k); };
$('#g-filter').onclick = e => { const b = e.target.closest('.btn'); if (!b) return; st.filter = b.dataset.f || null; renderSide(); draw(); };

/* ---------- drawing ---------- */
function clampView() {
  view.s = Math.min(5, Math.max(1, view.s));
  view.x = Math.min(MW - MW / view.s, Math.max(0, view.x));
  view.y = Math.min(MH - MH / view.s, Math.max(0, view.y));
}
const px = () => (cv.clientWidth / MW) * view.s; // css px per cell
const scr = n => { const [x, y] = cell(n), k = px(); return [(x - view.x) * k, (y - view.y) * k]; };
function draw() {
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight, k = px();
  cv.width = Math.max(1, W * dpr); cv.height = Math.max(1, H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(95,255,136,.16)';
  const dot = Math.max(1, k * 0.6), x0 = Math.floor(view.x), y0 = Math.floor(view.y);
  for (let y = y0; y < Math.min(MH, Math.ceil(view.y + MH / view.s)); y++)
    for (let x = x0; x < Math.min(MW, Math.ceil(view.x + MW / view.s)); x++)
      if (EU[y][x] === '#') ctx.fillRect((x - view.x) * k, (y - view.y) * k, dot, dot);

  const t = (performance.now() - st.t0) / 1000, focus = st.hover?.k || st.sel;
  for (const l of st.lines) {
    const on = l.k === focus, se = isSE(l.a) || isSE(l.b), inFilter = touches(l, st.filter);
    const [ax, ay] = scr(l.a), [bx, by] = scr(l.b), w = 1 + 5 * Math.sqrt(Math.abs(l.net) / st.max);
    const col = se ? '95,255,136' : '79,195,247', a = on ? 1 : inFilter ? 0.55 : 0.18;
    Object.assign(ctx, { strokeStyle: `rgba(${col},${a * 0.6})`, lineWidth: w + (on ? 1.5 : 0), lineCap: 'round' });
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    // net direction: from where to where the dots run and the arrowhead points
    const [fx, fy, tx, ty] = l.net >= 0 ? [ax, ay, bx, by] : [bx, by, ax, ay], len = Math.hypot(tx - fx, ty - fy) || 1;
    const ux = (tx - fx) / len, uy = (ty - fy) / len;
    ctx.fillStyle = `rgba(${on ? '234,255,240' : col},${Math.min(1, a + 0.3)})`;
    if (!REDUCED && Math.abs(l.net) > 0.05) {
      const speed = 12 + 40 * Math.sqrt(Math.abs(l.net) / st.max), gap = 16, r = Math.max(1.5, w / 2 + 0.5);
      for (let d = (t * speed) % gap; d < len; d += gap) ctx.fillRect(fx + ux * d - r / 2, fy + uy * d - r / 2, r, r);
    }
    const mx = (fx + tx) / 2, my = (fy + ty) / 2, hs = 4 + w;
    ctx.beginPath(); ctx.moveTo(mx + ux * hs, my + uy * hs);
    ctx.lineTo(mx - ux * hs - uy * hs * 0.7, my - uy * hs + ux * hs * 0.7); ctx.lineTo(mx - ux * hs + uy * hs * 0.7, my - uy * hs - ux * hs * 0.7); ctx.fill();
    if (on || (inFilter && (view.s >= 1.8 || st.filter))) {
      ctx.font = '500 11px Inter, sans-serif'; ctx.fillStyle = on ? '#eafff0' : 'rgba(207,233,214,.8)';
      ctx.fillText(`${Math.abs(l.net).toFixed(1)}`, mx + uy * 10 + 4, my - ux * 10 + 4);
    }
  }
  ctx.font = '13px VT323, monospace';
  for (const [n, v] of Object.entries(st.nodes)) {
    const [x, y] = scr(n), net = v.out - v.in, col = net >= 0 ? '95,255,136' : '255,92,92';
    const on = st.hover?.n === n || st.filter === n, r = (isSE(n) ? 4 : 5) * (on ? 1.4 : 1);
    Object.assign(ctx, { fillStyle: `rgb(${col})`, shadowColor: `rgb(${col})`, shadowBlur: on ? 14 : 6 });
    ctx.fillRect(Math.round(x - r), Math.round(y - r), Math.round(2 * r), Math.round(2 * r));
    ctx.shadowBlur = 0; ctx.fillStyle = on ? '#eafff0' : 'rgba(234,255,240,.8)';
    ctx.fillText(n, x + r + 3, y - r);
  }
}
if (!REDUCED) (function loop() { if (!cv.closest('[hidden]')) draw(); setTimeout(() => requestAnimationFrame(loop), 40); })();
new ResizeObserver(draw).observe(cv);

/* ---------- hover, click, zoom, pan ---------- */
function hit(e) { // nearest node within reach, else nearest border line
  const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  let best = null, bd = 12;
  for (const n of Object.keys(st.nodes)) { const [x, y] = scr(n), d = Math.hypot(x - mx, y - my); if (d < bd) { bd = d; best = { n }; } }
  if (best) return best;
  bd = 8;
  for (const l of st.lines) {
    const [ax, ay] = scr(l.a), [bx, by] = scr(l.b), dx = bx - ax, dy = by - ay;
    const u = Math.max(0, Math.min(1, ((mx - ax) * dx + (my - ay) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(ax + u * dx - mx, ay + u * dy - my);
    if (d < bd) { bd = d; best = { k: l.k }; }
  }
  return best;
}
function tipHtml(h) {
  if (h.n) {
    const v = st.nodes[h.n], net = v.out - v.in, nb = st.lines.filter(l => l.a === h.n || l.b === h.n).length;
    return `<b>${name(h.n)}</b><br>Exported <span class="pos">${gwh(v.out)} GWh</span> · imported <span class="neg">${gwh(v.in)} GWh</span><br>
      Net <span class="${net >= 0 ? 'pos' : 'neg'}">${signed(net)} GWh</span> ${net >= 0 ? 'export' : 'import'}<br><span class="dim">${nb} border${nb === 1 ? '' : 's'} · click to list them</span>`;
  }
  const l = st.lines.find(x => x.k === h.k), avg = l.c.reduce((s, v) => s + v, 0) / l.c.length;
  return `<b>${name(l.a)} ⇄ ${name(l.b)}</b><br>${l.a} → ${l.b}: ${gwh(l.ab)} GWh<br>${l.b} → ${l.a}: ${gwh(l.ba)} GWh<br>
    Net <span class="pos">${Math.abs(l.net).toFixed(1)} GWh</span> ${l.net >= 0 ? `${l.a} → ${l.b}` : `${l.b} → ${l.a}`}<br>
    <span class="dim">Average ${Math.round(Math.abs(avg))} MW toward ${avg >= 0 ? l.b : l.a}</span>`;
}
let drag = null;
cv.addEventListener('wheel', e => {
  if (view.s <= 1 && e.deltaY > 0) return; // fully out: let the page scroll on
  e.preventDefault();
  const r = cv.getBoundingClientRect(), k = px(), mx = view.x + (e.clientX - r.left) / k, my = view.y + (e.clientY - r.top) / k, s0 = view.s;
  view.s *= Math.exp(-e.deltaY * 0.0015); clampView();
  view.x = mx - (mx - view.x) * (s0 / view.s); view.y = my - (my - view.y) * (s0 / view.s);
  clampView(); draw();
}, { passive: false });
cv.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; e.preventDefault(); });
addEventListener('mouseup', () => { if (drag) setTimeout(() => { drag = null; }); });
cv.addEventListener('dblclick', () => { Object.assign(view, { s: 1, x: 0, y: 0 }); draw(); });
cv.addEventListener('mousemove', e => {
  const r = cv.getBoundingClientRect();
  if (drag && e.buttons) {
    drag.moved ||= Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4;
    view.x = drag.vx - (e.clientX - drag.x) / px(); view.y = drag.vy - (e.clientY - drag.y) / px();
    clampView(); draw(); tip.hidden = true; return;
  }
  const h = hit(e);
  if (JSON.stringify(h) !== JSON.stringify(st.hover)) { st.hover = h; draw(); }
  cv.style.cursor = h ? 'pointer' : view.s > 1 ? 'grab' : 'default';
  if (!h) { tip.hidden = true; return; }
  tip.innerHTML = tipHtml(h); tip.hidden = false;
  const w = wrap.getBoundingClientRect();
  tip.style.left = `${Math.min(e.clientX - w.left + 14, w.width - tip.offsetWidth - 4)}px`;
  tip.style.top = `${e.clientY - w.top + 16}px`;
});
cv.addEventListener('mouseleave', () => { st.hover = null; tip.hidden = true; draw(); });
cv.addEventListener('click', e => {
  if (drag?.moved) return;
  const h = hit(e); if (!h) return; // empty map: no sound
  if (h.n) { blip(); st.filter = h.n; renderSide(); draw(); } else pick(h.k, true);
});
