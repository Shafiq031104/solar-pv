/* ===== CONFIG: tukar di sini bila nak guna data ESP32 sebenar ===== */
// Bila dibuka dari ESP32 sendiri (http://IP/), alamat data = "/data" secara automatik.
// Bila dibuka dari laptop (file:// atau python server), guna IP ESP32 di bawah.
const ON_ESP32 = location.protocol === "http:" && location.port === "";
const CONFIG = {
  USE_SAMPLE_DATA: false,                              // true = data contoh (demo tanpa ESP32)
  ESP32_URL: ON_ESP32 ? "/data" : "http://172.20.10.2/data",
  INTERVAL_MS: 2000,
  MAX_POINTS: 40,
  EFF_RING_MAX: 100                                    // ring penuh = 100 % (dari rated power 40 W)
};

/* ===== MOD JARAK JAUH (Firebase) =====
   Bila dashboard dihos di internet (https) atau dibuka melalui remote.html,
   data dibaca dari Firebase (yang dihantar oleh ESP32 setiap 10 saat), bukan terus dari ESP32. */
const FIREBASE_URL = "https://solar-pv-monitor-dac4c-default-rtdb.asia-southeast1.firebasedatabase.app/solar.json";
const REMOTE = !CONFIG.USE_SAMPLE_DATA && (location.protocol === "https:" || window.FORCE_REMOTE === true);
const STALE_MS = 90000;   // data lebih lama daripada ini = ESP32 dianggap offline (cukup panjang untuk scan LDR)

const $ = id => document.getElementById(id);
const METRICS = {
  power:   { unit: "W", rgb: "245,184,61", dp: 2 },
  voltage: { unit: "V", rgb: "56,208,232", dp: 2 },
  current: { unit: "A", rgb: "61,220,151", dp: 3 }
};
const state = {
  metric: "power", peak: 0, locDirty: false,
  hist: { labels: [], power: [], voltage: [], current: [] },
  sample: { t: 0, energy: 125.4, mode: "LDR", m1: 37, m2: 42 }
};

/* ===== 1. SUMBER DATA ===== */
function generateSample() {                       // data contoh realistik
  const s = state.sample; s.t++;
  const v = 18.4 + 0.45 * Math.sin(s.t / 9) + (Math.random() - .5) * .12;
  const i = 0.83 + 0.09 * Math.sin(s.t / 6 + 1) + (Math.random() - .5) * .03;
  const p = v * i;
  s.energy += p * (CONFIG.INTERVAL_MS / 3600000);
  if (s.mode !== "STATIC") {
    s.m1 = Math.min(90, Math.max(0, s.m1 + (Math.random() - .5) * 1.6));
    s.m2 = Math.min(90, Math.max(0, s.m2 + (Math.random() - .5) * 1.6));
  }
  const ts = new Date().toLocaleTimeString("en-GB");
  if (p > (s.peakP || 0)) { s.peakP = p; s.peakT = ts.slice(0, 5); }
  s.gen = (s.gen || 0) + CONFIG.INTERVAL_MS / 60000;
  return { voltage: v, current: i, power: p, energy: s.energy,
    peakPower: s.peakP, peakPowerTime: s.peakT, genMinutes: Math.floor(s.gen),
    efficiency: 14.6 + (Math.random() - .5) * .5, peakVoltage: Math.max(19.12, v),
    mirror1: Math.round(s.m1), mirror2: Math.round(s.m2), mode: s.mode,
    timestamp: new Date().toLocaleTimeString("en-GB") };
}

async function fetchESP32() {                     // JSON sebenar dari ESP32
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(CONFIG.ESP32_URL, { signal: ctrl.signal });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } finally { clearTimeout(timer); }
}
async function fetchFirebase() {                  // data dari Firebase (jarak jauh)
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(FIREBASE_URL + "?t=" + Date.now(), { signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const d = await res.json();
    if (!d) throw new Error("Tiada data dalam Firebase");
    d._stale = !!d.updatedAt && (Date.now() - d.updatedAt > STALE_MS);   // ESP32 dah lama tak hantar
    return d;
  } finally { clearTimeout(timer); }
}
const getData = () => CONFIG.USE_SAMPLE_DATA ? Promise.resolve(generateSample()) : (REMOTE ? fetchFirebase() : fetchESP32());

/* ===== 2. CHART ===== */
const chart = typeof Chart === "undefined" ? null : new Chart($("perfChart").getContext("2d"), {
  type: "line",
  data: { labels: [], datasets: [{ data: [], borderWidth: 2.5, tension: .4, pointRadius: 0,
    pointHoverRadius: 5, fill: true, borderColor: "", backgroundColor: "" }] },
  options: {
    responsive: true, maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    animation: { duration: 700 },
    plugins: {
      legend: { display: false },
      tooltip: { backgroundColor: "rgba(8,14,24,.95)", borderColor: "rgba(255,255,255,.15)", borderWidth: 1,
        padding: 10, displayColors: false,
        callbacks: { label: c => { const m = METRICS[state.metric]; return `${c.parsed.y.toFixed(m.dp)} ${m.unit}`; } } }
    },
    scales: {
      x: { grid: { color: "rgba(255,255,255,.05)" }, ticks: { color: "#8b9bb0", maxTicksLimit: 8 },
           title: { display: true, text: "Time", color: "#8b9bb0" } },
      y: { grid: { color: "rgba(255,255,255,.07)" }, ticks: { color: "#8b9bb0" },
           title: { display: true, text: "", color: "#8b9bb0" } }
    }
  }
});

function applyMetric(name) {
  state.metric = name;
  if (!chart) return;
  const m = METRICS[name], ds = chart.data.datasets[0];
  ds.borderColor = `rgb(${m.rgb})`;
  ds.backgroundColor = c => {
    const { ctx, chartArea } = c.chart; if (!chartArea) return null;
    const g = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
    g.addColorStop(0, `rgba(${m.rgb},.35)`); g.addColorStop(1, `rgba(${m.rgb},0)`); return g;
  };
  ds.data = state.hist[name];
  chart.options.scales.y.title.text = `${name[0].toUpperCase() + name.slice(1)} (${m.unit})`;
  chart.update();
}
document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t === b));
  applyMetric(b.dataset.metric);
}));

/* ===== 3. PAPARAN ===== */
function pushHistory(d) {
  const h = state.hist;
  h.labels.push(d.timestamp || new Date().toLocaleTimeString("en-GB"));
  ["power", "voltage", "current"].forEach(k => h[k].push(+d[k]));
  if (h.labels.length > CONFIG.MAX_POINTS) Object.values(h).forEach(a => a.shift());
  if (!chart) return;
  chart.data.labels = h.labels;
  chart.data.datasets[0].data = h[state.metric];
  chart.update();
}

function render(d) {
  state.last = d;
  state.lastOkAt = d.updatedAt || Date.now();
  document.body.classList.remove("is-offline");
  document.querySelectorAll(".card .tag.off").forEach(t => { t.classList.remove("off"); t.innerHTML = "<i></i>LIVE"; });
  $("modeBanner").classList.remove("off");
  state.peak = Math.max(state.peak, d.peakVoltage ?? 0, d.voltage);
  $("vVoltage").textContent = d.voltage.toFixed(2);
  $("vCurrent").textContent = d.current.toFixed(2);
  $("vPower").textContent   = d.power.toFixed(2);
  $("vEnergy").textContent  = d.energy.toFixed(2);
  $("vEff").textContent     = d.efficiency.toFixed(1);
  $("vPeak").textContent    = state.peak.toFixed(2);
  $("ringBar").style.strokeDashoffset = 326.7 * (1 - Math.min(d.efficiency / CONFIG.EFF_RING_MAX, 1));

  $("vM1").textContent = Math.round(d.mirror1);
  $("vM2").textContent = Math.round(d.mirror2);
  $("needle1").style.transform = `rotate(${d.mirror1 * 2 - 90}deg)`;
  $("needle2").style.transform = `rotate(${d.mirror2 * 2 - 90}deg)`;

  state.mode = d.mode;
  $("modeBanner").querySelector("span").textContent = `${d.mode} MODE ACTIVE`;
  document.querySelectorAll(".mode").forEach(m => m.classList.toggle("active", m.dataset.mode === d.mode));
  const servo = $("stServo");
  const idle = d.mode === "STATIC";
  servo.className = idle ? "idle" : "ok";
  servo.innerHTML = `<i></i>${idle ? "Standby" : "Active"}`;

  if (d.latitude !== undefined) { state.lat = d.latitude; state.lon = d.longitude; }
  if (d.latitude !== undefined && !state.locDirty) {   // isi kotak lokasi dari ESP32 (kecuali tengah ditaip)
    $("inLat").value = d.latitude;
    $("inLon").value = d.longitude;
  }

  $("lastUpdate").textContent = d.timestamp || new Date().toLocaleTimeString("en-GB");
  pushHistory(d);
}

function setOnline(ok) {
  const set = (id, good, goodTxt, badTxt) => {
    const el = $(id), cls = good ? "ok" : "bad";
    if (el.classList.contains("pill")) { el.className = "pill " + cls; el.querySelector("span").textContent = good ? goodTxt : badTxt; }
    else { el.className = cls; el.innerHTML = `<i></i>${good ? goodTxt : badTxt}`; }
  };
  set("pillSys", ok, "SYSTEM ONLINE", "SYSTEM OFFLINE");
  set("pillEsp", ok, "ESP32 CONNECTED", "ESP32 DISCONNECTED");
  set("pillWifi", ok, "Wi-Fi CONNECTED", "Wi-Fi LOST");
  set("stEsp", ok, "Connected", "Disconnected");
  set("stIna", ok, "Connected", "No data");
  set("stWifi", ok, "Connected", "Disconnected");
  if (!ok) { $("stServo").className = "bad"; $("stServo").innerHTML = "<i></i>Unknown"; }
}

function tickClock() {
  const now = new Date();
  $("clock").textContent = now.toLocaleTimeString("en-GB");
  const dt = now.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  $("dateHead").textContent = dt; $("dateVal").textContent = dt;
}

function agoText(ms) {
  if (!ms) return "no data received";
  const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (sec < 60) return sec + " s ago";
  if (sec < 3600) return Math.round(sec / 60) + " min ago";
  if (sec < 86400) return Math.round(sec / 3600) + " h ago";
  return Math.round(sec / 86400) + " d ago";
}

/* ESP32 tak hantar data: jangan papar nilai lama seolah-olah masih hidup */
function showOffline(lastMs, lastTime) {
  ["vVoltage", "vCurrent", "vPower", "vEnergy", "vEff", "vPeak", "vM1", "vM2"].forEach(id => { $(id).textContent = "--"; });
  $("ringBar").style.strokeDashoffset = 326.7;
  $("needle1").style.transform = "rotate(-90deg)";
  $("needle2").style.transform = "rotate(-90deg)";
  document.body.classList.add("is-offline");
  document.querySelectorAll(".card .tag:not(.plain)").forEach(t => { t.classList.add("off"); t.innerHTML = "<i></i>OFFLINE"; });
  const banner = $("modeBanner");
  banner.classList.add("off");
  banner.querySelector("span").textContent = "NO DATA · last data " + agoText(lastMs);
  document.querySelectorAll(".mode").forEach(m => m.classList.remove("active"));
  if (lastTime) $("lastUpdate").textContent = lastTime;
}

async function tick() {
  try {
    const d = await getData();
    if (d._stale) { setOnline(false); showOffline(d.updatedAt, d.timestamp); }
    else { setOnline(true); render(d); }
  } catch (e) {
    console.warn("ESP32 tidak dapat dicapai:", e.message);
    setOnline(false);
    showOffline(state.lastOkAt, state.last && state.last.timestamp);
  }
}

/* Klik kad mode: tukar mode (sample = preview, ESP32 = hantar arahan ke /mode) */
const MODE_NUM = { "STATIC": 1, "LDR": 2, "GPS-RTC": 3 };

/* Jarak jauh: hantar arahan tukar mode ke Firebase (/command). ESP32 baca dan laksanakan. */
async function sendRemoteMode(modeName) {
  const msg = $("modeMsg");
  const say = t => { msg.textContent = t; setTimeout(() => { if (msg.textContent === t) msg.textContent = ""; }, 12000); };
  try {
    const res = await fetch(FIREBASE_URL.replace(/solar\.json$/, "command.json"), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: MODE_NUM[modeName], t: Date.now() })
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    say(`Command sent: ${modeName}. This can take up to ~15 s.`);
    setTimeout(() => {                  // kalau mode tak bertukar, mungkin ESP32 offline
      if (state.mode !== modeName) say("Mode did not change. The ESP32 may be offline.");
    }, 20000);
  } catch (e) { say("Could not send command. Check your internet connection."); }
}
document.querySelectorAll(".mode").forEach(m => m.addEventListener("click", async () => {
  if (REMOTE) { sendRemoteMode(m.dataset.mode); return; }   // jarak jauh = hantar arahan ke Firebase
  if (CONFIG.USE_SAMPLE_DATA) { state.sample.mode = m.dataset.mode; tick(); return; }
  try {
    const url = CONFIG.ESP32_URL.replace(/\/data$/, "") + "/mode?set=" + MODE_NUM[m.dataset.mode];
    await fetch(url);
    setTimeout(tick, 400);              // kemas kini paparan segera
  } catch (e) { console.warn("Gagal tukar mode:", e.message); }
}));

/* Jarak jauh: hantar arahan tukar lokasi ke Firebase (/command), ESP32 baca dan laksanakan */
async function sendRemoteLocation(lat, lon, done) {
  const la = parseFloat(lat), lo = parseFloat(lon);
  if (!(la >= -90 && la <= 90 && lo >= -180 && lo <= 180)) return done("Invalid value (lat -90 to 90, lon -180 to 180)");
  try {
    const res = await fetch(FIREBASE_URL.replace(/solar\.json$/, "command.json"), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lat: la, lon: lo, t: Date.now() })
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    done("Location command sent. This can take up to ~15 s.");
    setTimeout(() => {                  // sahkan lokasi dah bertukar
      const changed = Math.abs((state.lat ?? 999) - la) < 1e-4 && Math.abs((state.lon ?? 999) - lo) < 1e-4;
      if (!changed) done("Location did not change. The ESP32 may be offline.");
      state.locDirty = false;
    }, 20000);
  } catch (e) { done("Could not send command. Check your internet connection."); }
}

/* Ubah latitud & longitud secara manual -> hantar ke ESP32 (/location) */
["inLat", "inLon"].forEach(id => $(id).addEventListener("input", () => { state.locDirty = true; }));
$("btnLoc").addEventListener("click", async () => {
  const lat = $("inLat").value, lon = $("inLon").value, msg = $("locMsg");
  const done = t => { msg.textContent = t; setTimeout(() => msg.textContent = "", 3500); };
  if (lat === "" || lon === "") return done("Enter both latitude and longitude");
  if (REMOTE) return sendRemoteLocation(lat, lon, done);
  if (CONFIG.USE_SAMPLE_DATA) return done("Sample mode: location not sent");
  try {
    const base = CONFIG.ESP32_URL.replace(/\/data$/, "");
    const r = await fetch(`${base}/location?lat=${lat}&lon=${lon}`);
    if (r.ok) { state.locDirty = false; done("Location updated"); }
    else done("Invalid value (lat -90 to 90, lon -180 to 180)");
  } catch (e) { done("Could not reach ESP32"); }
});

/* ===== LAPORAN HARIAN ===== */
const fmtDur = m => m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
function buildReport(d) {
  const now = new Date();
  const date = now.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const time = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const peakP = d.peakPower !== undefined ? d.peakPower : Math.max(...state.hist.power, 0);
  const peakT = d.peakPowerTime && d.peakPowerTime !== "--:--" ? ` (at ${d.peakPowerTime})` : "";
  const lines = [
    `Solar PV Report`,
    `${date}, ${time}`,
    ``,
    `Energy generated: ${d.energy.toFixed(1)} Wh`,
    `Peak power: ${peakP.toFixed(1)} W${peakT}`,
    `Peak voltage: ${state.peak.toFixed(2)} V`
  ];
  if (d.genMinutes !== undefined) lines.push(`Generating for: ${fmtDur(d.genMinutes)}`);
  lines.push(``, `Now: ${d.voltage.toFixed(1)} V | ${d.current.toFixed(2)} A | ${d.power.toFixed(1)} W`,
             `Mode: ${d.mode}`);
  return lines.join("\n");
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch (e) {                                   // http biasa: clipboard API tak tersedia
    const ta = document.createElement("textarea");
    ta.value = t; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch (_) {}
    ta.remove(); return ok;
  }
}
$("btnReport").addEventListener("click", () => {
  if (!state.last) return;
  $("reportText").textContent = buildReport(state.last);
  $("copyMsg").textContent = "";
  $("reportModal").hidden = false;
});
$("btnClose").addEventListener("click", () => { $("reportModal").hidden = true; });
$("reportModal").addEventListener("click", e => { if (e.target.id === "reportModal") $("reportModal").hidden = true; });
$("btnCopy").addEventListener("click", async () => {
  $("copyMsg").textContent = (await copyText($("reportText").textContent)) ? "Copied" : "Could not copy";
});

if (REMOTE) {
  document.body.classList.add("remote");
  const note = document.querySelector(".loc-note");
  if (note) note.textContent = "Remote view. Mode and location can be changed from here (up to ~15 s delay).";
}

/* ===== MULA ===== */
if (!chart) $("perfChart").parentElement.insertAdjacentHTML("beforeend", '<p style="color:#8b9bb0;text-align:center;padding-top:120px">Graph needs internet (Chart.js). Live values above still work.</p>');
applyMetric("power");
tickClock(); setInterval(tickClock, 1000);
tick(); setInterval(tick, CONFIG.INTERVAL_MS);
