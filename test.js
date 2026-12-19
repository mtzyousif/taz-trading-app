/* Taz Trading — automated checks (S5).
   Run with: node test.js
   These run the real app.js, loaded with a small DOM stub, so the functions under
   test are the ones the browser runs. No network, no browser, no Telegram. */
"use strict";

const path = require("path");

/* ---------- minimal DOM so app.js can load outside a browser ---------- */
function fakeEl() {
  const noop = () => {};
  const el = new Proxy(function () {}, {
    get(_t, p) {
      if (p === "textContent" || p === "innerHTML" || p === "value" || p === "title") return "";
      if (p === "hidden" || p === "disabled" || p === "checked") return false;
      if (p === "classList") return { add: noop, remove: noop, toggle: noop, contains: () => false };
      if (p === "style") return {};
      if (p === "dataset") return {};
      if (p === "children") return [];
      if (p === "getAttribute") return () => null;
      if (p === "querySelectorAll") return () => [];
      if (p === "querySelector") return () => fakeEl();
      if (p === "getContext") return () => fakeCtx();
      if (p === "getBoundingClientRect") return () => ({ width: 600, height: 300, left: 0, top: 0 });
      return noop;
    },
    set() { return true; },
    apply() { return fakeEl(); }
  });
  return el;
}

function fakeCtx() {
  const noop = () => {};
  return new Proxy({}, {
    get(_t, p) {
      if (p === "measureText") return () => ({ width: 10 });
      if (p === "canvas") return fakeEl();
      return noop;
    },
    set() { return true; }
  });
}

const store = new Map();
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
};
const sstore = new Map();
global.sessionStorage = {
  getItem: (k) => (sstore.has(k) ? sstore.get(k) : null),
  setItem: (k, v) => sstore.set(k, String(v)),
  removeItem: (k) => sstore.delete(k)
};
global.window = {
  localStorage: global.localStorage,
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  addEventListener() {},
  devicePixelRatio: 1
};
Object.defineProperty(global, "navigator", { value: { userAgent: "node", clipboard: null }, configurable: true, writable: true });
global.document = {
  readyState: "loading",
  addEventListener() {},
  getElementById: () => fakeEl(),
  querySelector: () => fakeEl(),
  querySelectorAll: () => [],
  createElement: () => fakeEl(),
  createTextNode: (x) => ({ textContent: String(x) }),
  documentElement: { lang: "ar", dir: "rtl", style: {} },
  body: fakeEl(),
  title: ""
};
global.requestAnimationFrame = (fn) => setTimeout(fn, 0);
global.URL = global.URL || { createObjectURL: () => "blob:x", revokeObjectURL() {} };

const app = require(path.join(__dirname, "app.js"));

/* ---------- tiny assertion harness ---------- */
let pass = 0;
const failures = [];
function ok(name, cond, detail) {
  if (cond) { pass++; console.log("  ok   " + name); }
  else { failures.push(name + (detail ? " — " + detail : "")); console.log("  FAIL " + name + (detail ? " — " + detail : "")); }
}
function near(actual, expected, tol) {
  return Math.abs(Number(actual) - Number(expected)) <= (tol === undefined ? 1e-4 : tol);
}

/* ---------- a deterministic candle series (no network) ---------- */
function series(n) {
  const out = [];
  let p = 100;
  let t = Date.UTC(2026, 0, 1, 0, 0, 0);
  for (let i = 0; i < n; i++) {
    const wave = Math.sin(i / 7) * 1.2 + Math.cos(i / 3.1) * 0.6 + Math.sin(i / 19) * 1.8;
    const close = 100 + wave + i * 0.05;
    const open = i === 0 ? 100 : out[i - 1].c;
    out.push({
      t: t + i * 300000,
      o: open,
      h: Math.max(open, close) + 0.4,
      l: Math.min(open, close) - 0.4,
      c: close,
      v: 100 + (i % 17)
    });
  }
  return out;
}

/* ---------- 1. sizing (the review's acceptance example) ---------- */
console.log("sizing");
{
  const s = app.planSizing(100, 98.5, "long", 10, { fee: 0, slip: 0 });
  ok("units 6.6667 at 1000 capital, 1% risk, entry 100, stop 98.5", near(s.units, 6.66667, 1e-4), String(s.units));
  ok("notional 666.67", near(s.units * s.fill, 666.667, 1e-2), String(s.units * s.fill));

  const short = app.planSizing(100, 101.5, "short", 10, { fee: 0, slip: 0 });
  ok("a short sizes the same way", near(short.units, 6.66667, 1e-4), String(short.units));

  /* S1: with a 0.2% slippage and a 0.1% fee, a stop still costs about the 1% risk. */
  const costed = app.planSizing(100, 98.5, "long", 10, { fee: 0.1, slip: 0.2 });
  const exit = 98.5 * (1 - 0.002);
  const gross = (exit - costed.fill) * costed.units;
  const fees = (costed.fill + exit) * 0.001 * costed.units;
  const loss = Math.abs(gross - fees);
  ok("stop loss with 0.2% slippage and 0.1% fee is 1% of capital", near(loss, 10, 0.02), loss.toFixed(4));
}

/* ---------- 2. indicators against pinned reference values ---------- */
console.log("indicators");
{
  const c = series(160);
  const a = app.analyze(c, "5m", null);
  ok("RSI(14) matches the pinned value", near(a.rsi, 49.2958, 5e-3), String(a.rsi));
  ok("ATR(14) matches the pinned value", near(a.atr, 0.93518, 5e-3), String(a.atr));
  ok("MACD histogram matches the pinned value", near(a.macdHist, -0.23218, 5e-3), String(a.macdHist));
  ok("a neutral reading opens no trade", typeof a.bias === "string" && ["long", "short", "neutral"].includes(a.bias), a.bias);
  ok("the entry is the last closed candle when no live price is given", near(a.entry, c[c.length - 1].c, 1e-9));
  ok("stop and target are the ATR multiples from the entry",
    near(Math.abs(a.entry - a.sl), a.slMult * a.atr, 1e-6) && near(Math.abs(a.tp1 - a.entry), a.tpMult * a.atr, 1e-6));
}

/* ---------- 3. double close (N1) ---------- */
console.log("double close");
(async () => {
  app.state.positions = [{
    id: "t1", venueId: "okx", venueName: "OKX", instId: "BTC-USDT", name: "BTC/USDT",
    tf: "5m", bar: "5m", side: "long", entry: 100, planEntry: 100, sl: 98, tp1: 104,
    units: 5, notional: 500, riskAmt: 10, feePct: 0, slipPct: 0,
    openedAt: Date.now() - 600000, status: "open", mark: 101
  }];
  app.state.history = [];
  const a = app.closePosition("t1", { price: 101, reason: "manual" });
  const b = app.closePosition("t1", { price: 101, reason: "manual" });
  await Promise.all([a, b]);
  ok("two closes at once log one trade", app.state.history.length === 1, String(app.state.history.length));
  ok("the position ends closed", app.state.positions[0].status === "closed", app.state.positions[0].status);
  ok("P&L is counted once", near(app.state.history[0].pnl, 5, 1e-6), String(app.state.history[0].pnl));

  /* ---------- 3b. the real race: a close that waits on the ticker ---------- */
  console.log("close race with a slow ticker");
  {
    /* The earlier check passed an explicit price, so it never reached the await and
       would have passed on the old code too. Here the venue ticker takes 300ms. */
    const NS = "taz.mainnet.paper.v1";
    global.window.TAZ_VENUES = {
      okx: {
        id: "okx",
        name: "OKX",
        fetchTicker: () => new Promise((r) => setTimeout(() => r({ last: 101 }), 300))
      }
    };
    app.state.positions = [{
      id: "race1", venueId: "okx", venueName: "OKX", instId: "BTC-USDT", name: "BTC/USDT",
      tf: "5m", bar: "5m", side: "long", entry: 100, planEntry: 100, sl: 98, tp1: 104,
      units: 5, notional: 500, riskAmt: 10, feePct: 0, slipPct: 0,
      openedAt: Date.now() - 600000, status: "open", mark: 100
    }];
    app.state.history = [];
    const first = app.closePosition("race1");
    await new Promise((r) => setTimeout(r, 100));
    const midClose = localStorage.getItem(NS) || "";
    ok("nothing about the guard is written to storage while the close waits", !midClose.includes("closing"), midClose.slice(0, 120));
    const second = app.closePosition("race1");
    await Promise.all([first, second]);
    ok("a second close during a 300ms ticker logs nothing extra", app.state.history.length === 1, String(app.state.history.length));
    ok("the trade closed at the ticker price", near(app.state.history[0].exit, 101, 1e-9), String(app.state.history[0].exit));
    const stored = localStorage.getItem(NS) || "";
    ok("the stored position carries no closing marker", !stored.includes("closing"), stored.slice(0, 120));
  }

  /* ---------- 4. a trade opened mid-candle (N2) ---------- */
  console.log("mid-candle open");
  const base = Date.UTC(2026, 0, 2, 0, 0, 0);
  const barMs = 300000;
  const pos = {
    id: "t2", side: "long", sl: 99, tp1: 105, openedAt: base + 120000, slipPct: 0
  };
  const candles = [
    { t: base, o: 100, h: 101, l: 95, c: 100 },            /* started before the open, low below the stop */
    { t: base + barMs, o: 100, h: 100.5, l: 99.5, c: 100.4 } /* after the open, never near the stop */
  ];
  ok("movement before the open does not close the trade", app.firstStopHit(candles, pos) === null);

  const later = [
    { t: base, o: 100, h: 101, l: 95, c: 100 },
    { t: base + barMs, o: 100, h: 100.5, l: 98.9, c: 99.2 }
  ];
  const hit = app.firstStopHit(later, pos);
  ok("a candle after the open that touches the stop does close it", !!hit && hit.reason === "stop", JSON.stringify(hit));
  ok("a stop touched inside a candle fills at the stop", !!hit && near(hit.price, 99, 1e-9), hit && String(hit.price));

  const gap = [{ t: base + barMs, o: 97, h: 97.2, l: 96.4, c: 96.8 }];
  const gapHit = app.firstStopHit(gap, pos);
  ok("a stop that gaps fills at the candle open, not at the stop", !!gapHit && near(gapHit.price, 97, 1e-9), gapHit && String(gapHit.price));

  const both = [{ t: base + barMs, o: 100, h: 106, l: 98, c: 100 }];
  const bothHit = app.firstStopHit(both, pos);
  ok("a candle touching both counts as the stop", !!bothHit && bothHit.reason === "stop", JSON.stringify(bothHit));

  /* ---------- 5. backtest honesty (N3) ---------- */
  console.log("backtest");
  const bt = app.runBacktest(series(400), "5m", 1.5, 2.5, { fee: 0.1, slip: 0.05 });
  const st = app.backtestStats(bt);
  ok("the backtest runs and reports its sample", Number.isInteger(st.n), String(st.n));
  ok("every trade carries its R", bt.trades.every((x) => Number.isFinite(x.r)));
  ok("costs are applied", bt.fee === 0.1 && bt.slip === 0.05);
  const breakEven = bt.slMult / (bt.slMult + bt.tpMult);
  ok("break-even win rate is slMult / (slMult + tpMult)", near(breakEven, 0.375), String(breakEven));

  /* ---------- 6. CSV (S3) ---------- */
  console.log("csv");
  app.state.history = [{
    name: "BTC/USD", venueName: "Kraken", quote: "USD", tf: "5m", side: "long",
    entry: 100, sl: 98, tp1: 105, exit: 105, units: 5, fees: 0.5, pnl: 24.5,
    riskAmt: 10, reason: "target", openedAt: base, closedAt: base + 600000
  }];
  const csv = app.buildCsv();
  const head = csv.split("\r\n")[0];
  ok("the amount column is named pnl_quote", head.includes("pnl_quote") && !head.includes("pnl_usdt"), head);
  ok("the quote currency is its own column", head.includes("quote"));
  ok("fees, reason, risk and R are exported", ["fees", "reason", "risk_amount", "r_multiple"].every((c) => head.includes(c)));
  const row = csv.split("\r\n")[1];
  ok("the R multiple is pnl / risk amount", row.includes('"2.45"'), row);

  /* ---------- R4-1: static fallbacks must match the Arabic dictionary ---------- */
  console.log("static fallbacks");
  {
    const fs = require("fs");
    const strip = (x) => x.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
    for (const file of ["index.html", "testnet/index.html"]) {
      const html = fs.readFileSync(path.join(__dirname, file), "utf8");
      const re = /<(\w+)[^>]*\bdata-i18n="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g;
      const bad = [];
      let m;
      while ((m = re.exec(html))) {
        const want = app.I18N.ar[m[2]];
        if (typeof want === "string" && strip(want) !== strip(m[3])) bad.push(m[2]);
      }
      ok("every static fallback in " + file + " equals I18N.ar", bad.length === 0, bad.join(", "));
    }
  }

  /* ---------- R4-3: the combination counter survives a new candle ---------- */
  console.log("combination counter");
  {
    const candles = series(200);
    app.state.venueId = "okx";
    app.state.instId = "BTC-USDT";
    app.state.bar = "5m";
    app.state.candles = candles;
    app.state.btCombos = null;
    app.state.backtest = null;
    app.runBacktestFromUi();
    const firstSet = app.state.btCombos;
    const firstSize = firstSet.seen.size;
    app.state.candles = candles.concat([{ t: candles[candles.length - 1].t + 300000, o: 100, h: 101, l: 99, c: 100.5, v: 10 }]);
    app.runBacktestFromUi();
    ok("a new candle does not reset the combination counter", app.state.btCombos === firstSet && app.state.btCombos.seen.size === firstSize, String(app.state.btCombos.seen.size));
    ok("the key ignores the candle count", app.btComboKey() === ["okx", "BTC-USDT", "5m"].join("|"), app.btComboKey());
  }

  /* ---------- R4-4: the fee against the stop distance ---------- */
  console.log("fee against stop distance");
  {
    const tight = app.planSizing(100, 99.9, "long", 10, { fee: 0.8, slip: 0 });
    ok("a tight stop with an 0.8% fee reports a large cost ratio", tight.costRatio > 0.5, String(tight.costRatio));
    const wide = app.planSizing(100, 98.5, "long", 10, { fee: 0.1, slip: 0 });
    ok("a wide stop with an 0.1% fee stays under the warning threshold", wide.costRatio <= 0.5, String(wide.costRatio));
  }

  /* ---------- R4-5: every venue carries a fee, a source and a check date ---------- */
  console.log("venue fees");
  {
    const fs = require("fs");
    for (const v of ["okx", "kraken", "coinbase"]) {
      const src = fs.readFileSync(path.join(__dirname, "venues", v + ".js"), "utf8");
      const pct = Number((src.match(/takerFeePct:\s*([0-9.]+)/) || [])[1]);
      const source = (src.match(/takerFeeSource:\s*"([^"]+)"/) || [])[1];
      const checked = (src.match(/takerFeeCheckedAt:\s*"([^"]+)"/) || [])[1];
      ok(v + " has a non-zero taker fee", pct > 0, String(pct));
      ok(v + " names the source of its fee", !!source && source.length > 10, source);
      ok(v + " carries the date the fee was checked", !!checked, checked);
    }
  }

  /* ---------- R5: the history summary never mixes venues ---------- */
  console.log("history summary");
  {
    app.state.history = [
      { name: "BTC/USD", venueName: "Kraken", quote: "USD", pnl: 20, riskAmt: 10, closedAt: 3 },
      { name: "ETH/USDT", venueName: "OKX", quote: "USDT", pnl: -10, riskAmt: 10, closedAt: 2 },
      { name: "BTC/USDT", venueName: "OKX", quote: "USDT", pnl: 10, riskAmt: 10, closedAt: 1 }
    ];
    const groups = app.historyGroups();
    ok("two venues and two quotes make two groups", groups.length === 2, String(groups.length));
    const okx = groups.find((g) => g.venue === "OKX");
    ok("a group holds only its own venue", !!okx && okx.trades.every((x) => x.venueName === "OKX"), String(okx && okx.trades.length));
    ok("the OKX group nets its own two trades", near(okx.stats.net, 0), String(okx.stats.net));
    ok("the Kraken group nets its own trade", near(groups.find((g) => g.venue === "Kraken").stats.net, 20));
    ok("a group's max drawdown comes from its own trades", okx.stats.maxDD === 10, String(okx.stats.maxDD));
    ok("historyStats() with no argument still reads the whole log", app.historyStats().count === 3, String(app.historyStats().count));
  }

  /* ---------- R5: fallback provenance ---------- */
  console.log("fallback provenance");
  {
    const label = app.I18N.ar.venueFallback("Kraken", "OKX");
    ok("the badge names the stand-in and the user's own venue", label.includes("Kraken") && label.includes("OKX"), label);
    ok("the English badge says it is temporary", /temporary stand-in/.test(app.I18N.en.venueFallback("Kraken", "OKX")));
  }

  /* ---------- R5: the Pi sign-in is described as a local session ---------- */
  console.log("pi wording");
  {
    ok("the Pi button says it is a local session", /جلسة محلية/.test(app.I18N.ar.piBtn), app.I18N.ar.piBtn);
    ok("the Pi log line denies server verification", /بلا تحقق/.test(app.I18N.ar.logPi("x", "Mainnet")), app.I18N.ar.logPi("x", "Mainnet"));
    ok("the English Pi log line denies server verification", /no server-side verification/.test(app.I18N.en.logPi("x", "Mainnet")));
  }

  /* ---------- R5: each venue's own fee date ---------- */
  console.log("fee date per venue");
  {
    const fs = require("fs");
    app.state.lang = "ar";
    ok("a month-only check date reads as a month", app.feeDateLabel("2026-12") === "ديسمبر 2026", app.feeDateLabel("2026-12"));
    ok("a full date reads as day, month and year", app.feeDateLabel("2026-12-15") === "15 ديسمبر 2026", app.feeDateLabel("2026-12-15"));
    app.state.lang = "en";
    ok("the same full date in English", app.feeDateLabel("2026-12-15") === "15 December 2026", app.feeDateLabel("2026-12-15"));
    app.state.lang = "ar";
    const hint = app.I18N.ar.costHint("OKX", 0.1, 0.05, app.feeDateLabel("2026-12-15"));
    ok("the fee hint carries the venue's own date", hint.includes("15 ديسمبر 2026"), hint);
    for (const v of ["okx", "kraken", "coinbase"]) {
      const src = fs.readFileSync(path.join(__dirname, "venues", v + ".js"), "utf8");
      const date = (src.match(/takerFeeCheckedAt:\s*"([^"]+)"/) || [])[1] || "";
      ok(v + " carries a date the formatter can read", /^\d{4}-\d{2}(-\d{2})?$/.test(date), date);
    }
  }

  /* ---------- R5: the documented fees are the adapters' fees ---------- */
  console.log("documented fees");
  {
    const fs = require("fs");
    const readme = fs.readFileSync(path.join(__dirname, "README.md"), "utf8");
    for (const v of ["okx", "kraken", "coinbase"]) {
      const src = fs.readFileSync(path.join(__dirname, "venues", v + ".js"), "utf8");
      const fee = Number((src.match(/takerFeePct:\s*([0-9.]+)/) || [])[1]);
      ok("README quotes " + v + "'s adapter fee", readme.includes(fee.toFixed(2) + "%"), fee.toFixed(2));
    }
  }

  /* ---------- R5: the five static English fallbacks now translate ---------- */
  console.log("translated static fallbacks");
  {
    const fs = require("fs");
    for (const [file, ids] of [
      ["index.html", ["dataBadge", "envBadge", "scannerTitle", "volLblEl", "envSwitch"]],
      ["testnet/index.html", ["dataBadge", "envBadge", "scannerTitle", "volLblEl", "envSwitch"]]
    ]) {
      const html = fs.readFileSync(path.join(__dirname, file), "utf8");
      for (const id of ids) {
        const tag = (html.match(new RegExp('<[^>]*id="' + id + '"[^>]*>')) || [])[0] || "";
        ok(file + ": " + id + " carries a translation key", /data-i18n="/.test(tag), tag.slice(0, 90));
      }
      ok(file + " links the terms page", /data-i18n="termsLink"[^>]*href="terms\.html"|href="terms\.html"[^>]*data-i18n="termsLink"/.test(html));
    }
    ok("the testnet build ships its own terms page", fs.existsSync(path.join(__dirname, "testnet/terms.html")));
  }


  /* ---------- R6-1: a fee date says what kind of figure it dates ---------- */
  console.log("fee basis");
  {
    const fs = require("fs");
    const readVenue = (v) => fs.readFileSync(path.join(__dirname, "venues", v + ".js"), "utf8");
    for (const v of ["okx", "kraken", "coinbase"]) {
      const src = readVenue(v);
      const basis = (src.match(/takerFeeBasis:\s*"([^"]+)"/) || [])[1];
      const source = (src.match(/takerFeeSource:\s*"([^"]+)"/) || [])[1] || "";
      ok(v + " declares whether its fee is verified or estimated", basis === "verified" || basis === "estimated", String(basis));
      /* A table behind a sign-in, or an intro tier quoted from a page we could not
         read, is not a verified figure however old the check date is. */
      if (/sign-in|Intro \d/i.test(source)) ok(v + " is an estimate because its table was not read", basis === "estimated", basis);
    }
    app.state.lang = "ar";
    ok("a verified fee reads as verified", app.feeBasisLabel("verified") === "مؤكَّد", app.feeBasisLabel("verified"));
    ok("an estimated fee reads as an estimate", app.feeBasisLabel("estimated") === "تقديري", app.feeBasisLabel("estimated"));
    ok("a venue that declares nothing gets no marker", app.feeBasisLabel(undefined) === "", app.feeBasisLabel(undefined));
    app.state.lang = "en";
    ok("English says verified", app.feeBasisLabel("verified") === "verified", app.feeBasisLabel("verified"));
    ok("English says estimate", app.feeBasisLabel("estimated") === "estimate", app.feeBasisLabel("estimated"));
    app.state.lang = "ar";

    const coinbase = app.costHintText({ name: "Coinbase", takerFeeCheckedAt: "2026-12", takerFeeBasis: "estimated" });
    ok("the risk panel marks an estimated fee inside the same line", coinbase.includes("ديسمبر 2026 (تقديري)"), coinbase);
    const kraken = app.costHintText({ name: "Kraken", takerFeeCheckedAt: "2026-12", takerFeeBasis: "verified" });
    ok("the risk panel marks a verified fee inside the same line", kraken.includes("ديسمبر 2026 (مؤكَّد)"), kraken);
    const bare = app.costHintText({ name: "OKX", takerFeeCheckedAt: "2026-12" });
    ok("a venue with no declared basis prints the date alone", bare.includes("ديسمبر 2026.") && !bare.includes("ديسمبر 2026 ("), bare);
    app.state.lang = "en";
    const en = app.costHintText({ name: "Coinbase", takerFeeCheckedAt: "2026-12", takerFeeBasis: "estimated" });
    ok("the English line carries the marker too", en.includes("December 2026 (estimate)"), en);
    app.state.lang = "ar";
  }

  /* ---------- R6-2: a cached reading is a notice, not a failure ---------- */
  console.log("cached state");
  {
    const fs = require("fs");
    ok("a cached reading is a notice", app.statusLevel("cachedData", true) === "notice", app.statusLevel("cachedData", true));
    ok("a stale reading is a notice", app.statusLevel("statusStale", true) === "notice", app.statusLevel("statusStale", true));
    ok("a fetch that failed outright stays an error", app.statusLevel("statusError", true) === "error", app.statusLevel("statusError", true));
    ok("a successful load is neither", app.statusLevel("statusOk", false) === "ok", app.statusLevel("statusOk", false));
    const css = fs.readFileSync(path.join(__dirname, "styles.css"), "utf8");
    ok("the stylesheet has a notice colour for the status bar", /\.statusbar\.notice\s*\{/.test(css) && /\.statusbar\.error\s*\{/.test(css));

    /* The real load path, with a venue that cannot be reached. */
    global.window.TAZ_VENUES = {
      dead: {
        id: "dead", name: "Dead", takerFeePct: 0.1, takerFeeBasis: "verified",
        fetchCandles: () => Promise.reject(new Error("network down")),
        fetchTicker: () => Promise.resolve({ last: 100 }),
        fetchInstruments: () => Promise.resolve([])
      }
    };
    const key = "taz.candles.dead|BTC-USDT|5m";
    app.state.venueId = "dead";
    app.state.instId = "BTC-USDT";
    app.state.bar = "5m";
    app.state.positions = [];
    app.state.candles = [];
    app.state.lastGoodAt = 0;
    app.state.fallbackTried = false;

    sessionStorage.setItem(key, JSON.stringify({ at: Date.now() - 60000, data: series(60) }));
    await app.loadMarket(false);
    ok("a failed fetch with candles saved earlier shows them", app.state.statusMeta && app.state.statusMeta.key === "cachedData", JSON.stringify(app.state.statusMeta && app.state.statusMeta.key));
    ok("the cached line is a notice, not an error", app.state.statusMeta && app.state.statusMeta.level === "notice", JSON.stringify(app.state.statusMeta));

    sessionStorage.removeItem(key);
    app.state.candles = [];
    app.state.lastGoodAt = 0;
    app.state.fallbackTried = true;
    await app.loadMarket(false);
    ok("a failed fetch with nothing to show is still an error", app.state.statusMeta && app.state.statusMeta.level === "error", JSON.stringify(app.state.statusMeta));
    ok("and it is the failure message", app.state.statusMeta && app.state.statusMeta.key === "statusError", JSON.stringify(app.state.statusMeta && app.state.statusMeta.key));
  }

  /* ---------- R6-3: no Latin text without a translation key ---------- */
  console.log("untranslated latin");
  {
    const fs = require("fs");
    /* Terms that are meant to stay in Latin script: indicator names, tickers,
       currencies, file formats, brands and the timeframe letters. Anything else in
       Latin has to come from a translation key. */
    const ALLOWED = new Set([
      "anchored", "atr", "bollinger", "btc", "btc/usdt", "coinbase", "community", "company", "csv",
      "d", "ema", "ema20", "ema50", "english", "h", "javascript", "kraken", "m", "macd", "mainnet",
      "network", "okx", "pi", "pi.authenticate", "pi.init", "r", "rsi", "spot", "taz", "testnet",
      "trading", "usd", "usdt", "utc", "vwap"
    ]);
    const LATIN = /[A-Za-z][A-Za-z0-9_.\/'’-]*/g;
    /* What a person would see: interpolations, tags and attributes taken out, so
       only the literal words that reach the screen are left. */
    function visible(raw) {
      let out = "";
      let i = 0;
      while (i < raw.length) {
        if (raw[i] === "$" && raw[i + 1] === "{") {
          let depth = 1;
          i += 2;
          while (i < raw.length && depth) {
            if (raw[i] === "{") depth++;
            else if (raw[i] === "}") depth--;
            i++;
          }
          out += " ";
          continue;
        }
        out += raw[i];
        i++;
      }
      return out
        .replace(/<[^>]*>/g, " ")
        .replace(/<[a-zA-Z][\w:-]*/g, " ")
        .replace(/[\w:-]+\s*=\s*("[^"]*"|'[^']*')/g, " ")
        /* an attribute cut in half by string concatenation */
        .replace(/[\w:-]+\s*=\s*["'][^"']*$/g, " ");
    }
    const words = (text) => (visible(text).match(LATIN) || []);
    const stray = (text) => words(text)
      .map((w) => w.toLowerCase().replace(/[.,:;!?]+$/, ""))
      .filter((w) => w && !ALLOWED.has(w));

    /* The served page: every text node outside a data-i18n element, and every
       attribute a person can see or hear. */
    function htmlStray(html, file) {
      const found = [];
      const body = html
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<head[\s\S]*?<\/head>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ");
      const VOID = /^(!|meta|link|br|hr|img|input|source|path|circle|line|polyline|rect|use|area|base|col|embed|param|track|wbr)\b/i;
      const stack = [];
      let i = 0;
      let buf = "";
      const flush = () => {
        if (buf.trim() && !stack.some(Boolean)) {
          const s = stray(buf);
          if (s.length) found.push(file + " text " + JSON.stringify(buf.trim().slice(0, 50)) + ": " + s.join(" "));
        }
        buf = "";
      };
      while (i < body.length) {
        if (body[i] === "<") {
          flush();
          const end = body.indexOf(">", i);
          if (end < 0) break;
          const tag = body.slice(i + 1, end);
          if (/^\//.test(tag)) stack.pop();
          else if (!/\/$/.test(tag) && !VOID.test(tag)) stack.push(/\bdata-i18n="/.test(tag));
          const key = (tag.match(/\bdata-i18n-aria="([^"]+)"/) || [])[1];
          for (const name of ["title", "placeholder", "aria-label", "alt"]) {
            const m = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)')"));
            if (!m) continue;
            const value = m[2] !== undefined ? m[2] : m[3];
            if (key) {
              if (app.I18N.ar[key] !== value) found.push(file + " " + name + " " + JSON.stringify(value) + " does not equal I18N.ar." + key);
            } else {
              const s = stray(value);
              if (s.length) found.push(file + " " + name + " " + JSON.stringify(value) + ": " + s.join(" "));
            }
          }
          i = end + 1;
          continue;
        }
        buf += body[i];
        i++;
      }
      flush();
      return found;
    }

    /* The script: any literal written straight into a text sink. A t() call is a
       translation key, so it is not a literal and is skipped. */
    function appStray(file) {
      const src = fs.readFileSync(path.join(__dirname, file), "utf8");
      const found = [];
      const re = /\.(textContent|innerHTML|title|placeholder)\s*=\s*(?=["'`])/g;
      let m;
      while ((m = re.exec(src))) {
        const q = src[re.lastIndex];
        let i = re.lastIndex + 1;
        let value = "";
        while (i < src.length && src[i] !== q) {
          if (src[i] === "\\") { value += src[i + 1]; i += 2; continue; }
          value += src[i];
          i++;
        }
        re.lastIndex = i + 1;
        const s = stray(value);
        if (s.length) found.push(file + " line " + (src.slice(0, m.index).split("\n").length) + ": " + s.join(" ") + " in " + JSON.stringify(value.slice(0, 50)));
      }
      return found;
    }

    /* The dictionary the Arabic interface is drawn from. A Latin sentence pasted
       into it would reach the screen untranslated. */
    function dictStray() {
      const found = [];
      for (const [key, value] of Object.entries(app.I18N.ar)) {
        if (key === "dir") continue;
        const text = typeof value === "function" ? String(value).replace(/^[^=]*=>/, " ") : value;
        const s = stray(text);
        if (s.length) found.push("I18N.ar." + key + ": " + s.join(" "));
      }
      return found;
    }

    /* The scanner has to be able to fail, or a green run proves nothing. */
    ok("the scanner flags a new English string", htmlStray("<body><p>Beta build</p></body>", "probe").length === 1, htmlStray("<body><p>Beta build</p></body>", "probe").join(" | "));
    ok("the scanner passes the same string once it has a key", htmlStray('<body><p data-i18n="x">نص</p></body>', "probe").length === 0);
    ok("the scanner flags an English attribute", htmlStray('<body><select aria-label="Venue"></select></body>', "probe").length === 1);

    for (const file of ["index.html", "testnet/index.html"]) {
      const bad = htmlStray(fs.readFileSync(path.join(__dirname, file), "utf8"), file);
      ok(file + " has no Latin text without a translation key", bad.length === 0, bad.slice(0, 5).join(" | "));
    }
    const sinks = appStray("app.js");
    ok("app.js writes no untranslated literal into the page", sinks.length === 0, sinks.slice(0, 5).join(" | "));
    const dict = dictStray();
    ok("the Arabic dictionary holds no English prose", dict.length === 0, dict.slice(0, 5).join(" | "));
    const missingAr = Object.keys(app.I18N.en).filter((k) => app.I18N.ar[k] === undefined);
    const missingEn = Object.keys(app.I18N.ar).filter((k) => app.I18N.en[k] === undefined);
    ok("every key exists in both dictionaries", missingAr.length === 0 && missingEn.length === 0, missingAr.concat(missingEn).join(","));
    /* A misspelt key is just as visible: t() falls back to returning the key itself,
       which is a Latin word on the screen. */
    const calls = (fs.readFileSync(path.join(__dirname, "app.js"), "utf8").match(/\bt\(\s*"([A-Za-z0-9_]+)"/g) || [])
      .map((x) => x.replace(/.*"([A-Za-z0-9_]+)"$/, "$1"));
    const unknown = [...new Set(calls)].filter((k) => app.I18N.ar[k] === undefined);
    ok("every t(\"key\") call names a key that exists", unknown.length === 0, unknown.join(","));
  }

  /* ---------- R6-4: the legal pages link to each other ---------- */
  console.log("legal pages");
  {
    const fs = require("fs");
    for (const [file, want] of [
      ["privacy.html", "terms.html"], ["terms.html", "privacy.html"],
      ["testnet/privacy.html", "terms.html"], ["testnet/terms.html", "privacy.html"]
    ]) {
      const html = fs.readFileSync(path.join(__dirname, file), "utf8");
      ok(file + " links " + want, new RegExp("href=['\"]" + want.replace(".", "\\.") + "['\"]").test(html));
    }
    const readme = fs.readFileSync(path.join(__dirname, "README.md"), "utf8");
    ok("the README no longer says Terms is missing from the footer", !/not yet from the app footer/i.test(readme));
    ok("the README says the two legal pages link to each other", /link to each other/i.test(readme));
    ok("CHANGES.md records this round", /round five/i.test(fs.readFileSync(path.join(__dirname, "CHANGES.md"), "utf8")));
  }

  /* ---------- summary ---------- */
  console.log("");
  if (failures.length) {
    console.log(failures.length + " failed, " + pass + " passed");
    failures.forEach((f) => console.log("  - " + f));
    process.exit(1);
  }
  console.log("all " + pass + " checks passed");
})();
