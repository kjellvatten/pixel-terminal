"""Fetch quotes from Yahoo Finance's chart API into data/quotes.json.

Run: python3 scripts/fetch.py   (stdlib only, no installs)
"""
import json
import pathlib
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parent.parent
HEADERS = {"User-Agent": "Mozilla/5.0 (pixel-terminal)"}


def get_chart(sym, rng, interval):
    q = urllib.parse.quote(sym)
    last = None
    for host in ("query1", "query2"):
        url = f"https://{host}.finance.yahoo.com/v8/finance/chart/{q}?range={rng}&interval={interval}"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=20) as r:
                return json.load(r)
        except Exception as e:  # try the other host once
            last = e
            time.sleep(1)
    raise last


def series(resp):
    res = resp["chart"]["result"][0]
    closes = (res.get("indicators", {}).get("quote") or [{}])[0].get("close") or []
    pts = [(t, round(c, 6)) for t, c in zip(res.get("timestamp") or [], closes) if c is not None]
    return res["meta"], [p[0] for p in pts], [p[1] for p in pts]


def build(entry, kind, day, year):
    meta, dt, dc = series(day)
    _, yt, yc = series(year)
    if not dc and not yc:
        raise ValueError("no prices")
    price = meta.get("regularMarketPrice") or (dc or yc)[-1]
    prev = meta.get("chartPreviousClose") or meta.get("previousClose") or (yc[-2] if len(yc) > 1 else price)
    out = {k: v for k, v in entry.items() if k != "s"}
    out.update(kind=kind, currency=meta.get("currency"), price=price, prev=prev,
               d1={"t": dt, "c": dc}, y1={"t": yt, "c": yc})
    return out


def member(day):
    """Price-only quote for an index holding: one intraday call, name from Yahoo."""
    meta, _, dc = series(day)
    price = meta.get("regularMarketPrice") or (dc[-1] if dc else None)
    if price is None:
        raise ValueError("no price")
    return {"n": meta.get("shortName") or meta.get("longName"), "currency": meta.get("currency"),
            "price": price, "prev": meta.get("chartPreviousClose") or meta.get("previousClose") or price}


def main():
    symbols = json.loads((ROOT / "symbols.json").read_text())
    quotes, failed = {}, []
    for kind, key in (("index", "indexes"), ("stock", "stocks"), ("fx", "fx")):
        for entry in symbols.get(key, []):
            sym = entry["s"]
            try:
                quotes[sym] = build(entry, kind, get_chart(sym, "1d", "5m"), get_chart(sym, "1y", "1d"))
            except Exception as e:
                failed.append(sym)
                print(f"skip {sym}: {e}", file=sys.stderr)
            time.sleep(0.3)
    if not quotes:
        sys.exit("no symbols fetched; not writing data")
    holdings = json.loads((ROOT / "holdings.json").read_text())
    members = {}
    for sym in sorted({h[0] for k, v in holdings.items() if not k.startswith("_") for h in v} - quotes.keys()):
        try:
            members[sym] = member(get_chart(sym, "1d", "1d"))
        except Exception as e:
            print(f"skip member {sym}: {e}", file=sys.stderr)
        time.sleep(0.1)
    out = ROOT / "data" / "quotes.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({"generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                               "failed": failed, "quotes": quotes, "members": members}, separators=(",", ":")))
    print(f"wrote {len(quotes)} symbols, {len(failed)} failed")


if __name__ == "__main__":
    main()
