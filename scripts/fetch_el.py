"""Fetch Swedish spot prices (elprisetjustnu.se), Swedish cross-border flows (Svenska kraftnät open data)
and European cross-border flows (Energy-Charts, Fraunhofer ISE, CC BY 4.0) into data/el.json.

Run: python3 scripts/fetch_el.py   (stdlib only, no installs)
"""
import json
import os
import pathlib
import sys
import time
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
EC = "https://api.energy-charts.info/cbpf"
# Focal countries asked for; together their neighbours cover most borders from Iberia to the Baltics.
EC_FOCUS = ("de", "fr", "pl", "nl", "no", "fi", "dk", "at", "it", "es", "ee", "lt")
EC_NAMES = {  # Energy-Charts neighbour names -> codes used on the map
    "Austria": "AT", "Belgium": "BE", "Czech Republic": "CZ", "Czechia": "CZ", "Denmark": "DK", "Estonia": "EE",
    "Finland": "FI", "France": "FR", "Germany": "DE", "Great Britain": "GB", "United Kingdom": "GB", "Greece": "GR",
    "Hungary": "HU", "Ireland": "IE", "Italy": "IT", "Latvia": "LV", "Lithuania": "LT", "Luxembourg": "LU",
    "Netherlands": "NL", "Norway": "NO", "Poland": "PL", "Portugal": "PT", "Slovakia": "SK", "Slovenia": "SI",
    "Spain": "ES", "Sweden": "SE", "Switzerland": "CH", "Croatia": "HR", "Romania": "RO", "Belarus": "BY",
    "Russia": "RU", "Ukraine": "UA", "Montenegro": "ME", "Serbia": "RS", "Malta": "MT", "Bulgaria": "BG",
}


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


def utc(s):
    """SVK UTC time stamp -> aware datetime (with or without a zone suffix)."""
    t = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def net_flows(records):
    """Directed flow rows -> {"SE3-NO1": {UTC slot: MW}} with positive = out of the first zone.
    Slots are keyed in UTC so the repeated autumn hour stays two slots instead of adding up.
    A Swedish zone always comes first, so a positive value on a foreign border is export."""
    out = {}
    for r in records:
        a, b, mw = r["from_bidding_zone"], r["to_bidding_zone"], float(r["power"] or 0)
        if (not a.startswith("SE"), a) > (not b.startswith("SE"), b):
            a, b, mw = b, a, -mw
        slot, t = out.setdefault(f"{a}-{b}", {}), utc(r["start_time_utc"])
        slot[t] = slot.get(t, 0) + mw
    return out


def last_full_day(newest):
    """Swedish date of the newest complete day, from the newest record's local start time.
    SVK fills in today as it goes, so a day counts only once its last hour is there."""
    day = datetime.fromisoformat(newest[:10]).date()
    return day if newest[11:16] >= "23:00" else day - timedelta(days=1)


def flows():
    day = last_full_day(svk(sort="start_time_utc desc", limit=1)[0]["start_time_sweden"])
    rows = svk(filters=json.dumps({"start_time_sweden": {"gte": f"{day}T00:00:00", "lt": f"{day + timedelta(days=1)}T00:00:00"}}), limit=32000)
    pairs = net_flows(rows)
    t = sorted({s for p in pairs.values() for s in p})
    return {"date": day.isoformat(), "t": [s.astimezone(SE).strftime("%H:%M") for s in t],
            "borders": {k: [round(p.get(s, 0), 1) for s in t] for k, p in sorted(pairs.items())}}


def hourly(c):
    """A day of values at any resolution (15 min, 1 h; 23-25 hours) -> hourly averages, nulls skipped."""
    n = max(1, round(len(c) / 24))
    out = []
    for i in range(0, len(c), n):
        v = [x for x in c[i:i + n] if x is not None]
        out.append(sum(v) / len(v) if v else 0)
    return out


def cbpf_borders(focus, res, borders):
    """One Energy-Charts cbpf answer (GW, positive = import into the focal country) -> borders["DE-FR"] = hourly MW,
    positive = flow from the first country to the second. A border already seen from its other side is kept as it was."""
    a = focus.upper()
    for c in res.get("countries") or []:
        b = EC_NAMES.get(c.get("name"))
        if c.get("name") == "sum":  # the focal country's total, not a border
            continue
        if not b:
            print(f"energy-charts: unknown neighbour {c.get('name')!r} of {a}", file=sys.stderr)
            continue
        if b == a or f"{b}-{a}" in borders or not c.get("data"):
            continue
        borders[f"{a}-{b}"] = [round(-v * 1000, 1) for v in hourly(c["data"])]
    return borders


def europe(day, prev=None):
    """European borders for one complete day. Reuses the live site's copy when it already holds that day,
    because Energy-Charts allows about 2 requests a minute and the job runs every 15 minutes."""
    if prev and prev.get("date") == day.isoformat():
        return prev
    borders = {}
    for i, focus in enumerate(EC_FOCUS):
        if i >= 3:
            time.sleep(31)  # burst of 4, then 2 a minute
        try:
            cbpf_borders(focus, get(f"{EC}?{urllib.parse.urlencode({'country': focus, 'start': day, 'end': day})}"), borders)
        except Exception as e:
            print(f"skip energy-charts {focus}: {e}", file=sys.stderr)
    return {"date": day.isoformat(), "borders": borders} if borders else None


def live_europe():
    """europe block of the el.json the site serves now, or None (first run, local run, site down)."""
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    if "/" not in repo:
        return None
    owner, name = repo.split("/", 1)
    try:
        return get(f"https://{owner.lower()}.github.io/{name}/data/el.json").get("europe")
    except Exception as e:
        print(f"no live el.json to reuse: {e}", file=sys.stderr)
        return None


def main():
    today = datetime.now(SE).date()
    out = {"generated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "prices": {}, "flows": None, "europe": None}
    for day in (today, today + timedelta(days=1)):
        p = prices(day)
        if p:
            out["prices"][day.isoformat()] = p
    try:
        out["flows"] = flows()
    except Exception as e:
        print(f"skip flows: {e}", file=sys.stderr)
    prev = live_europe()
    out["europe"] = europe(today - timedelta(days=1), prev) or prev  # an older day beats an empty map
    if not out["prices"] and not out["flows"]:
        sys.exit("no electricity data fetched; not writing data")
    path = ROOT / "data" / "el.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote prices for {list(out['prices'])}, flows for {out['flows'] and out['flows']['date']}, "
          f"{len((out['europe'] or {}).get('borders', {}))} European borders")


if __name__ == "__main__":
    main()
