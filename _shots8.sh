#!/bin/bash
cd ~/taz || exit 1
python3 - <<'PY'
import os
base = os.path.expanduser('~/taz')
src = open(base + '/index.html').read()
js = '''<script>
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
async function until(fn, ms) { var n = Math.max(1, Math.round(ms / 120)); for (var i = 0; i < n; i++) { if (fn()) return true; await sleep(120); } return fn(); }
setTimeout(async function () {
  await until(function () { return document.querySelectorAll("#scannerBody tr.scan-row").length > 0; }, 20000);
  await sleep(1200);
  var a = document.getElementById("assetSelect");
  a.value = "PAXG-USDT"; a.dispatchEvent(new Event("change"));
  await sleep(1200);
  var t = document.getElementById("timeframeSelect");
  t.value = "4h"; t.dispatchEvent(new Event("change"));
  await until(function () { return document.getElementById("chartMsg").hidden; }, 12000);
  await sleep(1500);
  document.title = "bias=" + document.getElementById("biasTag").textContent +
    " disabled=" + document.getElementById("openApproveBtn").disabled +
    " note=" + !document.getElementById("neutralNote").hidden +
    " summary=" + (document.getElementById("chartSummary").textContent || "").slice(0, 90) +
    " aria=" + document.getElementById("chartCanvas").getAttribute("aria-label");
}, 300);
</script>'''
out = src.replace('</body>', js + '</body>')
open(base + '/_v5.html', 'w').write(out)
print('built _v5.html')
PY
(python3 -m http.server 8123 >/tmp/srv.log 2>&1 &)
sleep 2
CH="google-chrome --headless --no-sandbox --disable-gpu --disable-dev-shm-usage --hide-scrollbars"
google-chrome --headless --no-sandbox --disable-gpu --disable-dev-shm-usage --window-size=1280,900 --virtual-time-budget=60000 --dump-dom "http://localhost:8123/_v5.html" 2>/dev/null | grep -o "<title>[^<]*</title>" | head -1
$CH --window-size=390,3800 --virtual-time-budget=60000 --screenshot=/tmp/shots/p2-390.png "http://localhost:8123/index.html" 2>/dev/null
$CH --window-size=390,3200 --virtual-time-budget=20000 --screenshot=/tmp/shots/p2-privacy.png "http://localhost:8123/privacy.html" 2>/dev/null
pkill -f "http.server 8123"
python3 - <<'PY'
from PIL import Image
im = Image.open('/tmp/shots/p2-390.png')
w, h = im.size
im.crop((0, 300, w, 900)).save('/downloads/p2-chips.png')
im.crop((0, h - 1500, w, h - 600)).save('/downloads/p2-risk.png')
pv = Image.open('/tmp/shots/p2-privacy.png')
w2, h2 = pv.size
pv.crop((0, 0, w2, 900)).save('/downloads/p2-privacy-ar.png')
pv.crop((0, 900, w2, 1800)).save('/downloads/p2-privacy-en.png')
print('cropped', im.size, pv.size)
PY
ls -la /downloads/p2-*.png
