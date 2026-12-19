"""Fetch every stock of a whole market into data/market.json, for the search.

The stock list comes from Nasdaq's Nordic screener; prices come from Yahoo's
spark API, which returns up to 20 symbols per request.

Run: python3 scripts/fetch_market.py   (stdlib only, no installs)
"""
import json
import pathlib
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from fetch import HEADERS

ROOT = pathlib.Path(__file__).resolve().parent.parent
BATCH = 20  # Yahoo's spark limit per request
# Nasdaq Stockholm: Main Market + First North. Other markets get their own lister later.
# The last field is the all-share index every stock on that list belongs to.
NORDIC = [("STO", "MAIN_MARKET", ".ST", "OMXSPI"), ("STO", "FIRST_NORTH", ".ST", "FIRST NORTH")]
# shortcut: hand-kept OMXS30 members (Dec 2026), reviewed each January and July; fetch from Nasdaq if it goes stale
OMXS30 = set("""ABB ADDT-B ALFA ASSA-B ATCO-A ATCO-B AZN BOL EPI-A EQT ERIC-B ESSITY-B EVO GETI-B HEXA-B HM-B INVE-B
LIFCO-B NDA-SE NIBE-B SAAB-B SAND SCA-B SEB-A SHB-A SKF-B SWED-A TEL2-B TELIA VOLV-B""".split())


def get_json(url):
    req = urllib.request.Request(url, headers={**HEADERS, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def rows_of(obj):
    """The screener's list of share rows, wherever it sits in the response."""
    if isinstance(obj, list):
        return obj if obj and isinstance(obj[0], dict) and "symbol" in obj[0] else []
    if isinstance(obj, dict):
        for v in obj.values():
            if (rows := rows_of(v)):
                return rows
    return []


def yahoo_symbol(nasdaq_sym, suffix):
    return nasdaq_sym.strip().replace(" ", "-") + suffix  # "VOLV B" -> "VOLV-B.ST"


def nordic_list():
    out = {}
    for market, category, suffix, index in NORDIC:
        rows = rows_of(get_json(f"https://api.nasdaq.com/api/nordic/screener/shares?category={category}&tableonly=false&market={market}"))
        print(f"{market} {category}: {len(rows)} shares")
        for r in rows:
            if r.get("symbol"):
                sym = yahoo_symbol(r["symbol"], suffix)
                idx = (["OMXS30"] if sym.removesuffix(suffix) in OMXS30 else []) + [index]
                out[sym] = {"n": (r.get("fullName") or r["symbol"]).upper(), "currency": r.get("currency"), "idx": idx}
    return out


def spark(resp):
    """{symbol: (timestamps, closes, previous close)} from either spark response shape."""
    out = {}
    if "spark" in resp:  # nested: spark.result[].response[0] is a chart result
        for item in resp["spark"].get("result") or []:
            res = (item.get("response") or [{}])[0]
            closes = (res.get("indicators", {}).get("quote") or [{}])[0].get("close") or []
            meta = res.get("meta", {})
            out[item["symbol"]] = (res.get("timestamp") or [], closes, meta.get("chartPreviousClose") or meta.get("previousClose"))
    else:  # flat: {symbol: {timestamp, close, chartPreviousClose}}
        for sym, v in resp.items():
            if isinstance(v, dict):
                out[sym] = (v.get("timestamp") or [], v.get("close") or [], v.get("chartPreviousClose") or v.get("previousClose"))
    return {s: ([t for t, c in zip(ts, cs) if c is not None], [round(c, 6) for c in cs if c is not None], p)
            for s, (ts, cs, p) in out.items()}


def get_spark(symbols, rng, interval):
    out = {}
    for i in range(0, len(symbols), BATCH):
        q = urllib.parse.quote(",".join(symbols[i:i + BATCH]), safe=",")
        try:
            out.update(spark(get_json(f"https://query1.finance.yahoo.com/v8/finance/spark?symbols={q}&range={rng}&interval={interval}")))
        except Exception as e:  # one bad batch shouldn't lose the rest
            print(f"skip batch {i}: {e}", file=sys.stderr)
        time.sleep(0.3)
    return out


def build(info, day, year):
    dt, dc, prev = day or ([], [], None)
    yt, yc, _ = year or ([], [], None)
    if not dc and not yc:
        return None
    price = (dc or yc)[-1]
    prev = prev or (yc[-2] if len(yc) > 1 else price)
    return {**info, "kind": "stock", "price": price, "prev": prev, "d1": {"t": dt, "c": dc}, "y1": {"t": yt, "c": yc}}


def main():
    stocks = nordic_list()
    if not stocks:
        sys.exit("no stock list; not writing data")
    syms = sorted(stocks)
    day, year = get_spark(syms, "1d", "15m"), get_spark(syms, "1y", "1d")
    quotes = {s: q for s in syms if (q := build(stocks[s], day.get(s), year.get(s)))}
    if not quotes:
        sys.exit("no prices; not writing data")
    out = ROOT / "data" / "market.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({"generated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "quotes": quotes},
                              separators=(",", ":")))
    print(f"wrote {len(quotes)} of {len(syms)} stocks")


if __name__ == "__main__":
    main()
