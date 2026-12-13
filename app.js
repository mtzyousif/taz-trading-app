"use strict";

/* ============================================================
   Taz Trading — live crypto charting, transparent signal scoring
   and position-size risk planning.
   Data: OKX public REST API (no keys, no account, CORS-enabled).
   Execution: paper only. Nothing is ever sent to an exchange.
   ============================================================ */

/* Pi environment comes from pi-config.js, which sits next to this file.
   Two deployments share this code: one for the Testnet app and one for the
   Mainnet app registered in the Pi Developer Portal. The Pi SDK connects to
   whichever network the registered app is on, so only the label differs. */
function piCfg() {
  return Object.assign({ env: "mainnet", sandbox: false }, (typeof window !== "undefined" && window.TAZ_PI) || {});
}

const CANDLE_LIMIT = 200;
const CACHE_TTL_MS = 20000;
const TICKER_TTL_MS = 15000;
const AUTO_REFRESH_MS = 45000;
const STORE_POSITIONS = "taz.paper.v1";
const STORE_LOG = "taz.log.v1";
const STORE_VENUE = "taz.venue.v1";

const TIMEFRAME_LABELS = { "1m": "1m", "5m": "5m", "15m": "15m", "1h": "1h", "4h": "4h", "6h": "6h", "1d": "1D" };

const I18N = {
  ar: {
    dir: "rtl",
    paperBadge: "تداول ورقي",
    assetLbl: "الأصل",
    tfLbl: "الإطار الزمني",
    refreshBtn: "تحديث",
    piBtn: "تسجيل الدخول بـ Pi",
    statusLoading: "جارٍ تحميل بيانات السوق الحقيقية…",
    chipLevels: "المستويات",
    entryLbl: "الدخول (آخر إغلاق)",
    slLbl: "وقف الخسارة",
    tp1Lbl: "الهدف الأول",
    rrLbl: "المخاطرة / العائد",
    scannerTitle: "ماسح الفرص",
    scannerHint: "اضغط على أي صف لعرضه على الشارت",
    colAsset: "الأصل",
    colTf: "الإطار",
    colBias: "الاتجاه",
    colScore: "التوافق",
    colEntry: "الدخول",
    colSl: "الوقف",
    colTp: "الهدف",
    colSide: "النوع",
    colNow: "السعر الحالي",
    colPnl: "الربح/الخسارة",
    scannerLoading: "جارٍ فحص ٦ أسواق على إطاري 5m و 1h…",
    logTitle: "الصفقات الورقية والسجل",
    clearBtn: "مسح",
    logEmpty: "لا توجد صفقات ورقية بعد.",
    tickerTitle: "لمحة عن السوق",
    lastLbl: "آخر سعر",
    chgLbl: "تغير ٢٤ ساعة",
    highLbl: "أعلى ٢٤ ساعة",
    lowLbl: "أدنى ٢٤ ساعة",
    volLblQuote: "حجم ٢٤ ساعة (عملة التسعير)",
    volLblBase: "حجم ٢٤ ساعة (الأصل)",
    venueLbl: "المنصة",
    venueNote: "بيانات من الواجهة العامة للمنصة، بدون مفاتيح ولا حساب.",
    scanVenue: (v) => `ماسح الفرص — ${v}`,
    scoreTitle: "لماذا هذا الاتجاه",
    scoreHint: "كل عامل محسوب من الشموع الحقيقية على الإطار المختار. الدرجة تعني عدد العوامل المتوافقة، وليست توقعاً أو نسبة دقة.",
    scoreTotalLbl: "التوافق",
    riskTitle: "إدارة المخاطر وحجم المركز",
    capLbl: "رأس المال (USDT)",
    riskPctLbl: "نسبة المخاطرة للصفقة (%)",
    riskAmtLbl: "مبلغ المخاطرة",
    posSizeLbl: "قيمة المركز",
    unitsLbl: "عدد الوحدات",
    levLbl: "المركز ÷ رأس المال",
    execBtn: "مراجعة صفقة ورقية",
    execNote: "تداول ورقي فقط: لا يُرسل أي أمر لأي منصة ولا تُخزَّن أي مفاتيح.",
    disclaimer: "أداة تعليمية. بيانات السوق من الواجهة العامة للمنصة المختارة في الأعلى (OKX أو Kraken أو Coinbase) وبدون تسجيل. لا يتم تنفيذ أي أوامر ولا تُخزَّن مفاتيح المنصات. لا شيء هنا نصيحة مالية.",
    privacyLink: "سياسة الخصوصية",
    modalTitle: "تأكيد الصفقة الورقية",
    modalDesc: "لا يُرسل أي أمر إلى أي منصة. سيتم تسجيل مركز محاكى في متصفحك لتتابع الخطة.",
    cancelBtn: "إلغاء",
    confirmBtn: "تأكيد الصفقة الورقية",
    clearPositionsBtn: "إغلاق كل الصفقات",
    closeBtn: "إغلاق",
    factorTrend: "اتجاه المتوسطات",
    factorMacd: "زخم MACD",
    factorRsi: "قوة RSI",
    factorVwap: "الموقع من VWAP",
    factorBb: "موقع Bollinger",
    stLong: "صاعد",
    stShort: "هابط",
    stFlat: "محايد",
    biasLong: "شراء",
    biasShort: "بيع",
    biasNeutral: "محايد",
    statusOk: (venue, name, tf, n, ts) => `${venue} · ${name} · ${tf} · ${n} شمعة · آخر تحديث ${timeStr(ts)}`,
    statusError: (msg) => `تعذر تحميل بيانات السوق: ${msg}`,
    statusStale: (ts) => `تعذر التحديث — تُعرض آخر بيانات ناجحة (${timeStr(ts)})`,
    scanDone: (n) => `تم فحص ${n} سوقاً.`,
    logRefreshed: (venue, name, tf) => `تم تحديث ${name} (${tf}) من ${venue}.`,
    logOpened: (side, name, price, venue) => `صفقة ورقية ${side} على ${name} (${venue}) عند ${price}.`,
    logClosed: (name, pnl) => `تم إغلاق صفقة ${name} — النتيجة ${pnl}.`,
    logCleared: "تم مسح السجل والصفقات الورقية.",
    logPi: (u, env) => `تم تسجيل الدخول بـ Pi باسم ${u} (${env}).`,
    logPiOff: "تسجيل الدخول بـ Pi يعمل داخل متصفح Pi فقط، بعد تسجيل التطبيق في بوابة مطوري Pi.",
    envMainnet: "شبكة Pi الرئيسية",
    envTestnet: "شبكة Pi التجريبية",
    envMainnetHint: "تطبيق Mainnet: معاملات بعملة Pi حقيقية.",
    envTestnetHint: "تطبيق Testnet: معاملات بعملة Test-Pi فقط، بلا قيمة.",
    goTestnet: "نسخة التجربة (Testnet)",
    goMainnet: "نسخة الإنتاج (Mainnet)",
    piSignedIn: (u) => `Pi: ${u}`,
    piUnavailable: "Pi غير متاح هنا",
    noData: "لا توجد بيانات كافية لهذا الإطار. جرّب إطاراً آخر أو اضغط تحديث.",
    riskInvalid: "أدخل رأس مال ونسبة مخاطرة أكبر من صفر.",
    unitsSuffix: "",
    langBtn: "English"
  },
  en: {
    dir: "ltr",
    paperBadge: "Paper only",
    assetLbl: "Asset",
    tfLbl: "Timeframe",
    refreshBtn: "Refresh",
    piBtn: "Sign in with Pi",
    statusLoading: "Loading live market data…",
    chipLevels: "Levels",
    entryLbl: "Entry (last close)",
    slLbl: "Stop loss",
    tp1Lbl: "Target (TP1)",
    rrLbl: "Risk / reward",
    scannerTitle: "Setup scanner",
    scannerHint: "Click a row to load it on the chart",
    colAsset: "Asset",
    colTf: "TF",
    colBias: "Bias",
    colScore: "Alignment",
    colEntry: "Entry",
    colSl: "SL",
    colTp: "TP1",
    colSide: "Side",
    colNow: "Now",
    colPnl: "P&L",
    scannerLoading: "Scanning 6 markets on 5m and 1h…",
    logTitle: "Paper trades & log",
    clearBtn: "Clear",
    logEmpty: "No paper trades yet.",
    tickerTitle: "Market snapshot",
    lastLbl: "Last",
    chgLbl: "24h change",
    highLbl: "24h high",
    lowLbl: "24h low",
    volLblQuote: "24h volume (quote)",
    volLblBase: "24h volume (base)",
    venueLbl: "Venue",
    venueNote: "Public market data from the venue, no keys, no account.",
    scanVenue: (v) => `Setup scanner — ${v}`,
    scoreTitle: "Why this bias",
    scoreHint: "Each factor is measured from the live candles on the selected timeframe. The score counts aligned factors; it is not a prediction or an accuracy claim.",
    scoreTotalLbl: "Alignment",
    riskTitle: "Risk & position size",
    capLbl: "Account capital (USDT)",
    riskPctLbl: "Risk per trade (%)",
    riskAmtLbl: "Risk amount",
    posSizeLbl: "Position notional",
    unitsLbl: "Units",
    levLbl: "Notional ÷ capital",
    execBtn: "Review paper trade",
    execNote: "Paper trade only: nothing is sent to any exchange and no keys are stored.",
    disclaimer: "Educational tool. Market data comes from the public market API of the venue selected in the header (OKX, Kraken or Coinbase), unauthenticated. No orders are placed, no exchange keys are stored. Nothing here is financial advice.",
    privacyLink: "Privacy policy",
    modalTitle: "Confirm paper trade",
    modalDesc: "Nothing is sent to an exchange. This records a simulated position in your browser so you can track the plan.",
    cancelBtn: "Cancel",
    confirmBtn: "Approve paper trade",
    clearPositionsBtn: "Close all positions",
    closeBtn: "Close",
    factorTrend: "Moving-average trend",
    factorMacd: "MACD momentum",
    factorRsi: "RSI strength",
    factorVwap: "Position vs VWAP",
    factorBb: "Bollinger position",
    stLong: "Bullish",
    stShort: "Bearish",
    stFlat: "Neutral",
    biasLong: "Long",
    biasShort: "Short",
    biasNeutral: "Neutral",
    statusOk: (venue, name, tf, n, ts) => `${venue} · ${name} · ${tf} · ${n} candles · updated ${timeStr(ts)}`,
    statusError: (msg) => `Could not load market data: ${msg}`,
    statusStale: (ts) => `Refresh failed — showing the last good data (${timeStr(ts)})`,
    scanDone: (n) => `Scanned ${n} markets.`,
    logRefreshed: (venue, name, tf) => `Refreshed ${name} (${tf}) from ${venue}.`,
    logOpened: (side, name, price, venue) => `Opened paper ${side} on ${name} (${venue}) at ${price}.`,
    logClosed: (name, pnl) => `Closed paper trade on ${name} — result ${pnl}.`,
    logCleared: "Cleared the log and all paper trades.",
    logPi: (u, env) => `Signed in with Pi as ${u} (${env}).`,
    logPiOff: "Pi sign-in works inside Pi Browser only, once the app is registered in the Pi Developer Portal.",
    envMainnet: "Pi Mainnet",
    envTestnet: "Pi Testnet",
    envMainnetHint: "Mainnet app: real Pi transactions.",
    envTestnetHint: "Testnet app: Test-Pi only, no value.",
    goTestnet: "Testnet version",
    goMainnet: "Mainnet version",
    piSignedIn: (u) => `Pi: ${u}`,
    piUnavailable: "Pi unavailable here",
    noData: "Not enough candles for this timeframe. Try another timeframe or press refresh.",
    riskInvalid: "Enter capital and a risk percentage above zero.",
    unitsSuffix: "",
    langBtn: "العربية"
  }
};

/* ---------------- state ---------------- */
const state = {
  lang: "ar",
  venueId: "okx",
  instruments: [],
  instId: "BTC-USDT",
  bar: "5m",
  candles: [],
  ticker: null,
  analysis: null,
  indicators: { ema: true, vwap: true, bb: true, levels: true },
  positions: [],
  log: [],
  piUser: null,
  lastGoodAt: null,
  statusMeta: null,
  scanRows: [],
  loading: false
};

const candleCache = new Map();
const tickerCache = new Map();

/* ---------------- venue plumbing ---------------- */
function venues() {
  return window.TAZ_VENUES || {};
}

function venueById(id) {
  return venues()[id] || null;
}

function currentVenue() {
  const list = venues();
  return list[state.venueId] || Object.values(list)[0] || null;
}

function venueName() {
  const v = currentVenue();
  return v ? v.name : "—";
}

/* ---------------- helpers ---------------- */
const $ = (id) => document.getElementById(id);
const t = (key, ...args) => {
  const value = I18N[state.lang][key];
  if (value === undefined) return key;
  return typeof value === "function" ? value(...args) : value;
};

function decimalsFor(v) {
  const abs = Math.abs(v);
  if (abs >= 1000) return 1;
  if (abs >= 100) return 2;
  if (abs >= 1) return 3;
  if (abs >= 0.1) return 4;
  return 5;
}

function fmtPrice(v, dec) {
  if (!Number.isFinite(v)) return "—";
  const d = typeof dec === "number" ? dec : decimalsFor(v);
  return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

function fmtMoney(v) {
  if (!Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtCompact(v) {
  if (!Number.isFinite(v)) return "—";
  if (Math.abs(v) >= 1e9) return (v / 1e9).toFixed(2) + "B";
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(2) + "M";
  if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(2) + "K";
  return v.toFixed(2);
}

function timeStr(ts) {
  const locale = state.lang === "ar" ? "ar-EG" : "en-GB";
  return new Date(ts).toLocaleTimeString(locale, { hour12: false });
}

function instrument(instId) {
  const hit = (state.instruments || []).find((i) => i.id === instId);
  if (hit) return hit;
  const v = currentVenue();
  const declared = v && v.instruments ? v.instruments.find((i) => i.id === instId) : null;
  if (declared) return declared;
  return { id: instId, symbol: instId, kind: "crypto" };
}

function instrumentSymbol(instId) {
  const i = instrument(instId);
  return i.symbol || i.id;
}

function priceDecimalsFor(instId) {
  const i = instrument(instId);
  return typeof i.priceDecimals === "number" ? i.priceDecimals : null;
}

/* ---------------- data ---------------- */
async function getCandles(venueId, instrumentId, timeframe) {
  const v = venueById(venueId);
  if (!v) throw new Error("Unknown venue: " + venueId);
  const key = venueId + "|" + instrumentId + "|" + timeframe;
  const hit = candleCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;
  const candles = await v.fetchCandles(instrumentId, timeframe, CANDLE_LIMIT);
  if (!candles || candles.length < 30) throw new Error(v.name + " returned too few candles");
  candleCache.set(key, { at: Date.now(), data: candles });
  return candles;
}

async function getTicker(venueId, instrumentId) {
  const v = venueById(venueId);
  if (!v) throw new Error("Unknown venue: " + venueId);
  const key = venueId + "|" + instrumentId;
  const hit = tickerCache.get(key);
  if (hit && Date.now() - hit.at < TICKER_TTL_MS) return hit.data;
  const tk = await v.fetchTicker(instrumentId);
  tickerCache.set(key, { at: Date.now(), data: tk });
  return tk;
}

async function loadInstruments(venueId) {
  const v = venueById(venueId);
  if (!v) return [];
  if (typeof v.fetchInstruments !== "function") return (v.instruments || []).slice();
  try {
    const live = await v.fetchInstruments();
    if (live && live.length) return live;
  } catch (err) {
    /* fall back to the adapter's declared list so the UI stays usable */
  }
  return (v.instruments || []).slice();
}

/* ---------------- indicators ---------------- */
function ema(values, period) {
  const k = 2 / (period + 1);
  const out = [];
  let prev;
  for (let i = 0; i < values.length; i++) {
    if (i === 0) prev = values[0];
    else prev = values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function smaAt(values, period, index) {
  if (index + 1 < period) return null;
  let sum = 0;
  for (let i = index - period + 1; i <= index; i++) sum += values[i];
  return sum / period;
}

function stdevAt(values, period, index) {
  const mean = smaAt(values, period, index);
  if (mean === null) return null;
  let acc = 0;
  for (let i = index - period + 1; i <= index; i++) acc += (values[i] - mean) ** 2;
  return Math.sqrt(acc / period);
}

function rsiSeries(closes, period = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function macdSeries(closes, fast = 12, slow = 26, signalPeriod = 9) {
  const fastE = ema(closes, fast);
  const slowE = ema(closes, slow);
  const line = closes.map((_, i) => fastE[i] - slowE[i]);
  const signal = ema(line, signalPeriod);
  const hist = line.map((v, i) => v - signal[i]);
  return { line, signal, hist };
}

function atrSeries(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  if (candles.length <= period) return out;
  const trs = candles.map((c, i) => {
    if (i === 0) return c.h - c.l;
    const prevClose = candles[i - 1].c;
    return Math.max(c.h - c.l, Math.abs(c.h - prevClose), Math.abs(c.l - prevClose));
  });
  let atr = 0;
  for (let i = 1; i <= period; i++) atr += trs[i];
  atr /= period;
  out[period] = atr;
  for (let i = period + 1; i < candles.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
    out[i] = atr;
  }
  return out;
}

function vwapSeries(candles) {
  const out = [];
  let cumPV = 0;
  let cumV = 0;
  candles.forEach((c) => {
    const typical = (c.h + c.l + c.c) / 3;
    cumPV += typical * c.v;
    cumV += c.v;
    out.push(cumV > 0 ? cumPV / cumV : c.c);
  });
  return out;
}

/* ---------------- analysis ---------------- */
function analyze(candles) {
  if (candles.length < 60) return null;
  const closes = candles.map((c) => c.c);
  const i = closes.length - 1;
  const price = closes[i];

  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  const rsi = rsiSeries(closes, 14);
  const macd = macdSeries(closes);
  const atr = atrSeries(candles, 14);
  const vwap = vwapSeries(candles);

  const bbUpperSeries = [];
  const bbLowerSeries = [];
  for (let k = 0; k < closes.length; k++) {
    const mid = smaAt(closes, 20, k);
    const sd = stdevAt(closes, 20, k);
    bbUpperSeries.push(mid === null ? null : mid + 2 * sd);
    bbLowerSeries.push(mid === null ? null : mid - 2 * sd);
  }
  const bbMid = smaAt(closes, 20, i);
  const bbUpper = bbUpperSeries[i];
  const bbLower = bbLowerSeries[i];

  const atrNow = atr[i] || price * 0.01;
  const rsiNow = rsi[i];
  const histNow = macd.hist[i];

  const factors = [];
  const add = (key, side, weight, detail) => factors.push({ key, side, weight, detail });

  const trendSide = price > ema20[i] && ema20[i] > ema50[i] ? "long" : price < ema20[i] && ema20[i] < ema50[i] ? "short" : "flat";
  add("factorTrend", trendSide, 3, `EMA20 ${fmtPrice(ema20[i])} · EMA50 ${fmtPrice(ema50[i])}`);

  const macdSide = histNow > 0 ? "long" : histNow < 0 ? "short" : "flat";
  add("factorMacd", macdSide, 2, `hist ${histNow >= 0 ? "+" : ""}${histNow.toFixed(decimalsFor(Math.abs(histNow) || 1))}`);

  const rsiSide = rsiNow === null ? "flat" : rsiNow > 55 ? "long" : rsiNow < 45 ? "short" : "flat";
  add("factorRsi", rsiSide, 2, rsiNow === null ? "—" : rsiNow.toFixed(1));

  add("factorVwap", price > vwap[i] ? "long" : "short", 1, fmtPrice(vwap[i]));
  add("factorBb", price > bbMid ? "long" : "short", 1, `mid ${fmtPrice(bbMid)}`);

  const totalWeight = factors.reduce((s, f) => s + f.weight, 0);
  const longWeight = factors.filter((f) => f.side === "long").reduce((s, f) => s + f.weight, 0);
  const shortWeight = factors.filter((f) => f.side === "short").reduce((s, f) => s + f.weight, 0);
  const bias = longWeight > shortWeight ? "long" : shortWeight > longWeight ? "short" : "neutral";
  const alignment = Math.round((Math.abs(longWeight - shortWeight) / totalWeight) * 100);

  const entry = price;
  const slMult = 1.5;
  const tpMult = 2.5;
  const sl = bias === "short" ? entry + slMult * atrNow : entry - slMult * atrNow;
  const tp1 = bias === "short" ? entry - tpMult * atrNow : entry + tpMult * atrNow;
  const risk = Math.abs(entry - sl);
  const reward = Math.abs(tp1 - entry);
  const rr = risk > 0 ? reward / risk : 0;

  return {
    price,
    bias,
    alignment,
    factors,
    ema20: ema20[i],
    ema50: ema50[i],
    rsi: rsiNow,
    macdHist: histNow,
    atr: atrNow,
    vwap: vwap[i],
    bbUpper,
    bbLower,
    bbMid,
    entry,
    sl,
    tp1,
    rr,
    series: { ema20, ema50, vwap, bbUpperSeries, bbLowerSeries }
  };
}

/* ---------------- chart ---------------- */
const canvas = $("chartCanvas");
const ctx = canvas.getContext("2d");
let hoverIndex = null;

function sizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(rect.width, 320);
  const h = 390;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h };
}

function drawChart() {
  const { w, h } = sizeCanvas();
  ctx.clearRect(0, 0, w, h);
  const candles = state.candles;
  const a = state.analysis;

  if (!candles.length || !a) {
    ctx.fillStyle = "#93a4bc";
    ctx.font = "14px Tahoma, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(t("noData"), w / 2, h / 2);
    return;
  }

  const padL = 10;
  const padR = 78;
  const padT = 16;
  const padB = 32;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const view = candles.slice(-120);
  const offset = candles.length - view.length;
  const lows = view.map((c) => c.l);
  const highs = view.map((c) => c.h);
  let minP = Math.min(...lows);
  let maxP = Math.max(...highs);
  if (state.indicators.levels) {
    minP = Math.min(minP, a.sl, a.tp1);
    maxP = Math.max(maxP, a.sl, a.tp1);
  }
  const pad = (maxP - minP) * 0.06 || maxP * 0.01;
  minP -= pad;
  maxP += pad;

  const toY = (v) => padT + plotH - ((v - minP) / Math.max(maxP - minP, 1e-9)) * plotH;
  const step = plotW / view.length;
  const toX = (i) => padL + i * step + step / 2;

  // grid + price axis
  ctx.font = "11px Tahoma, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (let g = 0; g <= 4; g++) {
    const v = minP + ((maxP - minP) / 4) * g;
    const y = toY(v);
    ctx.strokeStyle = "#1a2436";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillStyle = "#7d8ea6";
    ctx.fillText(fmtPrice(v), padL + plotW + 8, y);
  }

  // time axis
  ctx.textAlign = "center";
  for (let g = 0; g <= 4; g++) {
    const idx = Math.round((view.length - 1) * (g / 4));
    const x = toX(idx);
    ctx.fillStyle = "#7d8ea6";
    const c = view[idx];
    const label = state.bar === "1D" || state.bar === "4H"
      ? new Date(c.t).toLocaleDateString(state.lang === "ar" ? "ar-EG" : "en-GB", { day: "2-digit", month: "2-digit" })
      : new Date(c.t).toLocaleTimeString(state.lang === "ar" ? "ar-EG" : "en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
    ctx.fillText(label, x, padT + plotH + 17);
  }

  // Bollinger band
  if (state.indicators.bb) {
    const upper = [];
    const lower = [];
    view.forEach((c, i) => {
      const gi = offset + i;
      upper.push(a.series.bbUpperSeries[gi]);
      lower.push(a.series.bbLowerSeries[gi]);
    });
    ctx.strokeStyle = "rgba(168, 85, 247, 0.5)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    [upper, lower].forEach((line) => {
      ctx.beginPath();
      let started = false;
      line.forEach((v, i) => {
        if (v === null) return;
        const x = toX(i);
        const y = toY(v);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      });
      ctx.stroke();
    });
    ctx.setLineDash([]);
  }

  // candles
  view.forEach((c, i) => {
    const x = toX(i);
    const bull = c.c >= c.o;
    const color = bull ? "#10b981" : "#ef4444";
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, toY(c.h));
    ctx.lineTo(x, toY(c.l));
    ctx.stroke();
    const bw = Math.max(step * 0.55, 1.5);
    const top = toY(Math.max(c.o, c.c));
    const bot = toY(Math.min(c.o, c.c));
    ctx.fillRect(x - bw / 2, top, bw, Math.max(bot - top, 1));
  });

  // EMA20 / EMA50
  if (state.indicators.ema) {
    const drawLine = (series, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let started = false;
      view.forEach((c, i) => {
        const v = series[offset + i];
        if (v === undefined) return;
        const x = toX(i);
        const y = toY(v);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      });
      ctx.stroke();
    };
    drawLine(a.series.ema20, "#38bdf8");
    drawLine(a.series.ema50, "#a855f7");
  }

  // VWAP
  if (state.indicators.vwap) {
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let started = false;
    view.forEach((c, i) => {
      const v = a.series.vwap[offset + i];
      if (v === undefined) return;
      const x = toX(i);
      const y = toY(v);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  // levels
  if (state.indicators.levels) {
    const drawLevel = (value, label, color) => {
      const y = toY(value);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.setLineDash([]);
      const text = `${label} ${fmtPrice(value)}`;
      ctx.font = "bold 11px Tahoma, sans-serif";
      ctx.textAlign = "left";
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = "rgba(10, 14, 23, 0.86)";
      ctx.fillRect(padL + 4, y - 9, tw + 10, 18);
      ctx.fillStyle = color;
      ctx.fillText(text, padL + 9, y);
    };
    drawLevel(a.tp1, "TP1", "#10b981");
    drawLevel(a.entry, "ENTRY", "#3b82f6");
    drawLevel(a.sl, "SL", "#ef4444");
  }

  // last price tag
  const lastY = toY(a.price);
  ctx.strokeStyle = "rgba(230, 237, 247, 0.35)";
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.moveTo(padL, lastY);
  ctx.lineTo(padL + plotW, lastY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#0c121d";
  ctx.fillRect(padL + plotW + 4, lastY - 9, padR - 10, 18);
  ctx.fillStyle = "#e6edf7";
  ctx.font = "bold 11px Tahoma, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(fmtPrice(a.price), padL + plotW + 8, lastY);

  // hover crosshair
  if (hoverIndex !== null && hoverIndex >= 0 && hoverIndex < view.length) {
    const c = view[hoverIndex];
    const x = toX(hoverIndex);
    ctx.strokeStyle = "rgba(147, 164, 188, 0.45)";
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    const label = `O ${fmtPrice(c.o)}  H ${fmtPrice(c.h)}  L ${fmtPrice(c.l)}  C ${fmtPrice(c.c)}`;
    ctx.font = "11px Tahoma, sans-serif";
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = "rgba(12, 18, 29, 0.92)";
    ctx.fillRect(padL + 4, padT + 2, tw + 12, 18);
    ctx.fillStyle = "#cbd5e1";
    ctx.textAlign = "left";
    ctx.fillText(label, padL + 10, padT + 11);
  }
}

canvas.addEventListener("mousemove", (e) => {
  const rect = canvas.getBoundingClientRect();
  const padL = 10;
  const padR = 78;
  const plotW = rect.width - padL - padR;
  const view = state.candles.slice(-120);
  if (!view.length) return;
  const rel = e.clientX - rect.left - padL;
  const idx = Math.floor((rel / plotW) * view.length);
  hoverIndex = idx >= 0 && idx < view.length ? idx : null;
  drawChart();
});
canvas.addEventListener("mouseleave", () => {
  hoverIndex = null;
  drawChart();
});

/* ---------------- rendering ---------------- */
function renderTicker() {
  const tk = state.ticker;
  const volLabel = $("volLblEl");
  if (volLabel) volLabel.textContent = tk && tk.volumeIsQuote ? t("volLblQuote") : t("volLblBase");
  if (!tk) {
    ["tickerLast", "tickerChg", "tickerHigh", "tickerLow", "tickerVol"].forEach((id) => ($(id).textContent = "—"));
    return;
  }
  const last = Number(tk.last);
  const open = Number(tk.open24h);
  const chg = open > 0 ? ((last - open) / open) * 100 : 0;
  $("tickerLast").textContent = fmtPrice(last);
  const chgEl = $("tickerChg");
  chgEl.textContent = `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%`;
  chgEl.className = chg >= 0 ? "pos" : "neg";
  $("tickerHigh").textContent = fmtPrice(Number(tk.high24h));
  $("tickerLow").textContent = fmtPrice(Number(tk.low24h));
  $("tickerVol").textContent = fmtCompact(Number(tk.volume24h));
}

function renderAnalysis() {
  const a = state.analysis;
  const name = instrumentSymbol(state.instId);
  $("chartHeading").textContent = `${venueName()} · ${name} — ${TIMEFRAME_LABELS[state.bar]}`;

  const biasEl = $("biasTag");
  if (!a) {
    biasEl.textContent = "—";
    biasEl.className = "bias neutral";
    ["entryVal", "slVal", "tp1Val", "rrVal", "rsiReadout", "macdReadout", "atrReadout", "ema20Readout", "ema50Readout", "vwapReadout"].forEach((id) => ($(id).textContent = "—"));
    $("scoreList").innerHTML = "";
    $("scoreTotal").textContent = "—";
    updateRisk();
    return;
  }

  biasEl.textContent = a.bias === "long" ? t("biasLong") : a.bias === "short" ? t("biasShort") : t("biasNeutral");
  biasEl.className = "bias " + a.bias;

  $("entryVal").textContent = fmtPrice(a.entry);
  $("slVal").textContent = fmtPrice(a.sl);
  $("tp1Val").textContent = fmtPrice(a.tp1);
  $("rrVal").textContent = `1 : ${a.rr.toFixed(2)}`;
  $("rsiReadout").textContent = a.rsi === null ? "—" : a.rsi.toFixed(1);
  $("macdReadout").textContent = (a.macdHist >= 0 ? "+" : "") + a.macdHist.toFixed(decimalsFor(Math.abs(a.macdHist) || 1));
  $("atrReadout").textContent = fmtPrice(a.atr);
  $("ema20Readout").textContent = fmtPrice(a.ema20);
  $("ema50Readout").textContent = fmtPrice(a.ema50);
  $("vwapReadout").textContent = fmtPrice(a.vwap);

  const list = $("scoreList");
  list.innerHTML = "";
  a.factors.forEach((f) => {
    const li = document.createElement("li");
    const stateLabel = f.side === "long" ? t("stLong") : f.side === "short" ? t("stShort") : t("stFlat");
    const cls = f.side === "long" ? "pos" : f.side === "short" ? "neg" : "muted";
    li.innerHTML = `<span>${t(f.key)} <span class="muted">${f.detail}</span></span><span class="st ${cls}">${stateLabel}</span>`;
    list.appendChild(li);
  });
  $("scoreTotal").textContent = a.alignment + "%";
  updateRisk();
}

function updateRisk() {
  const a = state.analysis;
  const cap = parseFloat($("capitalInput").value) || 0;
  const pct = parseFloat($("riskInput").value) || 0;
  const riskAmt = cap * (pct / 100);
  $("riskAmtVal").textContent = "$" + fmtMoney(riskAmt);
  if (!a) {
    $("posSizeVal").textContent = "—";
    $("unitsVal").textContent = "—";
    $("levVal").textContent = "—";
    return;
  }
  const perUnit = Math.abs(a.entry - a.sl);
  const units = perUnit > 0 ? riskAmt / perUnit : 0;
  const notional = units * a.entry;
  $("posSizeVal").textContent = "$" + fmtMoney(notional);
  $("unitsVal").textContent = units.toFixed(units >= 1 ? 4 : 6);
  $("levVal").textContent = cap > 0 ? (notional / cap).toFixed(2) + "×" : "—";
}

function renderPositions() {
  const open = state.positions.filter((p) => p.status === "open");
  const wrap = $("positionsWrap");
  const body = $("positionsBody");
  if (!open.length) {
    wrap.hidden = true;
    body.innerHTML = "";
    return;
  }
  wrap.hidden = false;
  body.innerHTML = "";
  open.forEach((p) => {
    const mark = p.mark || p.entry;
    const pnl = p.side === "long" ? (mark - p.entry) * p.units : (p.entry - mark) * p.units;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${p.name}</strong><br><span class="muted">${p.venueName || ""} · ${p.tf}</span></td>
      <td class="${p.side === "long" ? "pos" : "neg"}">${p.side === "long" ? t("biasLong") : t("biasShort")}</td>
      <td>${fmtPrice(p.entry)}</td>
      <td>${fmtPrice(mark)}</td>
      <td class="${pnl >= 0 ? "pos" : "neg"}">${pnl >= 0 ? "+" : "-"}$${fmtMoney(Math.abs(pnl))}</td>
      <td><button class="btn-ghost" type="button" data-close="${p.id}">${t("closeBtn")}</button></td>
    `;
    body.appendChild(tr);
  });
  body.querySelectorAll("button[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => closePosition(btn.getAttribute("data-close")));
  });
}

function renderLog() {
  const box = $("logBox");
  box.innerHTML = "";
  if (!state.log.length) {
    const d = document.createElement("div");
    d.className = "muted";
    d.textContent = t("logEmpty");
    box.appendChild(d);
    return;
  }
  state.log.slice(0, 40).forEach((entry) => {
    const d = document.createElement("div");
    d.className = "log-entry";
    const span = document.createElement("span");
    span.className = "t";
    span.textContent = `[${timeStr(entry.at)}] `;
    d.appendChild(span);
    d.appendChild(document.createTextNode(entry.text));
    box.appendChild(d);
  });
}

function addLog(text) {
  state.log.unshift({ at: Date.now(), text });
  state.log = state.log.slice(0, 60);
  try { localStorage.setItem(STORE_LOG, JSON.stringify(state.log)); } catch (e) { /* storage full or blocked */ }
  renderLog();
}

/* ---------------- paper trading ---------------- */
function loadPositions() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_POSITIONS) || "[]");
    state.positions = Array.isArray(raw) ? raw : [];
  } catch (e) {
    state.positions = [];
  }
}

function savePositions() {
  try { localStorage.setItem(STORE_POSITIONS, JSON.stringify(state.positions)); } catch (e) { /* ignore */ }
}

function openPaperTrade() {
  const a = state.analysis;
  if (!a) return;
  const cap = parseFloat($("capitalInput").value) || 0;
  const pct = parseFloat($("riskInput").value) || 0;
  if (cap <= 0 || pct <= 0) {
    addLog(t("riskInvalid"));
    return;
  }
  const riskAmt = cap * (pct / 100);
  const perUnit = Math.abs(a.entry - a.sl);
  const units = perUnit > 0 ? riskAmt / perUnit : 0;
  const inst = instrument(state.instId);
  const pos = {
    id: "p" + Date.now().toString(36),
    venueId: state.venueId,
    venueName: venueName(),
    instId: state.instId,
    name: inst.symbol || inst.id,
    tf: TIMEFRAME_LABELS[state.bar],
    side: a.bias === "short" ? "short" : "long",
    entry: a.entry,
    sl: a.sl,
    tp1: a.tp1,
    units,
    notional: units * a.entry,
    riskAmt,
    openedAt: Date.now(),
    status: "open",
    mark: a.entry
  };
  state.positions.unshift(pos);
  savePositions();
  renderPositions();
  addLog(t("logOpened", pos.side === "long" ? t("biasLong") : t("biasShort"), pos.name, fmtPrice(pos.entry), pos.venueName || venueName()));
}

function closePosition(id) {
  const pos = state.positions.find((p) => p.id === id);
  if (!pos || pos.status !== "open") return;
  const mark = pos.mark || pos.entry;
  const pnl = pos.side === "long" ? (mark - pos.entry) * pos.units : (pos.entry - mark) * pos.units;
  pos.status = "closed";
  pos.closePrice = mark;
  pos.closedAt = Date.now();
  pos.pnl = pnl;
  savePositions();
  renderPositions();
  addLog(t("logClosed", pos.name, `${pnl >= 0 ? "+" : "-"}$${fmtMoney(Math.abs(pnl))}`));
}

async function refreshMarks() {
  const open = state.positions.filter((p) => p.status === "open");
  if (!open.length) return;
  const keys = [...new Set(open.map((p) => (p.venueId || state.venueId) + "|" + p.instId))];
  for (const key of keys) {
    const [vid, instId] = key.split("|");
    try {
      const tk = await getTicker(vid, instId);
      if (!tk) continue;
      const last = Number(tk.last);
      open.filter((p) => (p.venueId || state.venueId) === vid && p.instId === instId).forEach((p) => (p.mark = last));
    } catch (e) {
      /* keep the previous mark */
    }
  }
  savePositions();
  renderPositions();
}

/* ---------------- scanner ---------------- */
async function runScanner() {
  const v = currentVenue();
  if (!v) return;
  const available = Object.keys(v.timeframes || {});
  let tfs = ["5m", "1h"].filter((x) => available.includes(x));
  if (tfs.length < 2) tfs = available.slice(0, 2);
  const gap = typeof v.minRequestGapMs === "number" ? v.minRequestGapMs : 150;
  const targets = [];
  (state.instruments.length ? state.instruments : v.instruments || []).forEach((inst) => {
    tfs.forEach((bar) => targets.push({ inst, bar }));
  });
  const rows = [];
  for (const tgt of targets) {
    try {
      const candles = await getCandles(v.id, tgt.inst.id, tgt.bar);
      const a = analyze(candles);
      if (a) rows.push({ inst: tgt.inst, bar: tgt.bar, a });
    } catch (e) {
      /* skip this market and keep scanning */
    }
    await new Promise((r) => setTimeout(r, gap));
  }
  rows.sort((x, y) => y.a.alignment - x.a.alignment);
  state.scanRows = rows.slice(0, 8);
  renderScanner();
  addLog(t("scanDone", rows.length));
}

function renderScanner() {
  const body = $("scannerBody");
  const rows = state.scanRows || [];
  body.innerHTML = "";
  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="7" class="muted">${t("noData")}</td></tr>`;
    return;
  }
  rows.forEach((row) => {
    const tr = document.createElement("tr");
    tr.className = "scan-row";
    const cls = row.a.bias === "long" ? "pos" : row.a.bias === "short" ? "neg" : "muted";
    tr.innerHTML = `
      <td><strong>${row.inst.symbol || row.inst.id}</strong></td>
      <td>${TIMEFRAME_LABELS[row.bar]}</td>
      <td class="${cls}"><strong>${row.a.bias === "long" ? t("biasLong") : row.a.bias === "short" ? t("biasShort") : t("biasNeutral")}</strong></td>
      <td>${row.a.alignment}%</td>
      <td>${fmtPrice(row.a.entry)}</td>
      <td class="neg">${fmtPrice(row.a.sl)}</td>
      <td class="pos">${fmtPrice(row.a.tp1)}</td>
    `;
    tr.addEventListener("click", () => {
      state.instId = row.inst.id;
      state.bar = row.bar;
      $("assetSelect").value = row.inst.id;
      $("timeframeSelect").value = row.bar;
      loadMarket(true);
    });
    body.appendChild(tr);
  });
}

/* ---------------- venue switching ---------------- */
async function loadVenue(venueId, opts) {
  const v = venueById(venueId);
  if (!v) return;
  state.venueId = venueId;
  try { localStorage.setItem(STORE_VENUE, venueId); } catch (e) { /* ignore */ }

  state.instruments = await loadInstruments(venueId);
  const ids = state.instruments.map((i) => i.id);
  const wanted = opts && opts.instrumentId;
  state.instId = wanted && ids.includes(wanted)
    ? wanted
    : ids.includes(v.defaultInstrument) ? v.defaultInstrument : ids[0];

  const tfs = Object.keys(v.timeframes || {});
  const tfSel = $("timeframeSelect");
  tfSel.innerHTML = "";
  tfs.forEach((tf) => {
    const opt = document.createElement("option");
    opt.value = tf;
    opt.textContent = TIMEFRAME_LABELS[tf] || tf;
    tfSel.appendChild(opt);
  });
  if (!tfs.includes(state.bar)) state.bar = tfs.includes("5m") ? "5m" : tfs[0];
  tfSel.value = state.bar;

  const assetSel = $("assetSelect");
  assetSel.innerHTML = "";
  state.instruments.forEach((inst) => {
    const opt = document.createElement("option");
    opt.value = inst.id;
    opt.textContent = inst.symbol || inst.id;
    assetSel.appendChild(opt);
  });
  assetSel.value = state.instId;

  if ($("venueSelect")) $("venueSelect").value = venueId;
  if ($("dataBadge")) $("dataBadge").textContent = venueName() + " · public";
  if ($("scannerTitle")) $("scannerTitle").textContent = t("scanVenue", venueName());

  state.candles = [];
  state.analysis = null;
  state.ticker = null;
  await loadMarket(false);
  runScanner();
}

/* ---------------- main load ---------------- */
function setStatus(text, isError, meta) {
  const bar = $("statusBar");
  $("statusText").textContent = text;
  bar.classList.toggle("error", !!isError);
  if (meta) state.statusMeta = { key: meta.key, args: meta.args || [], isError: !!isError };
}

function refreshStatusText() {
  const meta = state.statusMeta;
  if (!meta) return;
  $("statusText").textContent = t(meta.key, ...meta.args);
  $("statusBar").classList.toggle("error", !!meta.isError);
}

async function loadMarket(userTriggered) {
  if (state.loading) return;
  state.loading = true;
  $("refreshBtn").disabled = true;
  if (!state.candles.length) setStatus(t("statusLoading"), false, { key: "statusLoading" });

  try {
    const [candles, ticker] = await Promise.all([
      getCandles(state.venueId, state.instId, state.bar),
      getTicker(state.venueId, state.instId).catch(() => null)
    ]);
    state.candles = candles;
    state.ticker = ticker;
    state.analysis = analyze(candles);
    state.lastGoodAt = Date.now();
    $("chartMsg").hidden = true;

    const name = instrumentSymbol(state.instId);
    const label = TIMEFRAME_LABELS[state.bar];
    const now = Date.now();
    setStatus(t("statusOk", venueName(), name, label, candles.length, now), false, { key: "statusOk", args: [venueName(), name, label, candles.length, now] });
    $("freshness").textContent = timeStr(Date.now());
    renderTicker();
    renderAnalysis();
    drawChart();
    if (userTriggered) addLog(t("logRefreshed", venueName(), name, TIMEFRAME_LABELS[state.bar]));
  } catch (err) {
    const msg = (err && err.message ? err.message : "network error") + " (" + venueName() + ")";
    if (state.lastGoodAt) {
      setStatus(t("statusStale", state.lastGoodAt), true, { key: "statusStale", args: [state.lastGoodAt] });
    } else {
      setStatus(t("statusError", msg), true, { key: "statusError", args: [msg] });
      $("chartMsg").hidden = false;
      $("chartMsg").textContent = t("noData");
    }
  } finally {
    state.loading = false;
    $("refreshBtn").disabled = false;
  }
  refreshMarks();
}

/* ---------------- i18n wiring ---------------- */
function applyLanguage() {
  const dict = I18N[state.lang];
  document.documentElement.lang = state.lang;
  document.documentElement.dir = dict.dir;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (typeof dict[key] === "string") el.textContent = dict[key];
  });
  $("langBtn").textContent = dict.langBtn;
  if ($("scannerTitle")) $("scannerTitle").textContent = t("scanVenue", venueName());
  applyEnvLabel();
  document.title = state.lang === "ar"
    ? "Taz Trading — تحليل وشارت ومخاطر للتداول"
    : "Taz Trading — Live charting, signals & risk planning";
  renderAnalysis();
  renderTicker();
  renderScanner();
  refreshStatusText();
  if (state.lastGoodAt) $("freshness").textContent = timeStr(state.lastGoodAt);
  renderLog();
  renderPositions();
  if (state.piUser) $("piBtn").textContent = dict.piSignedIn(state.piUser);
}

/* ---------------- Pi integration ---------------- */
function piAvailable() {
  return typeof window.Pi !== "undefined";
}

async function piSignIn() {
  if (!piAvailable()) {
    addLog(t("logPiOff"));
    $("piBtn").textContent = t("piUnavailable");
    return;
  }
  try {
    await window.Pi.init({ version: "2.0", sandbox: !!piCfg().sandbox });
    const auth = await window.Pi.authenticate(["username"], (payment) => {
      console.warn("Incomplete Pi payment", payment && payment.identifier);
    });
    state.piUser = auth && auth.user ? auth.user.username : null;
    if (state.piUser) {
      $("piBtn").textContent = t("piSignedIn", state.piUser);
      addLog(t("logPi", state.piUser, piCfg().env === "testnet" ? t("envTestnet") : t("envMainnet")));
    } else {
      addLog(t("logPiOff"));
    }
  } catch (err) {
    addLog(t("logPiOff"));
  }
}

function applyEnvLabel() {
  const el = $("envBadge");
  if (!el) return;
  const isTest = piCfg().env === "testnet";
  el.textContent = isTest ? t("envTestnet") : t("envMainnet");
  el.className = "badge env" + (isTest ? " test" : "");
  el.title = isTest ? t("envTestnetHint") : t("envMainnetHint");
  const swap = $("envSwitch");
  if (swap) {
    swap.textContent = isTest ? t("goMainnet") : t("goTestnet");
    swap.setAttribute("href", isTest ? "../" : "testnet/");
  }
}

/* ---------------- events ---------------- */
function wireEvents() {
  $("refreshBtn").addEventListener("click", () => loadMarket(true));
  $("langBtn").addEventListener("click", () => {
    state.lang = state.lang === "ar" ? "en" : "ar";
    applyLanguage();
    drawChart();
  });
  if ($("venueSelect")) {
    $("venueSelect").addEventListener("change", (e) => {
      state.bar = "5m";
      loadVenue(e.target.value, {});
    });
  }
  $("assetSelect").addEventListener("change", (e) => {
    state.instId = e.target.value;
    state.candles = [];
    state.analysis = null;
    loadMarket(true);
  });
  $("timeframeSelect").addEventListener("change", (e) => {
    state.bar = e.target.value;
    loadMarket(true);
  });
  $("capitalInput").addEventListener("input", updateRisk);
  $("riskInput").addEventListener("input", updateRisk);
  $("piBtn").addEventListener("click", piSignIn);

  document.querySelectorAll(".ind-chip").forEach((chip) => {
    const toggle = () => {
      const key = chip.getAttribute("data-ind");
      state.indicators[key] = !state.indicators[key];
      chip.classList.toggle("active", state.indicators[key]);
      chip.setAttribute("aria-pressed", String(state.indicators[key]));
      drawChart();
    };
    chip.addEventListener("click", toggle);
    chip.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
    });
  });

  const modal = $("approvalModal");
  $("openApproveBtn").addEventListener("click", () => {
    const a = state.analysis;
    if (!a) return;
    const side = a.bias === "short" ? t("biasShort") : t("biasLong");
    $("modalSummary").innerHTML = state.lang === "ar"
      ? `<strong>الأصل:</strong> ${instrumentSymbol(state.instId)} (${TIMEFRAME_LABELS[state.bar]})<br>
         <strong>النوع:</strong> ${side}<br>
         <strong>الدخول:</strong> ${fmtPrice(a.entry)} · <strong>الوقف:</strong> ${fmtPrice(a.sl)} · <strong>الهدف:</strong> ${fmtPrice(a.tp1)}<br>
         <strong>مبلغ المخاطرة:</strong> ${$("riskAmtVal").textContent} · <strong>حجم المركز:</strong> ${$("posSizeVal").textContent}`
      : `<strong>Asset:</strong> ${instrumentSymbol(state.instId)} (${TIMEFRAME_LABELS[state.bar]})<br>
         <strong>Side:</strong> ${side}<br>
         <strong>Entry:</strong> ${fmtPrice(a.entry)} · <strong>SL:</strong> ${fmtPrice(a.sl)} · <strong>TP1:</strong> ${fmtPrice(a.tp1)}<br>
         <strong>Risk amount:</strong> ${$("riskAmtVal").textContent} · <strong>Notional:</strong> ${$("posSizeVal").textContent}`;
    modal.hidden = false;
    $("cancelModalBtn").focus();
  });
  $("cancelModalBtn").addEventListener("click", () => (modal.hidden = true));
  $("confirmExecBtn").addEventListener("click", () => {
    modal.hidden = true;
    openPaperTrade();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) modal.hidden = true;
  });

  $("clearLogBtn").addEventListener("click", () => {
    state.log = [];
    state.positions = [];
    try {
      localStorage.removeItem(STORE_LOG);
      localStorage.removeItem(STORE_POSITIONS);
    } catch (e) { /* ignore */ }
    renderLog();
    renderPositions();
    addLog(t("logCleared"));
  });

  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawChart, 120);
  });

  setInterval(() => {
    if (document.visibilityState === "visible") loadMarket(false);
  }, AUTO_REFRESH_MS);
}

/* ---------------- boot ---------------- */
function boot() {
  const venueSel = $("venueSelect");
  const list = Object.values(venues());
  if (venueSel) {
    list.forEach((v) => {
      const opt = document.createElement("option");
      opt.value = v.id;
      opt.textContent = v.name;
      venueSel.appendChild(opt);
    });
  }
  let savedVenue = null;
  try { savedVenue = localStorage.getItem(STORE_VENUE); } catch (e) { /* ignore */ }
  const initialVenue = savedVenue && venues()[savedVenue] ? savedVenue : list.length ? list[0].id : null;

  try {
    const rawLog = JSON.parse(localStorage.getItem(STORE_LOG) || "[]");
    state.log = Array.isArray(rawLog) ? rawLog : [];
  } catch (e) {
    state.log = [];
  }
  loadPositions();

  wireEvents();
  applyLanguage();
  renderLog();
  renderPositions();
  if (initialVenue) {
    loadVenue(initialVenue, {});
  } else {
    setStatus(t("statusError", "no venue adapter loaded"), true, { key: "statusError", args: ["no venue adapter loaded"] });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
