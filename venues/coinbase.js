/* Taz Trading — venue adapter: Coinbase Exchange (spot).
   Docs: https://docs.cdp.coinbase.com/exchange/reference/exchangerestapi_getproductcandles
   Public market data only: no API key, no account, CORS allowed.

   Coinbase supports 1m/5m/15m/1h/6h/1d granularities only, so this adapter
   declares just those. The UI reads the timeframe list from the adapter, which
   is how a venue with a different set stays honest instead of faking a 4h bar.
*/
(function () {
  "use strict";

  const API = "https://api.exchange.coinbase.com";
  const PRODUCTS = {
    "BTC-USD": { symbol: "BTC/USD", kind: "crypto" },
    "ETH-USD": { symbol: "ETH/USD", kind: "crypto" },
    "SOL-USD": { symbol: "SOL/USD", kind: "crypto" },
    "XRP-USD": { symbol: "XRP/USD", kind: "crypto" },
    "DOGE-USD": { symbol: "DOGE/USD", kind: "crypto" },
    "PAXG-USD": { symbol: "PAXG/USD", kind: "gold" }
  };

  /* Coinbase does not return a server clock, so take it from the HTTP Date header
     instead of trusting the device. */
  let serverSkewMs = 0;
  function serverNow() {
    return Date.now() + serverSkewMs;
  }

  async function getJson(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const headerDate = res.headers.get("date");
      if (headerDate) {
        const ms = Date.parse(headerDate);
        if (Number.isFinite(ms)) serverSkewMs = ms - Date.now();
      }
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  window.TAZ_REGISTER_VENUE({
    id: "coinbase",
    name: "Coinbase",
    /* Coinbase Advanced intro tier taker fee (under $1K 30-day volume). */
    takerFeePct: 1.2,
    takerFeeSource: "Coinbase Advanced, Intro 1: taker 1.20%; the official table sits behind a sign-in",
    takerFeeCheckedAt: "2026-12",
    /* The official table sits behind a sign-in, so 1.20% is the intro tier as
       reported, not a figure read from the table itself. */
    takerFeeBasis: "estimated",
    docs: "https://docs.cdp.coinbase.com/exchange/reference/exchangerestapi_getproductcandles",
    homepage: "https://www.coinbase.com",
    defaultInstrument: "BTC-USD",
    instruments: Object.keys(PRODUCTS).map((id) => {
      const [base, quote] = id.split("-");
      return { id, symbol: PRODUCTS[id].symbol, base, quote, kind: PRODUCTS[id].kind };
    }),
    timeframes: { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "6h": 21600, "1d": 86400 },
    maxCandlePage: 300,
    paging: true,

    /* opts.beforeTs asks for the 300 candles that end at that timestamp, which is
       how the weekly/monthly views reach further back than one page. */
    async fetchCandles(instrumentId, timeframe, limit, opts) {
      const granularity = this.timeframes[timeframe];
      if (!granularity) throw new Error("Coinbase does not support " + timeframe);
      const want = Math.min(limit || 200, 300);
      let url = `${API}/products/${instrumentId}/candles?granularity=${granularity}`;
      if (opts && opts.beforeTs) {
        const end = Math.floor(opts.beforeTs / 1000);
        const start = end - want * granularity;
        url += `&start=${new Date(start * 1000).toISOString()}&end=${new Date(end * 1000).toISOString()}`;
      }
      const raw = await getJson(url);
      const nowSec = serverNow() / 1000;
      // Coinbase rows are [time, low, high, open, close, volume], newest first
      return raw
        .map((r) => ({ t: Number(r[0]) * 1000, l: Number(r[1]), h: Number(r[2]), o: Number(r[3]), c: Number(r[4]), v: Number(r[5]) }))
        .filter((c) => c.t / 1000 + granularity <= nowSec)
        .sort((a, b) => a.t - b.t)
        .slice(-want);
    },

    async fetchTicker(instrumentId) {
      const st = await getJson(`${API}/products/${instrumentId}/stats`);
      return {
        last: Number(st.last),
        open24h: Number(st.open),
        high24h: Number(st.high),
        low24h: Number(st.low),
        volume24h: Number(st.volume),
        volumeIsQuote: false,
        ts: Date.now()
      };
    },

    async fetchInstruments() {
      const all = await getJson(`${API}/products`);
      const wanted = new Map(all.filter((p) => PRODUCTS[p.id]).map((p) => [p.id, p]));
      return Object.keys(PRODUCTS)
        .filter((id) => wanted.has(id))
        .map((id) => {
          const p = wanted.get(id);
          const inc = String(p.quote_increment || "0.01");
          const dot = inc.indexOf(".");
          return {
            id,
            symbol: PRODUCTS[id].symbol,
            base: p.base_currency,
            quote: p.quote_currency,
            kind: PRODUCTS[id].kind,
            priceDecimals: dot === -1 ? 0 : inc.length - dot - 1
          };
        });
    }
  });
})();
