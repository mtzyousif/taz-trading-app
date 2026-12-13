#!/bin/bash
cd ~/taz || exit 1
python3 - <<'PY'
import os
base = os.path.expanduser('~/taz')
src = open(base + '/index.html').read()
probe = open('/tmp/probe.js').read().replace('setTimeout(probe, 200000);', '')
js = open(base + '/_v4.js').read()
seed = '''<script>
(function () {
  var now = Date.now();
  var seeded = [
    { id: "tA", venueId: "okx", venueName: "OKX", instId: "BTC-USDT", name: "BTC/USDT", tf: "5m", bar: "5m", side: "long",
      entry: 48000, sl: 47700, tp1: 49500, units: 0.1, notional: 4800, riskAmt: 10, feePct: 0, slipPct: 0,
      openedAt: now - 6 * 3600 * 1000, status: "open", mark: 48000 },
    { id: "tB", venueId: "okx", venueName: "OKX", instId: "BTC-USDT", name: "BTC/USDT", tf: "5m", bar: "5m", side: "long",
      entry: 48000, sl: 47990, tp1: 48010, units: 0.1, notional: 4800, riskAmt: 10, feePct: 0, slipPct: 0,
      openedAt: now - 6 * 3600 * 1000, status: "open", mark: 48000 },
    { id: "tC", venueId: "okx", venueName: "OKX", instId: "BTC-USDT", name: "BTC/USDT", tf: "5m", bar: "5m", side: "long",
      entry: 47000, sl: 46000, tp1: 47100, units: 0.1, notional: 4700, riskAmt: 10, feePct: 0, slipPct: 0,
      openedAt: now - 6 * 3600 * 1000, status: "open", mark: 47000 }
  ];
  try {
    localStorage.setItem("taz.mainnet.paper.v1", JSON.stringify(seeded));
    localStorage.setItem("taz.mainnet.history.v1", "[]");
    localStorage.setItem("taz.mainnet.migrated.v1", "1");
  } catch (e) {}
})();
</script>
'''
out = src.replace('<script src="app.js"></script>', seed + '<script src="app.js"></script>')
out = out.replace('</body>', '<script>\n' + probe + '\n</script>\n<script>\n' + js + '\n</script>\n</body>')
open(base + '/_v4.html', 'w').write(out)
print('built _v4.html')
PY
(python3 -m http.server 8123 >/tmp/srv.log 2>&1 &)
sleep 2
google-chrome --headless --no-sandbox --disable-gpu --disable-dev-shm-usage --hide-scrollbars \
  --window-size=1280,900 --virtual-time-budget=3600000 --dump-dom "http://localhost:8123/_v4.html?v=1" > /tmp/v4.html 2>/dev/null
pkill -f "http.server 8123"
python3 - <<'PY'
import re
d = open('/tmp/v4.html').read()
m = re.findall(r'<pre id="probeOut">(.*?)</pre>', d, re.S)
t = m[-1] if m else 'NO OUTPUT'
i = t.find('--- scenario ---')
print(t[i:i + 3500] if i >= 0 else t[:2500])
PY
