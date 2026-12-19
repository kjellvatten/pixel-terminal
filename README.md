# pixel-terminal

A green, pixel-style market terminal: charts for stocks, indexes and currencies, a pixel world map of index moves, an FX converter and comparison, and a portfolio tracker. Plain HTML/CSS/JS with no build step and no dependencies.

## How the data works

Browsers can't call Yahoo Finance directly (it blocks cross-site requests), so `scripts/fetch.py` downloads quotes into `data/quotes.json` and the page reads that file.

- **On GitHub:** `.github/workflows/pages.yml` runs the fetch every 15 minutes on weekdays and on every push, then publishes the site to GitHub Pages. Quotes are therefore up to ~15 minutes old (plus Yahoo's own delay).
- **Without data:** the page shows random demo data with a red `DEMO DATA` label.

### Turn on GitHub Pages

Settings → Pages → Source: **GitHub Actions**. Pages for a **private** repo needs a paid GitHub plan. On the free plan, make the repo public or run it locally.

## Electricity page

The **ELECTRICITY** switch in the header (`#el`, same page; `el.html` still redirects there) shows Swedish spot prices for SE1–SE4 and Sweden's imports and exports. `scripts/fetch_el.py` writes `data/el.json` in the same GitHub job:

- **Prices:** [elprisetjustnu.se](https://www.elprisetjustnu.se/elpris-api), 15-minute spot prices in öre/kWh excluding VAT and fees. Tomorrow's prices appear after the ~13:00 auction.
- **Flows:** [Svenska kraftnät open data](https://data.svk.se/), physical flows per border (CC BY 4.0). It is updated daily with a delay of a few days, and fills in the current day as it goes, so the page shows the latest complete day and its date.

## Run locally

```bash
python3 scripts/fetch.py && python3 scripts/fetch_el.py
```

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Search the whole market

The watchlist search also finds every stock on Nasdaq Stockholm (Main Market and First North). `scripts/fetch_market.py` gets the share list from Nasdaq's Nordic screener and the prices from Yahoo in batches of 20, into `data/market.json`, in the same GitHub job. Those stocks are listed under STK (ALL STOCKS, or one index: OMXS30, OMXSPI, First North) and found by the search. OMXSPI and First North's all-share index are in the index list under the map too; Yahoo keeps no history for First North's, so its year comes from Nasdaq. They work in the portfolio too. The OMXS30 member list is hand-kept in that script.

## Change the symbols

Edit `symbols.json` (Yahoo tickers). Indexes need `lat`/`lon` to show on the map. FX entries use Yahoo's `XXX=X` form (units of XXX per USD); any pair is computed from those. **Add your own holdings to `stocks`**, or the portfolio shows `NO DATA` for them. Symbols Yahoo can't find are skipped and counted as missing in the header.

## Portfolio

Press **IMPORT / EDIT** or **LOAD CSV**. One holding per line, cost per share in the stock's own currency (cost is optional):

```
TICKER,SHARES,COST
AAPL,10,150
VOLV-B.ST,50,220
```

It is saved in your browser only (localStorage). The history chart uses today's exchange rates for every day.

## Tests

```bash
python3 -m unittest discover -s scripts && node --test test/*.test.mjs
```
