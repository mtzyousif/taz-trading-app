"use strict";

/* ============================================================
   Taz Trading — live crypto charting, transparent signal scoring
   and position-size risk planning.
   Data: OKX public REST API (no keys, no account, CORS-enabled).
   Execution: paper only. Nothing is ever sent to an exchange.
   ============================================================ */

/* Pi environment comes from pi-config.js, which sits next to this file.
   Two deployments share this code. The env value only selects the network label
   and the localStorage namespace; it makes no claim about registration.
   The page loads the Pi SDK, and the sign-in button calls Pi.init and
   Pi.authenticate inside Pi Browser. There is no Pi payment code. */
function piCfg() {
  return Object.assign({ env: "mainnet", sandbox: false }, (typeof window !== "undefined" && window.TAZ_PI) || {});
}

/* R4-6: the same value the pages use in ?v=, shown in the footer so a stale tab
   is visible at a glance. */
const APP_VERSION = "r4-5";

const CANDLE_LIMIT = 200;
const CACHE_TTL_MS = 20000;
const TICKER_TTL_MS = 15000;
const AUTO_REFRESH_MS = 45000;
/* localStorage is scoped to the origin, not the path, so the Mainnet build and
   the /testnet/ build share it. Every key is namespaced by the Pi environment and
   the old shared values are migrated once, then deleted. */
const NS = "taz." + ((typeof piCfg === "function" && piCfg().env) || "mainnet") + ".";
const LEGACY_KEYS = { paper: "taz.paper.v1", log: "taz.log.v1", venue: "taz.venue.v1", history: "taz.history.v1", lang: "taz.lang.v1" };
const STORE_POSITIONS = NS + "paper.v1";
const STORE_LOG = NS + "log.v1";
const STORE_VENUE = NS + "venue.v1";
const STORE_HISTORY = NS + "history.v1";
const STORE_LANG = NS + "lang.v1";
const STORE_MIGRATED = NS + "migrated.v1";
const STORE_RISK = NS + "risk.v1";
const HIST_CAP = 1000;

/* Capital, risk percentage, fee and slippage are kept so the plan survives a
   reload, which is why the privacy page lists them. */
function loadRiskSettings() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(STORE_RISK) || "null"); } catch (e) { raw = null; }
  if (!raw) return;
  const set = (id, value) => {
    const el = $(id);
    if (el && value !== undefined && value !== null && Number.isFinite(Number(value))) el.value = String(value);
  };
  set("capitalInput", raw.capital);
  set("riskInput", raw.riskPct);
  set("feeInput", raw.fee);
  set("slipInput", raw.slip);
  set("slMultInput", raw.slMult);
  set("tpMultInput", raw.tpMult);
  state.riskTouched = { fee: !!raw.feeTouched, slip: !!raw.slipTouched };
}

function saveRiskSettings() {
  try {
    localStorage.setItem(STORE_RISK, JSON.stringify({
      capital: inputNumber($("capitalInput"), 1000),
      riskPct: inputNumber($("riskInput"), 1),
      fee: inputNumber($("feeInput"), 0),
      slip: inputNumber($("slipInput"), 0),
      feeTouched: !!(state.riskTouched && state.riskTouched.fee),
      slipTouched: !!(state.riskTouched && state.riskTouched.slip),
      slMult: currentSlMult(),
      tpMult: currentTpMult()
    }));
  } catch (e) { /* ignore */ }
}

/* Stop and target are placed at a multiple of ATR. 1.5 and 2.5 are the values
   this app has always used, so nothing changes until the user edits them. */
const DEFAULT_SL_MULT = 1.5;
const DEFAULT_TP_MULT = 2.5;
/* Slippage is not on any venue's fee table, so it stays a stated estimate rather
   than a number with a source it does not have. */
const DEFAULT_SLIP_PCT = 0.05;

/* The fee default comes from the venue the user is on: each adapter carries its
   own published taker rate. A value the user typed always wins. */
function applyVenueCostDefaults(v) {
  if (!v) return;
  const touched = state.riskTouched || {};
  if (!touched.fee && $("feeInput") && Number.isFinite(Number(v.takerFeePct))) $("feeInput").value = String(v.takerFeePct);
  if (!touched.slip && $("slipInput")) $("slipInput").value = String(DEFAULT_SLIP_PCT);
  updateCostHint(v);
}

function costHintText(v) {
  const venue = v || currentVenue();
  const fee = inputNumber($("feeInput"), 0) || 0;
  const slip = inputNumber($("slipInput"), 0) || 0;
  return t("costHint", venue ? venue.name : "—", fee, slip, feeDateLabel(venue && venue.takerFeeCheckedAt), feeBasisLabel(venue && venue.takerFeeBasis));
}

function updateCostHint(v) {
  const el = $("costHint");
  if (!el) return;
  el.textContent = costHintText(v);
}

function readMult(id, fallback) {
  const el = $(id);
  if (!el) return fallback;
  const v = inputNumber(el, fallback);
  return Number.isFinite(v) && v > 0 && v <= 10 ? v : fallback;
}
function currentSlMult() { return readMult("slMultInput", DEFAULT_SL_MULT); }
function currentTpMult() { return readMult("tpMultInput", DEFAULT_TP_MULT); }

/* Recomputes the plan from the candles already in memory, so editing a
   multiplier updates the levels, the chart and the scanner without a refetch. */
function recomputeAnalysis() {
  if (state.candles && state.candles.length) {
    state.analysis = analyze(state.candles, state.bar, state.ticker ? Number(state.ticker.last) : null, currentSlMult(), currentTpMult());
  }
  renderAnalysis();
  drawChart();
  renderScanner();
}

function migrateStorage() {
  try {
    if (localStorage.getItem(STORE_MIGRATED)) return;
    [[STORE_POSITIONS, LEGACY_KEYS.paper], [STORE_LOG, LEGACY_KEYS.log], [STORE_VENUE, LEGACY_KEYS.venue], [STORE_HISTORY, LEGACY_KEYS.history], [STORE_LANG, LEGACY_KEYS.lang]].forEach((pair) => {
      const oldValue = localStorage.getItem(pair[1]);
      if (oldValue === null) return;
      if (localStorage.getItem(pair[0]) === null) localStorage.setItem(pair[0], oldValue);
      localStorage.removeItem(pair[1]);
    });
    localStorage.setItem(STORE_MIGRATED, "1");
  } catch (e) { /* storage blocked or full */ }
}

const TIMEFRAME_LABELS = { "1m": "1m", "5m": "5m", "15m": "15m", "1h": "1h", "4h": "4h", "6h": "6h", "1d": "1D", "1W": "1W", "1M": "1M" };

/* Weekly and monthly are folded from the venue's daily candles, so a venue whose
   API stops at daily still gets them. Nothing is faked per venue: if a venue has
   no daily series, the folded timeframes are simply not offered. */
const DERIVED_TF = {
  "1W": { base: "1d", unit: "week", wantBars: 130 },
  "1M": { base: "1d", unit: "month", wantBars: 74 }
};
const TF_BAR_MS = { "1m": 6e4, "5m": 3e5, "15m": 9e5, "1h": 36e5, "4h": 144e5, "6h": 216e5, "1d": 864e5, "1W": 6048e5, "1M": 2592e6 };
const DATE_AXIS_TF = { "4h": 1, "1d": 1, "1W": 1, "1M": 1 };
const DERIVED_CACHE_TTL_MS = 300000;
const SCAN_REFRESH_MS = 300000;
const SCAN_TIMEOUT_MS = 6000;

const I18N = {
  ar: {
    dir: "rtl",
    paperBadge: "تداول ورقي",
    assetLbl: "الأصل",
    tfLbl: "الإطار الزمني",
    refreshBtn: "تحديث",
    piBtn: "دخول Pi — جلسة محلية",
    statusLoading: "جارٍ تحميل بيانات السوق الحقيقية…",
    chipLevels: "المستويات",
    levelsTitle: "سيناريو تعليمي على البيانات الحالية (الدخول = آخر سعر)، وليس توصية.",
    slMultLbl: "وقف (× ATR)",
    tpMultLbl: "هدف (× ATR)",
    multHint: "الافتراضي 1.5 للوقف و2.5 للهدف. الصفقة المفتوحة تحتفظ بالمضاعفات التي فُتحت بها.",
    multNote: (sl, tp) => `المضاعفات الحالية: وقف ${num(sl)}×ATR، هدف ${num(tp)}×ATR.`,
    btTitle: "اختبار سريع",
    btHint: "يشغّل نفس منطق الإشارة على الشموع المحمّلة الآن. كل رقم مقرون بعدد الصفقات التي أنتجته.",
    btRun: "تشغيل الاختبار",
    btFew: "الشموع المحمّلة قليلة للاختبار. حمّل شموعاً أكثر أو جرّب إطاراً آخر.",
    btSample: "عدد الصفقات",
    btWinRate: "نسبة الربح",
    btAvgR: "متوسط النتيجة (R)",
    btTotalR: "مجموع النتيجة (R)",
    btWindow: "من / إلى",
    btCandles: "الشموع",
    btMult: "المضاعفات",
    btOpenNote: "صفقة كانت مفتوحة في نهاية النافذة ولم تُحتسب.",
    btNone: "لا صفقات في هذه النافذة: الإشارة بقيت محايدة أو لم تُغلق.",
    btNote: "على الشموع المحمّلة فقط، وليست نتيجة متوقعة.",
    btBreakEven: "نسبة التعادل",
    btSmallSample: "أقل من 30 صفقة: العينة صغيرة ولا يُعتمد عليها.",
    btSnoop: (n) => `جرّبت ${num(n)} تركيبات مختلفة من المضاعفات على نفس الشموع، وهذا يضبط النتيجة على الماضي. اعتبرها تجربة لا نتيجة.`,
    btCostsOn: (fee, slip) => `مع التكاليف: رسوم ${num(fee)}% وانزلاق ${num(slip)}%.`,
    btCostsOff: "بلا رسوم وبلا انزلاق: كلاهما صفر في لوحة المخاطر.",
    posUnverified: "لم يُتحقق من كامل المدة",
    blindWindowNote: "حد معروف: الصفقة تُفتح داخل شمعة، والحركة داخل تلك الشمعة بعد الدخول لا تُفحص. المدة من 5 دقائق على إطار 5m إلى يوم على إطار 1D.",
    logBacktest: (n) => `تم تشغيل اختبار سريع: ${num(n)} صفقة مغلقة.`,
    logVenueAutoSwitch: (to) => `فُتح ${num(to)} مؤقتاً بسبب انقطاع المنصة. لن تُحفظ المنصة، وقد تكون أسعاره بعملة مختلفة.`,
    copyCsvBtn: "نسخ CSV",
    logCsvCopyBtn: "تم نسخ CSV من الزر.",
    entryLbl: "دخول السيناريو",
    slLbl: "وقف السيناريو",
    tp1Lbl: "هدف السيناريو",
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
    scannerLoading: "جارٍ فحص الأسواق على إطاري 5m و 1h…",
    scannerLoadingN: (a, b) => `جارٍ فحص ${num(a)} أسواق × ${num(b)} إطارات…`,
    logTitle: "الصفقات الورقية والسجل",
    clearBtn: "مسح",
    logEmpty: "لا يوجد نشاط بعد.",
    tickerTitle: "لمحة عن السوق",
    lastLbl: "آخر سعر",
    chgLbl: "تغير 24 ساعة",
    highLbl: "أعلى 24 ساعة",
    lowLbl: "أدنى 24 ساعة",
    volLblQuote: "حجم 24 ساعة (عملة التسعير)",
    dataBadgeLbl: "بيانات السوق العامة",
    scannerLbl: "ماسح الفرص",
    termsLink: "شروط الاستخدام",
    volLblBase: "حجم 24 ساعة (الأصل)",
    venueLbl: "المنصة",
    venueNote: "بيانات من الواجهة العامة للمنصة، بدون مفاتيح ولا حساب.",
    scanVenue: (v) => `ماسح الفرص — ${num(v)}`,
    scoreTitle: "لماذا هذا الاتجاه",
    scoreHint: "كل عامل محسوب من الشموع الحقيقية على الإطار المختار. الدرجة وزن مرجّح للعوامل المتوافقة (3 للاتجاه، 2 لماكد وRSI، 1 لـVWAP وBollinger)، وليست عدداً بسيطاً ولا توقعاً أو نسبة دقة. العوامل مترابطة، فاقرأها كميل لا كاحتمال.",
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
    noTradeNeutral: "الاتجاه محايد الآن: لا تُفتح صفقة بدون اتجاه واضح. انتظر إشارة أو غيّر الإطار.",
    neutralNote: "الاتجاه محايد، فزر مراجعة الصفقة معطّل حتى يتضح اتجاه.",
    feeLbl: "رسوم التداول (%)",
    slipLbl: "الانزلاق (%)",
    costHint: (v, fee, slip, checked, basis) => `رسوم ${num(fee)}% من جدول رسوم ${num(v)} (الشريحة العادية)، وانزلاق ${num(slip)}% تقدير. آخر تحقق لرسوم هذه المنصة: ${checked}${basis ? ` (${basis})` : ""}. تُخصم من نتيجة الصفقة الورقية.`,
    costWarn: (pct) => `الرسوم تأكل ${num(pct)}% من مسافة الوقف على هذا الإطار.`,
    riskRangeWarn: "النسبة المسموحة من 0.1% إلى 10%.",
    riskHighWarn: "فوق 2% للصفقة الواحدة مخاطرة عالية.",
    openRiskLbl: "مخاطرة الصفقات المفتوحة",
    riskCapWarn: "مجموع مخاطرة الصفقات المفتوحة يتجاوز 6% من رأس المال.",
    spotShortNote: "سيناريو بيع على زوج Spot: لا يمكن تنفيذه فعلياً بدون هامش أو عقود مشتقة. ورقي فقط.",
    emaShortNote: "تاريخ الشموع أقل من 100 شمعة، لذلك EMA50 تقديري على هذا الإطار.",
    vwapLblUtc: "VWAP (UTC)",
    vwapLblPartial: "VWAP (من أول شمعة محمّلة)",
    vwapLblAnchored: "Anchored VWAP",
    reasonStop: "وقف الخسارة",
    reasonTarget: "الهدف",
    reasonManual: "إغلاق يدوي",
    logCloseStale: (name) => `تعذر جلب سعر حديث لصفقة ${num(name)}؛ أُغلقت على آخر سعر معروف.`,
    histAvgRLbl: "متوسط R",
    confirmTitle: "تأكيد",
    confirmOkBtn: "نعم، متابعة",
    logCsvShared: "تم تصدير السجل عبر مشاركة الملف.",
    logCsvSaved: "تم تنزيل ملف CSV.",
    logCsvCopied: "تم نسخ CSV إلى الحافظة.",
    logCsvManual: "المتصفح منع التنزيل والنسخ، فظهر نص CSV في الصفحة لتنسخه يدوياً.",
    logHistCleared: "تم مسح سجل الصفقات المغلقة.",
    csvHint: "نص CSV للنسخ اليدوي",
    moneyNote: "كل مبلغ بعملة منصته: أزواج OKX مقتبسة بـUSDT، وKraken وCoinbase بالدولار. ونتائج منصتين لا تُجمع في رقم واحد.",
    chartSummary: (sym, tf, price, bias, sl, tp) => `شارت ${num(sym)} على إطار ${num(tf)}: آخر سعر ${price}، الميل ${bias}، وقف ${sl}، هدف ${tp}.`,
    chartAria: "شارت السعر",
    skipLink: "تخطَّ إلى المحتوى",
    noscriptMsg: "هذا التطبيق يحتاج JavaScript لتحميل بيانات السوق ورسم الشارت. فعّل JavaScript ثم أعد التحميل.",
    indicatorsLbl: "المؤشرات",
    zoomGroupLbl: "تكبير الشارت",
    csvBoxLbl: "تصدير CSV",
    scanLast: (t2) => `آخر فحص ${num(t2)}`,
    logVenueFallback: (from, to) => `تعذر الوصول إلى ${num(from)}، تم التبديل إلى ${num(to)}.`,
    cachedData: (t2) => `بيانات محفوظة من ${num(t2)} — الشبكة غير متاحة الآن.`,
    histMaxDDLbl: "أقصى تراجع",
    histGroupTitle: (v, q) => `${num(v)} · ${num(q)}`,
    histGroupsNote: "كل منصة بعملتها على حدة — لا تُجمع نتائج منصتين في رقم واحد.",
    histCurveAria: "منحنى النتيجة التراكمية لهذه المنصة",
    disclaimer: "أداة تعليمية. بيانات السوق من الواجهة العامة للمنصة المختارة في الأعلى (OKX أو Kraken أو Coinbase) وبدون تسجيل. لا يتم تنفيذ أي أوامر ولا تُخزَّن مفاتيح المنصات. لا شيء هنا نصيحة مالية.",
    privacyLink: "سياسة الخصوصية",
    trademark: "إن Pi و Pi Network وشعار Pi علامات تجارية لشركة Pi Community Company. Taz Trading غير تابعة لشبكة Pi ولا لشركة Pi Community Company ولا معتمدة أو مدعومة منهما.",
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
    biasLong: "ميل صاعد",
    biasShort: "ميل هابط",
    sideLong: "شراء",
    sideShort: "بيع",
    biasNeutral: "محايد",
    statusOk: (venue, name, tf, n, ts) => `${num(venue)} · ${num(name)} · ${num(tf)} · ${num(n)} شمعة · آخر تحديث ${num(timeStr(ts))}`,
    statusError: (msg) => `تعذر تحميل بيانات السوق: ${msg}`,
    statusStale: (ts) => `تعذر التحديث — تُعرض آخر بيانات ناجحة (${num(timeStr(ts))})`,
    scanDone: (n) => `تم فحص ${n} سوقاً.`,
    logRefreshed: (venue, name, tf) => `تم تحديث ${num(name)} (${num(tf)}) من ${num(venue)}.`,
    logOpened: (sideKey, name, price, venue) => `صفقة ورقية ${I18N.ar[sideKey] || sideKey} على ${num(name)} (${num(venue)}) عند ${num(price)}.`,
    logClosed: (name, pnl, reasonKey) => `تم إغلاق صفقة ${num(name)} (${I18N.ar[reasonKey] || reasonKey}) — النتيجة ${pnl}.`,
    logCleared: "تم مسح السجل والصفقات الورقية.",
    logPi: (u, env) => `جلسة Pi محلية باسم ${num(u)} (${env}) — بلا تحقق من جهة الخادم.`,
    logPiOff: "تسجيل الدخول بـ Pi غير متاح في هذه النسخة.",
    logPiFailed: "لم يكتمل تسجيل الدخول بـ Pi.",
    envMainnet: "Mainnet · بلا تنفيذ",
    envTestnet: "Testnet · بلا تنفيذ",
    envMainnetHint: "اسم هذه النسخة: Mainnet. الصفحة تحمّل مكتبة Pi من سيرفرات Pi، وزر الدخول ينادي Pi.init ثم Pi.authenticate داخل متصفح Pi، فيفتح جلسة محلية غير موثّقة: لا يوجد تحقق من جهة الخادم. لا توجد أي معاملة Pi، وكل الصفقات ورقية.",
    envTestnetHint: "اسم هذه النسخة: Testnet. الصفحة تحمّل مكتبة Pi من سيرفرات Pi، وزر الدخول ينادي Pi.init ثم Pi.authenticate داخل متصفح Pi، فيفتح جلسة محلية غير موثّقة: لا يوجد تحقق من جهة الخادم. لا توجد أي معاملة Pi، ولا تُنقل أي عملة.",
    goTestnet: "نسخة التجربة (Testnet)",
    goMainnet: "نسخة الإنتاج (Mainnet)",
    piSignedIn: (u) => `Pi: ${u} · جلسة محلية`,
    piUnavailable: "Pi غير متاح هنا",
    noData: "لا توجد بيانات كافية لهذا الإطار. جرّب إطاراً آخر أو اضغط تحديث.",
    riskInvalid: "أدخل رأس مال ونسبة مخاطرة أكبر من صفر.",
    unitsSuffix: "",
    langBtn: "English",
    retryBtn: "إعادة المحاولة",
    piBtnSoon: "دخول Pi (قريباً)",
    piSoonHint: "تسجيل الدخول بـ Pi غير متاح في هذه النسخة. التطبيق يعمل ببيانات السوق العامة وبدون حساب.",
    venuePublic: (v) => `${num(v)} · بيانات عامة`,
    venueFallback: (active, own) => `${num(active)} · بديل مؤقت — منصتك ${num(own)}`,
    venueFallbackHint: "تعذّر الوصول إلى منصتك، فالبيانات المعروضة الآن من منصة أخرى. اختيار منصة من القائمة يلغي هذا.",
    piLocalHint: "الجلسة محلية على هذا الجهاز فقط، ولا يتحقق منها أي خادم. الاسم يُحفظ في سجل النشاط هنا.",
    clearBtn: "مسح النشاط",
    logTitle: "سجل النشاط",
    histTitle: "سجل الصفقات الورقية",
    histClosedLbl: "صفقات مغلقة",
    histWinLbl: "نسبة الربح",
    histPnlLbl: "صافي الربح/الخسارة",
    histEmpty: "لا توجد صفقات مغلقة بعد. افتح صفقة من لوحة المخاطر ثم أغلقها ليظهر ناتجها هنا.",
    histNote: "محفوظ في هذا المتصفح فقط. تصدير CSV يحتفظ بنسخة خارج المتصفح.",
    exportBtn: "تصدير CSV",
    clearHistBtn: "مسح السجل",
    colClosedAt: "الإغلاق",
    colExit: "الخروج",
    histCleared: "تم مسح سجل الصفقات المغلقة.",
    confirmClearHist: "مسح كل الصفقات المغلقة من هذا المتصفح؟",
    histNoData: "لا شيء للتصدير بعد.",
    staleTag: "بيانات قديمة",
    updatedLbl: (t2) => `تحديث ${num(t2)}`,
    candleLbl: (t2) => `آخر شمعة ${num(t2)}`,
    venueError: (v) => `تعذر الوصول إلى ${num(v)}. البيانات المعروضة قد تكون قديمة.`,
    noHistory: (tf, v) => `لا يوجد سجل كافٍ من ${num(v)} لبناء إطار ${num(tf)}. جرّب إطاراً أقصر.`,
    paperOnlyShort: "ورقي فقط",
    zoomIn: "تكبير",
    zoomOut: "تصغير",
    zoomReset: "إعادة ضبط التكبير",
    zoomBars: (v, n) => `${num(v)}/${num(n)}`,
    levWarn: "قيمة المركز أكبر من رأس المال: هذه الخطة تفترض رافعة مالية.",
    chartHint: "قرّب بإصبعين أو استخدم + و − لتكبير محور الوقت، اسحب للتنقل، واضغط مرتين للعودة.",
  },
  en: {
    dir: "ltr",
    paperBadge: "Paper only",
    assetLbl: "Asset",
    tfLbl: "Timeframe",
    refreshBtn: "Refresh",
    piBtn: "Pi sign-in — local session",
    statusLoading: "Loading live market data…",
    chipLevels: "Levels",
    levelsTitle: "Educational scenario on the current data (entry = last price), not a recommendation.",
    slMultLbl: "Stop (× ATR)",
    tpMultLbl: "Target (× ATR)",
    multHint: "Default 1.5 for the stop and 2.5 for the target. An open position keeps the multipliers it was opened with.",
    multNote: (sl, tp) => `Current multipliers: stop ${num(sl)}×ATR, target ${num(tp)}×ATR.`,
    btTitle: "Quick backtest",
    btHint: "Runs the same signal logic over the candles loaded right now. Every figure is shown with the number of trades behind it.",
    btRun: "Run the test",
    btFew: "Not enough loaded candles to test. Load more candles or try another timeframe.",
    btSample: "Trades",
    btWinRate: "Win rate",
    btAvgR: "Average result (R)",
    btTotalR: "Total result (R)",
    btWindow: "From / to",
    btCandles: "Candles",
    btMult: "Multipliers",
    btOpenNote: "One trade was still open at the end of the window and is not counted.",
    btNone: "No trades in this window: the signal stayed neutral or never closed.",
    btNote: "On the loaded candles only. Not a forecast.",
    btBreakEven: "Break-even win rate",
    btSmallSample: "Fewer than 30 trades: the sample is too small to rely on.",
    btSnoop: (n) => `You have tried ${num(n)} different multiplier combinations on the same candles, which fits the result to the past. Treat it as an experiment, not a result.`,
    btCostsOn: (fee, slip) => `With costs: ${num(fee)}% fee and ${num(slip)}% slippage.`,
    btCostsOff: "No fees and no slippage: both are zero in the risk panel.",
    posUnverified: "Not fully checked",
    blindWindowNote: "Known limit: a trade opens inside a candle, and movement inside that candle after the entry is not checked. That gap runs from five minutes on the 5m timeframe to a day on 1D.",
    logBacktest: (n) => `Ran a quick backtest: ${num(n)} closed trades.`,
    logVenueAutoSwitch: (to) => `Opened ${num(to)} temporarily because the venue failed. The venue is not saved, and its prices may be in a different currency.`,
    copyCsvBtn: "Copy CSV",
    logCsvCopyBtn: "Copied the CSV from the copy button.",
    entryLbl: "Scenario entry",
    slLbl: "Scenario stop",
    tp1Lbl: "Scenario target",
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
    scannerLoading: "Scanning the markets on 5m and 1h…",
    scannerLoadingN: (a, b) => `Scanning ${a} markets × ${b} timeframes…`,
    logTitle: "Paper trades & log",
    clearBtn: "Clear",
    logEmpty: "No activity yet.",
    tickerTitle: "Market snapshot",
    lastLbl: "Last",
    chgLbl: "24h change",
    highLbl: "24h high",
    lowLbl: "24h low",
    volLblQuote: "24h volume (quote)",
    dataBadgeLbl: "Public market data",
    scannerLbl: "Setup scanner",
    termsLink: "Terms of use",
    volLblBase: "24h volume (base)",
    venueLbl: "Venue",
    venueNote: "Public market data from the venue, no keys, no account.",
    scanVenue: (v) => `Setup scanner — ${v}`,
    scoreTitle: "Why this bias",
    scoreHint: "Each factor is measured from the live candles on the selected timeframe. The score is a weighted alignment (3 for trend, 2 for MACD and RSI, 1 for VWAP and Bollinger), not a simple count, a prediction or an accuracy claim. The factors are correlated, so read it as a lean.",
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
    noTradeNeutral: "The bias is neutral, so there is no trade to open. Wait for a clear bias or change timeframe.",
    neutralNote: "Bias is neutral, so the review button is disabled until a direction appears.",
    feeLbl: "Trading fee (%)",
    slipLbl: "Slippage (%)",
    costHint: (v, fee, slip, checked, basis) => `${num(fee)}% fee from the published ${num(v)} fee table (standard tier), and ${num(slip)}% slippage as an estimate. This venue's fee was last checked: ${checked}${basis ? ` (${basis})` : ""}. Both are deducted from the paper result.`,
    costWarn: (pct) => `Fees eat ${num(pct)}% of the stop distance on this timeframe.`,
    riskRangeWarn: "Allowed range is 0.1% to 10%.",
    riskHighWarn: "Above 2% per trade is high risk.",
    openRiskLbl: "Open positions risk",
    riskCapWarn: "Total open risk is above 6% of capital.",
    spotShortNote: "A short setup on a spot pair cannot be executed without margin or derivatives. Paper only.",
    emaShortNote: "Fewer than 100 candles, so EMA50 is an estimate on this timeframe.",
    vwapLblUtc: "VWAP (UTC)",
    vwapLblPartial: "VWAP (from first loaded candle)",
    vwapLblAnchored: "Anchored VWAP",
    reasonStop: "stop",
    reasonTarget: "target",
    reasonManual: "manual close",
    logCloseStale: (name) => `No fresh price for ${name}; closed at the last known price.`,
    histAvgRLbl: "Average R",
    confirmTitle: "Confirm",
    confirmOkBtn: "Yes, continue",
    logCsvShared: "Exported the log through the share sheet.",
    logCsvSaved: "Downloaded the CSV file.",
    logCsvCopied: "Copied the CSV to the clipboard.",
    logCsvManual: "The browser blocked download and clipboard, so the CSV text is shown on the page to copy by hand.",
    logHistCleared: "Cleared the closed-trade history.",
    csvHint: "CSV text for manual copy",
    moneyNote: "Every amount is in its venue's quote currency: OKX pairs quote in USDT, Kraken and Coinbase quote in USD, and results from two venues are not one number.",
    chartSummary: (sym, tf, price, bias, sl, tp) => `${sym} chart on ${tf}: last price ${price}, bias ${bias}, stop ${sl}, target ${tp}.`,
    chartAria: "Price chart",
    skipLink: "Skip to content",
    noscriptMsg: "This app needs JavaScript to load market data and draw the chart. Enable JavaScript and reload.",
    indicatorsLbl: "Indicators",
    zoomGroupLbl: "Chart zoom",
    csvBoxLbl: "CSV export",
    scanLast: (t2) => `Last scan ${num(t2)}`,
    logVenueFallback: (from, to) => `${from} could not be reached, switched to ${to}.`,
    cachedData: (t2) => `Saved data from ${num(t2)} - the network is unavailable right now.`,
    histMaxDDLbl: "Max drawdown",
    histGroupTitle: (v, q) => `${v} · ${q}`,
    histGroupsNote: "Each venue in its own quote currency — results from two venues are never added together.",
    histCurveAria: "Cumulative result for this venue",
    disclaimer: "Educational tool. Market data comes from the public market API of the venue selected in the header (OKX, Kraken or Coinbase), unauthenticated. No orders are placed, no exchange keys are stored. Nothing here is financial advice.",
    privacyLink: "Privacy policy",
    trademark: "Pi, Pi Network and the Pi logo are trademarks of the Pi Community Company. Taz Trading is not affiliated with, endorsed by, or sponsored by Pi Network or Pi Community Company.",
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
    biasLong: "Bullish lean",
    biasShort: "Bearish lean",
    sideLong: "Long",
    sideShort: "Short",
    biasNeutral: "Neutral",
    statusOk: (venue, name, tf, n, ts) => `${venue} · ${name} · ${tf} · ${n} candles · updated ${timeStr(ts)}`,
    statusError: (msg) => `Could not load market data: ${msg}`,
    statusStale: (ts) => `Refresh failed — showing the last good data (${timeStr(ts)})`,
    scanDone: (n) => `Scanned ${n} markets.`,
    logRefreshed: (venue, name, tf) => `Refreshed ${name} (${tf}) from ${venue}.`,
    logOpened: (sideKey, name, price, venue) => `Opened paper ${I18N.en[sideKey] || sideKey} on ${name} (${venue}) at ${price}.`,
    logClosed: (name, pnl, reasonKey) => `Closed paper trade on ${name} (${I18N.en[reasonKey] || reasonKey}) — result ${pnl}.`,
    logCleared: "Cleared the log and all paper trades.",
    logPi: (u, env) => `Local Pi session as ${u} (${env}) — no server-side verification.`,
    logPiOff: "Pi sign-in is not available in this build.",
    logPiFailed: "Pi sign-in did not complete.",
    envMainnet: "Mainnet · no execution",
    envTestnet: "Testnet · no execution",
    envMainnetHint: "This build is labelled Mainnet. The page loads the Pi SDK from Pi's servers, and the sign-in button calls Pi.init then Pi.authenticate inside Pi Browser, which opens a local, unverified session: no server checks it. There is no Pi payment, and every trade is paper.",
    envTestnetHint: "This build is labelled Testnet. The page loads the Pi SDK from Pi's servers, and the sign-in button calls Pi.init then Pi.authenticate inside Pi Browser, which opens a local, unverified session: no server checks it. There is no Pi payment and no coins move.",
    goTestnet: "Testnet version",
    goMainnet: "Mainnet version",
    piSignedIn: (u) => `Pi: ${u} · local session`,
    piUnavailable: "Pi unavailable here",
    noData: "Not enough candles for this timeframe. Try another timeframe or press refresh.",
    riskInvalid: "Enter capital and a risk percentage above zero.",
    unitsSuffix: "",
    langBtn: "العربية",
    retryBtn: "Retry",
    piBtnSoon: "Pi sign-in (soon)",
    piSoonHint: "Pi sign-in is not available in this build. The app runs on public market data with no account.",
    venuePublic: (v) => `${v} · public data`,
    venueFallback: (active, own) => `${active} · temporary stand-in — your venue is ${own}`,
    venueFallbackHint: "Your venue could not be reached, so the data on screen comes from another one. Picking a venue from the list clears this.",
    piLocalHint: "The session is local to this device only and no server verifies it. The name is kept in the activity log here.",
    clearBtn: "Clear log",
    logTitle: "Activity log",
    histTitle: "Paper trade history",
    histClosedLbl: "Closed trades",
    histWinLbl: "Win rate",
    histPnlLbl: "Net P&L",
    histEmpty: "No closed paper trades yet. Open one from the risk panel, then close it to record the result here.",
    histNote: "Saved in this browser only. Export CSV keeps a copy outside the browser.",
    exportBtn: "Export CSV",
    clearHistBtn: "Clear history",
    colClosedAt: "Closed",
    colExit: "Exit",
    histCleared: "Cleared the closed-trade history.",
    confirmClearHist: "Clear every closed paper trade from this browser?",
    histNoData: "Nothing to export yet.",
    staleTag: "Stale data",
    updatedLbl: (t2) => `Updated ${t2}`,
    candleLbl: (t2) => `last candle ${t2}`,
    venueError: (v) => `Could not reach ${v}. The data on screen may be out of date.`,
    noHistory: (tf, v) => `${v} does not have enough history for a ${tf} bar. Try a shorter timeframe.`,
    paperOnlyShort: "Paper only",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    zoomReset: "Reset zoom",
    zoomBars: (v, n) => `${num(v)}/${num(n)}`,
    levWarn: "Notional is larger than your capital: this plan assumes leverage.",
    chartHint: "Pinch or use + / − to zoom the time axis, drag to pan, double-tap to reset.",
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
  history: [],
  log: [],
  piUser: null,
  lastGoodAt: null,
  fallbackFrom: null,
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

/* The venue badge carries the stand-in state: when the app switched venue on its
   own, the badge says so and names the venue the user actually picked. */
function updateVenueBadge() {
  const el = $("dataBadge");
  if (!el) return;
  if (!currentVenue()) {
    el.textContent = t("dataBadgeLbl");
    el.className = "badge";
    el.removeAttribute("title");
    return;
  }
  if (state.fallbackFrom) {
    el.textContent = t("venueFallback", venueName(), state.fallbackFrom);
    el.className = "badge warn";
    el.title = t("venueFallbackHint");
    return;
  }
  el.textContent = t("venuePublic", venueName());
  el.className = "badge";
  el.removeAttribute("title");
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

/* Names, venue labels and timeframes can come back from storage, so anything
   interpolated into innerHTML goes through this. */
function esc(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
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

/* An amount always carries the currency it is in: a USDT result and a USD result
   are not the same number, and a bare $ hides which one this is. */
function quoteAmount(v, quote) {
  const abs = fmtMoney(Math.abs(Number(v) || 0));
  return quote ? abs + " " + esc(quote) : "$" + abs;
}

/* Each venue carries the date its own fee figure was checked, as YYYY-MM or
   YYYY-MM-DD. The panel prints that date in the current language instead of one
   shared month that would speak for all three. */
const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function feeDateLabel(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!m) return String(iso || "—");
  const name = (state.lang === "ar" ? MONTHS_AR : MONTHS_EN)[Number(m[2]) - 1] || "";
  return m[3] ? Number(m[3]) + " " + name + " " + m[1] : name + " " + m[1];
}

/* A date next to a fee reads as a check that happened, so the panel also says what
   kind of figure it is. "verified" means it was read from the venue's own published
   table; "estimated" means it was not (a table behind a sign-in, or a rate carried
   over from an earlier round). An adapter that declares neither gets no marker. */
function feeBasisLabel(basis) {
  if (basis === "verified") return state.lang === "ar" ? "مؤكَّد" : "verified";
  if (basis === "estimated") return state.lang === "ar" ? "تقديري" : "estimate";
  return "";
}

function fmtCompact(v) {
  if (!Number.isFinite(v)) return "—";
  if (Math.abs(v) >= 1e9) return (v / 1e9).toFixed(2) + "B";
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(2) + "M";
  if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(2) + "K";
  return v.toFixed(2);
}

/* A monthly or weekly bar needs its date, not just a clock time. */
function stampStr(ts, bar) {
  const locale = state.lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
  const d = new Date(ts);
  if (DATE_AXIS_TF[bar]) return d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false });
  return d.toLocaleTimeString(locale, { hour12: false });
}

function timeStr(ts) {
  const locale = state.lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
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

/* Timeframes a venue can serve: its own, plus weekly/monthly folded from its
   daily candles. A venue without daily data simply does not offer them. */
function venueTimeframes(v) {
  if (!v) return [];
  const own = Object.keys(v.timeframes || {});
  return own.concat(Object.keys(DERIVED_TF).filter((tf) => own.indexOf(DERIVED_TF[tf].base) !== -1));
}

function bucketStartOf(ts, unit) {
  const d = new Date(ts);
  if (unit === "month") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const dow = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow);
}

function aggregateCandles(daily, unit) {
  const buckets = new Map();
  daily.forEach((c) => {
    const start = bucketStartOf(c.t, unit);
    const b = buckets.get(start);
    if (!b) buckets.set(start, { t: start, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v });
    else {
      if (c.h > b.h) b.h = c.h;
      if (c.l < b.l) b.l = c.l;
      b.c = c.c;
      b.v += c.v;
    }
  });
  return Array.from(buckets.values()).sort((a, b) => a.t - b.t);
}

/* Page back through daily candles until there is enough history for the folded
   timeframe. Venues that cannot page return what they have on the first call. */
async function fetchDailyHistory(v, instrumentId, wantDays) {
  const pageSize = v.maxCandlePage || 300;
  let all = [];
  let before = null;
  for (let page = 0; page < 10; page++) {
    const chunk = await v.fetchCandles(instrumentId, "1d", pageSize, before ? { beforeTs: before } : undefined);
    if (!chunk || !chunk.length) break;
    const oldest = chunk[0].t;
    all = chunk.concat(all);
    if (all.length >= wantDays) break;
    if (v.paging === false) break;
    if (before !== null && oldest >= before) break;
    if (chunk.length < pageSize * 0.4) break;
    before = oldest;
  }
  return all;
}

/* ---------------- data ---------------- */
const CACHE_PREFIX = "taz.candles.";

function saveCandleCache(key, data) {
  try { sessionStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), data })); } catch (e) { /* quota or blocked */ }
}

function readCandleCache(key) {
  try {
    const raw = JSON.parse(sessionStorage.getItem(CACHE_PREFIX + key) || "null");
    if (!raw || !Array.isArray(raw.data) || raw.data.length < 30) return null;
    return raw;
  } catch (e) {
    return null;
  }
}

async function getCandles(venueId, instrumentId, timeframe, opts) {
  const v = venueById(venueId);
  if (!v) throw new Error("Unknown venue: " + venueId);
  const key = venueId + "|" + instrumentId + "|" + timeframe;
  const derived = DERIVED_TF[timeframe];
  const hit = candleCache.get(key);
  if (hit && Date.now() - hit.at < (derived ? DERIVED_CACHE_TTL_MS : CACHE_TTL_MS)) return hit.data;

  let candles;
  if (derived) {
    if (!v.timeframes || v.timeframes[derived.base] === undefined) {
      throw new Error(v.name + " has no daily candles, so " + TIMEFRAME_LABELS[timeframe] + " is unavailable");
    }
    const perBar = timeframe === "1W" ? 7 : 30.5;
    const wantDays = Math.ceil(derived.wantBars * perBar) + 10;
    const daily = await fetchDailyHistory(v, instrumentId, wantDays);
    candles = aggregateCandles(daily, derived.unit);
    /* The bucket that is still forming is not a closed candle. Every other
       timeframe already drops it; the folded ones have to do it themselves. */
    if (candles.length && candles[candles.length - 1].t >= bucketStartOf(Date.now(), derived.unit)) candles.pop();
    candles = candles.slice(-CANDLE_LIMIT);
    if (candles.length < 40) {
      const err = new Error("short history");
      err.noHistory = true;
      err.gotBars = candles.length;
      throw err;
    }
  } else {
    candles = await v.fetchCandles(instrumentId, timeframe, CANDLE_LIMIT);
  }
  if (!candles || candles.length < 30) throw new Error(v.name + " returned too few candles");
  candleCache.set(key, { at: Date.now(), data: candles });
  if (opts && opts.persist) saveCandleCache(key, candles);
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

function vwapSeries(candles, resetDaily) {
  const out = [];
  let cumPV = 0;
  let cumV = 0;
  let day = null;
  candles.forEach((c) => {
    if (resetDaily) {
      const d = new Date(c.t).toISOString().slice(0, 10);
      if (d !== day) { day = d; cumPV = 0; cumV = 0; }
    }
    const typical = (c.h + c.l + c.c) / 3;
    cumPV += typical * c.v;
    cumV += c.v;
    out.push(cumV > 0 ? cumPV / cumV : c.c);
  });
  return out;
}

/* When the session VWAP really starts at 00:00 UTC the window covers it; when the
   loaded candles start mid-session the average is only "since the first loaded
   candle" and the UI says so instead of pretending. */
function vwapAnchor(candles, resetDaily) {
  if (!candles.length) return null;
  if (!resetDaily) return candles[0].t;
  const lastDay = new Date(candles[candles.length - 1].t).toISOString().slice(0, 10);
  let anchor = candles[candles.length - 1].t;
  for (let k = candles.length - 1; k >= 0; k--) {
    if (new Date(candles[k].t).toISOString().slice(0, 10) !== lastDay) break;
    anchor = candles[k].t;
  }
  return anchor;
}

/* ---------------- analysis ---------------- */
function analyze(candles, bar, lastPrice, slMultIn, tpMultIn) {
  if (candles.length < 40) return null;
  const closes = candles.map((c) => c.c);
  const i = closes.length - 1;
  const price = closes[i];

  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  const rsi = rsiSeries(closes, 14);
  const macd = macdSeries(closes);
  const atr = atrSeries(candles, 14);
  const vwap = vwapSeries(candles, (TF_BAR_MS[bar] || 0) < TF_BAR_MS["1d"]);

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
  /* P0-2: the plan is built on the last traded price, not on the close of the
     last closed candle, which can be hours old on 4h and a day old on 1D. */
  const live = Number(lastPrice);
  const entry = Number.isFinite(live) && live > 0 ? live : price;
  const ema50Ready = closes.length >= 100;
  const vwapReset = (TF_BAR_MS[bar] || 0) < TF_BAR_MS["1d"];
  const anchor = vwapAnchor(candles, vwapReset);
  const vwapAtMidnight = !!(vwapReset && anchor !== null && new Date(anchor).getUTCHours() === 0);
  const nearBand = 0.1 * atrNow;

  const factors = [];
  const add = (key, side, weight, detail) => factors.push({ key, side, weight, detail });

  const trendSide = price > ema20[i] && ema20[i] > ema50[i] ? "long" : price < ema20[i] && ema20[i] < ema50[i] ? "short" : "flat";
  add("factorTrend", trendSide, 3, `EMA20 ${fmtPrice(ema20[i])} · EMA50 ${fmtPrice(ema50[i])}`);

  const macdSide = histNow > 0 ? "long" : histNow < 0 ? "short" : "flat";
  add("factorMacd", macdSide, 2, `hist ${histNow >= 0 ? "+" : ""}${histNow.toFixed(decimalsFor(Math.abs(histNow) || 1))}`);

  const rsiSide = rsiNow === null ? "flat" : rsiNow > 55 ? "long" : rsiNow < 45 ? "short" : "flat";
  add("factorRsi", rsiSide, 2, rsiNow === null ? "—" : rsiNow.toFixed(1));

  /* These two used to vote long or short however close price sat to the line, so
     they never read neutral. Inside a tenth of an ATR they now abstain. */
  /* S4: every factor is measured on the last closed candle. The live price sets
     the entry only, so the reading cannot flip between two refreshes inside one
     candle just because the ticker moved. */
  add("factorVwap", Math.abs(price - vwap[i]) < nearBand ? "flat" : price > vwap[i] ? "long" : "short", 1, fmtPrice(vwap[i]));
  add("factorBb", Math.abs(price - bbMid) < nearBand ? "flat" : price > bbMid ? "long" : "short", 1, `mid ${fmtPrice(bbMid)}`);

  const totalWeight = factors.reduce((s, f) => s + f.weight, 0);
  const longWeight = factors.filter((f) => f.side === "long").reduce((s, f) => s + f.weight, 0);
  const shortWeight = factors.filter((f) => f.side === "short").reduce((s, f) => s + f.weight, 0);
  const bias = longWeight > shortWeight ? "long" : shortWeight > longWeight ? "short" : "neutral";
  const alignment = Math.round((Math.abs(longWeight - shortWeight) / totalWeight) * 100);

  const slMult = Number.isFinite(slMultIn) && slMultIn > 0 ? slMultIn : DEFAULT_SL_MULT;
  const tpMult = Number.isFinite(tpMultIn) && tpMultIn > 0 ? tpMultIn : DEFAULT_TP_MULT;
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
    close: price,
    sl,
    tp1,
    rr,
    slMult,
    tpMult,
    ema50Ready,
    vwapReset,
    vwapAtMidnight,
    vwapAnchor: anchor,
    series: { ema20, ema50, vwap, bbUpperSeries, bbLowerSeries }
  };
}

/* ---------------- chart ---------------- */
const canvas = $("chartCanvas");
const ctx = canvas.getContext("2d");
let hoverIndex = null;

/* Chart viewport: how many bars are visible and how far the window is scrolled
   back from the newest bar. 0 bars means "use the default fitted view". */
const CHART_DEFAULT_BARS = 120;
const CHART_MIN_BARS = 20;
const chartView = { bars: CHART_DEFAULT_BARS, offset: 0 };
let lastPlot = null;

function chartWindow() {
  const n = state.candles.length;
  if (!n) return { start: 0, end: 0, bars: 0, n: 0, zoomed: false };
  if (!Number.isFinite(chartView.bars)) chartView.bars = CHART_DEFAULT_BARS;
  if (!Number.isFinite(chartView.offset)) chartView.offset = 0;
  const bars = Math.max(CHART_MIN_BARS, Math.min(Math.round(chartView.bars), n));
  const maxOffset = Math.max(0, n - bars);
  const offset = Math.max(0, Math.min(Math.round(chartView.offset), maxOffset));
  const end = n - offset;
  const start = Math.max(0, end - bars);
  return { start, end, bars: end - start, n, zoomed: bars < n || offset > 0 };
}

function resetChartView(redraw) {
  chartView.bars = CHART_DEFAULT_BARS;
  chartView.offset = 0;
  hoverIndex = null;
  if (redraw !== false) { drawChart(); updateZoomUi(); }
}

function setChartView(bars, offset) {
  if (!Number.isFinite(bars) || !Number.isFinite(offset)) return;
  chartView.bars = Math.max(CHART_MIN_BARS, Math.round(bars));
  chartView.offset = Math.max(0, Math.round(offset));
  hoverIndex = null;
  drawChart();
  updateZoomUi();
}

/* Zoom keeps the candle under the anchor still instead of always pulling towards
   the middle of the window: anchorRatio 0 is the oldest visible bar, 1 the newest.
   Pinch passes the position between the fingers, the buttons use the newest edge,
   so zooming in on live data shows the recent range rather than a frozen scale. */
function zoomToBars(nextBars, anchorRatio) {
  const w = chartWindow();
  if (!w.n || !Number.isFinite(nextBars)) return;
  const ratio = Number.isFinite(anchorRatio) ? Math.max(0, Math.min(1, anchorRatio)) : 1;
  const bars = Math.max(CHART_MIN_BARS, Math.min(w.n, Math.round(nextBars)));
  const anchorIdx = w.start + ratio * w.bars;
  let newStart = Math.round(anchorIdx - ratio * bars);
  newStart = Math.max(0, Math.min(w.n - bars, newStart));
  setChartView(bars, w.n - (newStart + bars));
}

function zoomBy(factor, anchorRatio) {
  const w = chartWindow();
  if (!w.n || !Number.isFinite(factor)) return;
  zoomToBars(w.bars * factor, anchorRatio);
}

/* Where a screen x sits inside the plot: 0 at the oldest bar, 1 at the newest. */
function anchorRatioAt(clientX) {
  if (!lastPlot) return 1;
  const rect = canvas.getBoundingClientRect();
  const borderX = Math.max((rect.width - canvas.clientWidth) / 2, 0);
  const rel = clientX - rect.left - borderX - lastPlot.padL;
  if (!Number.isFinite(rel) || lastPlot.plotW <= 0) return 1;
  return Math.max(0, Math.min(1, rel / lastPlot.plotW));
}

function panByBars(delta) {
  if (!Number.isFinite(delta) || !delta) return;
  const w = chartWindow();
  const maxOffset = Math.max(0, w.n - w.bars);
  /* chartWindow() reports start/end, not offset, so read the stored offset and
     clamp it. Reading w.offset here silently made every pan a no-op. */
  const current = Math.max(0, Math.min(maxOffset, Math.round(chartView.offset) || 0));
  const next = Math.max(0, Math.min(maxOffset, current + Math.round(delta)));
  if (next === current) return;
  chartView.offset = next;
  hoverIndex = null;
  drawChart();
  updateZoomUi();
}

function updateZoomUi() {
  const w = chartWindow();
  const label = $("zoomLabel");
  const zin = $("zoomInBtn");
  const zout = $("zoomOutBtn");
  const reset = $("zoomResetBtn");
  if (label) {
    label.textContent = t("zoomBars", w.bars, w.n);
    label.hidden = !w.zoomed;
  }
  if (zin) zin.disabled = w.bars <= CHART_MIN_BARS;
  if (zout) zout.disabled = w.bars >= w.n;
  if (reset) reset.disabled = !w.zoomed;
}

let canvasSize = { w: 0, h: 0, dpr: 0 };
function sizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  /* clientWidth/clientHeight are the content box: the 1px CSS border is not part
     of the bitmap, so the drawing is pixel-sharp instead of half-scaled. */
  const w = Math.max(Math.round(canvas.clientWidth), 240);
  const h = Math.max(Math.round(canvas.clientHeight), 180);
  /* Writing width/height wipes the backing store, so only do it when the box
     really changed. Pinch and hover redraws then stay smooth. */
  if (canvasSize.w !== w || canvasSize.h !== h || canvasSize.dpr !== dpr) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvasSize = { w, h, dpr };
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h };
}

function drawChart() {
  const { w, h } = sizeCanvas();
  ctx.clearRect(0, 0, w, h);
  const candles = state.candles;
  const a = state.analysis;

  if (!candles.length || !a) {
    lastPlot = null;
    ctx.fillStyle = "#93a4bc";
    ctx.font = "14px Tahoma, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(state.loading ? t("statusLoading") : t("noData"), w / 2, h / 2);
    return;
  }

  const padL = 10;
  const padT = 16;
  const padB = 32;

  const win = chartWindow();
  const view = candles.slice(win.start, win.end);
  const offset = win.start;
  if (!view.length) return;

  /* Price scale: fit what is actually drawn in the window - the visible candles
     plus whichever indicator lines are switched on. Order levels are deliberately
     NOT forced into the range, because a far-away SL/TP used to pin the axis and
     made it look frozen while the time axis zoomed. A level outside the view is
     pinned to the plot edge instead. */
  let minP = Infinity;
  let maxP = -Infinity;
  const track = (v) => {
    if (typeof v !== "number" || !Number.isFinite(v)) return;
    if (v < minP) minP = v;
    if (v > maxP) maxP = v;
  };
  view.forEach((c) => { track(c.l); track(c.h); });
  if (state.indicators.ema) {
    view.forEach((c, i) => { track(a.series.ema20[offset + i]); track(a.series.ema50[offset + i]); });
  }
  if (state.indicators.vwap) view.forEach((c, i) => track(a.series.vwap[offset + i]));
  if (state.indicators.bb) {
    view.forEach((c, i) => { track(a.series.bbUpperSeries[offset + i]); track(a.series.bbLowerSeries[offset + i]); });
  }
  if (!Number.isFinite(minP) || !Number.isFinite(maxP)) return;
  const rawSpan = maxP - minP;
  const padP = rawSpan > 0 ? rawSpan * 0.06 : Math.max(Math.abs(maxP) * 0.005, 0.5);
  minP -= padP;
  maxP += padP;

  /* Right gutter follows the widest label so long prices on cheap assets are
     never clipped. */
  ctx.font = "11px Tahoma, sans-serif";
  const labelW = Math.max(ctx.measureText(fmtPrice(minP)).width, ctx.measureText(fmtPrice(maxP)).width);
  const padR = Math.max(56, Math.min(Math.round(labelW) + 18, Math.round(w * 0.36)));
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const toY = (v) => padT + plotH - ((v - minP) / Math.max(maxP - minP, 1e-9)) * plotH;
  const step = plotW / view.length;
  const toX = (i) => padL + i * step + step / 2;
  lastPlot = { padL, padR, padT, padB, plotW, plotH, step, start: win.start, bars: win.bars };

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
    const dateOpts = state.bar === "1M" ? { month: "2-digit", year: "2-digit" } : { day: "2-digit", month: "2-digit" };
    const label = DATE_AXIS_TF[state.bar]
      ? new Date(c.t).toLocaleDateString(state.lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", dateOpts)
      : new Date(c.t).toLocaleTimeString(state.lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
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
  const edgeStack = { top: 0, bottom: 0 };
  const drawEdgeTag = (above, label, value, color) => {
    const stack = above ? edgeStack.top++ : edgeStack.bottom++;
    const y = above ? padT + 11 + stack * 18 : padT + plotH - 11 - stack * 18;
    const text = `${label} ${fmtPrice(value)} ${above ? "\u25B2" : "\u25BC"}`;
    ctx.font = "bold 11px Tahoma, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(text).width;
    const x = padL + plotW - 6;
    ctx.fillStyle = "rgba(10, 14, 23, 0.9)";
    ctx.fillRect(x - tw - 6, y - 9, tw + 12, 18);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };
  if (state.indicators.levels) {
    const drawLevel = (value, label, color) => {
      if (typeof value !== "number" || !Number.isFinite(value)) return;
      if (value > maxP || value < minP) { drawEdgeTag(value > maxP, label, value, color); return; }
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
      /* Tag sits at the older end of the plot: the right edge carries the live
         candles, and covering those with a label is the worst place for it. */
      ctx.textAlign = "left";
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = "rgba(10, 14, 23, 0.86)";
      ctx.fillRect(padL + 2, y - 9, tw + 10, 18);
      ctx.fillStyle = color;
      ctx.fillText(text, padL + 7, y);
    };
    drawLevel(a.tp1, "TP1", "#10b981");
    drawLevel(a.entry, "ENTRY", "#3b82f6");
    drawLevel(a.sl, "SL", "#ef4444");
  }

  // last price tag
  if (a.price > maxP || a.price < minP) {
    /* Panned away from the newest candle: point at it instead of drawing the
       line off-canvas. */
    drawEdgeTag(a.price > maxP, "LAST", a.price, "#e6edf7");
  } else {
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
    ctx.textBaseline = "middle";
    ctx.fillText(fmtPrice(a.price), padL + plotW + 8, lastY);
  }

  // hover crosshair
  if (hoverIndex !== null && hoverIndex >= 0 && hoverIndex < view.length) {
    const c = view[hoverIndex];
    const x = toX(hoverIndex);
    ctx.strokeStyle = "rgba(147, 164, 188, 0.45)";
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    const gi = offset + hoverIndex;
    const prev = gi > 0 ? candles[gi - 1] : null;
    const chg = prev && prev.c ? ((c.c - prev.c) / prev.c) * 100 : null;
    const when = stampStr(c.t, state.bar);
    const line1 = when + (chg === null ? "" : "  " + (chg >= 0 ? "+" : "") + chg.toFixed(2) + "%");
    const line2 = `O ${fmtPrice(c.o)}  H ${fmtPrice(c.h)}  L ${fmtPrice(c.l)}  C ${fmtPrice(c.c)}`;
    ctx.font = "11px Tahoma, sans-serif";
    const tw = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width);
    ctx.fillStyle = "rgba(12, 18, 29, 0.92)";
    ctx.fillRect(padL + plotW - tw - 12, padT + 2, tw + 12, 34);
    ctx.fillStyle = "#93a4bc";
    ctx.textAlign = "right";
    ctx.fillText(line1, padL + plotW - 6, padT + 12);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText(line2, padL + plotW - 6, padT + 27);
  }
}

let drawQueued = false;
function scheduleDraw() {
  if (drawQueued) return;
  drawQueued = true;
  const run = () => { if (!drawQueued) return; drawQueued = false; drawChart(); };
  /* requestAnimationFrame is paused while the tab is hidden and is not guaranteed
     in every WebView, so the timer is a fallback rather than the only path. */
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(run);
    setTimeout(run, 90);
  } else {
    setTimeout(run, 16);
  }
}

function indexAt(clientX) {
  if (!lastPlot) return null;
  const rect = canvas.getBoundingClientRect();
  const borderX = Math.max((rect.width - canvas.clientWidth) / 2, 0);
  const rel = clientX - rect.left - borderX - lastPlot.padL;
  const idx = Math.floor(rel / lastPlot.step);
  return idx >= 0 && idx < lastPlot.bars ? idx : null;
}

/* ---- mouse: crosshair, drag to pan, double-click to reset, ctrl+wheel to zoom ---- */
let mouseDrag = null;
canvas.addEventListener("mousemove", (e) => {
  if (mouseDrag) {
    mouseDrag.acc += e.clientX - mouseDrag.x;
    mouseDrag.x = e.clientX;
    if (lastPlot && Math.abs(mouseDrag.acc) >= lastPlot.step) {
      const bars = Math.trunc(mouseDrag.acc / lastPlot.step);
      mouseDrag.acc -= bars * lastPlot.step;
      mouseDrag.moved = true;
      panByBars(bars);
    }
    return;
  }
  const idx = indexAt(e.clientX);
  if (idx !== hoverIndex) { hoverIndex = idx; scheduleDraw(); }
});
canvas.addEventListener("mouseleave", () => {
  hoverIndex = null;
  drawChart();
});
canvas.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  mouseDrag = { x: e.clientX, acc: 0, moved: false };
  canvas.style.cursor = "grabbing";
  e.preventDefault();
});
window.addEventListener("mouseup", () => {
  if (!mouseDrag) return;
  mouseDrag = null;
  canvas.style.cursor = "";
});
canvas.addEventListener("dblclick", (e) => {
  e.preventDefault();
  resetChartView();
});
canvas.addEventListener("wheel", (e) => {
  /* A plain wheel over the plot now zooms it. Ctrl/cmd still works, and the page
     scrolls normally everywhere outside the canvas. */
  e.preventDefault();
  zoomBy(e.deltaY > 0 ? 1.18 : 0.85, anchorRatioAt(e.clientX));
}, { passive: false });

/* ---- touch: pinch to zoom the time axis, horizontal drag to pan, double-tap to reset ----
   touch-action: pan-y keeps vertical page scrolling working; only horizontal
   moves and two-finger pinches are taken over by the chart. */
let touchState = null;
let lastTap = { t: 0, x: 0, y: 0 };
let longPressTimer = null;
const LONG_PRESS_MS = 420;
function touchDist(a, b) {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}
canvas.addEventListener("touchstart", (e) => {
  if (e.touches.length === 2) {
    const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
    touchState = { mode: "pinch", d0: touchDist(e.touches[0], e.touches[1]), bars0: chartWindow().bars, ratio: anchorRatioAt(midX) };
    e.preventDefault();
    return;
  }
  if (e.touches.length === 1) {
    const tp = e.touches[0];
    hoverIndex = null;
    touchState = { mode: "tap", x0: tp.clientX, y0: tp.clientY, x: tp.clientX, acc: 0, t: Date.now() };
    /* Press and hold to inspect a candle: there is no hover on a phone. */
    clearTimeout(longPressTimer);
    longPressTimer = setTimeout(() => {
      if (!touchState || touchState.mode !== "tap") return;
      touchState.mode = "inspect";
      hoverIndex = indexAt(touchState.x);
      scheduleDraw();
    }, LONG_PRESS_MS);
  }
}, { passive: false });

canvas.addEventListener("touchmove", (e) => {
  if (!touchState) return;
  if (touchState.mode === "pinch" && e.touches.length === 2) {
    e.preventDefault();
    const d = touchDist(e.touches[0], e.touches[1]);
    if (touchState.d0 > 0 && d > 0) {
      zoomToBars(touchState.bars0 * (touchState.d0 / d), touchState.ratio);
    }
    return;
  }
  if (e.touches.length !== 1) return;
  const tp = e.touches[0];
  if (touchState.mode === "inspect") {
    e.preventDefault();
    const idx = indexAt(tp.clientX);
    if (idx !== hoverIndex) { hoverIndex = idx; scheduleDraw(); }
    return;
  }
  const dx = tp.clientX - touchState.x;
  const dy = tp.clientY - touchState.y0;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
  if (touchState.mode === "tap") {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    if (Math.abs(dx) > Math.abs(dy) * 1.4) touchState.mode = "pan";
    else { touchState.mode = "scroll"; return; }
  }
  if (touchState.mode !== "pan") return;
  e.preventDefault();
  touchState.x = tp.clientX;
  touchState.acc += dx;
  if (lastPlot && Math.abs(touchState.acc) >= lastPlot.step) {
    const bars = Math.trunc(touchState.acc / lastPlot.step);
    touchState.acc -= bars * lastPlot.step;
    panByBars(bars);
  }
}, { passive: false });

canvas.addEventListener("touchend", (e) => {
  clearTimeout(longPressTimer);
  if (!touchState) return;
  const wasTap = touchState.mode === "tap";
  const t0 = touchState.t;
  touchState = null;
  if (!wasTap || e.touches.length > 0) return;
  const now = Date.now();
  const tp = e.changedTouches && e.changedTouches[0];
  if (!tp) return;
  if (now - lastTap.t < 320 && Math.abs(tp.clientX - lastTap.x) < 30 && Math.abs(tp.clientY - lastTap.y) < 30) {
    resetChartView();
    lastTap = { t: 0, x: 0, y: 0 };
  } else {
    lastTap = { t: now, x: tp.clientX, y: tp.clientY };
  }
  if (now - t0 < 0) return;
});
canvas.addEventListener("touchcancel", () => { clearTimeout(longPressTimer); touchState = null; });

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
  chgEl.className = (chg >= 0 ? "pos" : "neg") + " num";
  $("tickerHigh").textContent = fmtPrice(Number(tk.high24h));
  $("tickerLow").textContent = fmtPrice(Number(tk.low24h));
  $("tickerVol").textContent = fmtCompact(Number(tk.volume24h));
}

function renderHeading() {
  const name = instrumentSymbol(state.instId);
  $("chartHeading").textContent = `${venueName()} · ${name} — ${TIMEFRAME_LABELS[state.bar] || state.bar}`;
}

function renderAnalysis() {
  const a = state.analysis;
  renderHeading();

  const biasEl = $("biasTag");
  if (!a) {
    biasEl.textContent = "—";
    biasEl.className = "bias neutral";
    ["entryVal", "slVal", "tp1Val", "rrVal", "rsiReadout", "macdReadout", "atrReadout", "ema20Readout", "ema50Readout", "vwapReadout"].forEach((id) => ($(id).textContent = "—"));
    $("scoreList").innerHTML = "";
    $("scoreTotal").textContent = "—";
    ["spotShortNote", "emaShortNote", "neutralNote"].forEach((id) => { if ($(id)) $(id).hidden = true; });
    if ($("openApproveBtn")) $("openApproveBtn").disabled = false;
    updateRisk();
    return;
  }

  biasEl.textContent = a.bias === "long" ? t("biasLong") : a.bias === "short" ? t("biasShort") : t("biasNeutral");
  biasEl.className = "bias " + a.bias;

  $("entryVal").textContent = fmtPrice(a.entry);
  $("slVal").textContent = fmtPrice(a.sl);
  $("tp1Val").textContent = fmtPrice(a.tp1);
  $("rrVal").textContent = `1 : ${a.rr.toFixed(2)}`;
  if ($("multNote")) $("multNote").textContent = t("multNote", a.slMult, a.tpMult);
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
    li.innerHTML = `<span>${esc(t(f.key))} <span class="muted">${esc(f.detail)}</span></span><span class="st ${cls}">${esc(stateLabel)}</span>`;
    list.appendChild(li);
  });
  $("scoreTotal").textContent = a.alignment + "%";
  if ($("chartSummary")) {
    $("chartSummary").textContent = t("chartSummary", instrumentSymbol(state.instId), TIMEFRAME_LABELS[state.bar],
      num(fmtPrice(a.entry)), t(a.bias === "long" ? "biasLong" : a.bias === "short" ? "biasShort" : "biasNeutral"),
      num(fmtPrice(a.sl)), num(fmtPrice(a.tp1)));
  }
  if ($("spotShortNote")) $("spotShortNote").hidden = a.bias !== "short";
  if ($("emaShortNote")) $("emaShortNote").hidden = !!a.ema50Ready;
  if ($("vwapLblEl")) {
    $("vwapLblEl").textContent = !a.vwapReset ? t("vwapLblAnchored") : a.vwapAtMidnight ? t("vwapLblUtc") : t("vwapLblPartial");
  }
  const approveBtn = $("openApproveBtn");
  if (approveBtn) {
    approveBtn.disabled = a.bias === "neutral";
    approveBtn.setAttribute("aria-disabled", String(a.bias === "neutral"));
  }
  if ($("neutralNote")) $("neutralNote").hidden = a.bias !== "neutral";
  updateRisk();
}

function updateRisk() {
  const a = state.analysis;
  const cap = inputNumber($("capitalInput"), 0) || 0;
  const pctRaw = inputNumber($("riskInput"), 0) || 0;
  const pct = clampRiskPct(pctRaw);
  const riskAmt = cap * (pct / 100);
  const rangeWarn = $("riskRangeWarn");
  if (rangeWarn) rangeWarn.hidden = !(pctRaw > 0 && (pctRaw < 0.1 || pctRaw > 10));
  const highWarn = $("riskHighWarn");
  if (highWarn) highWarn.hidden = !(pct > 2);
  const openRisk = state.positions.filter((p) => p.status === "open").reduce((sum, p) => sum + (Number(p.riskAmt) || 0), 0);
  const openPct = cap > 0 ? (openRisk / cap) * 100 : 0;
  if ($("openRiskVal")) $("openRiskVal").textContent = openRisk > 0 ? "$" + fmtMoney(openRisk) + " · " + openPct.toFixed(1) + "%" : "—";
  const capWarn = $("riskCapWarn");
  if (capWarn) capWarn.hidden = !(openPct > 6);
  saveRiskSettings();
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
  /* R4-4: say it when the round-trip fee is more than half the stop distance. */
  const costWarn = $("costWarn");
  if (costWarn) {
    const sz = planSizing(a.entry, a.sl, a.bias === "short" ? "short" : "long", riskAmt, readCostInputs());
    const pct = sz.costRatio * 100;
    costWarn.hidden = !(pct > 50);
    if (pct > 50) costWarn.textContent = t("costWarn", Math.round(pct));
  }
  $("posSizeVal").textContent = "$" + fmtMoney(notional);
  $("unitsVal").textContent = units.toFixed(units >= 1 ? 4 : 6);
  const lev = cap > 0 ? notional / cap : 0;
  $("levVal").textContent = cap > 0 ? lev.toFixed(2) + "×" : "—";
  const warn = $("levWarn");
  if (warn) warn.hidden = !(cap > 0 && lev > 1.0001);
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
      <td><strong>${esc(p.name)}</strong>${p.unverified ? ` <span class="badge warn" title="${esc(t("posUnverified"))}">${esc(t("posUnverified"))}</span>` : ""}<br><span class="muted">${esc(p.venueName || "")} · ${esc(p.tf)}</span></td>
      <td class="${p.side === "long" ? "pos" : "neg"}">${p.side === "long" ? t("sideLong") : t("sideShort")}</td>
      <td class="num">${fmtPrice(p.entry)}</td>
      <td class="num">${fmtPrice(mark)}</td>
      <td class="${pnl >= 0 ? "pos" : "neg"} num">${pnl >= 0 ? "+" : "-"}${quoteAmount(pnl, p.quote)}</td>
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
    const key = entry && entry.key;
    const known = typeof key === "string" && (typeof I18N.ar[key] !== "undefined" || typeof I18N.en[key] !== "undefined");
    d.appendChild(document.createTextNode(known ? t.apply(null, [key].concat(entry.args || [])) : ""));
    box.appendChild(d);
  });
}

/* Arabic keyboards produce Arabic-Indic digits and the Arabic decimal separator,
   which parseFloat rejects. Normalise before reading any input. */
const AR_DIGITS = { "\u0660": "0", "\u0661": "1", "\u0662": "2", "\u0663": "3", "\u0664": "4", "\u0665": "5", "\u0666": "6", "\u0667": "7", "\u0668": "8", "\u0669": "9", "\u06F0": "0", "\u06F1": "1", "\u06F2": "2", "\u06F3": "3", "\u06F4": "4", "\u06F5": "5", "\u06F6": "6", "\u06F7": "7", "\u06F8": "8", "\u06F9": "9", "\u066B": ".", "\u066C": "", ",": "", "\u00A0": "" };
function toLatin(value) {
  return String(value == null ? "" : value).replace(/[\u0660-\u0669\u06F0-\u06F9\u066B\u066C,\u00A0]/g, (ch) => (Object.prototype.hasOwnProperty.call(AR_DIGITS, ch) ? AR_DIGITS[ch] : ch));
}

function inputNumber(el, fallback) {
  const raw = el ? toLatin(el.value).trim() : "";
  const v = parseFloat(raw);
  return Number.isFinite(v) ? v : fallback;
}

/* Signed numbers inside an Arabic sentence need their own isolate, or the sign
   jumps to the other end of the run. */
function num(v) {
  return "\u2066" + v + "\u2069";
}

/* Entries store the message key and its parameters, not a rendered string, so the
   log follows a language switch. Entries from the old format have no key and are
   dropped on load rather than shown in whichever language they were written in. */
function addLog(key) {
  const args = Array.prototype.slice.call(arguments, 1);
  state.log.unshift({ at: Date.now(), key: String(key), args: args });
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

function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_HISTORY) || "[]");
    state.history = Array.isArray(raw) ? raw : [];
  } catch (e) {
    state.history = [];
  }
}

function saveHistory() {
  try { localStorage.setItem(STORE_HISTORY, JSON.stringify(state.history)); } catch (e) { /* ignore */ }
}

/* window.confirm returns false when a WebView blocks dialogs, so the button just
   did nothing. This uses the app's own modal and resolves with the answer. */
function confirmAction(message) {
  return new Promise((resolve) => {
    const modal = $("confirmModal");
    if (!modal) { resolve(typeof window.confirm === "function" ? window.confirm(message) : true); return; }
    const text = $("confirmText");
    if (text) text.textContent = message;
    modal.hidden = false;
    const okBtn = $("confirmOkBtn");
    const cancelBtn = $("confirmCancelBtn");
    const finish = (answer) => {
      modal.hidden = true;
      okBtn.removeEventListener("click", onOk);
      cancelBtn.removeEventListener("click", onCancel);
      document.removeEventListener("keydown", onKey);
      resolve(answer);
    };
    const onOk = () => finish(true);
    const onCancel = () => finish(false);
    const onKey = (e) => { if (e.key === "Escape") finish(false); };
    okBtn.addEventListener("click", onOk);
    cancelBtn.addEventListener("click", onCancel);
    document.addEventListener("keydown", onKey);
    cancelBtn.focus();
  });
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms))
  ]);
}

/* The review's P1-10: the input had max="10" in HTML but nothing enforced it in
   JS, so 50 or 100 was accepted and sized a position ten times too big. */
function clampRiskPct(pct) {
  const v = Number(pct);
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.max(0.1, Math.min(10, v));
}

function readCostInputs() {
  const feeEl = $("feeInput");
  const slipEl = $("slipInput");
  const fee = Math.max(0, Math.min(5, inputNumber(feeEl, 0) || 0));
  const slip = Math.max(0, Math.min(5, inputNumber(slipEl, 0) || 0));
  return { fee, slip };
}

function barFromLabel(label) {
  const hit = Object.keys(TIMEFRAME_LABELS).find((k) => TIMEFRAME_LABELS[k] === label);
  return hit || state.bar;
}

function openPaperTrade() {
  const a = state.analysis;
  if (!a) return;
  /* P0-1: a neutral reading has no direction. It used to fall through to a long
     because the side was "short" only for a short bias. */
  if (a.bias === "neutral") {
    addLog("noTradeNeutral");
    return;
  }
  const cap = inputNumber($("capitalInput"), 0) || 0;
  const pct = clampRiskPct(inputNumber($("riskInput"), 0));
  if (cap <= 0 || pct <= 0) {
    addLog("riskInvalid");
    return;
  }
  const costs = readCostInputs();
  const riskAmt = cap * (pct / 100);
  const side = a.bias;
  const sizing = planSizing(a.entry, a.sl, side, riskAmt, costs);
  const fill = sizing.fill;
  const units = sizing.units;
  const inst = instrument(state.instId);
  const pos = {
    id: "p" + Date.now().toString(36),
    venueId: state.venueId,
    venueName: venueName(),
    instId: state.instId,
    name: inst.symbol || inst.id,
    tf: TIMEFRAME_LABELS[state.bar],
    bar: state.bar,
    side,
    entry: fill,
    planEntry: a.entry,
    sl: a.sl,
    tp1: a.tp1,
    units,
    notional: units * fill,
    quote: inst.quote || "",
    riskAmt,
    feePct: costs.fee,
    slipPct: costs.slip,
    slMult: a.slMult,
    tpMult: a.tpMult,
    openedAt: Date.now(),
    status: "open",
    mark: fill
  };
  state.positions.unshift(pos);
  savePositions();
  renderPositions();
  addLog("logOpened", side === "long" ? "sideLong" : "sideShort", pos.name, num(fmtPrice(pos.entry)), pos.venueName || venueName());
}

/* S1: the stop loss is measured from the real fill, not from the plan entry,
   and the round-trip fee is part of what a stop costs. Without both, the loss at
   the stop was larger than the risk the panel promised. */
function planSizing(entry, sl, side, riskAmt, costs) {
  const fee = Math.max(0, Number(costs && costs.fee) || 0);
  const slip = Math.max(0, Number(costs && costs.slip) || 0);
  const fill = side === "long" ? entry * (1 + slip / 100) : entry * (1 - slip / 100);
  /* The stop itself fills with slippage, so the worst case is measured on that
     exit, not on the clean stop level. Otherwise a stop still cost more than the
     risk the panel promised once slippage was set. */
  const stopExit = side === "long" ? sl * (1 - slip / 100) : sl * (1 + slip / 100);
  const feeRoundTrip = (fill + stopExit) * (fee / 100);
  const perUnit = Math.abs(fill - stopExit) + feeRoundTrip;
  /* R4-4: on a tight stop the fee is most of the risk, so the plan is really a
     bet on the fee. Expose the ratio so the panel can say it out loud. */
  const stopDist = Math.abs(fill - stopExit);
  const costRatio = stopDist > 0 ? feeRoundTrip / stopDist : 0;
  return { fill, stopExit, perUnit, units: perUnit > 0 ? riskAmt / perUnit : 0, costRatio };
}

function tradeFees(pos, exit) {
  const feePct = Number(pos.feePct) || 0;
  if (feePct <= 0) return 0;
  return ((pos.entry + exit) * pos.units * feePct) / 100;
}

/* Closes a position. An explicit price (a stop or target touched by a candle) is
   used as-is; a manual close asks the venue for a fresh ticker first and says so
   when it cannot get one. */
async function closePosition(id, opts) {
  const pos = state.positions.find((p) => p.id === id);
  /* N1: two taps on Close (or a tap racing the automatic stop check) both passed
     this test because the status only changed after the ticker await, so the
     trade was logged twice. The guard is taken before any await and released in
     a finally block if the close did not happen.
     Round three: the guard lives in this Set, never on the position. A flag on
     the position was written to localStorage by refreshMarks while the ticker
     await was in flight, so a reload in that window brought the position back
     with the flag set and it was ignored by the button and by the stop check
     for ever. */
  if (!pos || pos.status !== "open" || closingIds.has(id)) return;
  closingIds.add(id);
  setCloseBusy(id, true);
  try {
  const o = opts || {};
  let exit = Number(o.price);
  let stale = false;
  if (!Number.isFinite(exit)) {
    const v = venueById(pos.venueId || state.venueId);
    let fresh = null;
    try {
      if (v && typeof v.fetchTicker === "function") fresh = await withTimeout(v.fetchTicker(pos.instId), 6000);
    } catch (e) { fresh = null; }
    const last = Number(fresh && fresh.last);
    if (Number.isFinite(last) && last > 0) exit = last;
    else { exit = pos.mark || pos.entry; stale = true; }
  }
  const gross = pos.side === "long" ? (exit - pos.entry) * pos.units : (pos.entry - exit) * pos.units;
  const fees = tradeFees(pos, exit);
  const pnl = gross - fees;
  const reason = o.reason || "manual";
  pos.status = "closed";
  pos.closePrice = exit;
  pos.closeReason = reason;
  pos.closedAt = Date.now();
  pos.pnl = pnl;
  pos.fees = fees;
  pos.exitStale = stale;
  state.history.unshift({
    id: pos.id,
    name: pos.name,
    instId: pos.instId,
    venueName: pos.venueName,
    tf: pos.tf,
    side: pos.side,
    entry: pos.entry,
    exit: exit,
    sl: pos.sl,
    tp1: pos.tp1,
    units: pos.units,
    quote: pos.quote || "",
    riskAmt: pos.riskAmt,
    feePct: pos.feePct || 0,
    fees: fees,
    pnl: pnl,
    reason: reason,
    openedAt: pos.openedAt,
    closedAt: pos.closedAt
  });
  state.history = state.history.slice(0, HIST_CAP);
  saveHistory();
  savePositions();
  renderPositions();
  renderHistory();
  const reasonKey = reason === "stop" ? "reasonStop" : reason === "target" ? "reasonTarget" : "reasonManual";
  addLog("logClosed", pos.name, num(`${pnl >= 0 ? "+" : "-"}$${fmtMoney(Math.abs(pnl))}`), reasonKey);
  if (stale) addLog("logCloseStale", pos.name);
  } finally {
    closingIds.delete(id);
    setCloseBusy(id, false);
  }
}

/* Ids of the positions whose close is in flight. Memory only, by design: nothing
   here is ever written to storage, so a reload can never strand a position. */
const closingIds = new Set();

/* Disables the Close button of the position being closed, so a second tap has
   nothing to hit even before the guard above rejects it. */
function setCloseBusy(id, busy) {
  const btn = document.querySelector(`button[data-close="${id}"]`);
  if (!btn) return;
  btn.disabled = !!busy;
  btn.setAttribute("aria-busy", busy ? "true" : "false");
}

/* P0-3: a paper position is checked against the candles that formed after it was
   opened, so a stop or target that was touched while the tab was closed is still
   honoured. A candle that touches both counts as the stop. */
/* N2 + S1: which candle, if any, closes this position, and at what price.
   Only candles that START at or after the open are checked: a candle that was
   already running when the trade opened carries movement from before the entry,
   which produced stop and target hits that never happened. A stop that gaps
   fills at the candle open, then slips against the trader; a target fills at the
   target. A candle that touches both counts as the stop. */
function firstStopHit(candles, pos) {
  if (!Array.isArray(candles)) return null;
  for (const c of candles) {
    if (c.t < pos.openedAt) continue;
    const stopTouched = pos.side === "long" ? c.l <= pos.sl : c.h >= pos.sl;
    const targetTouched = pos.side === "long" ? c.h >= pos.tp1 : c.l <= pos.tp1;
    if (stopTouched) {
      const gapPrice = pos.side === "long" ? Math.min(pos.sl, c.o) : Math.max(pos.sl, c.o);
      const slip = Number(pos.slipPct) || 0;
      const filled = pos.side === "long" ? gapPrice * (1 - slip / 100) : gapPrice * (1 + slip / 100);
      return { price: filled, reason: "stop" };
    }
    if (targetTouched) return { price: pos.tp1, reason: "target" };
  }
  return null;
}

async function checkStops() {
  const open = state.positions.filter((p) => p.status === "open");
  for (const pos of open) {
    const bar = pos.bar || barFromLabel(pos.tf);
    const barMs = TF_BAR_MS[bar] || TF_BAR_MS["5m"];
    let candles = null;
    try {
      candles = await getCandles(pos.venueId || state.venueId, pos.instId, bar);
    } catch (e) {
      continue;
    }
    if (!candles || !candles.length) continue;
    /* N2: the loaded window starts after the open, so older touches were never
       seen. Say so on the row instead of silently trusting the result. */
    if (candles[0] && candles[0].t > pos.openedAt && !pos.unverified) {
      pos.unverified = true;
      savePositions();
      renderPositions();
    }
    const hit = firstStopHit(candles, pos);
    if (hit) await closePosition(pos.id, hit);
  }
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

/* ---------------- paper trade history ---------------- */
function historyStats(list) {
  const h = (Array.isArray(list) ? list : (state.history || [])).slice().reverse();
  const wins = h.filter((x) => Number(x.pnl) > 0).length;
  const decided = h.filter((x) => Number(x.pnl) !== 0).length;
  const net = h.reduce((sum, x) => sum + (Number(x.pnl) || 0), 0);
  const rs = h.filter((x) => Number(x.riskAmt) > 0).map((x) => (Number(x.pnl) || 0) / Number(x.riskAmt));
  const avgR = rs.length ? rs.reduce((sum, v) => sum + v, 0) / rs.length : null;
  let equity = 0;
  let peak = 0;
  let maxDD = 0;
  const curve = h.map((x) => {
    equity += Number(x.pnl) || 0;
    peak = Math.max(peak, equity);
    maxDD = Math.max(maxDD, peak - equity);
    return equity;
  });
  return { count: h.length, wins, net, winRate: decided ? Math.round((wins / decided) * 100) : null, avgR, maxDD, curve };
}

/* A venue and its quote currency are the unit of account: a USDT result from OKX
   and a USD result from Kraken are not one number. Each group carries its own
   summary, so a tile can only ever describe a single venue. */
function historyGroups() {
  const h = state.history || [];
  const order = [];
  const map = new Map();
  h.forEach((x) => {
    const venue = x.venueName || "—";
    const quote = x.quote || "—";
    const key = venue + "|" + quote;
    if (!map.has(key)) { map.set(key, { venue, quote, trades: [] }); order.push(key); }
    map.get(key).trades.push(x);
  });
  return order.map((key) => {
    const g = map.get(key);
    g.stats = historyStats(g.trades);
    return g;
  });
}

function dateTimeStr(ts) {
  const locale = state.lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
  const d = new Date(ts);
  return d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false });
}

function drawEquityCurve(svg, curve) {
  if (!svg) return;
  /* SVGElement is not an HTMLElement, so the .hidden property does not touch the
     attribute here; toggle the attribute itself. */
  if (!curve || curve.length < 2) { svg.setAttribute("hidden", ""); return; }
  svg.removeAttribute("hidden");
  const w = 300;
  const h = 44;
  const min = Math.min(0, ...curve);
  const max = Math.max(0, ...curve);
  const span = max - min || 1;
  const pts = curve.map((v, i) => {
    const x = curve.length === 1 ? 0 : (i / (curve.length - 1)) * w;
    const y = h - ((v - min) / span) * (h - 4) - 2;
    return x.toFixed(1) + "," + y.toFixed(1);
  });
  const zeroY = (h - ((0 - min) / span) * (h - 4) - 2).toFixed(1);
  svg.setAttribute("viewBox", "0 0 " + w + " " + h);
  svg.innerHTML = '<line x1="0" y1="' + zeroY + '" x2="' + w + '" y2="' + zeroY + '" stroke="#24324a" stroke-width="1" />' +
    '<polyline fill="none" stroke="#10b981" stroke-width="1.6" points="' + pts.join(" ") + '" />';
}

/* One summary block per venue and quote. Two quote currencies are never added
   into one figure, so the tiles describe one venue each. */
function renderHistorySummary() {
  const wrap = $("histSummary");
  if (!wrap) return;
  const groups = historyGroups();
  if (!groups.length) { wrap.innerHTML = ""; return; }
  const showTitles = groups.length > 1;
  wrap.innerHTML = groups.map((g, i) => {
    const st = g.stats;
    const unit = g.quote && g.quote !== "—" ? " " + esc(g.quote) : "";
    const net = st.count ? (st.net >= 0 ? "+" : "-") + fmtMoney(Math.abs(st.net)) + unit : "—";
    const netCls = st.count ? (st.net >= 0 ? " pos" : " neg") : "";
    const win = st.winRate === null ? "—" : st.winRate + "%";
    const avgR = st.avgR === null ? "—" : (st.avgR >= 0 ? "+" : "") + st.avgR.toFixed(2) + "R";
    const dd = st.count ? fmtMoney(st.maxDD) + unit : "—";
    const title = showTitles ? `<div class="hist-group-title">${esc(t("histGroupTitle", g.venue, g.quote))}</div>` : "";
    return `<div class="hist-group">${title}
      <div class="hist-summary">
        <div class="metric"><span class="muted">${esc(t("histClosedLbl"))}</span><strong class="num">${st.count}</strong></div>
        <div class="metric"><span class="muted">${esc(t("histWinLbl"))}</span><strong class="num">${win}</strong></div>
        <div class="metric"><span class="muted">${esc(t("histPnlLbl"))}</span><strong class="num${netCls}">${net}</strong></div>
        <div class="metric"><span class="muted">${esc(t("histAvgRLbl"))}</span><strong class="num">${avgR}</strong></div>
        <div class="metric"><span class="muted">${esc(t("histMaxDDLbl"))}</span><strong class="num">${dd}</strong></div>
      </div>
      ${st.curve.length > 1 ? `<svg class="hist-curve" role="img" aria-label="${esc(t("histCurveAria"))}" data-curve="${i}"></svg>` : ""}
    </div>`;
  }).join("") + (showTitles ? `<p class="muted small hist-groups-note">${esc(t("histGroupsNote"))}</p>` : "");
  wrap.querySelectorAll("svg[data-curve]").forEach((svg) => {
    const g = groups[Number(svg.getAttribute("data-curve"))];
    if (g) drawEquityCurve(svg, g.stats.curve);
  });
}

function renderHistory() {
  const body = $("histBody");
  if (!body) return;
  const h = state.history || [];
  renderHistorySummary();
  $("histWrap").hidden = !h.length;
  $("histEmpty").hidden = !!h.length;
  body.innerHTML = "";
  h.slice(0, 50).forEach((x) => {
    const tr = document.createElement("tr");
    const pnl = Number(x.pnl) || 0;
    tr.innerHTML = `
      <td>${dateTimeStr(x.closedAt)}</td>
      <td><strong>${esc(x.name)}</strong><br><span class="muted">${esc(x.venueName || "")} · ${esc(x.tf || "")}</span></td>
      <td class="${x.side === "long" ? "pos" : "neg"}">${x.side === "long" ? t("sideLong") : t("sideShort")}</td>
      <td class="num">${fmtPrice(x.entry)}</td>
      <td class="num">${fmtPrice(x.exit)}</td>
      <td class="${pnl >= 0 ? "pos" : "neg"} num">${pnl >= 0 ? "+" : "-"}${quoteAmount(pnl, x.quote)}</td>
    `;
    body.appendChild(tr);
  });
}

/* S3: the amount column is the quote currency of the venue, not USDT, so it is
   named pnl_quote and the quote is its own column. The columns the log already
   holds (fees, reason, risk amount, R multiple) are exported too. */
function buildCsv() {
  const h = state.history || [];
  if (!h.length) return "";
  const head = ["opened_at", "closed_at", "venue", "quote", "asset", "timeframe", "side", "entry", "stop", "target", "exit", "units", "fees", "pnl_quote", "risk_amount", "r_multiple", "reason"];
  const rows = h.map((x) => {
    const pnl = Number(x.pnl) || 0;
    const risk = Number(x.riskAmt) || 0;
    return [
      new Date(x.openedAt || x.closedAt).toISOString(),
      new Date(x.closedAt).toISOString(),
      x.venueName || "",
      x.quote || "",
      x.name || "",
      x.tf || "",
      x.side || "",
      x.entry,
      x.sl,
      x.tp1,
      x.exit,
      x.units,
      (Number(x.fees) || 0).toFixed(2),
      pnl.toFixed(2),
      risk ? risk.toFixed(2) : "",
      risk ? (pnl / risk).toFixed(2) : "",
      x.reason || ""
    ];
  });
  return [head].concat(rows)
    .map((r) => r.map((c) => `"${String(c === undefined || c === null ? "" : c).replace(/"/g, '""')}"`).join(","))
    .join("\r\n");
}

/* S3: inside a WebView a.download can be ignored without throwing, so the copy
   button is always on screen instead of being a last-resort branch. */
async function copyCsv() {
  const csv = buildCsv();
  if (!csv) {
    addLog("histNoData");
    return;
  }
  try {
    await navigator.clipboard.writeText(csv);
    addLog("logCsvCopyBtn");
    return;
  } catch (e) { /* fall through */ }
  const box = $("csvBox");
  if (box) {
    box.value = csv;
    box.hidden = false;
    box.focus();
    box.select();
    addLog("logCsvManual");
  }
}

async function exportHistory() {
  const csv = buildCsv();
  if (!csv) {
    addLog("histNoData");
    return;
  }
  const filename = "taz-paper-trades-" + new Date().toISOString().slice(0, 10) + ".csv";
  /* Inside a WebView (the Pi Browser is one) an <a download> can be ignored
     silently. Try the share sheet first, then the download, then the clipboard,
     and only then put the text on screen so it can be copied by hand. */
  if (navigator.canShare && typeof File === "function") {
    try {
      const file = new File([csv], filename, { type: "text/csv" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: t("exportBtn") });
        addLog("logCsvShared");
        return;
      }
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
  }
  try {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    addLog("logCsvSaved");
    return;
  } catch (e) { /* fall through */ }
  try {
    await navigator.clipboard.writeText(csv);
    addLog("logCsvCopied");
    return;
  } catch (e) { /* fall through */ }
  const box = $("csvBox");
  if (box) {
    box.value = csv;
    box.hidden = false;
    box.focus();
    box.select();
    addLog("logCsvManual");
  }
}

/* ---------------- scanner ---------------- */
async function runScanner(announce) {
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
  /* The count in the "scanning" line comes from the venue registry and the
     timeframes actually being scanned, never from a fixed number. */
  if ($("scannerBody") && targets.length) {
    const instCount = new Set(targets.map((x) => x.inst.id)).size;
    const tfCount = new Set(targets.map((x) => x.bar)).size;
    $("scannerBody").innerHTML = `<tr><td colspan="7" class="muted">${esc(t("scannerLoadingN", instCount, tfCount))}</td></tr>`;
  }
  const rows = [];
  let failures = 0;
  for (const tgt of targets) {
    try {
      /* A scanner request must not hold the whole scan for the adapter's full
         timeout, and a run of failures means the venue is unreachable. */
      const candles = await withTimeout(getCandles(v.id, tgt.inst.id, tgt.bar), SCAN_TIMEOUT_MS);
      if (!candles) { failures++; } else {
        failures = 0;
        const a = analyze(candles, tgt.bar, null, currentSlMult(), currentTpMult());
        if (a) rows.push({ inst: tgt.inst, bar: tgt.bar, a });
      }
    } catch (e) {
      failures++;
    }
    if (failures >= 3) break;
    await new Promise((r) => setTimeout(r, gap));
  }
  rows.sort((x, y) => y.a.alignment - x.a.alignment);
  state.scanRows = rows.slice(0, 8);
  if (rows.length) state.scanAt = Date.now();
  renderScanner();
  if (announce) addLog("scanDone", rows.length);
}

function narrowView() {
  return typeof window.matchMedia === "function" && window.matchMedia("(max-width: 560px)").matches;
}

function renderScanner() {
  const body = $("scannerBody");
  const rows = state.scanRows || [];
  if ($("scanStamp")) $("scanStamp").textContent = state.scanAt ? t("scanLast", timeStr(state.scanAt)) : "";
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
      <td><strong>${esc(narrowView() ? row.inst.base || row.inst.symbol || row.inst.id : row.inst.symbol || row.inst.id)}</strong></td>
      <td>${esc(TIMEFRAME_LABELS[row.bar] || row.bar)}</td>
      <td class="${cls}"><strong>${row.a.bias === "long" ? t("biasLong") : row.a.bias === "short" ? t("biasShort") : t("biasNeutral")}</strong></td>
      <td>${row.a.alignment}%</td>
      <td class="num">${fmtPrice(row.a.entry)}</td>
      <td class="neg num">${fmtPrice(row.a.sl)}</td>
      <td class="pos num">${fmtPrice(row.a.tp1)}</td>
    `;
    const open = () => {
      state.instId = row.inst.id;
      state.bar = row.bar;
      $("assetSelect").value = row.inst.id;
      $("timeframeSelect").value = row.bar;
      loadMarket(true);
    };
    tr.addEventListener("click", open);
    /* Rows are reachable and usable from the keyboard. */
    tr.tabIndex = 0;
    tr.setAttribute("role", "button");
    tr.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
    });
    body.appendChild(tr);
  });
}

/* ---------------- venue switching ---------------- */
async function loadVenue(venueId, opts) {
  const v = venueById(venueId);
  if (!v) return;
  const auto = !!(opts && opts.auto);
  state.venueId = venueId;
  /* S2: a fallback caused by an outage is temporary. Saving it would silently
     move the user to another venue for good, so only a real pick is stored. */
  if (!auto) {
    try { localStorage.setItem(STORE_VENUE, venueId); } catch (e) { /* ignore */ }
    /* A real pick is the user's own venue again, so the stand-in notice goes. */
    state.fallbackFrom = null;
  }

  state.instruments = await loadInstruments(venueId);
  const ids = state.instruments.map((i) => i.id);
  const wanted = opts && opts.instrumentId;
  state.instId = wanted && ids.includes(wanted)
    ? wanted
    : ids.includes(v.defaultInstrument) ? v.defaultInstrument : ids[0];

  const tfs = venueTimeframes(v);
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

  applyVenueCostDefaults(v);
  if ($("venueSelect")) $("venueSelect").value = venueId;
  updateVenueBadge();
  if ($("scannerTitle")) $("scannerTitle").textContent = t("scanVenue", venueName());

  state.candles = [];
  state.analysis = null;
  state.ticker = null;
  state.lastGoodAt = null;
  resetChartView(false);
  setFreshness("idle");
  await loadMarket(false);
  runScanner(false);
}

/* ---------------- main load ---------------- */
/* A status line is red only when the fetch failed and there is nothing to show.
   Cached and stale readings are notices: the numbers on screen are real, just old. */
const STATUS_NOTICES = ["cachedData", "statusStale"];
function statusLevel(key, isError) {
  if (key && STATUS_NOTICES.indexOf(key) !== -1) return "notice";
  return isError ? "error" : "ok";
}

function setStatus(text, isError, meta) {
  const bar = $("statusBar");
  const level = statusLevel(meta && meta.key, !!isError);
  $("statusText").textContent = text;
  bar.classList.toggle("error", level === "error");
  bar.classList.toggle("notice", level === "notice");
  if (meta) state.statusMeta = { key: meta.key, args: meta.args || [], isError: level === "error", level };
}

function refreshStatusText() {
  const meta = state.statusMeta;
  if (!meta) return;
  $("statusText").textContent = t(meta.key, ...meta.args);
  const level = meta.level || statusLevel(meta.key, !!meta.isError);
  $("statusBar").classList.toggle("error", level === "error");
  $("statusBar").classList.toggle("notice", level === "notice");
}

function setFreshness(mode) {
  const el = $("freshness");
  const card = $("chartCard");
  if (!el) return;
  if (mode === "stale" && state.lastGoodAt) {
    el.textContent = t("staleTag") + " · " + t("updatedLbl", stampStr(state.lastGoodAt, state.bar));
    el.className = "muted fresh warn";
    if (card) card.classList.add("stale");
    return;
  }
  if (mode === "ok" && state.lastGoodAt) {
    const last = state.candles.length ? state.candles[state.candles.length - 1].t : state.lastGoodAt;
    el.textContent = t("updatedLbl", timeStr(state.lastGoodAt)) + " · " + t("candleLbl", stampStr(last, state.bar));
    el.className = "muted fresh";
    if (card) card.classList.remove("stale");
    return;
  }
  el.textContent = "—";
  el.className = "muted fresh";
  if (card) card.classList.remove("stale");
}

function showChartMessage(text, withRetry) {
  const box = $("chartMsg");
  const txt = $("chartMsgText");
  if (!box) return;
  if (txt) txt.textContent = text;
  box.hidden = false;
  const retry = $("chartRetryBtn");
  if (retry) retry.hidden = !withRetry;
}

function hideChartMessage() {
  const box = $("chartMsg");
  if (box) box.hidden = true;
}

function nextVenueId() {
  const list = Object.keys(venues());
  const idx = list.indexOf(state.venueId);
  if (idx === -1) return null;
  return list[(idx + 1) % list.length] || null;
}

async function loadMarket(userTriggered) {
  if (state.loading) return;
  state.loading = true;
  $("refreshBtn").disabled = true;
  renderHeading();
  if (!state.candles.length) {
    setStatus(t("statusLoading"), false, { key: "statusLoading" });
    showChartMessage(t("statusLoading"), false);
    drawChart();
  }

  try {
    const [candles, ticker] = await Promise.all([
      getCandles(state.venueId, state.instId, state.bar, { persist: true }),
      getTicker(state.venueId, state.instId).catch(() => null)
    ]);
    const prevCount = state.candles.length;
    state.candles = candles;
    if (prevCount > 0 && chartView.offset > 0 && candles.length > prevCount) {
      chartView.offset += candles.length - prevCount;
    }
    state.ticker = ticker;
    state.analysis = analyze(candles, state.bar, ticker ? Number(ticker.last) : null, currentSlMult(), currentTpMult());
    state.lastGoodAt = Date.now();
    state.fallbackTried = false;
    hideChartMessage();

    const name = instrumentSymbol(state.instId);
    const label = TIMEFRAME_LABELS[state.bar];
    const now = Date.now();
    setStatus(t("statusOk", venueName(), name, label, candles.length, now), false, { key: "statusOk", args: [venueName(), name, label, candles.length, now] });
    setFreshness("ok");
    renderTicker();
    renderAnalysis();
    drawChart();
    updateZoomUi();
    if (userTriggered) addLog("logRefreshed", venueName(), name, TIMEFRAME_LABELS[state.bar]);
  } catch (err) {
    if (err && err.noHistory) {
      const tfLabel = TIMEFRAME_LABELS[state.bar] || state.bar;
      const text = t("noHistory", tfLabel, venueName());
      setStatus(text, true, { key: "noHistory", args: [tfLabel, venueName()] });
      showChartMessage(text, true);
      setFreshness("idle");
    } else if (state.lastGoodAt) {
      setStatus(t("statusStale", state.lastGoodAt), true, { key: "statusStale", args: [state.lastGoodAt] });
      setFreshness("stale");
    } else {
      /* P2-22: show the candles saved earlier in this session before giving up. */
      const cached = readCandleCache(state.venueId + "|" + state.instId + "|" + state.bar);
      if (cached) {
        state.candles = cached.data;
        state.analysis = analyze(cached.data, state.bar, null, currentSlMult(), currentTpMult());
        state.lastGoodAt = cached.at;
        hideChartMessage();
        setStatus(t("cachedData", timeStr(cached.at)), true, { key: "cachedData", args: [timeStr(cached.at)] });
        setFreshness("stale");
        renderTicker();
        renderAnalysis();
        drawChart();
        updateZoomUi();
        return;
      }
      const fallback = nextVenueId();
      if (fallback && !state.fallbackTried) {
        state.fallbackTried = true;
        state.fallbackFrom = state.fallbackFrom || venueName();
        addLog("logVenueFallback", venueName(), venueById(fallback).name);
        addLog("logVenueAutoSwitch", venueById(fallback).name);
        loadVenue(fallback, { auto: true });
        return;
      }
      const msg = t("venueError", venueName());
      setStatus(t("statusError", msg), true, { key: "statusError", args: [msg] });
      showChartMessage(msg, true);
      setFreshness("idle");
    }
  } finally {
    state.loading = false;
    $("refreshBtn").disabled = false;
  }
  refreshMarks().then(() => checkStops());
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
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    const k = el.getAttribute("data-i18n-aria");
    if (typeof dict[k] === "string") el.setAttribute("aria-label", dict[k]);
    if (el.getAttribute("title") !== null && typeof dict[k] === "string") el.setAttribute("title", dict[k]);
  });
  $("langBtn").textContent = dict.langBtn;
  if ($("chartCanvas") && typeof dict.chartAria === "string") $("chartCanvas").setAttribute("aria-label", dict.chartAria);
  updateVenueBadge();
  updateZoomUi();
  if ($("scannerTitle")) {
    const v = currentVenue();
    $("scannerTitle").textContent = v ? t("scanVenue", v.name) : t("scannerLbl");
  }
  applyEnvLabel();
  const envTag = piCfg().env === "testnet" ? " (Testnet)" : "";
  document.title = state.lang === "ar"
    ? "Taz Trading — تحليل وشارت ومخاطر للتداول" + envTag
    : "Taz Trading — Live charting, signals & risk planning" + envTag;
  renderAnalysis();
  renderTicker();
  renderScanner();
  refreshStatusText();
  setFreshness(state.lastGoodAt ? "ok" : "idle");
  renderHistory();
  renderLog();
  renderPositions();
  renderBacktest();
  updateCostHint();
  updatePiButton();
}

/* ---------------- quick backtest ---------------- */
/* Runs the same analyze() logic bar by bar over the candles already in memory:
   a signal on a closed bar enters at the next bar's open, the stop and target
   are ATR multiples, and a bar that touches both counts as the stop, the same
   rule the live position check uses. Entry slippage, the round-trip fee and a
   gap through the stop are applied exactly as the paper positions apply them,
   so an R here means the same as an R in the trade log. */
function runBacktest(candles, bar, slMult, tpMult, costs) {
  /* N3: EMA50 does not settle before 100 candles, which is the same threshold the
     interface uses to warn about it, so no trade is taken on a half-built average. */
  const need = 100;
  const fee = Math.max(0, Number(costs && costs.fee) || 0);
  const slip = Math.max(0, Number(costs && costs.slip) || 0);
  const res = { trades: [], open: null, slMult, tpMult, fee, slip, candles: candles.length, from: null, to: null, tweaked: false };
  if (!Array.isArray(candles) || candles.length < need + 10) return res;
  let i = need;
  while (i < candles.length - 1) {
    const a = analyze(candles.slice(0, i + 1), bar, null, slMult, tpMult);
    if (!a || a.bias === "neutral" || !(a.atr > 0)) { i++; continue; }
    const entryBar = candles[i + 1];
    const plan = Number(entryBar.o);
    if (!Number.isFinite(plan) || plan <= 0) { i++; continue; }
    const long = a.bias === "long";
    const fill = long ? plan * (1 + slip / 100) : plan * (1 - slip / 100);
    const sl = long ? fill - slMult * a.atr : fill + slMult * a.atr;
    const tp = long ? fill + tpMult * a.atr : fill - tpMult * a.atr;
    let exit = null, reason = null, jEnd = null;
    for (let j = i + 1; j < candles.length; j++) {
      const c = candles[j];
      const stopHit = long ? c.l <= sl : c.h >= sl;
      const tpHit = long ? c.h >= tp : c.l <= tp;
      if (stopHit) {
        /* A gap through the stop fills at the candle open, then slips. */
        const gap = long ? Math.min(sl, c.o) : Math.max(sl, c.o);
        exit = long ? gap * (1 - slip / 100) : gap * (1 + slip / 100);
        reason = "stop"; jEnd = j; break;
      }
      if (tpHit) { exit = tp; reason = "target"; jEnd = j; break; }
    }
    if (exit === null) {
      res.open = { side: a.bias, entry: fill, sl, tp, at: entryBar.t };
      break;
    }
    const stopExit = long ? sl * (1 - slip / 100) : sl * (1 + slip / 100);
    const riskPerUnit = Math.abs(fill - stopExit) + (fill + stopExit) * (fee / 100);
    if (riskPerUnit > 0) {
      const gross = long ? exit - fill : fill - exit;
      const fees = (fill + exit) * (fee / 100);
      res.trades.push({ side: a.bias, entry: fill, sl, tp, exit, reason, r: (gross - fees) / riskPerUnit, at: entryBar.t, closedAt: candles[jEnd].t });
    }
    i = jEnd + 1;
  }
  if (res.trades.length) {
    res.from = res.trades[0].at;
    res.to = res.trades[res.trades.length - 1].closedAt;
  }
  return res;
}

function backtestStats(res) {
  const n = res.trades.length;
  const wins = res.trades.filter((x) => x.r > 0).length;
  const sumR = res.trades.reduce((acc, x) => acc + x.r, 0);
  return { n, wins, losses: n - wins, sumR, avgR: n ? sumR / n : 0 };
}

function renderBacktest() {
  const box = $("btOut");
  if (!box) return;
  const res = state.backtest;
  if (!res) { box.innerHTML = ""; return; }
  const st = backtestStats(res);
  if (!st.n) {
    box.innerHTML = `<p class="muted small">${esc(t("btNone"))}</p>`;
    return;
  }
  const rows = [];
  const kv = (label, value, cls) => rows.push(`<div class="kv"><span class="muted">${esc(label)}</span><strong class="${cls || "num"}" dir="ltr">${esc(value)}</strong></div>`);
  /* N3: colour by the average result, not by win count. With a 1.5 stop and a 2.5
     target the break-even win rate is 37.5%, so 6 wins in 13 is a loss, not a win. */
  const cls = st.avgR > 0 ? "pos" : st.avgR < 0 ? "neg" : "num";
  const breakEven = res.slMult / (res.slMult + res.tpMult);
  kv(t("btSample"), String(st.n));
  kv(t("btWinRate"), `${Math.round((st.wins / st.n) * 100)}% (${st.wins}/${st.n})`, cls);
  kv(t("btBreakEven"), `${Math.round(breakEven * 1000) / 10}% (${res.slMult} : ${res.slMult + res.tpMult})`);
  kv(t("btAvgR"), `${st.avgR >= 0 ? "+" : ""}${st.avgR.toFixed(2)}R`, cls);
  kv(t("btTotalR"), `${st.sumR >= 0 ? "+" : ""}${st.sumR.toFixed(2)}R`, cls);
  kv(t("btCandles"), String(res.candles));
  kv(t("btMult"), `${res.slMult}× / ${res.tpMult}×`);
  if (res.from && res.to) kv(t("btWindow"), `${timeStr(res.from)} — ${timeStr(res.to)}`);
  let html = rows.join("");
  html += `<p class="muted small">${esc(res.fee > 0 || res.slip > 0 ? t("btCostsOn", res.fee, res.slip) : t("btCostsOff"))}</p>`;
  if (res.tweaked) html += `<p class="warn-note">${esc(t("btSnoop", res.tried || 2))}</p>`;
  if (st.n < 30) html += `<p class="warn-note">${esc(t("btSmallSample"))}</p>`;
  if (res.open) html += `<p class="muted small">${esc(t("btOpenNote"))}</p>`;
  html += `<p class="muted small">${esc(t("btNote"))}</p>`;
  box.innerHTML = html;
}

/* R4-3: the counter is per venue, instrument and timeframe. It deliberately does
   not include the candle count, so a new candle does not look like a fresh
   experiment and quietly clear the data-snooping warning. */
function btComboKey() {
  return [state.venueId, state.instId, state.bar].join("|");
}

function runBacktestFromUi() {
  const candles = state.candles || [];
  if (candles.length < 110) {
    if ($("btOut")) $("btOut").innerHTML = `<p class="muted small">${esc(t("btFew"))}</p>`;
    return;
  }
  const sl = currentSlMult();
  const tp = currentTpMult();
  state.backtest = runBacktest(candles, state.bar, sl, tp, readCostInputs());
  /* N3: re-running after editing the multipliers on the same candles fits the
     result to the past. The counter tracks distinct combinations per venue,
     instrument and timeframe. Round four: the candle count and the first candle
     time used to be part of the key, so every new candle reset the count to one
     and the warning disappeared while the user was still tuning the numbers. */
  const key = btComboKey();
  if (!state.btCombos || state.btCombos.key !== key) state.btCombos = { key, seen: new Set() };
  state.btCombos.seen.add(sl + "|" + tp);
  state.backtest.tried = state.btCombos.seen.size;
  state.backtest.tweaked = state.btCombos.seen.size > 1;
  renderBacktest();
  addLog("logBacktest", state.backtest.trades.length);
}

/* ---------------- Pi integration ---------------- */
/* Pi sign-in is not available in this build. The button says so instead of
   failing silently; no claim is made here about the app's registration status. */
function piAvailable() {
  const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
  return typeof window.Pi !== "undefined" && /PiBrowser/i.test(ua);
}

function updatePiButton() {
  const btn = $("piBtn");
  if (!btn) return;
  if (state.piUser) {
    btn.textContent = t("piSignedIn", state.piUser);
    btn.className = "btn-pi";
    btn.setAttribute("aria-disabled", "false");
    btn.title = t("piLocalHint");
    return;
  }
  if (piAvailable()) {
    btn.textContent = t("piBtn");
    btn.className = "btn-pi";
    btn.setAttribute("aria-disabled", "false");
    btn.title = t("piLocalHint");
    return;
  }
  btn.textContent = t("piBtnSoon");
  btn.className = "btn-pi btn-soon";
  btn.setAttribute("aria-disabled", "true");
  btn.title = t("piSoonHint");
}

async function piSignIn() {
  if (!piAvailable()) {
    $("statusText").textContent = t("piSoonHint");
    $("statusBar").classList.remove("error");
    $("statusBar").classList.add("notice");
    return;
  }
  try {
    await window.Pi.init({ version: "2.0", sandbox: !!piCfg().sandbox });
    const auth = await window.Pi.authenticate(["username"], (payment) => {
      console.warn("Incomplete Pi payment", payment && payment.identifier);
    });
    state.piUser = auth && auth.user ? auth.user.username : null;
    if (state.piUser) {
      updatePiButton();
      addLog("logPi", state.piUser, piCfg().env === "testnet" ? "envTestnet" : "envMainnet");
    } else {
      addLog("logPiFailed");
    }
  } catch (err) {
    addLog("logPiFailed");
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
  ["slMultInput", "tpMultInput"].forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener("change", () => { saveRiskSettings(); recomputeAnalysis(); });
  });
  if ($("btRunBtn")) $("btRunBtn").addEventListener("click", runBacktestFromUi);
  if ($("copyCsvBtn")) $("copyCsvBtn").addEventListener("click", copyCsv);
  if ($("zoomInBtn")) $("zoomInBtn").addEventListener("click", () => zoomBy(0.75));
  if ($("zoomOutBtn")) $("zoomOutBtn").addEventListener("click", () => zoomBy(1.33));
  if ($("zoomResetBtn")) $("zoomResetBtn").addEventListener("click", () => resetChartView());
  $("langBtn").addEventListener("click", () => {
    state.lang = state.lang === "ar" ? "en" : "ar";
    try { localStorage.setItem(STORE_LANG, state.lang); } catch (e) { /* ignore */ }
    applyLanguage();
    drawChart();
  });
  if ($("venueSelect")) {
    $("venueSelect").addEventListener("change", (e) => {
      state.fallbackTried = false;
      state.bar = "5m";
      loadVenue(e.target.value, {});
    });
  }
  $("assetSelect").addEventListener("change", (e) => {
    state.instId = e.target.value;
    state.candles = [];
    state.analysis = null;
    state.lastGoodAt = null;
    resetChartView(false);
    setFreshness("idle");
    loadMarket(true);
  });
  $("timeframeSelect").addEventListener("change", (e) => {
    state.bar = e.target.value;
    state.candles = [];
    state.analysis = null;
    state.lastGoodAt = null;
    resetChartView(false);
    setFreshness("idle");
    loadMarket(true);
  });
  $("capitalInput").addEventListener("input", updateRisk);
  $("riskInput").addEventListener("input", updateRisk);
  ["feeInput", "slipInput"].forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener("input", () => {
      state.riskTouched = Object.assign({ fee: false, slip: false }, state.riskTouched, { [id === "feeInput" ? "fee" : "slip"]: true });
      updateCostHint();
      saveRiskSettings();
    });
  });
  loadRiskSettings();
  updateRisk();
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
  });

  const modal = $("approvalModal");
  $("openApproveBtn").addEventListener("click", () => {
    const a = state.analysis;
    if (!a || a.bias === "neutral") return;
    const side = a.bias === "short" ? t("sideShort") : t("sideLong");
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
    try { localStorage.removeItem(STORE_LOG); } catch (e) { /* ignore */ }
    renderLog();
    addLog("logCleared");
  });

  if ($("exportHistBtn")) $("exportHistBtn").addEventListener("click", exportHistory);
  if ($("clearHistBtn")) {
    $("clearHistBtn").addEventListener("click", () => {
      if (!state.history.length) {
        addLog("histNoData");
        return;
      }
      confirmAction(t("confirmClearHist")).then((ok) => {
        if (!ok) return;
        state.history = [];
        saveHistory();
        renderHistory();
        addLog("logHistCleared");
      });
    });
  }
  if ($("chartRetryBtn")) $("chartRetryBtn").addEventListener("click", () => loadMarket(true));

  let resizeTimer;
  let wasNarrow = narrowView();
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      drawChart();
      if (narrowView() !== wasNarrow) { wasNarrow = narrowView(); renderScanner(); }
    }, 120);
  });

  setInterval(() => {
    if (document.visibilityState === "visible") loadMarket(false);
  }, AUTO_REFRESH_MS);

  /* The scanner used to run once per venue load, so its rows could be hours old. */
  setInterval(() => {
    if (document.visibilityState === "visible") runScanner(false);
  }, SCAN_REFRESH_MS);

  /* Coming back to the tab or back online should refresh straight away instead of
     waiting for the next tick. */
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (!state.lastGoodAt || Date.now() - state.lastGoodAt > 20000) loadMarket(false);
  });
  window.addEventListener("online", () => loadMarket(false));

  /* If refreshes stop succeeding, say so instead of showing old numbers as live. */
  setInterval(() => {
    if (state.lastGoodAt && Date.now() - state.lastGoodAt > AUTO_REFRESH_MS * 2.5) setFreshness("stale");
  }, 15000);
}

/* ---------------- boot ---------------- */
function boot() {
  migrateStorage();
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
    const clean = (Array.isArray(rawLog) ? rawLog : []).filter((e) => e && typeof e.key === "string");
    state.log = clean;
    if (clean.length !== (Array.isArray(rawLog) ? rawLog.length : 0)) localStorage.setItem(STORE_LOG, JSON.stringify(clean));
  } catch (e) {
    state.log = [];
  }
  try {
    const savedLang = localStorage.getItem(STORE_LANG);
    if (savedLang === "ar" || savedLang === "en") state.lang = savedLang;
  } catch (e) { /* ignore */ }
  loadPositions();
  loadHistory();

  if ($("appVersion")) $("appVersion").textContent = APP_VERSION;
  wireEvents();
  applyLanguage();
  renderLog();
  renderPositions();
  renderHistory();
  updatePiButton();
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

/* S5: the test file requires this same script, so the functions under test are
   the ones the browser runs, not a copy of them. */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    analyze, runBacktest, backtestStats, planSizing, firstStopHit, btComboKey, runBacktestFromUi,
    closePosition, openPaperTrade, checkStops, buildCsv, historyStats, historyGroups, feeDateLabel, feeBasisLabel,
    statusLevel, loadMarket, setStatus, costHintText, state, I18N
  };
}
