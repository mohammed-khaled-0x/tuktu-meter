/* لوحة الإدارة (MVP)
   - تعديل السعر محليًا (على جهاز الأدمن)
   - جلب config.json من النت
   - تصدير JSON لتحديث ملف config.json في GitHub repo
*/

const STORAGE_KEY = "tuktu_config_v1";
const DEFAULT_CONFIG = {
  pricePerMeter: 0.5,
  baseFare: 0,
  minFare: 0,
  updatedAt: null,
  source: "default"
};

const els = {
  form: document.getElementById("adminForm"),
  pricePerMeter: document.getElementById("pricePerMeter"),
  baseFare: document.getElementById("baseFare"),
  minFare: document.getElementById("minFare"),
  status: document.getElementById("status"),
  exportArea: document.getElementById("exportArea"),
  exportBtn: document.getElementById("exportBtn"),
  syncBtn: document.getElementById("syncBtn")
};

let config = loadConfig();
fillForm(config);
renderExport(config);
setStatus("جاهز.");

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(()=>{});
}

window.addEventListener("online", () => setStatus("أونلاين."));

els.syncBtn.addEventListener("click", () => syncRemote());
els.exportBtn.addEventListener("click", () => {
  renderExport(readForm());
  setStatus("تم تجهيز JSON للنسخ ✅");
});

els.form.addEventListener("submit", (e) => {
  e.preventDefault();
  const c = readForm();
  c.updatedAt = new Date().toISOString();
  c.source = "admin-local";
  saveConfig(c);
  config = c;
  renderExport(c);
  setStatus("تم الحفظ محليًا على هذا الجهاز ✅");
});

async function syncRemote() {
  try {
    if (!navigator.onLine) throw new Error("Offline");
    const res = await fetch("./config.json", { cache: "no-store" });
    if (!res.ok) throw new Error("Fetch failed");
    const remote = await res.json();

    config = {
      pricePerMeter: numberOr(remote.pricePerMeter, config.pricePerMeter),
      baseFare: numberOr(remote.baseFare, config.baseFare),
      minFare: numberOr(remote.minFare, config.minFare),
      updatedAt: remote.updatedAt || new Date().toISOString(),
      source: "remote"
    };

    fillForm(config);
    renderExport(config);
    setStatus("تم جلب config.json من GitHub ✅");
  } catch (e) {
    setStatus("فشل الجلب (أوفلاين أو مشكلة شبكة).");
  }
}

function fillForm(c) {
  els.pricePerMeter.value = numberOr(c.pricePerMeter, DEFAULT_CONFIG.pricePerMeter);
  els.baseFare.value = numberOr(c.baseFare, 0);
  els.minFare.value = numberOr(c.minFare, 0);
}

function readForm() {
  return {
    pricePerMeter: numberOr(els.pricePerMeter.value, DEFAULT_CONFIG.pricePerMeter),
    baseFare: numberOr(els.baseFare.value, 0),
    minFare: numberOr(els.minFare.value, 0),
    updatedAt: new Date().toISOString(),
    source: "admin"
  };
}

function renderExport(c) {
  const exportObj = {
    pricePerMeter: numberOr(c.pricePerMeter, DEFAULT_CONFIG.pricePerMeter),
    baseFare: numberOr(c.baseFare, 0),
    minFare: numberOr(c.minFare, 0),
    updatedAt: c.updatedAt || new Date().toISOString()
  };
  els.exportArea.value = JSON.stringify(exportObj, null, 2);
}

function setStatus(msg) {
  const time = new Date().toLocaleTimeString("ar-EG");
  els.status.textContent = `${time} — ${msg}`;
}

function loadConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      pricePerMeter: numberOr(parsed.pricePerMeter, DEFAULT_CONFIG.pricePerMeter),
      baseFare: numberOr(parsed.baseFare, 0),
      minFare: numberOr(parsed.minFare, 0),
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

function numberOr(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
