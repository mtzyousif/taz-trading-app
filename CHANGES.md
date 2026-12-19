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

---

# CHANGES — review round four

Baseline `28151f5`. Every change is in `taz-trading-app` (source of truth) and copied
into the deployed root of `mtzyousif.github.io`.

| Item | What changed | Where |
| --- | --- | --- |
| R4-1 | Every static fallback in both `index.html` files is now the Arabic string from `I18N.ar`, so a slow first paint shows Arabic in an RTL layout instead of English. A test fails if any fallback drifts. | `index.html`, `testnet/index.html`, `test.js` |
| R4-2 | A failed sign-in logs `logPiFailed` ("لم يكتمل تسجيل الدخول بـ Pi." / "Pi sign-in did not complete.") instead of reusing `logPiOff`. | `app.js` piSignIn |
| R4-3 | The data-snooping counter is keyed by venue, instrument and timeframe only, so a new candle no longer resets it. `btComboKey()` is exported and tested. | `app.js` btComboKey, `test.js` |
| R4-4 | `planSizing` returns `costRatio` (round-trip fee ÷ stop distance); the risk panel warns when it is above 50%. | `app.js` planSizing, updateRisk; `index.html` #costWarn |
| R4-5 | Each venue carries `takerFeeCheckedAt` and a fuller source; the cost hint prints "آخر تحقق: ديسمبر 2026". | `venues/*.js`, `app.js` costHint |
| R4-6 | `?v=r4-1` on every local script, stylesheet and icon; `APP_VERSION` shown in the footer. | `index.html`, `testnet/index.html`, `app.js` |
| R4-7 | `defer` on every local script, order preserved. | `index.html`, `testnet/index.html` |
| R4-8 | Title and og:title aligned; description names all three venues; canonical, og:image and twitter:image added; twitter:card is summary_large_image. | `index.html`, `testnet/index.html` |
| R4-9 | Deferred: PWA manifest and service worker. Cannot be tested in Pi Browser here. | — |
| R4-10 | Deferred: CSP meta tag. The Pi SDK may need extra hosts inside Pi Browser. | — |
| R4-11 | Four new test groups: fallback parity for both pages, counter stability, cost ratio thresholds, venue fee metadata. 30 checks became 45. | `test.js` |
| R4-12 | `permissions: contents: read` added to `ci/tests.yml`. Enabling Actions is the owner's manual step. | `ci/tests.yml` |
| D1 | Neutral sign-in wording everywhere: "تسجيل الدخول بـ Pi غير متاح في هذه النسخة." / "Pi sign-in is not available in this build." | `app.js` i18n + Pi block comment |
| D2 | "زر الدخول تجريبي في هذه النسخة" / "The sign-in button is experimental in this build." replaces the untested "does not work today" claim. | `app.js` badge hints, `privacy.html` both languages |
| D3 | Slippage stays 0.05%, still labelled an estimate. | `app.js` |
| D4 | Coinbase stays 1.20% with its source and check date. | `venues/coinbase.js` |
| D5 | CI stays a manual step. | `ci/tests.yml` |

Mutation checks, run before committing:
- remove the close guard ⇒ "a second close during a 300ms ticker logs nothing extra" fails;
- leak `closing` onto the position ⇒ both storage checks fail;
- change one static fallback ⇒ the parity check fails.

---

# CHANGES — round four follow-up (defects found while writing the reply)

Baseline `7043493`. Same four fixes in `taz-trading-app` and in the deployed root of
`mtzyousif.github.io`.

| Item | What changed | Where |
| --- | --- | --- |
| Defect | `testnet/pi-config.js` was overwritten with the mainnet config in `0a968a6`, so `/testnet/` showed the Mainnet badge, shared the `taz.mainnet.*` storage keys with the main build, and its switch pointed at `/testnet/testnet/`. Restored to `env: "testnet"`, exactly as it was at `28151f5`. It was live on the deployed site until this commit. | `testnet/pi-config.js` |
| R4-8 follow-up | `og:url` pointed at `/taz-trading-app/` while `canonical` pointed at the domain root. Each page's `og:url` now equals its own `canonical`. | `index.html`, `testnet/index.html` |
| R4-5 follow-up | OKX keeps 0.10%, but the check date no longer claims a check that did not happen: it records that the figure was carried from round three. The source string records what the fee page served to us actually showed (the US entity's table, 0.35% taker), which is a different entity from the global venue the adapter queries. | `venues/okx.js` |
| R4-6 follow-up | The build label is `r4-2`, so the changed `app.js` and `venues/okx.js` are not served from a browser cache holding `?v=r4-1`. | `app.js`, `index.html`, `testnet/*` |

`node test.js`: 45 checks pass, unchanged.

---

# CHANGES — round five (Gemini's second pass on the review report)

Baseline `fc92cbc`. Every change is in `taz-trading-app` (source of truth) and copied
into the deployed root of `mtzyousif.github.io`, including the `/testnet/` copy.

| Item | What changed | Where |
| --- | --- | --- |
| R6-1 | Each adapter declares `takerFeeBasis` (`verified` or `estimated`). The risk panel prints it in brackets after the check date, inside the existing cost line, so a figure that was never read from the venue's own table cannot read as a check. Kraken is verified; Coinbase is an estimate (its table is behind a sign-in); OKX is an estimate (the rate is carried from round three and the fee page served the US entity's table). | `venues/*.js`, `app.js` `feeBasisLabel`, `costHint`, `costHintText` |
| R6-2 | A failed fetch that falls back to the candles saved earlier in the session, or to the last good data, now renders as a notice in amber instead of the red error style. Red is kept for a fetch that failed with nothing to show, and for the no-history case. `setStatus` derives the level from the message key through `statusLevel()`. | `app.js` `setStatus`, `refreshStatusText`, `statusLevel`; no CSS change, `.statusbar.notice` already existed |
| R6-3 | A test scans the served pages, the literals `app.js` writes into the page, and the Arabic dictionary for Latin text with no translation key, against a short allowlist of technical terms. It found two strings the five-element check missed and one attribute set that was English for screen readers, all now translated. | `test.js`, `index.html`, `testnet/index.html`, `app.js` i18n |
| R6-3a | `Skip to content` and the `noscript` message were English with no key. Both now carry `data-i18n` with Arabic static text. | `index.html`, `testnet/index.html` |
| R6-3b | The venue, asset and timeframe selects, the indicators group, the zoom group, the three zoom buttons, the chart canvas and the CSV box carried English `aria-label`/`title` text. All are now Arabic with `data-i18n-aria` keys, so `applyLanguage` keeps them in step. | `index.html`, `testnet/index.html`, `app.js` i18n |
| R6-4 | `privacy.html` and `terms.html` link to each other in both directions, in both builds. The README line that said Terms was not linked from the footer is corrected, and the fee section documents the verified/estimated marker. | `privacy.html`, `terms.html`, `testnet/*`, `README.md` |
| R6-5 | Build label `r4-5`, so the changed `app.js`, pages and styles are not served from a cache holding `?v=r4-4`. | `app.js`, `index.html`, `testnet/index.html` |

`node test.js`: 117 checks pass (45 before).

Mutation checks, run before committing:

- add `<p>Beta build</p>` to `index.html` ⇒ "index.html has no Latin text without a
  translation key" fails and names `beta build`;
- add `$("x").textContent = "Loading data now";` to `app.js` ⇒ "app.js writes no
  untranslated literal into the page" fails and names the line;
- paste an English sentence into `I18N.ar` ⇒ "the Arabic dictionary holds no English
  prose" fails;
- drop `takerFeeBasis` from `coinbase.js` ⇒ "coinbase is an estimate because its table
  was not read" fails;
- pass `true` for `cachedData` without `statusLevel` ⇒ "the cached line is a notice,
  not an error" fails;
- misspell a key inside a `t("...")` call ⇒ "every t(\"key\") call names a key that
  exists" fails.
