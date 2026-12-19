/* Taz Trading — venue adapter: OKX spot.
   Docs: https://www.okx.com/docs-v5/en/#rest-api-market-data
   Public market data only: no API key, no account, CORS allowed.

   Adapter contract (every venue implements this, see README):
     id, name, docs, homepage
     instruments[]        fallback list of { id, symbol, base, quote, kind }
     defaultInstrument    id used when the venue is selected
     timeframes           canonical timeframe -> venue timeframe code
     fetchCandles(id, tf) -> Promise<[{t,o,h,l,c,v}]>  ascending, closed candles only
     fetchTicker(id)      -> Promise<{last, open24h, high24h, low24h, volume24h, volumeIsQuote, ts}>
     fetchInstruments()   -> Promise<[{id, symbol, base, quote, priceDecimals}]>  optional
*/
(function () {
  "use strict";

  const API = "https://www.okx.com/api/v5";
  const WHITELIST = ["BTC-USDT", "ETH-USDT", "SOL-USDT", "XRP-USDT", "DOGE-USDT", "PAXG-USDT"];

  async function getJson(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const body = await res.json();
      if (body.code !== "0") throw new Error(body.msg || "OKX error");
      return body.data;
    } finally {
      clearTimeout(timer);
    }
  }

  const decimals = (tick) => {
    const s = String(tick || "0.01");
    const i = s.indexOf(".");
    return i === -1 ? 0 : s.length - i - 1;
  };

  window.TAZ_REGISTER_VENUE({
    id: "okx",
    name: "OKX",
    /* Published spot taker fee for the standard (regular user) tier on the global
       venue, used as the default cost in the paper plan and the backtest. */
    takerFeePct: 0.1,
    takerFeeSource: "OKX global fee schedule, regular user taker 0.10%",
    takerFeeCheckedAt: "2026-12-15",
    /* Not read from the global fee page ourselves: the figure is carried over, so
       the panel marks it as an estimate rather than a check. */
    takerFeeBasis: "estimated",
    /* Recorded here, not shown in the app: the figure is carried from round three.
       www.okx.com/fees served us the US entity's table (regular user taker 0.35%),
       a different entity from the global venue this adapter queries. */
    takerFeeCheckedNote: "Carried from round three and not re-read since. The 0.35% on www.okx.com/fees is the US entity's table, not this venue's rate.",
    docs: "https://www.okx.com/docs-v5/en/#rest-api-market-data",
    homepage: "https://www.okx.com",
    defaultInstrument: "BTC-USDT",
    instruments: WHITELIST.map((id) => {
      const [base, quote] = id.split("-");
      return { id, symbol: base + "/" + quote, base, quote, kind: "crypto" };
    }),
    timeframes: { "1m": "1m", "5m": "5m", "15m": "15m", "1h": "1H", "4h": "4H", "1d": "1D" },
    maxCandlePage: 300,
    paging: true,

    /* opts.beforeTs asks for candles older than that timestamp (OKX "after"),
       which is how the weekly/monthly views reach further back than one page. */
    async fetchCandles(instrumentId, timeframe, limit, opts) {
      const bar = this.timeframes[timeframe];
      if (!bar) throw new Error("OKX does not support " + timeframe);
      const before = opts && opts.beforeTs ? `&after=${opts.beforeTs}` : "";
      const raw = await getJson(`${API}/market/candles?instId=${instrumentId}&bar=${bar}&limit=${Math.min(limit || 200, 300)}${before}`);
      return raw
        .map((r) => ({ t: Number(r[0]), o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[5]), closed: r[8] === "1" }))
        .filter((c) => c.closed)
        .sort((a, b) => a.t - b.t);
    },

    async fetchTicker(instrumentId) {
      const data = await getJson(`${API}/market/ticker?instId=${instrumentId}`);
      const tk = data && data[0];
      if (!tk) throw new Error("OKX returned no ticker");
      return {
        last: Number(tk.last),
        open24h: Number(tk.open24h),
        high24h: Number(tk.high24h),
        low24h: Number(tk.low24h),
        volume24h: Number(tk.volCcy24h),
        volumeIsQuote: true,
        ts: Number(tk.ts)
      };
    },

    async fetchInstruments() {
      const data = await getJson(`${API}/public/instruments?instType=SPOT`);
      const byId = new Map();
      data.forEach((row) => {
        if (!WHITELIST.includes(row.instId)) return;
        byId.set(row.instId, {
          id: row.instId,
          symbol: row.instId.replace("-", "/"),
          base: row.baseCcy,
          quote: row.quoteCcy,
          kind: row.instId === "PAXG-USDT" ? "gold" : "crypto",
          priceDecimals: decimals(row.tickSz)
        });
      });
      return WHITELIST.map((id) => byId.get(id)).filter(Boolean);
    }
  });
})();
