# pixel-terminal

A green, pixel-style market terminal: charts for stocks, indexes and currencies, a pixel world map of index moves, an FX converter and comparison, and a portfolio tracker. Plain HTML/CSS/JS with no build step and no dependencies.

## How the data works

Browsers can't call Yahoo Finance directly (it blocks cross-site requests), so `scripts/fetch.py` downloads quotes into `data/quotes.json` and the page reads that file.

- **On GitHub:** `.github/workflows/pages.yml` runs the fetch every 30 minutes on weekdays and on every push, then publishes the site to GitHub Pages. Quotes are therefore up to ~30 minutes old (plus Yahoo's own delay).
- **Without data:** the page shows random demo data with a red `DEMO DATA` label.

### Turn on GitHub Pages

Settings → Pages → Source: **GitHub Actions**. Pages for a **private** repo needs a paid GitHub plan. On the free plan, make the repo public or run it locally.

## Run locally

```bash
python3 scripts/fetch.py
```

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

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
