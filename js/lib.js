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
const MINOR = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };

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
