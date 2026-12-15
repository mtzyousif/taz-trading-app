# CHANGES — review round two

Repository: `mtzyousif/taz-trading-app`, branch `main`.
Reviewed baseline: `1763ee8`. Every change below is in the main tree and mirrored
byte for byte into `/testnet/` (only the page title, the og:url and the environment
switch differ, as before).

Line numbers are from the files in this commit.

## Section 2 — Pi registration wording restored

The four statements that decided the registration status are back to their previous
text. The Mainnet badge, the trademark notice and the "lean / educational scenario"
wording are unchanged.

| Place | File |
| --- | --- |
| Header comment | `app.js` lines 11-14 |
| Mainnet build comment | `pi-config.js` lines 1-3 |
| Testnet build comment | `testnet/pi-config.js` lines 1-6 |
| Privacy page, Arabic | `privacy.html` Pi Network section (line 57) |
| Privacy page, English | `privacy.html` Pi Network section |

## N1 — double close

- `closePosition` takes `pos.closing` **before** the first `await` and releases it in a
  `finally` block when the close did not happen: `app.js` line 1882.
- The Close button of that row is disabled for the duration: `setCloseBusy`,
  `app.js` line 1947.
- Test: `test.js` — "two closes at once log one trade".

## N2 — candle window and the unverified marker

- Only candles that **start** at or after `openedAt` are checked
  (`if (c.t < pos.openedAt) continue;`), so the part of the opening candle that ran
  before the entry cannot close the trade: `firstStopHit`, `app.js` line 1963.
- When the loaded window starts after the open, the position is flagged and the flag is
  stored: `app.js` line 1995.
- The flag renders as a warning badge on the position row: `app.js` line 1647.
- Test: `test.js` — "movement before the open does not close the trade".

## N3 — backtest honesty

- Warm-up raised from 60 to 100 candles (EMA50 settles at 100, the same threshold the
  interface warns about): `runBacktest`, `app.js` line 2540.
- Colouring is by `avgR`, not by win count: `app.js` line 2613.
- Break-even win rate shown as `slMult / (slMult + tpMult)`:
  `app.js` line 2614.
- "Fewer than 30 trades" warning: `app.js` line 2626.
- Re-running after editing the multipliers on the same candles sets a data-snooping
  warning instead of presenting the new number as better: `app.js` line 2644.
- Costs: the backtest now applies the fee and slippage from the risk panel to the entry,
  the exit and a gapped stop, so an R here means the same as an R in the trade log.

## S1 — sizing with fees and slippage

- `planSizing` measures the risk from the real fill to the slipped stop exit, and adds the
  round-trip fee: `app.js` line 1854.
- A stop that gaps fills at the candle open, then slips: `app.js` line 1970.
- Test: `test.js` — "stop loss with 0.2% slippage and 0.1% fee is 1% of capital".

## S2 — an automatic venue switch is not saved

- `loadVenue` writes the venue to storage only for a real pick:
  `app.js` line 2307.
- The fallback passes `{ auto: true }` and logs a currency notice:
  `app.js` line 2481.
- Test: cold start with OKX failing moves to Kraken while `taz.mainnet.venue.v1` stays `okx`.

## S3 — CSV

- `buildCsv` renames `pnl_usdt` to `pnl_quote`, adds `quote`, `fees`, `risk_amount`,
  `r_multiple` and `reason`: `app.js` line 2106.
- A "Copy CSV" button is always on screen (`index.html` line 174), and the copy path
  is its own function: `app.js` line 2140.

## S4 — one time base for the score

- VWAP and Bollinger are compared against the last closed candle, like the trend, MACD and
  RSI factors. The live price still sets the entry: `app.js` line 919.

## S5 — tests

- `test.js` (220 lines) runs with `node test.js`, loads the real `app.js` with a small
  DOM stub, and covers: the sizing example, RSI/ATR/MACD against pinned values, the double
  close, the mid-candle open, the gapped stop, the backtest sample and break-even, and the
  CSV columns. 26 checks, all passing.
- `app.js` ends with a guarded `module.exports` so the test uses the same functions the
  browser runs.
