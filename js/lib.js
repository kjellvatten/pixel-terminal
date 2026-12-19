// Pure helpers (no DOM), tested in test/lib.test.mjs.

export const pct = (now, then) => (then ? (now / then - 1) * 100 : 0);

// Points for a range: 1D = intraday, 1M = last 22 trading days, 1Y = all daily points.
export function slice(q, range) {
  if (range === '1D') return q.d1.c.length > 1 ? q.d1 : { t: q.y1.t.slice(-2), c: q.y1.c.slice(-2) };
  if (range === '1M') return { t: q.y1.t.slice(-22), c: q.y1.c.slice(-22) };
  return q.y1;
}

export function change(q, range) {
  if (range === '1D') return pct(q.price, q.prev);
  const c = slice(q, range).c;
  return c.length ? pct(q.price, c[0]) : 0;
}

// Minor units Yahoo uses for some exchanges.
export const MINOR = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };

// rates: currency -> units per 1 USD (USD = 1). Returns null when a rate is missing.
export function convert(amount, from, to, rates) {
  if (MINOR[from]) { amount /= 100; from = MINOR[from]; }
  if (!rates[from] || !rates[to]) return null;
  return (amount / rates[from]) * rates[to];
}

// "TICKER,SHARES,COST" per line; header, blank and # lines skipped.
export function parsePortfolio(text) {
  const holdings = [], errors = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const [sym, qty, cost] = line.split(/[,;\t]/).map(s => s.trim());
    if (i === 0 && isNaN(parseFloat(qty))) return; // header row
    const shares = Number(qty), price = cost === undefined || cost === '' ? null : Number(cost);
    if (!sym || !isFinite(shares) || (price !== null && !isFinite(price))) errors.push(`LINE ${i + 1}: ${line}`);
    else holdings.push({ sym: sym.toUpperCase(), shares, cost: price });
  });
  return { holdings, errors };
}

// Align daily series on calendar dates, carrying the last value forward over
// holidays; starts at the first date where every series has a value.
export function align(list) {
  const day = t => new Date(t * 1000).toISOString().slice(0, 10);
  const maps = list.map(s => new Map(s.t.map((t, i) => [day(t), s.c[i]])));
  const dates = [...new Set(maps.flatMap(m => [...m.keys()]))].sort();
  const last = list.map(() => undefined), rows = [];
  for (const d of dates) {
    maps.forEach((m, i) => { if (m.has(d)) last[i] = m.get(d); });
    if (last.every(v => v !== undefined)) rows.push({ date: d, values: [...last] });
  }
  return rows;
}

// Value of 1 FROM in TO per day, from two "units per USD" daily series (null = USD itself).
export function pairSeries(from, to) {
  return align([from, to].filter(Boolean)).map(r => {
    const [f, t] = from ? r.values : [1, r.values[0]];
    return { date: r.date, v: (to ? t : 1) / f };
  });
}

// Holdings valued in the base currency. Rows without a quote or FX rate get `missing`.
export function valuePortfolio(holdings, quotes, base, rates) {
  const out = { rows: [], total: 0, day: 0, pl: null };
  for (const h of holdings) {
    const q = quotes[h.sym], k = q ? convert(1, q.currency || 'USD', base, rates) : null; // base units per 1 quote unit
    if (k == null) { out.rows.push({ h, q, missing: q ? 'NO FX' : 'NO DATA' }); continue; }
    const value = h.shares * q.price * k, gain = h.cost == null ? null : h.shares * (q.price - h.cost) * k;
    out.total += value; out.day += h.shares * (q.price - q.prev) * k;
    if (gain != null) out.pl = (out.pl ?? 0) + gain;
    out.rows.push({ h, q, k, value, gain });
  }
  return out;
}

// Stock key figures from the series we already have: ranges, returns, 1Y volatility.
export function stats(q) {
  const y = q.y1.c, d = q.d1.c.length ? q.d1.c : [q.prev, q.price];
  const back = n => (y.length > n ? pct(q.price, y[y.length - 1 - n]) : null);
  const jan1 = Date.UTC(new Date(q.y1.t.at(-1) * 1000).getUTCFullYear(), 0, 1) / 1000;
  const ytdI = q.y1.t.findIndex(t => t >= jan1);
  const r = y.slice(1).map((v, i) => Math.log(v / y[i]));
  const mean = r.reduce((s, v) => s + v, 0) / (r.length || 1);
  const vol = r.length > 1 ? Math.sqrt(r.reduce((s, v) => s + (v - mean) ** 2, 0) / (r.length - 1) * 252) * 100 : null;
  return {
    day: [Math.min(...d, q.price), Math.max(...d, q.price)],
    year: [Math.min(...y, q.price), Math.max(...y, q.price)],
    perf: { '1W': back(5), '1M': back(21), '3M': back(63), YTD: ytdI > 0 ? pct(q.price, y[ytdI - 1]) : null, '1Y': y.length ? pct(q.price, y[0]) : null },
    vol,
  };
}

// Daily close on a calendar date (YYYY-MM-DD), or the last close before it; null outside the 1Y series.
export function closeOn(q, date) {
  const t = Date.parse(date) / 1000 + 86400; // end of that day, UTC
  if (!q?.y1.t.length || !(t > q.y1.t[0])) return null;
  let i = q.y1.t.length - 1;
  while (q.y1.t[i] >= t) i--;
  return q.y1.c[i];
}

// SVK border series ({"SE3-NO1": [MW out of SE3 per slot]}) -> per-country net export, Sweden's total, internal cuts.
export function flowSummary(borders) {
  const add = (a, b) => (a ? a.map((v, i) => v + (b[i] || 0)) : [...b]);
  const out = { countries: {}, internal: {}, total: null };
  for (const [k, c] of Object.entries(borders)) {
    const to = k.slice(4); // keys are "SEn-XXX" with the Swedish zone first
    if (to.startsWith('SE')) { out.internal[k] = c; continue; }
    out.countries[to.slice(0, 2)] = add(out.countries[to.slice(0, 2)], c);
    out.total = add(out.total, c);
  }
  return out;
}

// Index of the slot (ISO start times, evenly spaced) that contains now, or -1 when now is outside the day.
export function slotNow(t, now = Date.now()) {
  const s = t.map(Date.parse), step = s[1] - s[0] || 15 * 60e3;
  if (!s.length || now < s[0] || now >= s.at(-1) + step) return -1;
  return s.findLastIndex(v => v <= now);
}

/* ---------- European power flow map ---------- */
// Map node of a bidding zone: Swedish zones stay zones, others collapse to their country (NO1 -> NO, DE-LU -> DE).
export const gridNode = z => (z.startsWith('SE') ? z : z.slice(0, 2));

// Svenska kraftnät's Swedish borders + Energy-Charts' European borders -> {"A-B": MW series}, positive = A to B.
// Borders touching Sweden come only from SVK, which splits them by Swedish zone.
export function gridBorders(flows, europe) {
  const out = {};
  for (const [k, c] of Object.entries(flows?.borders || {})) {
    const key = `${k.slice(0, 3)}-${gridNode(k.slice(4))}`;
    out[key] = out[key] ? out[key].map((v, i) => v + (c[i] || 0)) : [...c];
  }
  for (const [k, c] of Object.entries(europe?.borders || {})) if (!k.split('-').includes('SE')) out[k] = c;
  return out;
}

// Energy over the day each way: GWh from A to B, from B to A, and the net (A to B minus B to A).
// shortcut: assumes a 24-hour day, so a DST day is off by one hour in 24; fine for a map.
export function borderEnergy(c) {
  const h = 24 / c.length;
  let ab = 0, ba = 0;
  for (const v of c) v > 0 ? (ab += v) : (ba -= v);
  return { ab: (ab * h) / 1000, ba: (ba * h) / 1000, net: ((ab - ba) * h) / 1000 };
}

// Is symbol s part of the page filter f = { syms, tags, cur } (Sets: index symbols, market list names, currencies)?
// A stock belongs when it carries one of the list tags or is a holding of one of the indexes.
export function inFocus(f, s, q, market, holdings) {
  if (q.kind === 'fx') return f.cur.has(q.n);
  return f.syms.has(s) || (market[s]?.idx || []).some(t => f.tags.has(t)) || [...f.syms].some(i => holdings[i]?.some(h => h[0] === s));
}
