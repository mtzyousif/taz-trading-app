/* Taz Trading — venue adapter: Kraken spot.
   Docs: https://docs.kraken.com/api/docs/rest-api/get-ohlc-data
   Public market data only: no API key, no account, CORS allowed.

   Kraken uses its own pair codes (XXBTZUSD, XDGUSD ...), which is exactly why
   the engine above this adapter works on normalized {t,o,h,l,c,v} candles and
   never sees a venue-specific symbol.
*/
(function () {
  "use strict";

  const API = "https://api.kraken.com/0/public";
  // Kraken pair code -> display symbol
  const PAIRS = {
    XXBTZUSD: { symbol: "BTC/USD", base: "BTC", quote: "USD", kind: "crypto" },
    XETHZUSD: { symbol: "ETH/USD", base: "ETH", quote: "USD", kind: "crypto" },
    SOLUSD: { symbol: "SOL/USD", base: "SOL", quote: "USD", kind: "crypto" },
    XXRPZUSD: { symbol: "XRP/USD", base: "XRP", quote: "USD", kind: "crypto" },
    XDGUSD: { symbol: "DOGE/USD", base: "DOGE", quote: "USD", kind: "crypto" },
    PAXGUSD: { symbol: "PAXG/USD", base: "PAXG", quote: "USD", kind: "gold" }
  };

  /* The device clock can be minutes off, which used to let a still-forming candle
     through. Track the venue's own clock from the HTTP Date header and prefer it. */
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
      const body = await res.json();
      if (body.error && body.error.length) throw new Error(body.error.join(", "));
      return body.result;
    } finally {
      clearTimeout(timer);
    }
  }

  window.TAZ_REGISTER_VENUE({
    id: "kraken",
    name: "Kraken",
    /* Kraken Pro spot Tier 1 taker fee, from the published fee schedule. */
    takerFeePct: 0.8,
    takerFeeSource: "Kraken Pro spot, Tier 1: taker 0.80%, maker 0.40%",
    takerFeeCheckedAt: "2026-12",
    /* Read from the published Kraken Pro spot fee schedule. */
    takerFeeBasis: "verified",
    docs: "https://docs.kraken.com/api/docs/rest-api/get-ohlc-data",
    homepage: "https://www.kraken.com",
    defaultInstrument: "XXBTZUSD",
    instruments: Object.keys(PAIRS).map((id) => Object.assign({ id }, PAIRS[id])),
    timeframes: { "1m": 1, "5m": 5, "15m": 15, "1h": 60, "4h": 240, "1d": 1440 },
    maxCandlePage: 720,
    paging: false,

    async fetchCandles(instrumentId, timeframe) {
      const interval = this.timeframes[timeframe];
      if (!interval) throw new Error("Kraken does not support " + timeframe);
      const result = await getJson(`${API}/OHLC?pair=${instrumentId}&interval=${interval}`);
      const key = Object.keys(result).find((k) => k !== "last");
      if (!key) throw new Error("Kraken returned no candles");
      const rows = result[key];
      /* Kraken reports "last" as the close time of the final candle, which is the
         most reliable server clock in the response. */
      const lastClose = Number(result.last);
      const nowSec = (Number.isFinite(lastClose) && lastClose > 0 ? lastClose * 1000 : serverNow()) / 1000;
      return rows
        .map((r) => ({ t: Number(r[0]) * 1000, o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[6]) }))
        // Kraken's last row is the interval still forming; keep closed candles only
        .filter((c) => c.t / 1000 + interval * 60 <= nowSec)
        .sort((a, b) => a.t - b.t);
    },

    async fetchTicker(instrumentId) {
      const result = await getJson(`${API}/Ticker?pair=${instrumentId}`);
      const key = Object.keys(result)[0];
      const tk = result[key];
      if (!tk) throw new Error("Kraken returned no ticker");
      /* Kraken's ticker "o" is today's opening price, not the price 24h ago, so
         the 24h change is measured from the hourly candles instead. */
      let open24h = Number(tk.o);
      try {
        const ohlc = await getJson(`${API}/OHLC?pair=${instrumentId}&interval=60`);
        const okey = Object.keys(ohlc).find((k) => k !== "last");
        const rows = okey ? ohlc[okey] : [];
        if (rows.length > 24) open24h = Number(rows[rows.length - 25][4]);
      } catch (e) {
        /* keep the daily open if the hourly series is unavailable */
      }
      return {
        last: Number(tk.c[0]),
        open24h,
        high24h: Number(tk.h[1]),
        low24h: Number(tk.l[1]),
        volume24h: Number(tk.v[1]),
        volumeIsQuote: false,
        ts: Date.now()
      };
    },

    async fetchInstruments() {
      const result = await getJson(`${API}/AssetPairs`);
      return Object.keys(PAIRS)
        .filter((id) => result[id])
        .map((id) => ({
          id,
          symbol: PAIRS[id].symbol,
          base: PAIRS[id].base,
          quote: PAIRS[id].quote,
          kind: PAIRS[id].kind,
          priceDecimals: result[id].pair_decimals
        }));
    }
  });
})();
