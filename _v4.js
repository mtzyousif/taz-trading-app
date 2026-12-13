var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
async function until(fn, ms) { var n = Math.max(1, Math.round(ms / 120)); for (var i = 0; i < n; i++) { if (fn()) return true; await sleep(120); } return fn(); }
function txt(id) { var e = document.getElementById(id); return e ? (e.textContent || "").trim() : "MISSING"; }
function numOf(s) { var m = String(s).replace(/[,\s$%×\u2066\u2069]/g, "").match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; }
var out = [];
function P(x) { out.push(x); window.__partial = out.join("\n"); }

async function run() {
  window.__partial = "started";
  try {
    await until(function () { return document.querySelectorAll("#scannerBody tr.scan-row").length > 0; }, 20000);
    await sleep(2500);

    P("== T1 indicators ==");
    P("rsi=" + txt("rsiReadout") + " macd=" + txt("macdReadout") + " atr=" + txt("atrReadout") + " ema20=" + txt("ema20Readout") + " bb ok=" + (txt("vwapReadout") !== "—"));

    P("== T5 seeded stop/target ==");
    var rows = Array.prototype.map.call(document.querySelectorAll("#histBody tr"), function (tr) {
      return Array.prototype.map.call(tr.children, function (td) { return td.textContent.replace(/\s+/g, " ").trim(); }).join(" / ");
    });
    P("closed=" + rows.length + " open=" + document.querySelectorAll("#positionsBody tr").length);
    rows.forEach(function (r, i) { P("  " + r.slice(0, 130)); });

    P("== T2 sizing ==");
    var capEl = document.getElementById("capitalInput"), riskEl = document.getElementById("riskInput");
    capEl.value = "1000"; riskEl.value = "1"; capEl.dispatchEvent(new Event("input"));
    await sleep(250);
    var entry = numOf(txt("entryVal")), sl = numOf(txt("slVal"));
    var units = numOf(txt("unitsVal")), notional = numOf(txt("posSizeVal")), lev = numOf(txt("levVal"));
    var expU = 10 / Math.abs(entry - sl), expN = expU * entry, expL = expN / 1000;
    P("units=" + units + " exp=" + expU.toFixed(5) + " notional=" + notional + " exp=" + expN.toFixed(2) + " lev=" + lev + " exp=" + expL.toFixed(3));
    P("sizingOk=" + (Math.abs(units - expU) <= Math.max(0.00001, expU * 0.002) && Math.abs(notional - expN) < 1));

    P("== T4 entry on 1d ==");
    var tf = document.getElementById("timeframeSelect");
    tf.value = "1d"; tf.dispatchEvent(new Event("change"));
    await until(function () { return document.getElementById("chartMsg").hidden; }, 12000);
    await sleep(1500);
    P("entry=" + txt("entryVal") + " last=" + txt("tickerLast") + " equal=" + (txt("entryVal") === txt("tickerLast")));

    P("== T3 neutral ==");
    var assets = ["BTC-USDT", "ETH-USDT", "PAXG-USDT", "SOL-USDT", "DOGE-USDT", "XRP-USDT"];
    var found = false;
    for (var i = 0; i < assets.length && !found; i++) {
      var sel = document.getElementById("assetSelect");
      sel.value = assets[i]; sel.dispatchEvent(new Event("change"));
      await sleep(1500);
      var bias = txt("biasTag");
      if (bias.indexOf("محايد") !== -1) {
        found = true;
        var before = document.querySelectorAll("#positionsBody tr").length;
        var disabled = document.getElementById("openApproveBtn").disabled;
        document.getElementById("openApproveBtn").click();
        await sleep(400);
        P("neutral " + assets[i] + " disabled=" + disabled + " note=" + !document.getElementById("neutralNote").hidden +
          " positions " + before + "->" + document.querySelectorAll("#positionsBody tr").length);
      }
    }
    if (!found) P("neutralFound=false");

    P("== T6 storage ==");
    P(Object.keys(localStorage).sort().join(" | "));

    P("== chips are buttons ==");
    var chip = document.querySelector(".ind-chip");
    var wasActive = chip.classList.contains("active");
    chip.click();
    await sleep(200);
    P("tag=" + chip.tagName + " toggled=" + (chip.classList.contains("active") !== wasActive) + " pressed=" + chip.getAttribute("aria-pressed"));
    chip.click();
    await sleep(150);

    P("== scanner stamp ==");
    P("stamp=" + txt("scanStamp"));
    P("rowTabIndex=" + (document.querySelector(".scan-row") || {}).tabIndex + " role=" + ((document.querySelector(".scan-row") || {}).getAttribute ? document.querySelector(".scan-row").getAttribute("role") : "?"));

    P("errors=" + JSON.stringify(window.__errs));
  } catch (e) {
    P("EXCEPTION: " + (e && e.message ? e.message : e));
  }
  window.__diag = out.join("\n");
  probe();
}
function extra() { return window.__diag || ("PARTIAL:\n" + (window.__partial || "none")); }
setTimeout(run, 400);
setTimeout(function () { try { probe(); } catch (e) {} }, 60000);
