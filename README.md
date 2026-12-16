# Taz Trading

Live crypto charting, transparent signal scoring and position-size risk planning.
Paper trading only: the app places no orders, stores no exchange keys and talks to
no exchange account. Everything runs in the browser from public market data.

- Live app: https://mtzyousif.github.io/ (served from the mtzyousif.github.io repo, which holds a copy of this build)
- Testnet build: https://mtzyousif.github.io/testnet/ (same app code, its own `pi-config.js`, separate saved data)
- Mirror of this build: https://mtzyousif.github.io/taz-trading-app/
- Privacy policy: `privacy.html`, Arabic first, English below.
- Terms of use: `terms.html`, Arabic first, English below. Linked from the Pi listing, not yet from the app footer.

**This repository is the source of truth. The mtzyousif.github.io repository serves the
deployed copy at the root**, because the Pi Developer Portal accepts only a root domain
as an app URL and rejects a path. After any change lands here, copy the build into that
repository as its README describes.

## Running it

Static site, no build step and no server:

```
python3 -m http.server 8000    # then open http://localhost:8000/
```

`index.html` loads `venues/*.js` and then `app.js`. The venue adapters are the only
place that knows a market API; the engine only sees `{t,o,h,l,c,v}` candles.

## Tests

```
node test.js
```

The test file loads the real `app.js` with a small DOM stub, so the functions under
test are the ones the browser runs. It covers position sizing, RSI/ATR/MACD against
pinned values, the close guard under a slow 300ms ticker, the mid-candle rule, the
gapped stop, the backtest sample and break-even, and the CSV columns, plus the
round-four groups: static fallback parity for both pages, the combination counter
across a new candle, the fee against the stop distance, and the venue fee metadata.
45 checks.

CI: the workflow is in `ci/tests.yml`, ready to run `node test.js` on every push to
`main`. It is not active yet because the token used here has no `workflow` scope to
create `.github/workflows/`. To turn it on, open the repository on GitHub, create
`.github/workflows/tests.yml` and paste the contents of `ci/tests.yml`.

## Costs and the fee defaults

The fee field defaults to the venue's own published spot taker fee, and the risk
panel says where the number comes from. The slippage field defaults to 0.05% and is
labelled an estimate, because no venue publishes a slippage number to quote.

| Venue | Default fee | Source |
| --- | --- | --- |
| OKX | 0.10% | OKX global fee schedule, regular user tier |
| Kraken | 0.80% | Kraken Pro spot fee schedule, Tier 1 |
| Coinbase | 1.20% | Coinbase Advanced fee tiers, intro tier (under $1K 30-day volume) |

OKX's 0.10% is carried from round three and is not confirmed: on 16 December 2026
`www.okx.com/fees` served the US entity's schedule to us, where the regular user pays
0.35% taker, and that is a different entity from the global venue this adapter
queries. `venues/okx.js` records that next to the number.

A fee you type yourself always wins and is remembered.

## Known limit: the candle a trade opens in

Known limit: a trade opens inside a candle, and movement inside that candle after
the entry is not checked. That gap runs from five minutes on the 5m timeframe to a
day on 1D.

حد معروف: الصفقة تُفتح داخل شمعة، والحركة داخل تلك الشمعة بعد الدخول لا تُفحص. المدة من 5 دقائق على إطار 5m إلى يوم على إطار 1D.

The app shows the same sentence in the risk panel, so the limit is visible where the
plan is made rather than only here.

## What is stored

Only in the browser: paper positions, the closed-trade history, the activity log,
the chosen venue and language, the risk panel settings, and the last successful
candles per market and timeframe for the offline view. Nothing is uploaded. The
privacy page lists every key.

## Backtest

The quick backtest reruns the signal logic bar by bar over the candles already
loaded, with the current fee and slippage, and prints the number of trades behind
every figure, the break-even win rate for the current multipliers, and a warning
when the sample is small or when several multiplier combinations have been tried on
the same candles.

## Running it in Pi Desktop (SoloHost)

The app is published to the SoloHost Discover directory as `mtzyousif/taz-trading`, installed from
the public image `ghcr.io/mtzyousif/taz-trading:1.0.0`. The Dockerfile and the publish workflow live
in the `mtzyousif.github.io` repository, next to the built files the image serves.

Two gotchas on the first install, both recorded because the error message names neither:

- The install can fail with *Docker isn't running* while Docker is running. The daemon is rejecting
  Pi Desktop's client on its minimum API version. Add the top-level key `"min-api-version": "1.24"`
  to the Docker daemon configuration (Docker Desktop: Settings -> Docker Engine) and restart Docker.
  Seen here on Docker Engine 29.7.2, server API 1.55, minimum set to 1.24.
- The first start after installing can still fail with the same message. Restart the app once from
  Pi Desktop and it starts, serving on `http://127.0.0.1:18777`.

The `mtzyousif.github.io` README carries the longer version with the exact config.
