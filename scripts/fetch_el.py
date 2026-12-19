"""Fetch Swedish spot prices (elprisetjustnu.se) and cross-border flows (Svenska kraftnät open data) into data/el.json.

Run: python3 scripts/fetch_el.py   (stdlib only, no installs)
"""
import json
import pathlib
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parent.parent
HEADERS = {"User-Agent": "Mozilla/5.0 (pixel-terminal)"}
AREAS = ("SE1", "SE2", "SE3", "SE4")
SVK = "https://data.svk.se/api/action/datastore_search"
FLOWS = "4aa94b88-9f42-4f0a-a6a8-8e47aadc782a"  # "Physical Power Flows", 15 min, updated daily
SE = ZoneInfo("Europe/Stockholm")


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=30) as r:
        return json.load(r)


def prices(day):
    """{t: [ISO start times], SE1: [SEK/kWh], ...} for one day, or None before the day's prices are out."""
    out = {}
    for a in AREAS:
        try:
            rows = get(f"https://www.elprisetjustnu.se/api/v1/prices/{day:%Y/%m-%d}_{a}.json")
        except Exception as e:  # 404 until the day-ahead auction is published (~13:00)
            print(f"skip prices {day} {a}: {e}", file=sys.stderr)
            return None
        out.setdefault("t", [r["time_start"] for r in rows])
        out[a] = [r["SEK_per_kWh"] for r in rows]
    return out


def svk(**params):
    return get(SVK + "?" + urllib.parse.urlencode({"resource_id": FLOWS, **params}))["result"]["records"]


def net_flows(records):
    """Directed flow rows -> {"SE3-NO1": {slot: MW}} with positive = out of the first zone.
    A Swedish zone always comes first, so a positive value on a foreign border is export."""
    out = {}
    for r in records:
        a, b, mw = r["from_bidding_zone"], r["to_bidding_zone"], float(r["power"] or 0)
        if (not a.startswith("SE"), a) > (not b.startswith("SE"), b):
            a, b, mw = b, a, -mw
        slot = out.setdefault(f"{a}-{b}", {})
        slot[r["start_time_sweden"]] = slot.get(r["start_time_sweden"], 0) + mw
    return out


def flows():
    last = svk(sort="start_time_utc desc", limit=1)[0]["start_time_sweden"][:10]
    nxt = (datetime.fromisoformat(last) + timedelta(days=1)).strftime("%Y-%m-%d")
    rows = svk(filters=json.dumps({"start_time_sweden": {"gte": f"{last}T00:00:00", "lt": f"{nxt}T00:00:00"}}), limit=32000)
    pairs = net_flows(rows)
    t = sorted({s for p in pairs.values() for s in p})
    return {"date": last, "t": [s[11:16] for s in t],
            "borders": {k: [round(p.get(s, 0), 1) for s in t] for k, p in sorted(pairs.items())}}


def main():
    today = datetime.now(SE).date()
    out = {"generated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "prices": {}, "flows": None}
    for day in (today, today + timedelta(days=1)):
        p = prices(day)
        if p:
            out["prices"][day.isoformat()] = p
    try:
        out["flows"] = flows()
    except Exception as e:
        print(f"skip flows: {e}", file=sys.stderr)
    if not out["prices"] and not out["flows"]:
        sys.exit("no electricity data fetched; not writing data")
    path = ROOT / "data" / "el.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote prices for {list(out['prices'])}, flows for {out['flows'] and out['flows']['date']}")


if __name__ == "__main__":
    main()
