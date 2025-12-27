/* عداد المشاوير - Driver MVP
   - يعمل أوفلاين
   - يحسب المسافة الحقيقية عبر GPS (Geolocation watchPosition)
   - يطبق فلترة بسيطة لتقليل أخطاء GPS
*/

const STORAGE_KEY = "tuktu_config_v1";
const TRIPS_KEY = "tuktu_trips_v1";

// Defaults (لو أول مرة ومافيش config)
const DEFAULT_CONFIG = {
  pricePerMeter: 0.5,
  baseFare: 0,
  minFare: 0,
  updatedAt: null,
  source: "default"
};

let config = loadConfig();
let watchId = null;
let startedAt = null;
let lastPoint = null;
let totalMeters = 0;

const els = {
  priceValue: document.getElementById("priceValue"),
  priceMeta: document.getElementById("priceMeta"),
  distanceValue: document.getElementById("distanceValue"),
  fareValue: document.getElementById("fareValue"),
  gpsValue: document.getElementById("gpsValue"),
  accuracyValue: document.getElementById("accuracyValue"),
  startBtn: document.getElementById("startBtn"),
  stopBtn: document.getElementById("stopBtn"),
  resetBtn: document.getElementById("resetBtn"),
  syncBtn: document.getElementById("syncBtn"),
  tripsList: document.getElementById("tripsList"),
  clearTripsBtn: document.getElementById("clearTripsBtn")
};

renderConfig();
renderTripStats();
renderTrips();

// PWA
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(()=>{});
}

// Sync عند الاتصال
window.addEventListener("online", () => syncConfig(true));
els.syncBtn.addEventListener("click", () => syncConfig(true));

els.startBtn.addEventListener("click", startTrip);
els.stopBtn.addEventListener("click", stopTrip);
els.resetBtn.addEventListener("click", resetTrip);
els.clearTripsBtn.addEventListener("click", clearTrips);

async function syncConfig(showToast) {
  try {
    if (!navigator.onLine) throw new Error("Offline");
    // network fetch بدون كاش علشان يجيب آخر نسخة من config.json
    const res = await fetch("./config.json", { cache: "no-store" });
    if (!res.ok) throw new Error("Fetch failed");
    const remote = await res.json();

    // تحقق بسيط
    const merged = {
      pricePerMeter: numberOr(remote.pricePerMeter, config.pricePerMeter),
      baseFare: numberOr(remote.baseFare, config.baseFare),
      minFare: numberOr(remote.minFare, config.minFare),
      updatedAt: remote.updatedAt || new Date().toISOString(),
      source: "remote"
    };
    config = merged;
    saveConfig(config);
    renderConfig();
    if (showToast) flash("تم تحديث السعر من النت ✅");
  } catch (e) {
    if (showToast) flash("مفيش اتصال / فشل التحديث. هنعتمد على آخر سعر محفوظ.");
    renderConfig();
  }
}

// ---- Trip Logic ----

async function startTrip() {
  if (!("geolocation" in navigator)) {
    alert("الموبايل/المتصفح لا يدعم تحديد الموقع.");
    return;
  }

  // reset runtime state
  startedAt = Date.now();
  lastPoint = null;
  totalMeters = 0;
  renderTripStats();

  els.startBtn.disabled = true;
  els.stopBtn.disabled = false;

  const options = {
    enableHighAccuracy: true,
    maximumAge: 0,
    timeout: 15000
  };

  watchId = navigator.geolocation.watchPosition(onPosition, onGeoError, options);
  flash("بدأنا القياس… 📍");
}

function stopTrip() {
  if (watchId != null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  els.startBtn.disabled = false;
  els.stopBtn.disabled = true;

  const fare = calcFare(totalMeters);
  const trip = {
    id: cryptoRandomId(),
    startedAt,
    endedAt: Date.now(),
    meters: Math.round(totalMeters),
    fare: round2(fare),
    configSnapshot: { ...config }
  };
  saveTrip(trip);
  renderTrips();

  flash("تم إيقاف الرحلة ✅");
}

function resetTrip() {
  if (watchId != null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }
  startedAt = null;
  lastPoint = null;
  totalMeters = 0;

  els.startBtn.disabled = false;
  els.stopBtn.disabled = true;

  renderTripStats();
  flash("تم التصفير");
}

function onPosition(pos) {
  const { latitude, longitude, accuracy } = pos.coords;
  const ts = pos.timestamp;

  els.gpsValue.textContent = `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
  els.accuracyValue.textContent = accuracy ? `${Math.round(accuracy)} م` : "—";

  // فلتر: تجاهل نقاط دقتها ضعيفة (كلما قل الرقم أفضل)
  const MAX_ACC_METERS = 35;
  if (accuracy && accuracy > MAX_ACC_METERS) return;

  const point = { lat: latitude, lon: longitude, ts, acc: accuracy };

  if (!lastPoint) {
    lastPoint = point;
    return;
  }

  const dt = Math.max(0.001, (point.ts - lastPoint.ts) / 1000); // seconds
  const d = haversineMeters(lastPoint.lat, lastPoint.lon, point.lat, point.lon);

  // فلتر ضد قفزات GPS: تجاهل مسافة كبيرة جدًا في وقت قليل
  const speed = d / dt; // m/s
  const MAX_SPEED = 20; // ~72 km/h (كحد أمان للتوكتوك/ميكروباص داخل المدينة)
  if (speed > MAX_SPEED) {
    lastPoint = point; // حدّث النقطة لكن لا تضيف للمجموع
    return;
  }

  // تجاهل اهتزازات صغيرة جدًا (ضوضاء)
  const MIN_STEP = 2; // meters
  if (d >= MIN_STEP) {
    totalMeters += d;
    renderTripStats();
  }

  lastPoint = point;
}

function onGeoError(err) {
  console.warn(err);
  flash("تعذر قراءة GPS. تأكد من صلاحية الموقع وتشغيل GPS.");
  // لا نوقف الرحلة تلقائيًا — ممكن يرجع يشتغل
}

function renderTripStats() {
  els.distanceValue.textContent = Math.round(totalMeters).toString();
  els.fareValue.textContent = round2(calcFare(totalMeters)).toString();
}

function calcFare(meters) {
  const fare = (config.baseFare || 0) + meters * (config.pricePerMeter || 0);
  if (config.minFare && fare < config.minFare) return config.minFare;
  return fare;
}

// ---- Trips storage/UI ----

function loadTrips() {
  try {
    return JSON.parse(localStorage.getItem(TRIPS_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveTrip(trip) {
  const trips = loadTrips();
  trips.unshift(trip);
  localStorage.setItem(TRIPS_KEY, JSON.stringify(trips.slice(0, 50)));
}

function clearTrips() {
  localStorage.removeItem(TRIPS_KEY);
  renderTrips();
  flash("تم مسح السجل");
}

function renderTrips() {
  const trips = loadTrips();
  els.tripsList.innerHTML = trips.length ? "" : `<div class="muted">لا يوجد رحلات محفوظة بعد.</div>`;

  for (const t of trips) {
    const started = new Date(t.startedAt).toLocaleString("ar-EG");
    const ended = new Date(t.endedAt).toLocaleString("ar-EG");
    const price = t.configSnapshot?.pricePerMeter ?? config.pricePerMeter;

    const div = document.createElement("div");
    div.className = "trip";
    div.innerHTML = `
      <div class="top">
        <div><strong>${t.fare} ج</strong> <span class="muted">(${t.meters} م)</span></div>
        <div class="muted">سعر/م: ${price}</div>
      </div>
      <div class="meta">من ${started} — إلى ${ended}</div>
    `;
    els.tripsList.appendChild(div);
  }
}

// ---- Config storage/UI ----

function loadConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      pricePerMeter: numberOr(parsed.pricePerMeter, DEFAULT_CONFIG.pricePerMeter),
      baseFare: numberOr(parsed.baseFare, DEFAULT_CONFIG.baseFare),
      minFare: numberOr(parsed.minFare, DEFAULT_CONFIG.minFare),
      updatedAt: parsed.updatedAt || null,
      source: parsed.source || "local"
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function saveConfig(c) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(c));
}

function renderConfig() {
  els.priceValue.textContent = `${config.pricePerMeter} ج/م`;
  const meta = [];
  if (config.baseFare) meta.push(`فتح العداد: ${config.baseFare} ج`);
  if (config.minFare) meta.push(`حد أدنى: ${config.minFare} ج`);
  const when = config.updatedAt ? new Date(config.updatedAt).toLocaleString("ar-EG") : "غير معروف";
  els.priceMeta.textContent = `${meta.join(" • ") || "بدون إضافات"} — آخر تحديث: ${when} — المصدر: ${config.source}`;
}

// ---- Utils ----

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000; // meters
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function numberOr(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

let flashTimer = null;
function flash(msg) {
  // toast بسيطة باستخدام title
  document.title = msg;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => (document.title = "عداد المشاوير (MVP)"), 1400);
}

function cryptoRandomId() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return Math.random().toString(16).slice(2) + Date.now().toString(16);
}
