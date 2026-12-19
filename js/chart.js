// Line chart on a canvas, shared by both pages: dotted guides, high/low labels, hover readout of every series.
// opt: { t, series: [{ c, col, name?, dim?, fill? }], label(i), fmt(v), axis?, zero?, base?, now? }
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function chart(cv) {
  const p = { cv, ctx: cv.getContext('2d'), hx: null, opt: null, prog: 1 };
  p.draw = () => {
    const { ctx, opt, prog } = p, dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    cv.width = Math.max(1, W * dpr); cv.height = Math.max(1, H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = 'rgba(95,255,136,.1)';
    for (let y = H / 4; y < H; y += H / 4) for (let x = 0; x < W; x += 6) ctx.fillRect(x, Math.round(y), 1.5, 1.5);
    ctx.font = '500 11px Inter, sans-serif';
    if (!opt?.series.length || opt.t.length < 2) { ctx.fillStyle = '#7a9'; ctx.fillText('No data', 8, 20); return; }
    const all = opt.series.flatMap(s => s.c).concat(opt.zero ? [0] : []);
    const lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * 0.1 || 1, top = 22, bot = H - (opt.axis ? 18 : 8), n = opt.t.length;
    const X = i => (i * (W - 2)) / (n - 1) + 1, Y = v => bot - ((v - lo + pad) / (hi - lo + 2 * pad)) * (bot - top);
    ctx.fillStyle = 'rgba(207,233,214,.5)';
    if (opt.axis) for (let i = 0; i < n; i += Math.ceil(n / 6)) ctx.fillText(opt.label(i), Math.min(X(i), W - 30), H - 4);
    for (const [v, a] of [[opt.zero ? 0 : null, 0.3], [opt.base, 0.25]]) { // zero line, previous close
      if (v == null) continue;
      Object.assign(ctx, { strokeStyle: `rgba(207,233,214,${a})`, lineWidth: 1 }); ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(0, Y(v)); ctx.lineTo(W, Y(v)); ctx.stroke(); ctx.setLineDash([]);
    }
    if (opt.now >= 0) { ctx.strokeStyle = 'rgba(234,255,240,.45)'; ctx.beginPath(); ctx.moveTo(X(opt.now), top - 8); ctx.lineTo(X(opt.now), bot); ctx.stroke(); }
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W * prog, H); ctx.clip(); // draw-in animation
    for (const s of opt.series) {
      const line = new Path2D(); s.c.forEach((v, i) => (i ? line.lineTo(X(i), Y(v)) : line.moveTo(X(i), Y(v))));
      if (s.fill) {
        const area = new Path2D(line), g = ctx.createLinearGradient(0, top, 0, H);
        area.lineTo(X(n - 1), H); area.lineTo(X(0), H); area.closePath();
        g.addColorStop(0, s.fill); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fill(area);
      }
      Object.assign(ctx, { strokeStyle: s.col, globalAlpha: s.dim ? 0.3 : 1, lineWidth: s.dim ? 1.5 : s.fill ? 2 : 2.5, lineJoin: 'round', shadowColor: s.col, shadowBlur: s.dim ? 0 : 10 });
      ctx.stroke(line);
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(207,233,214,.5)';
    ctx.fillText(opt.fmt(hi), 6, 14); ctx.fillText(opt.fmt(lo), 6, opt.axis ? bot - 4 : H - 6);
    if (p.hx == null || prog < 1) return;
    const i = Math.max(0, Math.min(n - 1, Math.round(((p.hx - 1) / (W - 2)) * (n - 1)))), x = X(i);
    ctx.strokeStyle = 'rgba(207,233,214,.3)'; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, bot); ctx.stroke(); ctx.setLineDash([]);
    for (const s of opt.series) if (!s.dim) {
      Object.assign(ctx, { fillStyle: '#eafff0', shadowColor: s.col, shadowBlur: 12 });
      ctx.beginPath(); ctx.arc(x, Y(s.c[i]), 3.5, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
    }
    const parts = [[opt.label(i), '#eafff0'], ...opt.series.map(s => [`${s.name ? s.name + ' ' : ''}${opt.fmt(s.c[i])}`, s.col])];
    const w = parts.reduce((s, [t]) => s + ctx.measureText(t).width + 12, 8), tx = Math.min(Math.max(0, x - w / 2), W - w);
    ctx.fillStyle = 'rgba(10,20,13,.92)'; ctx.strokeStyle = 'rgba(95,255,136,.35)';
    ctx.beginPath(); ctx.roundRect(tx, 0, w, 18, 9); ctx.fill(); ctx.stroke();
    let cx = tx + 8;
    for (const [t, c] of parts) { ctx.fillStyle = c; ctx.fillText(t, cx, 13); cx += ctx.measureText(t).width + 12; }
  };
  // new data: draw in from the left over 0.7 s (a newer set() stops the older animation)
  p.set = opt => {
    p.opt = opt; p.prog = 1;
    if (REDUCED) return p.draw();
    const t0 = performance.now(), run = p.run = {};
    const step = now => {
      if (p.run !== run) return;
      const k = Math.min(1, (now - t0) / 700); p.prog = 1 - (1 - k) ** 3; p.draw();
      if (k < 1) requestAnimationFrame(step);
    };
    p.prog = 0; requestAnimationFrame(step);
  };
  cv.addEventListener('mousemove', e => { p.hx = e.clientX - cv.getBoundingClientRect().left; p.draw(); });
  cv.addEventListener('mouseleave', () => { p.hx = null; p.draw(); });
  new ResizeObserver(() => p.draw()).observe(cv);
  return p;
}

// Pixel maps (markets, power flows): wheel zooms around the cursor, drag pans, double-click resets.
// view = { s, x, y }: zoom factor and top-left corner in map cells. dragging(e) is true mid-drag; moved() tells a drag from a click.
export function panZoom(cv, view, cols, rows, maxZoom, redraw) {
  const k = () => (cv.clientWidth / cols) * view.s; // css px per cell
  const clamp = () => {
    view.s = Math.min(maxZoom, Math.max(1, view.s));
    view.x = Math.min(cols - cols / view.s, Math.max(0, view.x));
    view.y = Math.min(rows - rows / view.s, Math.max(0, view.y));
  };
  let drag = null;
  cv.addEventListener('wheel', e => {
    if (view.s <= 1 && e.deltaY > 0) return; // fully out: let the page scroll on instead of trapping it
    e.preventDefault();
    const r = cv.getBoundingClientRect(), mx = view.x + (e.clientX - r.left) / k(), my = view.y + (e.clientY - r.top) / k(), s0 = view.s;
    view.s *= Math.exp(-e.deltaY * 0.0015); clamp();
    view.x = mx - (mx - view.x) * (s0 / view.s); view.y = my - (my - view.y) * (s0 / view.s); // keep the point under the cursor
    clamp(); redraw();
  }, { passive: false });
  cv.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; e.preventDefault(); }); // no text selection while dragging
  addEventListener('mouseup', () => { if (drag) setTimeout(() => { drag = null; }); }); // after the click event, so it can see `moved`
  cv.addEventListener('dblclick', () => { Object.assign(view, { s: 1, x: 0, y: 0 }); redraw(); });
  cv.addEventListener('mousemove', e => {
    if (!drag || !e.buttons) return;
    drag.moved ||= Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4;
    view.x = drag.vx - (e.clientX - drag.x) / k(); view.y = drag.vy - (e.clientY - drag.y) / k();
    clamp(); redraw();
  });
  return { dragging: e => !!(drag && e.buttons), moved: () => !!drag?.moved };
}
