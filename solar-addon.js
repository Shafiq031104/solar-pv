// Add-on: startup check + Wi-Fi bar. Existing dashboard code is not changed.
(() => {
  // Uses state, tick() and $ from script.js. Load this file AFTER script.js.
  const ITEMS = [['ESP32', 'stEsp'], ['MAX471', 'stIna'], ['Servo System', 'stServo'], ['Wi-Fi', 'stWifi']];
  const online = () => !!state.last && !document.body.classList.contains('is-offline');

    $('stIna').previousElementSibling.textContent = 'MAX471';
  // Sensor flags sent by the ESP32. false = faulty, missing = not checked
  const SENSORS = [
    ['maxOk', 'MAX471', 'Check VT, AT and GND wires. Do not trust V, A and W readings.'],
    ['rtcOk', 'DS3231 clock', 'Check SDA, SCL, power and battery. GPS-RTC time may be wrong.'],
    ['ldrOk', 'LDR sensors', 'Check LDR wiring. LDR mode may not track correctly.']
  ];

  document.head.insertAdjacentHTML('beforeend', `<style>
  #sa-boot{position:fixed;inset:0;z-index:9999;background:#060b13;color:#eef2f7;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;font-family:inherit;overflow:auto}
  #sa-sun{flex:none;width:150px;height:150px;margin:24px 0 30px;border-radius:50%;position:relative;background-color:#ff9a12;background-size:200px 200px;animation:sa-spin 24s linear infinite,sa-glow 4s ease-in-out infinite alternate}
  #sa-sun::after{content:"";position:absolute;inset:0;border-radius:50%;background:radial-gradient(circle at 46% 44%,rgba(255,250,215,.55),rgba(255,190,40,0) 45%,rgba(214,80,0,.55) 72%,rgba(120,25,0,.9))}
  @keyframes sa-spin{to{background-position:200px 0}}
  @keyframes sa-glow{from{box-shadow:0 0 14px 3px #ffb020,0 0 45px 12px rgba(255,120,0,.55),0 0 90px 30px rgba(255,80,0,.2)}to{box-shadow:0 0 20px 6px #ffc040,0 0 60px 20px rgba(255,130,0,.6),0 0 120px 44px rgba(255,80,0,.25)}}
  #sa-list{width:100%;max-width:340px}
  .sa-row{display:flex;justify-content:space-between;gap:10px;padding:12px 16px;margin-bottom:8px;border:1px solid #2a3240;border-radius:14px;background:#131a24}
  #sa-btns{display:flex;gap:10px}
  #sa-btns button{border:0;border-radius:12px;padding:12px 18px;font:600 15px inherit;background:#f7bd45;color:#14100a}
  #sa-wifi{display:flex;align-items:flex-end;gap:3px;justify-content:flex-end;padding:calc(env(safe-area-inset-top,0px) + 8px) 24px 4px;color:#94a0b3;font-size:13px}
  #sa-wifi i{width:5px;border-radius:2px;background:#2a3240}
  #sa-alert{position:fixed;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 12px);z-index:9998;max-width:460px;margin:auto;max-height:55vh;overflow:auto;background:#2a1216;color:#ffe9e9;border:1px solid #ff6b6b;border-radius:18px;padding:16px;box-shadow:0 0 30px rgba(255,80,80,.35);font-size:14px}
  #sa-alert[hidden]{display:none}
  #sa-alert p{margin:10px 0 0;color:#f3c4c4}
  #sa-alert p b{display:block;color:#fff}
  #sa-alert button{margin-top:12px;border:0;border-radius:10px;padding:10px 18px;font:600 14px inherit;background:#ff6b6b;color:#230709}
  </style>`);

  document.body.insertAdjacentHTML('afterbegin', `
  <div id="sa-wifi"><i style="height:6px"></i><i style="height:9px"></i><i style="height:12px"></i><i style="height:15px"></i><span style="margin-left:6px">Wi-Fi: checking</span></div>
  <div id="sa-boot">
    <div id="sa-sun"></div>
    <b id="sa-head"></b>
    <div id="sa-list"></div>
    <div id="sa-btns" hidden><button id="sa-again">Check again</button><button id="sa-open">Open dashboard</button></div>
  </div>
  <div id="sa-alert" role="alert" hidden><b>⚠︎ Sensor problem</b><div id="sa-faults"></div><button id="sa-ok">OK, noted</button></div>`);

  // Sun surface texture (tileable noise, no image file needed)
  const noise = "<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='.05' numOctaves='4' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  1.8 0 0 0 -.3  .7 0 0 0 -.27  0 0 0 0 1'/></filter><rect width='200' height='200' filter='url(#n)'/></svg>";
  document.getElementById('sa-sun').style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(noise)}")`;

  const wait = ms => new Promise(r => setTimeout(r, ms));
  const boot = $('sa-boot');

  async function check() {
    boot.style.display = 'flex';
    $('sa-head').textContent = 'Checking system…';
    $('sa-list').innerHTML = '';
    $('sa-btns').style.display = 'none';
    // Wait for a real answer from Firebase (the page starts with "Connected" by default)
    await Promise.race([tick(), wait(10000)]);
    const live = online();
    let allOk = true;
      const rows = ITEMS.filter(i => i[0] !== 'MAX471').map(([name, id]) => {
      const ok = live && !$(id).classList.contains('bad');
      return [name, ok, live ? $(id).textContent.trim() : 'No live data'];
    });
    SENSORS.forEach(([key, name]) => {
      const flag = live ? state.last[key] : undefined;
      if (!live) rows.push([name, false, 'No live data']);
      else rows.push([name, flag === undefined ? null : !!flag, flag === undefined ? 'Not checked' : flag ? 'OK' : 'Faulty']);
    });
    for (const [name, ok, value] of rows) {
      if (ok === false) allOk = false;
      const color = ok === null ? '#94a0b3' : ok ? '#4fd99b' : '#ff6b6b';
      $('sa-list').insertAdjacentHTML('beforeend',
        `<div class="sa-row"><span>${name}</span><span style="color:${color}">${ok === null ? '–' : ok ? '✓' : '✗'} ${value}</span></div>`);
      await wait(500);
    }
    $('sa-head').textContent = allOk ? 'All systems OK' : 'Some checks failed';
    if (allOk) { await wait(900); boot.style.display = 'none'; }
    else $('sa-btns').style.display = 'flex';
  }

  // Top Wi-Fi bar, refreshed every 5 s (needs "rssi" from the ESP32)
  function wifi() {
    let level = 0, text = 'Wi-Fi: no connection';
    if (online()) {
      const r = Number(state.last.rssi);
      text = 'Wi-Fi: no signal data';
      if (r < 0) {
        level = r >= -55 ? 4 : r >= -65 ? 3 : r >= -75 ? 2 : 1;
        text = `Wi-Fi: ${['', 'Very weak', 'Weak', 'Good', 'Strong'][level]} (${r} dBm)`;
      }
    }
    document.querySelectorAll('#sa-wifi i').forEach((b, i) => b.style.background = i < level ? '#4fd99b' : '#2a3240');
    document.querySelector('#sa-wifi span').textContent = text;
  }

  // Watch for faults while the dashboard is open
  let dismissed = '';
  function watch() {
    const faults = online()
      ? SENSORS.filter(([key]) => state.last[key] !== undefined && !state.last[key]).map(f => [f[1] + ' faulty', f[2]])
      : document.body.classList.contains('is-offline')
        ? [['ESP32 not sending data', 'Check ESP32 power and hotspot, then press EN.']] : [];
    const sig = faults.map(f => f[0]).join();
    if (!sig) dismissed = '';
    $('sa-alert').hidden = !sig || sig === dismissed || boot.style.display !== 'none';
    $('sa-faults').innerHTML = faults.map(f => `<p><b>${f[0]}</b>${f[1]}</p>`).join('');
    $('sa-ok').onclick = () => { dismissed = sig; $('sa-alert').hidden = true; };
  }
  setInterval(watch, 2000);

  $('sa-again').onclick = check;
  $('sa-open').onclick = () => boot.style.display = 'none';
  check().then(wifi);
  wifi();
  setInterval(wifi, 5000);
})();
