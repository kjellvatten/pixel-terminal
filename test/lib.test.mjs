import test from 'node:test';
import assert from 'node:assert/strict';
import { pct, slice, change, convert, parsePortfolio, align, stats, closeOn, pairSeries, valuePortfolio, inFocus } from '../js/lib.js';

const q = { price: 110, prev: 100, d1: { t: [1, 2], c: [100, 110] }, y1: { t: [...Array(30).keys()], c: [...Array(30).keys()].map(i => 50 + i) } };

test('pct and change per range', () => {
  assert.equal(pct(110, 100).toFixed(6), '10.000000');
  assert.equal(change(q, '1D').toFixed(6), '10.000000');
  assert.equal(slice(q, '1M').c.length, 22);
  assert.equal(change(q, '1Y'), pct(110, 50));
});

test('1D falls back to daily when no intraday', () => {
  assert.deepEqual(slice({ ...q, d1: { t: [], c: [] } }, '1D').c, [78, 79]);
});

test('convert crosses via USD and handles pence', () => {
  const rates = { USD: 1, EUR: 0.5, SEK: 10, GBP: 0.8 };
  assert.equal(convert(10, 'EUR', 'SEK', rates), 200);
  assert.equal(convert(100, 'GBp', 'GBP', rates), 1);
  assert.equal(convert(1, 'XXX', 'USD', rates), null);
});

test('parsePortfolio skips header/comments and reports bad lines', () => {
  const { holdings, errors } = parsePortfolio('ticker,shares,cost\n# note\naapl, 10, 150\n\nVOLV-B.ST;5\nbad,x,1');
  assert.deepEqual(holdings, [{ sym: 'AAPL', shares: 10, cost: 150 }, { sym: 'VOLV-B.ST', shares: 5, cost: null }]);
  assert.deepEqual(errors, ['LINE 6: bad,x,1']);
});

test('align forward-fills across holidays', () => {
  const d = s => Date.UTC(2026, 0, s) / 1000;
  const rows = align([{ t: [d(1), d(2), d(3)], c: [1, 2, 3] }, { t: [d(2), d(4)], c: [20, 40] }]);
  assert.deepEqual(rows.map(r => [r.date, ...r.values]), [
    ['2026-01-02', 2, 20], ['2026-01-03', 3, 20], ['2026-01-04', 3, 40]]);
});

test('stats: ranges, returns, flat series has zero volatility', () => {
  const s = stats(q);
  assert.deepEqual(s.day, [100, 110]);
  assert.deepEqual(s.year, [50, 110]);
  assert.equal(s.perf['1W'], pct(110, 74));
  assert.equal(s.perf['3M'], null);
  const flat = stats({ price: 5, prev: 5, d1: { t: [], c: [] }, y1: { t: [1, 2, 3], c: [5, 5, 5] } });
  assert.equal(flat.vol, 0);
});

test('closeOn picks that day or the last trading day before it', () => {
  const d = n => Date.UTC(2026, 0, n) / 1000 + 14 * 3600; // 14:00 UTC closes
  const qq = { y1: { t: [d(5), d(6), d(9)], c: [1, 2, 3] } };
  assert.equal(closeOn(qq, '2026-01-06'), 2);
  assert.equal(closeOn(qq, '2026-01-08'), 2);
  assert.equal(closeOn(qq, '2026-02-01'), 3);
  assert.equal(closeOn(qq, '2026-01-01'), null);
});

test('flowSummary groups borders by country and sums the total', async () => {
  const { flowSummary } = await import('../js/lib.js');
  const f = flowSummary({ 'SE1-FI': [100, -50], 'SE3-FI': [10, 10], 'SE4-DE-LU': [-200, 0], 'SE2-SE3': [900, 800] });
  assert.deepEqual(f.countries, { FI: [110, -40], DE: [-200, 0] });
  assert.deepEqual(f.total, [-90, -40]);
  assert.deepEqual(f.internal, { 'SE2-SE3': [900, 800] });
});

test('slotNow finds the current 15-minute slot', async () => {
  const { slotNow } = await import('../js/lib.js');
  const t = ['2026-12-19T00:00:00+01:00', '2026-12-19T00:15:00+01:00', '2026-12-19T00:30:00+01:00'];
  assert.equal(slotNow(t, Date.parse('2026-12-19T00:20:00+01:00')), 1);
  assert.equal(slotNow(t, Date.parse('2026-12-19T00:44:59+01:00')), 2);
  assert.equal(slotNow(t, Date.parse('2026-12-19T00:45:00+01:00')), -1);
  assert.equal(slotNow(t, Date.parse('2026-12-18T23:59:00+01:00')), -1);
});

test('pairSeries gives 1 FROM in TO, with USD as either side', () => {
  const d = s => Date.UTC(2026, 0, s) / 1000;
  const eur = { t: [d(1), d(2)], c: [0.5, 0.8] }, sek = { t: [d(1), d(2)], c: [10, 8] }; // units per USD
  assert.deepEqual(pairSeries(eur, sek).map(r => r.v), [20, 10]);
  assert.deepEqual(pairSeries(null, sek).map(r => r.v), [10, 8]);
  assert.deepEqual(pairSeries(eur, null).map(r => r.v), [2, 1.25]);
  assert.deepEqual(pairSeries(null, null), []);
});

test('valuePortfolio converts to the base currency, pence included', () => {
  const quotes = { 'VOLV-B.ST': { currency: 'SEK', price: 250, prev: 240 }, 'AZN.L': { currency: 'GBp', price: 1000, prev: 990 } };
  const rates = { USD: 1, SEK: 10, GBP: 0.8 };
  const pf = valuePortfolio([{ sym: 'VOLV-B.ST', shares: 10, cost: 200 }, { sym: 'AZN.L', shares: 4, cost: null }, { sym: 'NOPE', shares: 1, cost: null }], quotes, 'SEK', rates);
  assert.equal(pf.total, 2500 + 4 * 10 * 12.5); // 1000p = 10 GBP = 125 SEK
  assert.equal(pf.day, 100 + 4 * 0.1 * 12.5);
  assert.equal(pf.pl, 500);
  assert.equal(pf.rows[2].missing, 'NO DATA');
});

test('gridBorders keeps Swedish zones, folds foreign zones into countries, and drops European copies of Swedish borders', async () => {
  const { gridBorders } = await import('../js/lib.js');
  const g = gridBorders({ borders: { 'SE3-NO1': [100, 100], 'SE1-NO4': [10, 10], 'SE1-NO1': [1, 1], 'SE4-DE-LU': [5, -5] } },
    { borders: { 'DE-SE': [9, 9], 'DE-FR': [-300, 200] } });
  assert.deepEqual(g, { 'SE3-NO': [100, 100], 'SE1-NO': [11, 11], 'SE4-DE': [5, -5], 'DE-FR': [-300, 200] });
});

test('borderEnergy splits the two directions and nets them', async () => {
  const { borderEnergy } = await import('../js/lib.js');
  const e = borderEnergy([1000, -500, 1000, -500, ...Array(20).fill(0)]); // hourly MW
  assert.deepEqual(e, { ab: 2, ba: 1, net: 1 });
});

test('inFocus: index itself, tagged stocks, index holdings, the currency', () => {
  const f = { syms: new Set(['^OMX']), tags: new Set(['OMXS30']), cur: new Set(['SEK']) };
  const market = { 'VOLV-B.ST': { idx: ['OMXS30', 'OMXSPI'] }, 'SMALL.ST': { idx: ['FIRST NORTH'] } };
  const holdings = { '^OMX': [['ABB.ST', 5]], '^GSPC': [['AAPL', 7]] };
  const yes = (s, q = { kind: 'stock' }) => inFocus(f, s, q, market, holdings);
  assert.ok(yes('^OMX', { kind: 'index' }));
  assert.ok(yes('VOLV-B.ST'));
  assert.ok(yes('ABB.ST'));
  assert.ok(!yes('SMALL.ST'));
  assert.ok(!yes('AAPL'));
  assert.ok(yes('SEK=X', { kind: 'fx', n: 'SEK' }));
  assert.ok(!yes('EUR=X', { kind: 'fx', n: 'EUR' }));
});
