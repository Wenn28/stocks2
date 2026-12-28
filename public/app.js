// === STATE ===
let state = {
  view: "dashboard",
  tf: "1D",
  chartMode: "area",
  showMa20: true,
  wlGroup: "Semua",
  wlSort: "chg_desc",
  selectedTicker: "BBCA",
  scannerTab: "all",
  scanSort: null, // { key, dir } urutan tabel Scanner dashboard; null = urutan universe
  smcTab: "smc_choch",
  watchlistTickers: [],
  wlGroups: ["Umum"],
  wlGroupOf: {}, // kode Emiten -> nama Grup Watchlist; tanpa entri = "Umum"
  hiddenScanners: [],
  scannerParams: {}, // id Scanner -> parameter pengguna; kosong = bawaan
  extraStocks: {},
};

const STORE_KEY = "stocks2_v2";

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (!saved) throw new Error("kosong");
    state.watchlistTickers = saved.watchlistTickers || [...DEFAULT_WL_TICKERS];
    state.wlGroups = saved.wlGroups?.length ? saved.wlGroups : ["Umum"];
    state.wlGroupOf = saved.wlGroupOf || {};
    state.hiddenScanners = saved.hiddenScanners || [];
    state.scannerParams = saved.scannerParams || {};
    Object.assign(SCANNER_PARAMS, state.scannerParams);
    // hanya metadata; harga lama tidak dipakai sampai data baru termuat
    for (const s of Object.values(saved.extraStocks || {})) {
      state.extraStocks[s.ticker] = { ticker: s.ticker, name: s.name };
    }
  } catch {
    state.watchlistTickers = [...DEFAULT_WL_TICKERS];
  }
}

function saveState() {
  try {
    // hanya Emiten di Watchlist yang dimuat ulang tiap buka app: Emiten lain di luar universe memakan kredit Sectors
    const extraStocks = Object.fromEntries(Object.values(state.extraStocks).filter((s) => state.watchlistTickers.includes(s.ticker)).map((s) => [s.ticker, { ticker: s.ticker, name: s.name }]));
    localStorage.setItem(STORE_KEY, JSON.stringify({
      watchlistTickers: state.watchlistTickers,
      wlGroups: state.wlGroups,
      wlGroupOf: state.wlGroupOf,
      hiddenScanners: state.hiddenScanners,
      scannerParams: state.scannerParams,
      extraStocks,
    }));
  } catch {}
}

// === KUNCI PIN (ADR 0005) ===
// Token sesi dari /api/auth = "<kedaluwarsa ms>.<tanda tangan>". Halaman terkunci sampai token sah ada.
const lockEl = document.getElementById("lockScreen");
const tokenValid = () => {
  try { return Number((localStorage.getItem(TOKEN_KEY) || "").split(".")[0]) > Date.now(); } catch { return false; }
};

function showLock(msg = "") {
  try { localStorage.removeItem(TOKEN_KEY); } catch {}
  closeModals();
  closeDetail();
  document.getElementById("lockError").textContent = msg;
  lockEl.hidden = false;
  document.querySelector(".app-shell").inert = true;
  document.getElementById("pinInput").focus();
}

window.addEventListener("auth-required", () => { if (lockEl.hidden) showLock("Sesi habis. Masukkan PIN lagi."); });
document.querySelectorAll("[data-lock]").forEach((b) => b.addEventListener("click", () => showLock()));

document.getElementById("lockForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector("[type=submit]"), input = document.getElementById("pinInput");
  const errEl = document.getElementById("lockError");
  btn.disabled = true;
  errEl.textContent = "";
  try {
    const r = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin: input.value }) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Server menjawab HTTP ${r.status}`);
    localStorage.setItem(TOKEN_KEY, data.token);
    input.value = "";
    lockEl.hidden = true;
    document.querySelector(".app-shell").inert = false;
    refreshAll();
  } catch (err) {
    errEl.textContent = err.message === "Failed to fetch" ? "Server tidak bisa dihubungi." : err.message;
    input.select();
  }
  btn.disabled = false;
});

// Hanya Emiten yang datanya sudah termuat.
function getAllStocks() {
  return [...IDX_UNIVERSE, ...Object.values(state.extraStocks)].filter((s) => s.price != null);
}

function findStock(ticker) {
  return getAllStocks().find((s) => s.ticker === ticker);
}

function fmtNum(n, dec = 0) {
  return n.toLocaleString("id-ID", { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

function fmtPct(p) {
  return `${p >= 0 ? "+" : ""}${fmtNum(p, 2)}%`;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// === NAVIGATION ===
function switchView(viewName) {
  state.view = viewName;
  document.querySelectorAll(".view-section").forEach((el) => el.classList.remove("active"));
  const target = document.getElementById(`view-${viewName}`);
  if (target) target.classList.add("active");

  document.querySelectorAll("#desktopNav .nav-item, #mobileNav .mnav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });

  if (viewName === "scanner") renderStudioGrid();
  if (viewName === "watchlist") renderFullWatchlist();
  if (viewName === "smc") renderSmc();
}

document.querySelectorAll("#desktopNav .nav-item, #mobileNav .mnav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.view));
});

// === IHSG SVG CHART ===
function fmtCompact(n) {
  return n.toLocaleString("id-ID", { notation: "compact", maximumFractionDigits: 2 });
}

function renderIHSGChart(hoverIdx = null) {
  const ds = IHSG_DATASETS[state.tf];
  const box = document.getElementById("ihsgChartBox");
  const svg = document.getElementById("ihsgSvg");
  const tt = document.getElementById("ihsgTooltip");
  if (!ds) {
    const W = Math.max(320, Math.round(box.clientWidth || 744)), H = Math.max(180, Math.round(box.clientHeight || 276));
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const msg = state.ihsgError ? `Gagal memuat IHSG: ${esc(state.ihsgError)}` : "Memuat data IHSG...";
    svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#94A3B8" font-size="12">${msg}</text>`;
    tt.style.display = "none";
    return;
  }
  tt.style.display = "";
  const W = Math.max(320, Math.round(box.clientWidth || 744));
  const H = Math.max(180, Math.round(box.clientHeight || 276));
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const isNarrow = W < 460;
  const padL = isNarrow ? 10 : 14, yAxisW = isNarrow ? 46 : 58, plotW = W - padL - yAxisW;
  const plotT = isNarrow ? 14 : 18, plotH = H - (isNarrow ? 58 : 72);
  const volTop = plotT + plotH + 4, volBot = H - 24, volMaxH = Math.max(14, volBot - volTop);

  const allVals = [...ds.series, ...ds.ma20, ds.prevClose];
  const lo0 = Math.min(...allVals, ...(state.chartMode === "candle" ? ds.lows : []));
  const hi0 = Math.max(...allVals, ...(state.chartMode === "candle" ? ds.highs : []));
  const padV = (hi0 - lo0) * 0.06 || 1;
  const minV = Math.floor(lo0 - padV);
  const maxV = Math.ceil(hi0 + padV);
  const span = maxV - minV || 1;

  const toX = (i) => +(padL + (i / (ds.series.length - 1)) * plotW).toFixed(1);
  const toY = (v) => +(plotT + plotH - ((v - minV) / span) * plotH).toFixed(1);

  let html = `
    <defs>
      <linearGradient id="ihsgGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#10B981" stop-opacity="0.30"/>
        <stop offset="100%" stop-color="#10B981" stop-opacity="0"/>
      </linearGradient>
    </defs>
  `;

  // Gridlines + Y-axis labels
  for (let g = 0; g < 5; g++) {
    const val = minV + ((maxV - minV) * (4 - g)) / 4;
    const gy = toY(val);
    html += `<line x1="${padL}" y1="${gy}" x2="${padL + plotW}" y2="${gy}" stroke="#1D2638" stroke-width="1" stroke-dasharray="3 4"/>`;
    html += `<text x="${W - 8}" y="${gy + 3.5}" text-anchor="end" fill="#8391A6" font-size="10" font-family="system-ui,sans-serif">${fmtNum(Math.round(val))}</text>`;
  }

  // Prev close dashed line + badge
  const prevY = toY(ds.prevClose);
  html += `<line x1="${padL}" y1="${prevY}" x2="${padL + plotW}" y2="${prevY}" stroke="#475569" stroke-width="1" stroke-dasharray="5 5"/>`;
  html += `<rect x="${padL + plotW - 76}" y="${prevY - 19}" width="72" height="16" rx="4" fill="#192233" stroke="#2A364F"/>`;
  html += `<text x="${padL + plotW - 40}" y="${prevY - 8}" text-anchor="middle" fill="#94A3B8" font-size="9" font-weight="600">Prev ${fmtNum(Math.round(ds.prevClose))}</text>`;

  // Volume bars
  const slot = plotW / ds.vols.length;
  const bw = Math.max(4, +(slot * 0.56).toFixed(1));
  const maxVol = Math.max(...ds.vols);
  // Yahoo memberi volume 0 untuk ^JKSE; tanpa volume, batang tidak digambar
  if (maxVol > 0) ds.vols.forEach((v, i) => {
    const bx = +(padL + i * slot + (slot - bw) / 2).toFixed(1);
    const bh = Math.max(4, Math.round((v / maxVol) * volMaxH));
    const up = i === 0 ? true : ds.series[i] >= ds.series[i - 1];
    html += `<rect x="${bx}" y="${volBot - bh}" width="${bw}" height="${bh}" rx="2" fill="${up ? "rgba(16,185,129,0.30)" : "rgba(244,63,94,0.30)"}"/>`;
  });

  // Area / Line OR Candlestick
  if (state.chartMode === "area") {
    const pts = ds.series.map((v, i) => `${toX(i)},${toY(v)}`);
    const dLine = `M ${pts.join(" L ")}`;
    const dArea = `${dLine} L ${toX(ds.series.length - 1)},${plotT + plotH} L ${toX(0)},${plotT + plotH} Z`;
    html += `<path d="${dArea}" fill="url(#ihsgGrad)"/>`;
    html += `<path d="${dLine}" fill="none" stroke="#10B981" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
  } else {
    const cw = Math.max(6, +(slot * 0.52).toFixed(1));
    ds.series.forEach((close, i) => {
      const open = ds.opens[i];
      const up = close >= open;
      const col = up ? "#10B981" : "#F43F5E";
      const cx = toX(i);
      const hi = ds.highs[i];
      const lo = ds.lows[i];
      const yTop = toY(Math.max(open, close));
      const yBot = toY(Math.min(open, close));
      html += `<line x1="${cx}" y1="${toY(hi)}" x2="${cx}" y2="${toY(lo)}" stroke="${col}" stroke-width="1.3"/>`;
      html += `<rect x="${cx - cw / 2}" y="${yTop}" width="${cw}" height="${Math.max(3, yBot - yTop)}" rx="1.5" fill="${col}"/>`;
    });
  }

  // MA20 curve
  if (state.showMa20) {
    const maPts = ds.ma20.map((v, i) => `${toX(i)},${toY(v)}`);
    html += `<path d="M ${maPts.join(" L ")}" fill="none" stroke="#F59E0B" stroke-width="1.6" stroke-dasharray="5 4" stroke-linecap="round"/>`;
  }

  // Focus point & crosshair
  const fIdx = hoverIdx !== null ? hoverIdx : ds.series.length - 1;
  const fx = toX(fIdx);
  const fy = toY(ds.series[fIdx]);
  html += `<line x1="${fx}" y1="${plotT - 4}" x2="${fx}" y2="${volBot}" stroke="rgba(59,130,246,0.55)" stroke-width="1" stroke-dasharray="3 3"/>`;
  html += `<circle cx="${fx}" cy="${fy}" r="9" fill="rgba(16,185,129,0.22)"/>`;
  html += `<circle cx="${fx}" cy="${fy}" r="4.5" fill="#10B981" stroke="#fff" stroke-width="1.8"/>`;

  // X-axis labels
  const shownLabels = isNarrow ? ds.labels.filter((_, i) => i % 2 === 0 || i === ds.labels.length - 1) : ds.labels;
  shownLabels.forEach((lbl, idx) => {
    const lx = +(padL + (idx / Math.max(1, shownLabels.length - 1)) * (plotW - 30)).toFixed(1);
    html += `<text x="${lx}" y="${H - 6}" fill="#8391A6" font-size="${isNarrow ? 9.5 : 10}">${lbl}</text>`;
  });

  svg.innerHTML = html;

  // Update tooltip & header KPIs
  const cur = ds.series[ds.series.length - 1];
  const diff = cur - ds.prevClose;
  const diffPct = (diff / ds.prevClose) * 100;
  document.getElementById("ihsgBigPrice").textContent = fmtNum(cur, 2);
  const pill = document.getElementById("ihsgChangePill");
  pill.textContent = `${diff >= 0 ? "+" : ""}${fmtNum(diff, 2)} (${fmtPct(diffPct)})`;
  pill.className = `ihsg-change-pill tnum ${diff >= 0 ? "badge-green" : "badge-red"}`;

  document.getElementById("ihsgOhlcStrip").innerHTML = `
    <div class="ohlc-item"><div class="k">OPEN</div><div class="v tnum">${fmtNum(ds.open, 2)}</div></div>
    <div class="ohlc-item"><div class="k">HIGH</div><div class="v tnum">${fmtNum(ds.high, 2)}</div></div>
    <div class="ohlc-item"><div class="k">LOW</div><div class="v tnum">${fmtNum(ds.low, 2)}</div></div>
    <div class="ohlc-item"><div class="k">VOLUME</div><div class="v tnum">${ds.volume ? fmtCompact(ds.volume) : "n/a"}</div></div>
  `;

  const ttW = isNarrow ? 142 : 172;
  const tipLeft = fx > (ttW + 30) ? fx - ttW - 14 : fx + 14;
  tt.style.left = `${Math.max(10, Math.min(W - ttW - 12, tipLeft))}px`;
  document.getElementById("ttTime").textContent = `${ds.times[fIdx]} • ${state.tf}`;
  document.getElementById("ttVal").textContent = fmtNum(ds.series[fIdx], 2);
  document.getElementById("ttMa").textContent = fmtNum(ds.ma20[fIdx], 2);
  document.getElementById("ttVol").textContent = ds.volume ? fmtCompact(ds.vols[fIdx]) : "n/a";
}

async function showTf(tf) {
  state.tf = tf;
  state.ihsgError = null;
  renderIHSGChart(null);
  if (IHSG_DATASETS[tf]) return;
  try { await loadIhsg(tf); }
  catch (e) { state.ihsgError = e.message; }
  if (state.tf === tf) renderIHSGChart(null);
}

// Hover crosshair interaction
const svgEl = document.getElementById("ihsgSvg");
svgEl.addEventListener("mousemove", (e) => {
  const rect = svgEl.getBoundingClientRect();
  const relX = e.clientX - rect.left;
  const ds = IHSG_DATASETS[state.tf];
  if (!ds) return;
  const isNarrow = rect.width < 460;
  const padL = isNarrow ? 10 : 14, plotW = rect.width - padL - (isNarrow ? 46 : 58);
  const ratio = Math.max(0, Math.min(1, (relX - padL) / plotW));
  const idx = Math.round(ratio * (ds.series.length - 1));
  renderIHSGChart(idx);
});
svgEl.addEventListener("mouseleave", () => renderIHSGChart(null));
// Keyboard: panah kiri/kanan menggeser crosshair, mulai dari titik terakhir.
let kbIdx = null;
svgEl.addEventListener("keydown", (e) => {
  const ds = IHSG_DATASETS[state.tf];
  if (!ds || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
  e.preventDefault();
  kbIdx = Math.max(0, Math.min(ds.series.length - 1, (kbIdx ?? ds.series.length) + (e.key === "ArrowRight" ? 1 : -1)));
  renderIHSGChart(kbIdx);
});
svgEl.addEventListener("blur", () => { kbIdx = null; renderIHSGChart(null); });
window.addEventListener("resize", () => renderIHSGChart(null));

document.querySelectorAll("#tfButtons .pill-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#tfButtons .pill-btn").forEach((b) => b.classList.toggle("active", b === btn));
    showTf(btn.dataset.tf);
  });
});

document.querySelectorAll("#modeButtons .pill-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.chartMode = btn.dataset.mode;
    document.querySelectorAll("#modeButtons .pill-btn").forEach((b) => b.classList.toggle("active", b === btn));
    renderIHSGChart(null);
  });
});

document.getElementById("toggleMa20Btn").addEventListener("click", () => {
  state.showMa20 = !state.showMa20;
  const btn = document.getElementById("toggleMa20Btn");
  btn.classList.toggle("off", !state.showMa20);
  btn.setAttribute("aria-pressed", state.showMa20);
  renderIHSGChart(null);
});

// === SPARKLINE SVG ===
function sparkSvg(values, positive, w = 64, h = 26) {
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const pad = 3, uh = h - pad * 2;
  const pts = values.map((v, i) => [
    +((i / (values.length - 1)) * w).toFixed(1),
    +(pad + uh - ((v - min) / span) * uh).toFixed(1),
  ]);
  const dLine = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0]},${p[1]}`).join(" ");
  const dArea = `${dLine} L${w},${h} L0,${h} Z`;
  const col = positive ? "#10B981" : "#F43F5E";
  const last = pts[pts.length - 1];
  return `<svg class="wl-spark" viewBox="0 0 ${w} ${h}" aria-hidden="true">
    <path d="${dArea}" fill="${positive ? "rgba(16,185,129,0.16)" : "rgba(244,63,94,0.16)"}"/>
    <path d="${dLine}" fill="none" stroke="${col}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${Math.min(w - 2.5, last[0])}" cy="${last[1]}" r="2.5" fill="${col}"/>
  </svg>`;
}


// === WATCHLIST ===
const groupOf = (ticker) => state.wlGroupOf[ticker] || "Umum";

function getWatchlistItems() {
  let items = state.watchlistTickers.map(findStock).filter(Boolean);
  if (state.wlGroup !== "Semua") items = items.filter((s) => groupOf(s.ticker) === state.wlGroup);
  if (state.wlSort === "chg_desc") items.sort((a, b) => b.chgPct - a.chgPct);
  else if (state.wlSort === "price_desc") items.sort((a, b) => b.price - a.price);
  else items.sort((a, b) => a.ticker.localeCompare(b.ticker));
  return items;
}

function renderGroupTabs() {
  const count = state.watchlistTickers.length;
  const tabs = ["Semua", ...state.wlGroups].map((g) => {
    const label = g === "Semua" ? `Semua (${count})` : g;
    return `<button class="pill-tab ${state.wlGroup === g ? "active" : ""}" data-group="${esc(g)}">${esc(label)}</button>`;
  }).join("") + `<button class="pill-tab" data-add-group>+ Grup</button>`;
  for (const id of ["wlGroupTabs", "wlFullGroupTabs"]) {
    const el = document.getElementById(id);
    el.innerHTML = tabs;
    el.querySelectorAll("[data-group]").forEach((btn) => btn.addEventListener("click", () => {
      state.wlGroup = btn.dataset.group;
      renderWatchlist();
      renderFullWatchlist();
    }));
    el.querySelector("[data-add-group]").addEventListener("click", addGroup);
  }
}

function addGroup() {
  const name = (prompt("Nama Grup Watchlist baru:") || "").trim().slice(0, 24);
  if (!name) return;
  if (name === "Semua" || state.wlGroups.includes(name)) { showToast(`Grup "${name}" sudah ada`); return; }
  state.wlGroups.push(name);
  saveState();
  renderWatchlist();
  renderFullWatchlist();
  showToast(`Grup "${name}" dibuat`);
}

function moveToGroup(ticker, group) {
  state.wlGroupOf[ticker] = group;
  saveState();
  renderWatchlist();
  renderFullWatchlist();
  showToast(`${ticker} dipindah ke grup ${group}`);
}

function renderWatchlist() {
  renderGroupTabs();
  const items = getWatchlistItems();
  const upCount = items.filter((s) => s.chgPct >= 0).length;
  document.getElementById("wlSummaryStats").textContent = `${upCount} Naik • ${items.length - upCount} Turun`;
  document.getElementById("navWatchlistCount").textContent = state.watchlistTickers.length;

  const listEl = document.getElementById("wlListContainer");
  const status = dataStatusHtml();
  if (status) { listEl.innerHTML = `<div class="empty-note">${status}</div>`; return; }
  if (items.length === 0) {
    listEl.innerHTML = `<div class="empty-note">Belum ada Emiten di grup <strong>${esc(state.wlGroup)}</strong>. Klik <strong>+ Tambah</strong> untuk menambahkan.</div>`;
    return;
  }
  listEl.innerHTML = items.map((item) => {
    const pos = item.chgPct >= 0;
    return `<div class="wl-row ${state.selectedTicker === item.ticker ? "selected" : ""}" role="button" tabindex="0" data-ticker="${item.ticker}">
      <div class="avatar-circle" style="width:34px;height:34px;" aria-hidden="true">${item.ticker.slice(0, 2)}</div>
      <div class="wl-info">
        <div class="wl-ticker-line"><strong style="font-size:13.5px;">${item.ticker}</strong></div>
        <div class="stock-name" style="max-width:120px;">${esc(item.name)}</div>
      </div>
      ${sparkSvg(item.spark, pos)}
      <div class="wl-price-col">
        <div class="wl-price tnum ${flashClass(item)}">${fmtNum(item.price)}</div>
        <span class="wl-chg-pill tnum ${pos ? "badge-green" : "badge-red"}">${fmtPct(item.chgPct)}</span>
        <button class="wl-remove" aria-label="Hapus ${item.ticker} dari Watchlist" data-remove="${item.ticker}">✕</button>
      </div>
    </div>`;
  }).join("");
  listEl.querySelectorAll(".wl-row").forEach((row) => {
    row.addEventListener("click", () => selectWatchStock(row.dataset.ticker));
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectWatchStock(row.dataset.ticker); } });
  });
  listEl.querySelectorAll("[data-remove]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); toggleWatchlist(b.dataset.remove); }));
}

function renderFullWatchlist() {
  const items = getWatchlistItems();
  const tbody = document.getElementById("wlFullTableBody");
  const status = dataStatusHtml() || (items.length ? "" : "Belum ada Emiten di grup ini.");
  if (status) { tbody.innerHTML = `<tr><td colspan="7" class="empty-note">${status}</td></tr>`; return; }
  tbody.innerHTML = items.map((s) => {
    const pos = s.chgPct >= 0;
    const options = state.wlGroups.map((g) => `<option ${g === groupOf(s.ticker) ? "selected" : ""}>${esc(g)}</option>`).join("");
    return `<tr>
      <td>${stockCell(s)}</td>
      <td><select class="sort-select" data-move="${s.ticker}" aria-label="Grup Watchlist ${s.ticker}">${options}</select></td>
      <td style="text-align:center">${sparkSvg(s.spark, pos, 74, 26)}</td>
      <td class="tnum ${flashClass(s)}" style="text-align:right;font-weight:700">${fmtNum(s.price)}</td>
      <td style="text-align:right"><span class="badge ${pos ? "badge-green" : "badge-red"} tnum">${fmtPct(s.chgPct)}</span></td>
      <td class="tnum" style="text-align:center;color:var(--text-2)">${rvolText(s)}${rvolBar(s)}</td>
      <td style="text-align:center"><button class="btn btn-secondary" style="height:26px;padding:0 10px;font-size:10.5px;" data-remove="${s.ticker}">Hapus</button></td>
    </tr>`;
  }).join("");
  tbody.querySelectorAll("[data-move]").forEach((sel) => sel.addEventListener("change", () => moveToGroup(sel.dataset.move, sel.value)));
  tbody.querySelectorAll("[data-remove]").forEach((b) => b.addEventListener("click", () => toggleWatchlist(b.dataset.remove)));
}

function stockCell(s, size = 30) {
  return `<button type="button" class="stock-cell stock-link" data-detail="${s.ticker}" aria-label="Detail ${s.ticker}, ${esc(s.name)}"><span class="avatar-circle" style="width:${size}px;height:${size}px;" aria-hidden="true">${s.ticker.slice(0, 2)}</span><span><span class="stock-ticker">${s.ticker}</span><span class="stock-name">${esc(s.name)}</span></span></button>`;
}

function selectWatchStock(ticker) {
  state.selectedTicker = ticker;
  renderWatchlist();
  openDetail(ticker);
}

// === DRAWER DETAIL EMITEN ===
const DETAIL_PERIODS = [[1, "1D"], [5, "1W"], [20, "1M"], ["custom", "Rentang"]]; // angka = jumlah hari bursa
const isoDay = (t) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(t); // YYYY-MM-DD
state.detailRange = null; // { from, to } YYYY-MM-DD untuk periode Rentang
state.rekapSort = { key: "gross", dir: -1 };
const DOMINANT_DAYS = 30; // GLOSSARY Broker Dominan; riwayat Broker tersimpan sekitar 35 hari bursa
const fmtDay = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const drawerEl = document.getElementById("detailDrawer");
const detailBody = document.getElementById("detailBody");
let detailOpener = null;
state.detailTicker = null;
state.detailPeriod = 1;
const HISTORY_RANGES = [[21, "1B"], [63, "3B"], [126, "6B"], [252, "1T"], [Infinity, "2T"]]; // jumlah hari bursa
state.historyDays = 63;
const fmtShort = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "2-digit" });

// Garis close di atas, batang volume di bawah.
function historySvg(bars) {
  const W = 520, H = 200, PH = 140, VH = 44;
  const closes = bars.map((b) => b.c), min = Math.min(...closes), span = Math.max(...closes) - min || 1;
  const maxV = Math.max(1, ...bars.map((b) => b.v));
  const x = (i) => (i / Math.max(1, bars.length - 1)) * W;
  const line = closes.map((c, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${(6 + (1 - (c - min) / span) * (PH - 12)).toFixed(1)}`).join(" ");
  const color = closes.at(-1) >= closes[0] ? "var(--green)" : "var(--red)";
  const bw = Math.max(0.6, W / bars.length - 1);
  const vols = bars.map((b, i) => `<rect x="${((x(i) * (W - bw)) / W).toFixed(1)}" y="${(H - (b.v / maxV) * VH).toFixed(1)}" width="${bw.toFixed(1)}" height="${((b.v / maxV) * VH).toFixed(1)}"/>`).join("");
  return `<svg class="history-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik close dan volume. Close terendah ${fmtNum(min)}, tertinggi ${fmtNum(min + (Math.max(...closes) - min))}. Angka per hari ada di tabel di bawah.">
    <path d="${line} L${W},${PH} L0,${PH} Z" fill="${color}" opacity="0.14"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>
    <g fill="var(--blue)" opacity="0.6">${vols}</g>
  </svg>`;
}

function historyHtml(s) {
  const from = Math.max(0, s.bars.length - state.historyDays), view = s.bars.slice(from);
  const year = s.bars.slice(-252);
  const first = view[0].c, chg = ((view.at(-1).c - first) / first) * 100;
  const rows = view.map((b, k) => {
    const prev = s.bars[from + k - 1]?.c, d = prev ? ((b.c - prev) / prev) * 100 : null;
    return `<tr><td>${fmtShort.format(b.t)}</td><td class="num">${fmtNum(b.c)}</td>
      <td class="num" style="color:${d == null || d === 0 ? "var(--text-2)" : d > 0 ? "var(--green-bright)" : "var(--red-bright)"}">${d == null ? "-" : fmtPct(d)}</td><td class="num">${fmtCompact(b.v)}</td></tr>`;
  }).reverse().join("");
  return `<section class="card detail-section">
      <h3>History harga</h3>
      <div class="period-tabs" role="group" aria-label="Rentang history harga">
        ${HISTORY_RANGES.map(([d, label]) => `<button class="pill-tab ${state.historyDays === d ? "active" : ""}" data-history="${d}" data-focus="h${d}" aria-pressed="${state.historyDays === d}">${label}</button>`).join("")}
      </div>
      <p class="muted-note tnum" style="margin-top:10px;">${fmtShort.format(view[0].t)} sampai ${fmtShort.format(view.at(-1).t)} (${view.length} hari bursa): <strong style="color:${chg >= 0 ? "var(--green)" : "var(--red)"}">${fmtPct(chg)}</strong></p>
      ${historySvg(view)}
      <div class="detail-stats">
        <div><div class="k">Tertinggi 52 minggu</div><div class="v tnum">${fmtNum(Math.max(...year.map((b) => b.h)))}</div></div>
        <div><div class="k">Terendah 52 minggu</div><div class="v tnum">${fmtNum(Math.min(...year.map((b) => b.l)))}</div></div>
      </div>
      <div class="history-table" tabindex="0" role="region" aria-label="Tabel history harga">
        <table><thead><tr><th>Tanggal</th><th class="num">Close</th><th class="num">Ubah</th><th class="num">Volume</th></tr></thead><tbody>${rows}</tbody></table>
      </div>
    </section>`;
}

const signed = (n, f) => `${n >= 0 ? "+" : "−"}${f(Math.abs(n))}`;
const rp = (n) => `Rp${fmtCompact(n)}`;

// 1 lot = 100 lembar.
const lot = (lembar) => fmtCompact(lembar / 100);

function brokerRows(rows, color, max, emptyMsg) {
  if (!rows.length) return `<p class="muted-note" style="padding:8px 0;">${emptyMsg}</p>`;
  return rows.map((r) => `<div class="broker-row">
      <div class="top"><strong>${r.code}</strong><strong class="tnum" style="color:${color}">${signed(r.lots / 100, fmtCompact)} lot</strong></div>
      <div class="broker-bar"><span style="width:${Math.max(2, (Math.abs(r.lots) / max) * 100)}%;background:${color};"></span></div>
      <div class="muted-note tnum">avg ${r.avg == null ? "-" : fmtNum(r.avg)}</div>
    </div>`).join("");
}

// Data Broker asli (Sectors) dimuat saat drawer dibuka, disimpan di s.brokerLoad: { loading } | { error } | { days, at }.
async function loadBroker(s) {
  const b = s.brokerLoad;
  if (b?.loading || (b?.days && Date.now() - b.at < 3_600_000)) return; // server mengambil ulang potongan terbaru tiap jam
  s.brokerLoad = { loading: true };
  try {
    s.brokerLoad = { days: await fetchBroker(s.ticker), at: Date.now() };
  } catch (e) {
    s.brokerLoad = { error: e.message };
  }
  if (state.detailTicker === s.ticker) renderDetail();
}

// { flow, from, to } untuk drawer, atau pesan state (memuat, gagal, kosong) sebagai { msg, retry }.
// Disusun ulang bila bars berganti (refresh), karena indeks bar bisa bergeser.
function brokerOf(s) {
  const b = s.brokerLoad;
  if (!b || b.loading) return { msg: "Memuat data Broker dari Sectors..." };
  if (b.error) return { msg: `Data Broker gagal dimuat: ${esc(b.error)}`, retry: true };
  if (b.bars !== s.bars) Object.assign(b, { bars: s.bars, real: brokerFlow(s.bars, b.days) });
  return b.real ?? { msg: "Sectors belum punya data Broker untuk Emiten ini." };
}

const brokerMsgHtml = ({ msg, retry }) => `<p class="muted-note" style="margin-top:12px;" role="status">${msg}</p>${retry ? `<button class="btn btn-secondary" style="margin-top:8px;" data-broker-retry data-focus="bretry">Coba lagi</button>` : ""}`;
const brokerSource = (s, b) => `Sumber: Sectors, data sampai ${fmtShort.format(s.bars[b.to].t)}.`;

// Indeks bar [from, to] periode Broker Summary, dibatasi ke hari yang punya data Broker; from > to bila kosong.
function periodRange(s, b) {
  if (state.detailPeriod !== "custom") return [Math.max(b.from, b.to - state.detailPeriod + 1), b.to];
  const days = s.bars.map((x) => isoDay(x.t));
  const from = days.findIndex((d) => d >= state.detailRange.from);
  return [from < 0 ? b.to + 1 : Math.max(from, b.from), Math.min(days.findLastIndex((d) => d <= state.detailRange.to), b.to)];
}

const sortBtn = (key, label, sort, attr, cls = "num") => {
  const on = sort.key === key;
  return `<th class="${cls}" aria-sort="${on ? (sort.dir > 0 ? "ascending" : "descending") : "none"}"><button type="button" class="th-sort" ${attr}="${key}" data-focus="${attr}-${key}">${label}${on ? (sort.dir > 0 ? " ▲" : " ▼") : ""}</button></th>`;
};

function rekapHtml(all) {
  const { key, dir } = state.rekapSort;
  const rows = [...all].sort((a, b) => (key === "code" ? a.code.localeCompare(b.code) : (a[key] ?? -Infinity) - (b[key] ?? -Infinity)) * dir);
  return `<div class="history-table" style="max-height:none;"><table>
      <thead><tr>${sortBtn("code", "Broker", state.rekapSort, "data-rekap", "")}${sortBtn("gross", "Total vol (lot)", state.rekapSort, "data-rekap")}${sortBtn("grossAvg", "Avg harga", state.rekapSort, "data-rekap")}</tr></thead>
      <tbody>${rows.map((r) => `<tr><td><strong>${r.code}</strong></td><td class="num">${lot(r.gross)}</td><td class="num">${r.grossAvg == null ? "-" : fmtNum(r.grossAvg)}</td></tr>`).join("")}</tbody>
    </table></div>`;
}

function brokerSectionHtml(s) {
  const b = brokerOf(s);
  if (!b.flow) return `<section class="card detail-section"><h3>Broker Summary</h3>${brokerMsgHtml(b)}</section>`;
  const n = state.detailPeriod, [from, to] = periodRange(s, b);
  const tabs = DETAIL_PERIODS.map(([d, label]) => `<button class="pill-tab ${n === d ? "active" : ""}" data-period="${d}" data-focus="p${d}" aria-pressed="${n === d}">${label}</button>`).join("");
  const minDay = isoDay(s.bars[b.from].t), maxDay = isoDay(s.bars[b.to].t);
  const range = n === "custom" ? `<div class="range-row">
      <div><label class="field-lbl" for="rangeFrom">Dari</label><input class="input" type="date" id="rangeFrom" data-range="from" data-focus="rfrom" min="${minDay}" max="${maxDay}" value="${state.detailRange.from}"></div>
      <div><label class="field-lbl" for="rangeTo">Sampai</label><input class="input" type="date" id="rangeTo" data-range="to" data-focus="rto" min="${minDay}" max="${maxDay}" value="${state.detailRange.to}"></div>
    </div>` : "";
  const head = `<h3>Broker Summary</h3>
    <div class="period-tabs" role="group" aria-label="Periode Broker Summary">${tabs}</div>${range}`;
  if (from > to) return `<section class="card detail-section">${head}<p class="muted-note" style="margin-top:12px;">Tidak ada hari bursa dengan data Broker pada rentang ini. Data Broker tersedia ${fmtShort.format(s.bars[b.from].t)} sampai ${fmtShort.format(s.bars[b.to].t)}.</p></section>`;
  const bs = brokerSummary(b, from, to), miss = b.flow.asing.slice(from, to + 1).indexOf(null);
  const max = Math.max(1, ...[...bs.buy, ...bs.sell].map((r) => Math.abs(r.lots)));
  const empty = emptyBrokerDays(b, s.bars, from, to);
  const warn = empty.length ? `<div class="data-warn tnum"><strong>Data Broker tidak lengkap: ${empty.length} dari ${to - from + 1} hari kosong</strong>
      <p>Sectors tidak punya rincian Broker untuk ${empty.map((x) => `${fmtShort.format(x.t)} (${lot(x.v)} lot)`).join(", ")}. Transaksi hari itu belum masuk ke angka di bawah.</p></div>` : "";
  return `<section class="card detail-section">${head}
      <p class="muted-note tnum" style="margin-top:10px;">${fmtShort.format(s.bars[from].t)} sampai ${fmtShort.format(s.bars[to].t)} (${to - from + 1} hari bursa)</p>
      ${warn}
      <p class="tnum" style="font-size:14px;margin-top:6px;">Total volume ${esc(s.ticker)}: <strong>${lot(bs.volume)} lot</strong> <span class="muted-note">(${fmtCompact(bs.volume)} lembar)</span></p>
      <div class="broker-cols">
        <div><h4 style="color:var(--green)">Top 5 net buy</h4>${brokerRows(bs.buy, "var(--green)", max, "Tidak ada Broker net buy pada periode ini.")}</div>
        <div><h4 style="color:var(--red)">Top 5 net sell</h4>${brokerRows(bs.sell, "var(--red)", max, "Tidak ada Broker net sell pada periode ini.")}</div>
      </div>
      <p class="tnum" style="font-size:12px;margin-top:10px;">${miss >= 0
        ? `Net asing: <span class="muted-note">belum tersedia, Sectors belum merilis data asing ${fmtShort.format(s.bars[from + miss].t)}.</span>`
        : `Net asing: <strong style="color:${bs.asing >= 0 ? "var(--green)" : "var(--red)"}">${signed(bs.asing / 100, fmtCompact)} lot</strong>`}</p>
      <h4 class="detail-sub">Rekap semua Broker</h4>
      ${rekapHtml(bs.all)}
      <p class="muted-note" style="margin-top:6px;">${brokerSource(s, b)} Total volume = lot beli semua Broker. Top 5: urut lot bersih, avg = Harga Rata-rata Broker (nilai bersih ÷ lembar bersih). Rekap: total vol = lot beli + jual, avg harga = rata-rata semua transaksinya.</p>
    </section>`;
}

function ma5Html(s) {
  const last = s.bars.length - 1, ma = maAt(s.bars, last, 5), close = s.bars[last].c, b = brokerOf(s);
  const pos = ma == null ? "" : close > ma ? `<strong style="color:var(--green)">di atas</strong>` : close < ma ? `<strong style="color:var(--red)">di bawah</strong>` : "sama dengan";
  // consistentBuyers butuh 5 hari ber-data: hari sebelum b.from bernilai nol, jadi tidak ikut lolos
  const buyers = b.flow ? consistentBuyers(b, b.to, 5) : [];
  return `<section class="card detail-section">
      <h3>MA-5 dan Broker konsisten</h3>
      <p class="tnum" style="font-size:12.5px;margin-top:10px;">${ma == null ? "Riwayat kurang dari 5 hari bursa." : `Close ${fmtNum(close)} ${pos} MA-5 ${fmtNum(Math.round(ma))}.`}</p>
      ${b.flow ? `<p style="font-size:12.5px;margin-top:8px;">Net buy di setiap 5 hari bursa sampai ${fmtShort.format(s.bars[b.to].t)}:
        ${buyers.length ? `<span class="hit-list" style="display:inline-flex;">${buyers.map((c) => `<span class="badge badge-green">${c}</span>`).join("")}</span>` : `<span class="muted-note">tidak ada Broker.</span>`}</p>` : brokerMsgHtml({ msg: b.msg })}
    </section>`;
}

function dominantHtml(s) {
  const b = brokerOf(s);
  if (!b.flow) return `<section class="card detail-section"><h3>Broker dominan</h3>${brokerMsgHtml({ msg: b.msg })}</section>`;
  const days = Math.min(DOMINANT_DAYS, b.to - b.from + 1);
  const rows = dominantBrokers(b, b.to, days);
  return `<section class="card detail-section">
      <h3>Broker dominan</h3>
      <div class="history-table" style="max-height:none;"><table>
        <thead><tr><th>Broker</th><th class="num">Hari net buy terbesar</th><th class="num">Porsi transaksi</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td><strong>${r.code}</strong></td><td class="num">${r.topDays} dari ${days}</td><td class="num">${fmtNum(r.share * 100, 1)}%</td></tr>`).join("")}</tbody>
      </table></div>
      <p class="muted-note" style="margin-top:6px;">${days} hari bursa sampai ${fmtShort.format(s.bars[b.to].t)}, sumber Sectors. Urut jumlah hari Broker menjadi net buyer terbesar, lalu porsi lembar beli + jualnya dari semua Broker tercatat.</p>
    </section>`;
}

function renderDetail() {
  // render ulang (refresh 60 detik, ganti periode) tidak boleh membuang fokus keyboard
  const keep = detailBody.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
  const scrolled = detailBody.querySelector(".history-table")?.scrollTop;
  const s = findStock(state.detailTicker);
  if (!s) {
    detailBody.innerHTML = `<h2 class="detail-title" id="detailTitle">${esc(state.detailTicker)}</h2>
      <div class="empty-note">${dataStatusHtml() || "Data Emiten ini belum termuat."}</div>`;
    return;
  }
  const last = s.bars[s.bars.length - 1], pos = s.chgPct >= 0;
  const inWl = state.watchlistTickers.includes(s.ticker);
  const hits = s.hits.filter((h) => !state.hiddenScanners.includes(h.id));
  const stat = (k, v) => `<div><div class="k">${k}</div><div class="v tnum">${v}</div></div>`;

  detailBody.innerHTML = `
    <div class="detail-head">
      <span class="avatar-circle" style="width:40px;height:40px;" aria-hidden="true">${s.ticker.slice(0, 2)}</span>
      <div style="min-width:0;">
        <h2 class="detail-title" id="detailTitle">${s.ticker}</h2>
        <div class="stock-name" style="max-width:220px;">${esc(s.name)}</div>
      </div>
      <div class="detail-price">
        <div class="v tnum">Rp${fmtNum(s.price)}</div>
        <span class="badge ${pos ? "badge-green" : "badge-red"} tnum">${fmtPct(s.chgPct)}</span>
      </div>
    </div>
    <div><button class="btn ${inWl ? "btn-secondary" : "btn-primary"}" data-focus="star" data-detail-star aria-pressed="${inWl}">${inWl ? "★ Di Watchlist (klik untuk hapus)" : "☆ Tambah ke Watchlist"}</button></div>

    <section class="card detail-section">
      <h3>Hari bursa terakhir</h3>
      <p class="muted-note">${fmtDay.format(last.t)}</p>
      <div class="detail-stats">
        ${stat("Open", fmtNum(last.o))}${stat("High", fmtNum(last.h))}${stat("Low", fmtNum(last.l))}
        ${stat("Volume", `${fmtCompact(s.volume)} lbr`)}${stat("RVOL", rvolText(s))}${stat("Nilai transaksi", rp(s.value))}
      </div>
    </section>

    ${historyHtml(s)}

    <section class="card detail-section">
      <h3>Scanner yang diloloskan</h3>
      ${hits.length ? hits.map((h) => `<div class="detail-hit">${hitLabel(h)}</div>`).join("")
        : `<p class="muted-note" style="margin-top:8px;">Tidak lolos Scanner mana pun pada hari bursa terakhir.</p>`}
      <p class="muted-note" style="margin-top:8px;">Hasil Scanner bukan rekomendasi beli atau jual.</p>
    </section>

    ${brokerSectionHtml(s)}
    ${ma5Html(s)}
    ${dominantHtml(s)}`;
  if (scrolled) detailBody.querySelector(".history-table").scrollTop = scrolled;
  if (keep) detailBody.querySelector(`[data-focus="${keep}"]`)?.focus();
}

// Emiten yang belum termuat (mis. hasil Scanner di luar universe) diambil dulu: 1 kredit Sectors bila belum ada di cache server.
async function openDetail(ticker) {
  if (!state.detailTicker) detailOpener = document.activeElement;
  if (!findStock(ticker)) {
    showToast(`Mengambil ${ticker} dari Sectors...`);
    if (!(await loadTicker(ticker))) return;
  }
  state.detailTicker = ticker;
  loadBroker(findStock(ticker));
  renderDetail();
  document.getElementById("detailBackdrop").hidden = false;
  drawerEl.hidden = false;
  document.querySelector(".app-shell").inert = true; // Tab tetap di dalam drawer
  document.body.style.overflow = "hidden";
  document.getElementById("detailClose").focus();
}

function closeDetail() {
  if (!state.detailTicker) return;
  state.detailTicker = null;
  document.getElementById("detailBackdrop").hidden = true;
  drawerEl.hidden = true;
  document.querySelector(".app-shell").inert = false;
  document.body.style.overflow = "";
  // pembuka bisa sudah dirender ulang (mis. setelah tombol Watchlist); cari baris Emiten yang sama
  const back = detailOpener?.isConnected ? detailOpener : document.querySelector(`[data-detail="${detailOpener?.dataset.detail || detailOpener?.dataset.ticker}"], .wl-row[data-ticker="${detailOpener?.dataset.ticker}"]`);
  back?.focus();
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-detail]");
  if (t) openDetail(t.dataset.detail);
});
document.getElementById("detailBackdrop").addEventListener("click", closeDetail);
document.getElementById("detailClose").addEventListener("click", closeDetail);
drawerEl.addEventListener("click", (e) => {
  const p = e.target.closest("[data-period]");
  if (p) {
    const v = p.dataset.period, s = findStock(state.detailTicker);
    state.detailPeriod = v === "custom" ? v : Number(v);
    // Rentang pertama kali: 20 hari bursa terakhir, lalu pengguna mengubah tanggalnya
    if (v === "custom" && !state.detailRange && s) state.detailRange = { from: isoDay(s.bars[Math.max(0, s.bars.length - 20)].t), to: isoDay(s.bars.at(-1).t) };
    renderDetail();
  }
  const rk = e.target.closest("[data-rekap]");
  if (rk) {
    const key = rk.dataset.rekap;
    state.rekapSort = { key, dir: state.rekapSort.key === key ? -state.rekapSort.dir : key === "code" ? 1 : -1 };
    renderDetail();
  }
  const h = e.target.closest("[data-history]");
  if (h) { state.historyDays = Number(h.dataset.history); detailBody.querySelector(".history-table").scrollTop = 0; renderDetail(); }
  if (e.target.closest("[data-detail-star]")) toggleWatchlist(state.detailTicker);
  if (e.target.closest("[data-broker-retry]")) {
    loadBroker(findStock(state.detailTicker));
    renderDetail();
    document.getElementById("detailClose").focus(); // tombol Coba lagi hilang saat memuat; fokus jangan jatuh ke body
  }
});
drawerEl.addEventListener("change", (e) => {
  const r = e.target.closest("[data-range]");
  if (!r || !r.value) return; // tanggal dikosongkan: tunggu sampai diisi lagi
  state.detailRange = { ...state.detailRange, [r.dataset.range]: r.value };
  renderDetail();
});

async function toggleWatchlist(ticker, group = "Umum") {
  // baris hasil Scanner di luar universe belum punya harga: ambil dulu supaya bisa tampil di Watchlist
  if (!state.watchlistTickers.includes(ticker) && !(await loadTicker(ticker))) return;
  const idx = state.watchlistTickers.indexOf(ticker);
  if (idx >= 0) {
    state.watchlistTickers.splice(idx, 1);
    delete state.wlGroupOf[ticker];
    showToast(`${ticker} dihapus dari Watchlist`);
  } else {
    state.watchlistTickers.unshift(ticker);
    state.wlGroupOf[ticker] = group;
    showToast(`${ticker} ditambahkan ke grup ${group}`);
  }
  saveState();
  renderWatchlist();
  renderDashScanner();
  if (state.view === "scanner") renderStudioGrid();
  if (state.view === "watchlist") renderFullWatchlist();
  if (state.view === "smc") renderSmc();
  if (state.detailTicker) renderDetail();
}

document.getElementById("wlSortSelect").addEventListener("change", (e) => {
  state.wlSort = e.target.value;
  renderWatchlist();
  renderFullWatchlist();
});

// === SCANNER ===
const visibleScanners = () => SCANNERS.filter((sc) => !state.hiddenScanners.includes(sc.id));
// id "all" = lolos minimal satu Scanner yang tampil. Emiten yang tidak lolos tidak pernah ditampilkan.
const visibleHits = (s) => s.hits.filter((h) => !state.hiddenScanners.includes(h.id));

// Hasil batch malam untuk Emiten yang belum termuat di browser (seluruh BEI, Parameter Scanner bawaan).
// Tanpa harga penutupan: harga = Harga Rata-rata Transaksi, perubahan tidak diketahui sampai drawer dibuka.
const batchRows = () => (state.scan?.rows || []).filter((r) => !findStock(r.ticker))
  .map((r) => ({ ...r, price: r.avgPrice, chgPct: null, spark: null, rvol: null, avgOnly: true }));
// Akumulasi Belum Naik: Emiten yang lolos lebih banyak kategori di atas.
const catCount = (s) => s.hits.find((h) => h.id === "akm_belum")?.cats?.length ?? 0;
const stocksFor = (id) => {
  const rows = [...getAllStocks(), ...batchRows()].filter((s) => (id === "all" ? visibleHits(s).length : s.hits.some((h) => h.id === id)));
  return id === "akm_belum" ? rows.sort((a, b) => catCount(b) - catCount(a)) : rows;
};
const PARAM_NOTE = "Emiten di luar 45 Emiten pantauan dipindai batch malam dengan parameter bawaan.";

function hitLabel(h) {
  if (h.cats) return `<span class="badge badge-blue">${h.name}: ${h.cats.map((c) => c.name).join(" + ")}</span>`;
  const broker = h.broker ? ` (${h.broker}, avg ${h.avgHari} hari ${h.avgPrice == null ? "-" : fmtNum(h.avgPrice)})` : "";
  return `<span class="badge badge-blue">${h.name}${broker}</span>`;
}

// Harga dan perubahan; baris batch tanpa harga penutupan diberi keterangan.
const priceHtml = (r) => `${fmtNum(r.price)}${r.avgOnly ? `<span class="muted-note" style="display:block;font-weight:400;">rata-rata</span>` : ""}`;
const chgHtml = (r) => (r.chgPct == null ? `<span class="muted-note">-</span>` : `<span class="badge ${r.chgPct >= 0 ? "badge-green" : "badge-red"} tnum">${fmtPct(r.chgPct)}</span>`);

function volumeHtml(s) {
  const asing = s.asingNet == null ? "-" : `${s.asingNet >= 0 ? "+" : "−"}${fmtCompact(Math.abs(s.asingNet) / 100)} lot`;
  return `<span class="tnum" style="font-weight:700;">${fmtCompact(s.volume)} lbr • ${rp(s.value)}</span>
    <span class="muted-note">RVOL ${rvolText(s)} • Net Asing ${asing}</span>${rvolBar(s)}`;
}

const rvolText = (s) => (s.rvol == null ? "-" : fmtNum(s.rvol, 1));
// Batang penuh = RVOL 3,5 (ambang bawaan Lonjakan Volume) atau lebih.
const rvolBar = (s) => (s.rvol == null ? "" : `<span class="rvol-bar" aria-hidden="true"><span style="width:${Math.min(100, (s.rvol / 3.5) * 100)}%"></span></span>`);
const flashClass = (s) => (s.flash > 0 ? "flash-up" : s.flash < 0 ? "flash-down" : "");

// Market Breadth dari Emiten yang termuat (bukan seluruh BEI).
function renderBreadth() {
  const el = document.getElementById("breadthBox"), all = getAllStocks();
  if (!all.length) { el.innerHTML = `<div class="empty-note">${dataStatusHtml()}</div>`; return; }
  const parts = [
    ["Naik", all.filter((s) => s.chgPct > 0).length, "var(--green)"],
    ["Stagnan", all.filter((s) => s.chgPct === 0).length, "var(--text-3)"],
    ["Turun", all.filter((s) => s.chgPct < 0).length, "var(--red)"],
  ];
  el.innerHTML = `<div class="breadth-nums">${parts.map(([k, n, c]) => `<div><div class="n tnum" style="color:${c}">${n}</div><div class="k">${k}</div></div>`).join("")}</div>
    <div class="breadth-bar" aria-hidden="true">${parts.map(([, n, c]) => `<span style="flex:${n};background:${c}"></span>`).join("")}</div>
    <p class="muted-note">Dari ${all.length} Emiten yang dipantau, bukan seluruh BEI.</p>`;
}

function renderDashScanner() {
  renderBreadth();
  const scanners = visibleScanners();
  const tabs = [{ id: "all", name: "Semua" }, ...scanners];
  if (!tabs.some((sc) => sc.id === state.scannerTab)) state.scannerTab = "all";
  document.getElementById("dashScannerTabs").innerHTML = tabs.map((sc) =>
    `<button class="pill-tab ${state.scannerTab === sc.id ? "active" : ""}" data-scan="${sc.id}">${sc.name} (${stocksFor(sc.id).length})</button>`
  ).join("");
  document.querySelectorAll("#dashScannerTabs .pill-tab").forEach((btn) => btn.addEventListener("click", () => {
    state.scannerTab = btn.dataset.scan;
    renderDashScanner();
  }));
  document.getElementById("navScannerCount").textContent = stocksFor("all").length;

  const sc = SCANNERS.find((x) => x.id === state.scannerTab); // undefined di tab Semua
  const rows = scanners.length ? stocksFor(state.scannerTab) : [];
  const { key, dir } = state.scanSort || {};
  const val = (r) => r[key] ?? -Infinity; // baris batch tanpa perubahan harga ke paling bawah
  if (key) rows.sort((a, b) => ((val(a) > val(b)) - (val(a) < val(b))) * dir);
  document.querySelectorAll("[data-sort-th]").forEach((th) => {
    const on = th.dataset.sortTh === key;
    th.setAttribute("aria-sort", on ? (dir > 0 ? "ascending" : "descending") : "none");
    th.querySelector("[data-sort]").dataset.arrow = on ? (dir > 0 ? "▲" : "▼") : "";
  });
  const tbody = document.getElementById("dashScannerBody");
  if (rows.length === 0) {
    const msg = dataStatusHtml() || (!scanners.length ? "Semua Scanner disembunyikan. Tampilkan lagi di halaman Scanner."
      : `Tidak ada Emiten yang lolos ${sc ? sc.name : "Scanner mana pun"} hari ini.`);
    tbody.innerHTML = `<tr><td colspan="6" class="empty-note">${msg}</td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map((r) => {
    const inWl = state.watchlistTickers.includes(r.ticker);
    return `<tr>
      <td>${stockCell(r)}</td>
      <td class="tnum ${flashClass(r)}" style="text-align:right;font-weight:700;">${priceHtml(r)}</td>
      <td style="text-align:right;"><div class="chg-cell">${chgHtml(r)}${r.spark ? sparkSvg(r.spark, r.spark.at(-1) >= r.spark[0]) : ""}</div></td>
      <td><div class="stack-cell">${volumeHtml(r)}</div></td>
      <td><div class="hit-list">${visibleHits(r).map(hitLabel).join("")}</div></td>
      <td style="text-align:center;"><button class="star-btn ${inWl ? "active" : ""}" data-star="${r.ticker}" aria-label="${inWl ? "Hapus" : "Tambah"} ${r.ticker} ${inWl ? "dari" : "ke"} Watchlist">${inWl ? "★" : "☆"}</button></td>
    </tr>`;
  }).join("");
  tbody.querySelectorAll("[data-star]").forEach((b) => b.addEventListener("click", () => toggleWatchlist(b.dataset.star)));
}

// Klik kepala kolom: urut menurun, klik lagi menaik.
document.querySelectorAll("[data-sort]").forEach((b) => b.addEventListener("click", () => {
  const key = b.dataset.sort;
  state.scanSort = { key, dir: state.scanSort?.key === key ? -state.scanSort.dir : -1 };
  renderDashScanner();
}));

// === HALAMAN SCANNER (semua Scanner sekaligus) ===
function renderScannerToggles() {
  const el = document.getElementById("scannerToggles");
  el.innerHTML = SCANNERS.map((sc) => {
    const shown = !state.hiddenScanners.includes(sc.id);
    return `<button class="filter-chip ${shown ? "active" : ""}" aria-pressed="${shown}" data-toggle-scan="${sc.id}">${sc.name}</button>`;
  }).join("");
  el.querySelectorAll("[data-toggle-scan]").forEach((b) => b.addEventListener("click", () => {
    const id = b.dataset.toggleScan;
    state.hiddenScanners = state.hiddenScanners.includes(id) ? state.hiddenScanners.filter((x) => x !== id) : [...state.hiddenScanners, id];
    saveState();
    renderStudioGrid();
    renderDashScanner();
  }));
}

function renderStudioGrid() {
  renderScannerToggles();
  const scanners = visibleScanners();
  const grid = document.getElementById("studioGrid");
  if (!scanners.length) {
    grid.innerHTML = `<div class="card empty-note">Semua Scanner disembunyikan. Klik nama Scanner di atas untuk menampilkannya.</div>`;
    return;
  }
  grid.innerHTML = scanners.map((sc) => {
    const rows = stocksFor(sc.id);
    const rowsHtml = rows.length === 0
      ? `<div class="empty-note">${dataStatusHtml() || "Tidak ada Emiten yang lolos hari ini."}</div>`
      : rows.slice(0, 6).map((r) => {
          const hit = r.hits.find((h) => h.id === sc.id);
          const inWl = state.watchlistTickers.includes(r.ticker);
          const metric = hit.cats
            ? `<span class="tnum" style="font-weight:700;">${hit.cats.length} kategori</span>${hit.cats.map((c) => `<span class="muted-note tnum">${c.name}${c.broker ? ` ${c.broker}` : ""} ${fmtPct(c.chg)} dari ${fmtNum(c.base)}</span>`).join("")}`
            : hit.broker
            ? `<span class="tnum" style="font-weight:700;">${hit.broker} • avg ${hit.avgPrice == null ? "-" : fmtNum(hit.avgPrice)}</span><span class="muted-note">avg ${hit.avgHari} hari</span><span class="muted-note tnum">net hari ini ${signed(hit.brokerLots / 100, fmtCompact)} lot</span>`
            : `<span class="tnum" style="font-weight:700;">RVOL ${r.rvol == null ? "-" : fmtNum(r.rvol, 1)}</span><span class="muted-note tnum">${fmtCompact(r.volume)} lbr</span>`;
          return `<div class="studio-row">
            ${stockCell(r)}
            <div class="stack-cell">${metric}</div>
            <div class="tnum" style="text-align:right;font-weight:700;font-size:13px;">${priceHtml(r)}</div>
            <div style="text-align:right;">${chgHtml(r)}</div>
            <div style="text-align:center;"><button class="star-btn ${inWl ? "active" : ""}" data-star="${r.ticker}" aria-label="${inWl ? "Hapus" : "Tambah"} ${r.ticker} ${inWl ? "dari" : "ke"} Watchlist">${inWl ? "★" : "☆"}</button></div>
          </div>`;
        }).join("");
    return `<div class="card">
      <div class="card-header">
        <div>
          <h3 style="font-size:15.5px;font-weight:700;">${sc.name}</h3>
          <p style="font-size:11px;color:var(--text-3);margin-top:2px;">${sc.rule(paramsOf(sc))}${Object.keys(state.scannerParams[sc.id] || {}).length ? " (diubah)" : ""}</p>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <span class="badge badge-blue tnum">${rows.length} Emiten</span>
          <button class="btn btn-secondary" style="height:26px;padding:0 10px;font-size:11px;" data-params="${sc.id}" aria-label="Atur parameter ${sc.name}">Atur</button>
        </div>
      </div>
      <div class="studio-subhead"><span>EMITEN</span><span style="text-align:center">${SCANNER_METRIC(sc)}</span><span style="text-align:right">HARGA</span><span style="text-align:right">PERUBAHAN</span><span></span></div>
      <div>${rowsHtml}</div>
      <p class="muted-note" style="margin-top:10px;">${PARAM_NOTE}</p>
    </div>`;
  }).join("");
  grid.querySelectorAll("[data-star]").forEach((b) => b.addEventListener("click", () => toggleWatchlist(b.dataset.star)));
  grid.querySelectorAll("[data-params]").forEach((b) => b.addEventListener("click", () => openParamsModal(b.dataset.params)));
}

// === PARAMETER SCANNER (per pengguna) ===
let editingScanner = null;

function openParamsModal(id) {
  const sc = [...SCANNERS, SMC_STRUCT, ...SMC_SCANNERS].find((x) => x.id === id);
  editingScanner = sc;
  const p = paramsOf(sc);
  document.getElementById("paramsTitle").textContent = `Atur ${sc.name}`;
  document.getElementById("paramsFields").innerHTML = sc.params.map((d) => `
    <label class="field-lbl" for="param-${d.key}">${d.label} <span class="muted-note">(bawaan ${fmtP(d.def)}, ${fmtP(d.min)} sampai ${fmtP(d.max)})</span></label>
    <input class="input tnum" id="param-${d.key}" name="${d.key}" type="number" min="${d.min}" max="${d.max}" step="${d.step}" value="${p[d.key]}" required />`).join("");
  showModal("paramsModal", document.getElementById(`param-${sc.params[0].key}`));
}

function applyParams(values) {
  if (values) state.scannerParams[editingScanner.id] = values;
  else delete state.scannerParams[editingScanner.id];
  for (const k in SCANNER_PARAMS) delete SCANNER_PARAMS[k];
  Object.assign(SCANNER_PARAMS, state.scannerParams);
  saveState();
  rescan(getAllStocks());
  closeModals();
  renderStudioGrid();
  renderDashScanner();
  renderSmc();
  showToast(`${editingScanner.name}: ${values ? "parameter disimpan" : "kembali ke bawaan"}, hasil Scanner dihitung ulang`);
}

document.getElementById("paramsForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const values = {};
  for (const d of editingScanner.params) {
    const v = Number(e.target.elements[d.key].value);
    if (!Number.isFinite(v) || v < d.min || v > d.max) { showToast(`${d.label} harus antara ${fmtP(d.min)} dan ${fmtP(d.max)}`); return; }
    if (v !== d.def) values[d.key] = v;
  }
  applyParams(Object.keys(values).length ? values : null);
});

document.getElementById("paramsReset").addEventListener("click", () => applyParams(null));

// === HALAMAN SCANNER SMC ===
const smcRows = (id) => getAllStocks()
  .map((s) => ({ s, hit: s.smc?.find((h) => h.id === id) }))
  .filter((r) => r.hit)
  .sort((a, b) => b.hit.key - a.hit.key);

function renderSmc() {
  if (!SMC_SCANNERS.some((x) => x.id === state.smcTab)) state.smcTab = SMC_SCANNERS[0].id;
  const tabs = document.getElementById("smcTabs");
  tabs.innerHTML = SMC_SCANNERS.map((sc) => {
    const on = state.smcTab === sc.id;
    return `<button class="pill-tab ${on ? "active" : ""}" aria-pressed="${on}" data-smc="${sc.id}">${sc.name} (${smcRows(sc.id).length})</button>`;
  }).join("");
  tabs.querySelectorAll("[data-smc]").forEach((b) => b.addEventListener("click", () => { state.smcTab = b.dataset.smc; renderSmc(); }));

  const sc = SMC_SCANNERS.find((x) => x.id === state.smcTab);
  const changed = (id) => (state.scannerParams[id] ? " (diubah)" : "");
  document.getElementById("smcRule").textContent = `${sc.name}: ${sc.rule(paramsOf(sc))}${changed(sc.id)}`;
  document.getElementById("smcParams").hidden = !sc.params.length;
  document.getElementById("smcParams").textContent = `Atur ${sc.name}`;
  document.getElementById("smcLenNote").textContent = `${paramsOf(SMC_STRUCT).len}${changed(SMC_STRUCT.id)}`;
  const rows = smcRows(sc.id);
  const tbody = document.getElementById("smcBody");
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-note">${dataStatusHtml() || `Tidak ada Emiten yang lolos ${sc.name} hari ini.`}</td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map(({ s, hit }) => {
    const inWl = state.watchlistTickers.includes(s.ticker);
    return `<tr>
      <td>${stockCell(s)}</td>
      <td class="tnum ${flashClass(s)}" style="text-align:right;font-weight:700;">${fmtNum(s.price)}</td>
      <td style="text-align:right;"><div class="chg-cell"><span class="badge ${s.chgPct >= 0 ? "badge-green" : "badge-red"} tnum">${fmtPct(s.chgPct)}</span>${sparkSvg(s.spark, s.spark.at(-1) >= s.spark[0])}</div></td>
      <td class="tnum">${esc(hit.txt)}</td>
      <td style="text-align:center;"><button class="star-btn ${inWl ? "active" : ""}" data-star="${s.ticker}" aria-label="${inWl ? "Hapus" : "Tambah"} ${s.ticker} ${inWl ? "dari" : "ke"} Watchlist">${inWl ? "★" : "☆"}</button></td>
    </tr>`;
  }).join("");
  tbody.querySelectorAll("[data-star]").forEach((b) => b.addEventListener("click", () => toggleWatchlist(b.dataset.star)));
}

document.getElementById("smcParams").addEventListener("click", () => openParamsModal(state.smcTab));
document.getElementById("smcStructParams").addEventListener("click", () => openParamsModal(SMC_STRUCT.id));

const SCANNER_METRIC = (sc) => (sc.id === "akm_belum" ? "KATEGORI" : ["akm_asing", "dis_asing", "lonjakan", "nilai_besar", "spring", "sos", "wyckoff"].includes(sc.id) ? "RVOL" : "BROKER");

// === GLOBAL SEARCH ===
const searchInput = document.getElementById("globalSearch");
const searchDrop = document.getElementById("searchDropdown");

// Ambil Emiten dari Sectors bila belum termuat. true bila berhasil.
async function loadTicker(ticker) {
  if (findStock(ticker)) return true;
  try {
    const meta = { ticker, name: ticker };
    await loadOne(meta);
    state.extraStocks[ticker] = meta;
    return true;
  } catch (e) {
    showToast(e.message || `${ticker} gagal dimuat`);
    return false;
  }
}

const searchNote = (msg) => `<div class="muted-note" style="padding:10px 12px;font-size:11.5px;">${msg}</div>`;
let searchSeq = 0, searchTimer = null;

// Hasil lokal langsung; hasil Yahoo (semua Emiten BEI) menyusul setelah jeda ketik 300 ms.
searchInput.addEventListener("input", () => {
  const raw = searchInput.value.trim(), q = raw.toUpperCase();
  clearTimeout(searchTimer);
  const seq = ++searchSeq;
  if (!q) { searchDrop.classList.remove("open"); return; }
  const local = getAllStocks().filter((s) => s.ticker.includes(q) || s.name.toUpperCase().includes(q)).slice(0, 6);
  renderSearch(q, local, raw.length >= 2 ? null : []);
  if (raw.length < 2) return;
  searchTimer = setTimeout(async () => {
    let remote;
    try {
      const r = await apiFetch(`/api/search?q=${encodeURIComponent(raw)}`);
      if (!r.ok) throw new Error();
      remote = await r.json();
    } catch {
      remote = "error";
    }
    if (seq === searchSeq) renderSearch(q, local, remote);
  }, 300);
});

// remote: null = sedang mencari, "error" = gagal, array = hasil Yahoo.
function renderSearch(q, local, remote) {
  const known = new Set(local.map((s) => s.ticker));
  const extra = Array.isArray(remote) ? remote.filter((x) => !known.has(x.ticker)).slice(0, 6) : [];
  extra.forEach((x) => known.add(x.ticker));
  // Yahoo Search lemah untuk potongan kode; kode 4 huruf persis tetap bisa dicoba langsung.
  if (/^[A-Z]{4}$/.test(q) && !known.has(q)) extra.push({ ticker: q, name: "Coba ambil dari Sectors" });
  const row = (ticker, name, right) => `<button type="button" class="search-hit" data-hit="${ticker}">
      <div style="display:flex;align-items:center;gap:10px;">
        <div class="avatar-circle" style="width:26px;height:26px;font-size:9.5px;" aria-hidden="true">${ticker.slice(0, 2)}</div>
        <div><strong style="font-size:12.5px;">${ticker}</strong> <span style="color:var(--text-3);font-size:11px;">${esc(name)}</span></div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">${right}</div>
    </button>`;
  let html = local.map((h) => {
    const inWl = state.watchlistTickers.includes(h.ticker);
    return row(h.ticker, h.name, `<span class="tnum" style="font-weight:700;">${fmtNum(h.price)}</span>
      <span class="badge ${h.chgPct >= 0 ? "badge-green" : "badge-red"} tnum">${fmtPct(h.chgPct)}</span>
      ${inWl ? `<span class="badge badge-amber">★ Di Watchlist</span>` : ""}`);
  }).join("");
  html += extra.map((x) => row(x.ticker, x.name, "")).join("");
  if (remote === null) html += searchNote("Mencari di Yahoo Finance...");
  else if (remote === "error") html += searchNote("Pencarian Yahoo gagal. Ketik kode 4 huruf untuk menambah langsung.");
  else if (!html) html = searchNote(`Emiten "${esc(q)}" tidak ditemukan di BEI.`);
  searchDrop.innerHTML = html;
  searchDrop.querySelectorAll("[data-hit]").forEach((b) => b.addEventListener("click", async () => {
    const t = b.dataset.hit;
    clearTimeout(searchTimer);
    searchSeq++; // hasil Yahoo yang masih di jalan tidak membuka dropdown lagi
    searchDrop.classList.remove("open");
    searchInput.value = "";
    searchInput.focus(); // tombol hasil tersembunyi; fokus kembali ke kotak cari saat drawer ditutup
    openDetail(t); // mengambil dari Sectors bila belum termuat; tambah ke Watchlist lewat tombol di drawer
  }));
  searchDrop.classList.add("open");
}

document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-wrap")) searchDrop.classList.remove("open");
});

document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    searchInput.focus();
  } else if (e.key === "Escape") {
    closeModals();
    closeDetail();
    searchDrop.classList.remove("open");
  }
});

// === MODAL TAMBAH WATCHLIST ===
function openAddModal() {
  const groupSel = document.getElementById("customGroup");
  const keep = groupSel.value;
  groupSel.innerHTML = state.wlGroups.map((g) => `<option ${g === keep ? "selected" : ""}>${esc(g)}</option>`).join("");
  const picksEl = document.getElementById("quickPickContainer");
  picksEl.innerHTML = getAllStocks().slice(0, 14).map((s) => {
    const added = state.watchlistTickers.includes(s.ticker);
    return `<button type="button" class="pick-chip ${added ? "added" : ""}" data-pick="${s.ticker}" aria-pressed="${added}">${s.ticker} ${added ? "✓" : "+"}</button>`;
  }).join("");
  picksEl.querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", () => {
    const t = b.dataset.pick;
    toggleWatchlist(t, groupSel.value);
    openAddModal();
    picksEl.querySelector(`[data-pick="${t}"]`)?.focus(); // chip dirender ulang; fokus tetap di chip yang sama
  }));
  showModal("addWatchlistModal", document.getElementById("customTicker"));
}

// Modal: halaman di belakang tidak bisa difokus, fokus masuk ke modal lalu kembali ke pembukanya.
let modalOpener = null;
function showModal(id, focusEl) {
  const m = document.getElementById(id);
  if (m.classList.contains("open")) return;
  modalOpener = document.activeElement;
  m.classList.add("open");
  document.querySelector(".app-shell").inert = true;
  focusEl.focus();
}

function closeModals() {
  const open = document.querySelector(".modal-backdrop.open");
  if (!open) return;
  open.classList.remove("open");
  if (!state.detailTicker) document.querySelector(".app-shell").inert = false;
  modalOpener?.focus();
}

document.querySelectorAll(".modal-backdrop").forEach((m) => {
  m.addEventListener("click", (e) => { if (e.target === m) closeModals(); });
});

document.getElementById("customWatchlistForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const ticker = document.getElementById("customTicker").value.trim().toUpperCase();
  const group = document.getElementById("customGroup").value;
  if (!/^[A-Z]{4}$/.test(ticker)) { showToast("Kode Emiten harus 4 huruf, mis. BBNI"); return; }
  const submitBtn = e.target.querySelector("[type=submit]");
  submitBtn.disabled = true;
  submitBtn.textContent = "Mengambil data...";
  const ok = await loadTicker(ticker);
  submitBtn.disabled = false;
  submitBtn.textContent = "Simpan ke Watchlist";
  if (!ok) return;
  if (!state.watchlistTickers.includes(ticker)) toggleWatchlist(ticker, group);
  else moveToGroup(ticker, group);
  closeModals();
  e.target.reset();
});

// === DATA LOADING, AUTO REFRESH & CLOCK ===
state.loading = true;
state.loadError = null;

// Pesan loading/error bila belum ada satu pun Emiten termuat; "" bila data siap.
function dataStatusHtml() {
  if (getAllStocks().length) return "";
  if (state.loading) return "Memuat data pasar...";
  return `Gagal memuat data pasar (${esc(state.loadError || "tidak ada data")}). <button class="btn btn-secondary" style="margin-left:6px;" onclick="refreshAll()">Coba lagi</button>`;
}

const fmtTime = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "long" });

async function refreshTopTickers() {
  const pills = [["^JKSE", "topIhsgVal", "topIhsgChg"], ["^JKLQ45", "topLq45Val", "topLq45Chg"]];
  await Promise.all(pills.map(async ([sym, valId, chgId]) => {
    try {
      const { meta } = await fetchChart(sym, "5d", "1d");
      const pct = meta.regularMarketChangePercent ?? 0;
      document.getElementById(valId).textContent = fmtNum(meta.regularMarketPrice, 2);
      const chg = document.getElementById(chgId);
      chg.textContent = fmtPct(pct);
      chg.style.color = pct >= 0 ? "var(--green)" : "var(--red)";
    } catch {
      document.getElementById(chgId).textContent = "gagal";
    }
  }));
}

let refreshing = false;
async function refreshAll() {
  if (refreshing) return;
  refreshing = true;
  state.loading = true;
  renderWatchlist();
  renderDashScanner();
  const metas = [...IDX_UNIVERSE, ...Object.values(state.extraStocks)];
  const [failed] = await Promise.all([
    loadStocks(metas),
    fetchScan().then((x) => { state.scan = x; }, () => showToast("Hasil Scanner seluruh BEI gagal dimuat")),
  ]);
  state.loading = false;
  state.loadError = failed.length === metas.length ? "server data tidak bisa dihubungi" : null;
  if (failed.length && getAllStocks().length) showToast(`Data gagal dimuat untuk ${failed.join(", ")}`);
  for (const k in IHSG_DATASETS) if (k !== state.tf) delete IHSG_DATASETS[k];
  const tf = state.tf;
  await Promise.all([
    loadIhsg(tf).then(() => { state.ihsgError = null; }, (e) => { if (!IHSG_DATASETS[tf]) state.ihsgError = e.message; }),
    refreshTopTickers(),
  ]);
  renderIHSGChart(null);
  const asOf = Math.max(0, ...getAllStocks().map((s) => s.asOf || 0));
  if (asOf) document.getElementById("dataAsOf").textContent = `Data akhir hari ${fmtDay.format(asOf)}`;
  renderWatchlist();
  renderDashScanner();
  if (state.view === "scanner") renderStudioGrid();
  if (state.view === "watchlist") renderFullWatchlist();
  if (state.view === "smc") renderSmc();
  if (state.detailTicker) renderDetail();
  for (const s of getAllStocks()) s.flash = 0;
  refreshing = false;
}

// Data Emiten adalah data akhir hari (ADR 0006): tidak ada refresh otomatis, jam saja yang berjalan.
function tickMarket() {
  document.getElementById("sidebarClock").textContent = `${fmtTime.format(new Date())} WIB`;
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById("toastEl");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

// === INIT ===
loadState();
const initialView = new URLSearchParams(window.location.search).get("view") || window.location.hash.slice(1);
if (["dashboard", "watchlist", "scanner", "smc"].includes(initialView)) switchView(initialView);
renderIHSGChart(null);
if (tokenValid()) {
  lockEl.hidden = true;
  document.querySelector(".app-shell").inert = false;
  refreshAll();
} else {
  showLock();
}
tickMarket();
setInterval(tickMarket, 1000);

// IHSG dan kotak atas dari Yahoo (tanpa kredit Sectors) diperbarui tiap menit selama jam bursa,
// supaya halaman yang dibuka sebelum data pagi masuk tidak tertahan di data kemarin.
const wibClock = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
setInterval(async () => {
  const [day, hm] = wibClock.format(new Date()).split(" ");
  if (document.hidden || !tokenValid() || day === "Sat" || day === "Sun" || hm < "09:00" || hm > "16:20") return;
  const tf = state.tf;
  await Promise.all([loadIhsg(tf).then(() => { if (state.tf === tf) renderIHSGChart(null); }, () => {}), refreshTopTickers()]);
}, 60_000);
