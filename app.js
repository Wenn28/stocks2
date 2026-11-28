// === STATE ===
let state = {
  view: "dashboard",
  tf: "1D",
  chartMode: "area",
  showMa20: true,
  wlGroup: "Utama",
  wlSort: "chg_desc",
  selectedTicker: "BBCA",
  scannerTab: "breakout",
  simLive: true,
  studioFilters: new Set(["price200", "val10b", "vol15"]),
  customScanners: [],
  watchlistTickers: [],
  extraStocks: {},
};

function loadState() {
  try {
    const saved = localStorage.getItem("sahampulse_watchlist_v1");
    if (saved) {
      const parsed = JSON.parse(saved);
      state.watchlistTickers = parsed.watchlistTickers || [...DEFAULT_WL_TICKERS];
      // hanya metadata; harga lama tidak dipakai sampai data baru termuat
      for (const s of Object.values(parsed.extraStocks || {})) {
        state.extraStocks[s.ticker] = { ticker: s.ticker, name: s.name, group: s.group, tag: "IDX", avatarBg: "#2563EB", syariah: false };
      }
      state.customScanners = parsed.customScanners || [];
    } else {
      state.watchlistTickers = [...DEFAULT_WL_TICKERS];
    }
  } catch {
    state.watchlistTickers = [...DEFAULT_WL_TICKERS];
  }
}

function saveState() {
  try {
    localStorage.setItem("sahampulse_watchlist_v1", JSON.stringify({
      watchlistTickers: state.watchlistTickers,
      extraStocks: state.extraStocks,
      customScanners: state.customScanners,
    }));
  } catch {}
}

// Hanya saham yang datanya sudah termuat.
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
    const msg = state.ihsgError ? `Gagal memuat IHSG: ${state.ihsgError}` : "Memuat data IHSG...";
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
    html += `<text x="${W - 8}" y="${gy + 3.5}" text-anchor="end" fill="#64748B" font-size="10" font-family="Inter,sans-serif">${fmtNum(Math.round(val))}</text>`;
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
    html += `<text x="${lx}" y="${H - 6}" fill="#64748B" font-size="${isNarrow ? 9.5 : 10}">${lbl}</text>`;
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
    <div class="ohlc-item"><div class="k">ASING NET <span class="badge badge-amber" title="Yahoo tidak menyediakan data asing">Simulasi</span></div><div class="v pos tnum">${ds.foreign}</div></div>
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
  document.getElementById("toggleMa20Btn").classList.toggle("off", !state.showMa20);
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
  return `<svg class="wl-spark" viewBox="0 0 ${w} ${h}">
    <path d="${dArea}" fill="${positive ? "rgba(16,185,129,0.16)" : "rgba(244,63,94,0.16)"}"/>
    <path d="${dLine}" fill="none" stroke="${col}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${Math.min(w - 2.5, last[0])}" cy="${last[1]}" r="2.5" fill="${col}"/>
  </svg>`;
}

// === WATCHLIST RENDERING ===
function getWatchlistItems() {
  let items = state.watchlistTickers.map(findStock).filter(Boolean);
  if (state.wlGroup !== "Utama") {
    items = items.filter((s) => s.group === state.wlGroup);
  }
  if (state.wlSort === "chg_desc") items.sort((a, b) => b.chgPct - a.chgPct);
  else if (state.wlSort === "price_desc") items.sort((a, b) => b.price - a.price);
  else items.sort((a, b) => a.ticker.localeCompare(b.ticker));
  return items;
}

function renderWatchlist() {
  const allWl = state.watchlistTickers.map(findStock).filter(Boolean);
  const groups = ["Utama", "Blue Chip", "Swing", "Dividen"];
  const tabsHtml = groups.map((g) => {
    const label = g === "Utama" ? `Utama (${allWl.length})` : g;
    return `<button class="pill-tab ${state.wlGroup === g ? "active" : ""}" data-group="${g}">${label}</button>`;
  }).join("");
  document.getElementById("wlGroupTabs").innerHTML = tabsHtml;
  document.getElementById("wlFullGroupTabs").innerHTML = tabsHtml;

  document.querySelectorAll("#wlGroupTabs .pill-tab, #wlFullGroupTabs .pill-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.wlGroup = btn.dataset.group;
      renderWatchlist();
      renderFullWatchlist();
    });
  });

  const items = getWatchlistItems();
  const upCount = items.filter((s) => s.chgPct >= 0).length;
  const downCount = items.length - upCount;
  document.getElementById("wlSummaryStats").textContent = `${upCount} Naik • ${downCount} Turun`;
  document.getElementById("navWatchlistCount").textContent = allWl.length;

  const listEl = document.getElementById("wlListContainer");
  const status = dataStatusHtml();
  if (status) { listEl.innerHTML = `<div style="padding:28px 12px;text-align:center;color:var(--text-3);font-size:12px;">${status}</div>`; return; }
  if (items.length === 0) {
    listEl.innerHTML = `<div style="padding:28px 12px;text-align:center;color:var(--text-3);font-size:12px;">Belum ada saham di grup <strong>${state.wlGroup}</strong>. Klik <strong>+ Tambah</strong> untuk menambahkan.</div>`;
    return;
  }

  listEl.innerHTML = items.map((item) => {
    const pos = item.chgPct >= 0;
    return `<div class="wl-row ${state.selectedTicker === item.ticker ? "selected" : ""}" onclick="selectWatchStock('${item.ticker}')">
      <div class="avatar-circle" style="background:${item.avatarBg};width:34px;height:34px;">${item.ticker.slice(0, 2)}</div>
      <div class="wl-info">
        <div class="wl-ticker-line">
          <strong style="font-size:13.5px;">${item.ticker}</strong>
          <span class="wl-tag ${item.tag === "HOT" ? "hot" : ""}">${item.tag}</span>
        </div>
        <div class="stock-name" style="max-width:120px;">${item.name}</div>
      </div>
      ${sparkSvg(item.spark, pos)}
      <div class="wl-price-col">
        <div class="wl-price tnum">${fmtNum(item.price)}</div>
        <span class="wl-chg-pill tnum ${pos ? "badge-green" : "badge-red"}">${fmtPct(item.chgPct)}</span>
        <button class="wl-remove" title="Hapus dari Watchlist" onclick="event.stopPropagation();toggleWatchlist('${item.ticker}')">✕</button>
      </div>
    </div>`;
  }).join("");
}

function renderFullWatchlist() {
  const items = getWatchlistItems();
  const tbody = document.getElementById("wlFullTableBody");
  const status = dataStatusHtml() || (items.length ? "" : "Belum ada saham di grup ini.");
  if (status) { tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-3);padding:24px;">${status}</td></tr>`; return; }
  tbody.innerHTML = items.map((s) => {
    const pos = s.chgPct >= 0;
    return `<tr>
      <td><div class="stock-cell"><div class="avatar-circle" style="background:${s.avatarBg}">${s.ticker.slice(0,2)}</div><div><div class="stock-ticker">${s.ticker}</div><div class="stock-name">${s.name}</div></div></div></td>
      <td><span class="badge badge-muted">${s.group}</span></td>
      <td style="text-align:center">${sparkSvg(s.spark, pos, 74, 26)}</td>
      <td class="tnum" style="text-align:right;font-weight:700">${fmtNum(s.price)}</td>
      <td style="text-align:right"><span class="badge ${pos ? "badge-green" : "badge-red"} tnum">${fmtPct(s.chgPct)}</span></td>
      <td class="tnum" style="text-align:center;color:var(--text-2)">${fmtNum(s.rsi, 1)}</td>
      <td style="text-align:center"><button class="btn btn-secondary" style="height:26px;padding:0 10px;font-size:10.5px;" onclick="toggleWatchlist('${s.ticker}')">Hapus</button></td>
    </tr>`;
  }).join("");
}

function selectWatchStock(ticker) {
  state.selectedTicker = ticker;
  const st = findStock(ticker);
  renderWatchlist();
  if (st) showToast(`${st.ticker} (${st.name}): Rp ${fmtNum(st.price)} (${fmtPct(st.chgPct)}) • RSI ${fmtNum(st.rsi, 1)}`);
}

function toggleWatchlist(ticker) {
  const idx = state.watchlistTickers.indexOf(ticker);
  if (idx >= 0) {
    state.watchlistTickers.splice(idx, 1);
    showToast(`${ticker} dihapus dari Watchlist`);
  } else {
    state.watchlistTickers.unshift(ticker);
    showToast(`${ticker} ditambahkan ke Watchlist`);
  }
  saveState();
  renderWatchlist();
  renderDashScanner();
  if (state.view === "scanner") renderStudioGrid();
  if (state.view === "watchlist") renderFullWatchlist();
}

document.getElementById("wlSortSelect").addEventListener("change", (e) => {
  state.wlSort = e.target.value;
  renderWatchlist();
  renderFullWatchlist();
});

// === SCANNERS ===
function getScannerPresets() {
  const base = [
    { id: "breakout", label: "Breakout Vol", filter: (s) => s.breakout || (s.volRatio >= 1.9 && s.chgPct >= 2.0) },
    { id: "goldencross", label: "Golden Cross", filter: (s) => s.golden },
    { id: "foreign", label: "Foreign Flow (Simulasi)", filter: (s) => s.foreignNum >= 50 },
    { id: "oversold", label: "RSI Oversold", filter: (s) => s.rsi < 35 },
    { id: "gainer", label: "Top Gainer", filter: (s) => s.chgPct >= 2.5 },
  ];
  const custom = state.customScanners.map((cs) => ({
    id: cs.id,
    label: cs.name,
    filter: (s) => s.volRatio >= cs.minVol && s.rsi <= cs.maxRsi && s.chgPct >= cs.minChg,
  }));
  return [...base, ...custom];
}

function badgeClassFor(sigType) {
  const map = { green: "badge-green", blue: "badge-blue", violet: "badge-violet", amber: "badge-amber", cyan: "badge-cyan" };
  return map[sigType] || "badge-muted";
}

function renderDashScanner() {
  const presets = getScannerPresets();
  const all = getAllStocks();
  document.getElementById("dashScannerTabs").innerHTML = presets.map((p) => {
    const count = all.filter(p.filter).length;
    return `<button class="pill-tab ${state.scannerTab === p.id ? "active" : ""}" data-scan="${p.id}">${p.label} (${count})</button>`;
  }).join("");

  document.querySelectorAll("#dashScannerTabs .pill-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.scannerTab = btn.dataset.scan;
      renderDashScanner();
    });
  });

  const active = presets.find((p) => p.id === state.scannerTab) || presets[0];
  const rows = all.filter(active.filter).slice(0, 6);
  document.getElementById("navScannerCount").textContent = rows.length;

  const tbody = document.getElementById("dashScannerBody");
  if (rows.length === 0) {
    const msg = dataStatusHtml() || "Tidak ada emiten yang cocok dengan kriteria scanner ini.";
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-3);padding:24px;">${msg}</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((r) => {
    const inWl = state.watchlistTickers.includes(r.ticker);
    const pos = r.chgPct >= 0;
    const barW = Math.min(100, Math.round((r.volRatio / 3.6) * 100));
    return `<tr>
      <td><div class="stock-cell"><div class="avatar-circle" style="background:${r.avatarBg};width:30px;height:30px;">${r.ticker.slice(0,2)}</div><div><div class="stock-ticker">${r.ticker}</div><div class="stock-name">${r.name}</div></div></div></td>
      <td class="tnum" style="text-align:right;font-weight:700;">${fmtNum(r.price)}</td>
      <td style="text-align:right;"><span class="badge ${pos ? "badge-green" : "badge-red"} tnum">${fmtPct(r.chgPct)}</span></td>
      <td><div class="vol-cell"><span class="tnum" style="font-size:12px;font-weight:700;">${fmtNum(r.volRatio, 1)}x</span><div class="bar-track"><div class="bar-fill" style="width:${barW}%"></div></div></div></td>
      <td class="tnum" style="text-align:center;color:var(--text-2);font-weight:600;">${fmtNum(r.rsi, 1)}</td>
      <td><span class="badge ${badgeClassFor(r.sigType)}">${r.signal}</span></td>
      <td style="text-align:center;"><button class="star-btn ${inWl ? "active" : ""}" onclick="toggleWatchlist('${r.ticker}')" title="${inWl ? "Hapus dari Watchlist" : "Tambah ke Watchlist"}">${inWl ? "★" : "☆"}</button></td>
    </tr>`;
  }).join("");
}

// === MULTI-SCANNER STUDIO ===
function applyStudioFilters(stocks) {
  return stocks.filter((s) => {
    if (state.studioFilters.has("price200") && s.price < 200) return false;
    if (state.studioFilters.has("val10b") && s.value < 10e9) return false;
    if (state.studioFilters.has("vol15") && s.volRatio < 1.5) return false;
    if (state.studioFilters.has("syariah") && !s.syariah) return false;
    return true;
  });
}

function renderStudioGrid() {
  const basePool = applyStudioFilters(getAllStocks());
  const panels = [
    {
      title: "Breakout Volume & Momentum",
      sub: "Vol > 2,0x Rata20 atau Close > High 20 Hari",
      badgeCls: "badge-green",
      metricLbl: "VOL RATIO",
      mode: "bar",
      barCol: "var(--green)",
      rows: [...basePool].filter((s) => s.breakout || s.volRatio >= 2.0).sort((a, b) => b.volRatio - a.volRatio).slice(0, 4),
      getMetric: (r) => ({ txt: `${fmtNum(r.volRatio, 1)}x`, pct: Math.min(100, (r.volRatio / 3.6) * 100), col: "var(--green-bright)" }),
    },
    {
      title: "Foreign Net Buy (Simulasi)",
      sub: "Angka contoh: Yahoo tidak menyediakan data asing",
      badgeCls: "badge-blue",
      metricLbl: "NET BUY",
      mode: "bar",
      barCol: "var(--blue)",
      rows: [...basePool].filter((s) => s.foreignNum >= 50).sort((a, b) => b.foreignNum - a.foreignNum).slice(0, 4),
      getMetric: (r) => ({ txt: r.foreign, pct: Math.min(100, (r.foreignNum / 320) * 100), col: "var(--blue-light)" }),
    },
    {
      title: "Oversold Rebound (RSI < 32)",
      sub: "RSI(14) < 32 dari data harian",
      badgeCls: "badge-amber",
      metricLbl: "RSI (14)",
      mode: "bar",
      barCol: "var(--amber)",
      rows: basePool.filter((s) => s.rsi < 32).slice(0, 4),
      getMetric: (r) => ({ txt: fmtNum(r.rsi, 1), pct: Math.min(100, r.rsi), col: "var(--amber)" }),
    },
    {
      title: "Golden Cross EMA 9 / EMA 21",
      sub: "EMA 9 Memotong Ke Atas EMA 21 • Konfirmasi Tren",
      badgeCls: "badge-violet",
      metricLbl: "TREN 10D",
      mode: "spark",
      rows: basePool.filter((s) => s.golden).slice(0, 4),
    },
  ];

  document.getElementById("studioGrid").innerHTML = panels.map((p) => {
    const rowsHtml = p.rows.length === 0
      ? `<div style="padding:26px;text-align:center;color:var(--text-3);">${dataStatusHtml() || "Tidak ada emiten lolos filter aktif."}</div>`
      : p.rows.map((r) => {
          const pos = r.chgPct >= 0;
          const inWl = state.watchlistTickers.includes(r.ticker);
          let midCell = "";
          if (p.mode === "bar") {
            const m = p.getMetric(r);
            midCell = `<div class="vol-cell"><span class="tnum" style="font-size:11.5px;font-weight:700;color:${m.col};">${m.txt}</span><div class="bar-track" style="width:90px;"><div class="bar-fill" style="width:${Math.max(10, m.pct)}%;background:${p.barCol};"></div></div></div>`;
          } else {
            midCell = `<div style="display:flex;justify-content:center;">${sparkSvg(r.spark, pos, 80, 26)}</div>`;
          }
          return `<div class="studio-row">
            <div class="stock-cell"><div class="avatar-circle" style="background:${r.avatarBg}">${r.ticker.slice(0,2)}</div><div><div class="stock-ticker">${r.ticker}</div><div class="stock-name">${r.name}</div></div></div>
            ${midCell}
            <div class="tnum" style="text-align:right;font-weight:700;font-size:13px;">${fmtNum(r.price)}</div>
            <div style="text-align:right;"><span class="badge ${pos ? "badge-green" : "badge-red"} tnum">${fmtPct(r.chgPct)}</span></div>
            <div style="text-align:center;"><button class="star-btn ${inWl ? "active" : ""}" onclick="toggleWatchlist('${r.ticker}')">${inWl ? "★" : "☆"}</button></div>
          </div>`;
        }).join("");

    return `<div class="card">
      <div class="card-header">
        <div>
          <h3 style="font-size:15.5px;font-weight:700;">${p.title}</h3>
          <p style="font-size:11px;color:var(--text-3);margin-top:2px;">${p.sub}</p>
        </div>
        <span class="badge ${p.badgeCls} tnum">${p.rows.length} Saham</span>
      </div>
      <div class="studio-subhead">
        <span>EMITEN</span>
        <span style="text-align:center">${p.metricLbl}</span>
        <span style="text-align:right">HARGA</span>
        <span style="text-align:right">PERUBAHAN</span>
        <span></span>
      </div>
      <div>${rowsHtml}</div>
    </div>`;
  }).join("");
}

document.querySelectorAll(".filter-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    const k = chip.dataset.filter;
    if (state.studioFilters.has(k)) state.studioFilters.delete(k);
    else state.studioFilters.add(k);
    chip.classList.toggle("active", state.studioFilters.has(k));
    renderStudioGrid();
  });
});

function resetStudioFilters() {
  state.studioFilters = new Set(["price200", "val10b", "vol15"]);
  document.querySelectorAll(".filter-chip").forEach((c) => {
    c.classList.toggle("active", state.studioFilters.has(c.dataset.filter));
  });
  renderStudioGrid();
  showToast("Kriteria filter direset ke default");
}

// === GLOBAL SEARCH ===
const searchInput = document.getElementById("globalSearch");
const searchDrop = document.getElementById("searchDropdown");

searchInput.addEventListener("input", () => {
  const q = searchInput.value.trim().toUpperCase();
  if (!q) { searchDrop.classList.remove("open"); return; }
  const hits = getAllStocks().filter((s) => s.ticker.includes(q) || s.name.toUpperCase().includes(q)).slice(0, 6);
  if (hits.length === 0) {
    searchDrop.innerHTML = `<div style="padding:12px;color:var(--text-3);font-size:12px;">Emiten "${q}" tidak ditemukan.</div>`;
  } else {
    searchDrop.innerHTML = hits.map((h) => {
      const inWl = state.watchlistTickers.includes(h.ticker);
      return `<div class="search-hit" onclick="toggleWatchlist('${h.ticker}');searchDrop.classList.remove('open');searchInput.value='';">
        <div style="display:flex;align-items:center;gap:10px;">
          <div class="avatar-circle" style="background:${h.avatarBg};width:26px;height:26px;font-size:9.5px;">${h.ticker.slice(0,2)}</div>
          <div><strong style="font-size:12.5px;">${h.ticker}</strong> <span style="color:var(--text-3);font-size:11px;">${h.name}</span></div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="tnum" style="font-weight:700;">${fmtNum(h.price)}</span>
          <span class="badge ${h.chgPct >= 0 ? "badge-green" : "badge-red"} tnum">${fmtPct(h.chgPct)}</span>
          <span class="badge ${inWl ? "badge-amber" : "badge-blue"}">${inWl ? "★ Di Watchlist" : "+ Watch"}</span>
        </div>
      </div>`;
    }).join("");
  }
  searchDrop.classList.add("open");
});

document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-wrap")) searchDrop.classList.remove("open");
});

document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    searchInput.focus();
  } else if (e.key === "Escape") {
    closeModals();
    searchDrop.classList.remove("open");
  }
});

// === MODALS ===
function openAddModal() {
  const picksEl = document.getElementById("quickPickContainer");
  picksEl.innerHTML = getAllStocks().slice(0, 14).map((s) => {
    const added = state.watchlistTickers.includes(s.ticker);
    return `<button type="button" class="pick-chip ${added ? "added" : ""}" onclick="toggleWatchlist('${s.ticker}');openAddModal();">${s.ticker} ${added ? "✓" : "+"}</button>`;
  }).join("");
  document.getElementById("addWatchlistModal").classList.add("open");
}

function openScannerModal() {
  document.getElementById("addScannerModal").classList.add("open");
}

function closeModals() {
  document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.remove("open"));
}

document.querySelectorAll(".modal-backdrop").forEach((m) => {
  m.addEventListener("click", (e) => { if (e.target === m) closeModals(); });
});

document.getElementById("customWatchlistForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const ticker = document.getElementById("customTicker").value.trim().toUpperCase();
  const group = document.getElementById("customGroup").value;
  if (!/^[A-Z]{4}$/.test(ticker)) { showToast("Kode saham harus 4 huruf, mis. BBNI"); return; }
  const submitBtn = e.target.querySelector("[type=submit]");
  if (!findStock(ticker)) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Mengambil data...";
    const meta = { ticker, name: ticker, group, tag: "IDX", avatarBg: "#2563EB", syariah: false };
    try {
      const chart = await fetchChart(`${ticker}.JK`, "3mo", "1d");
      meta.name = chart.meta.shortName || ticker;
      buildStock(meta, chart);
      state.extraStocks[ticker] = meta;
    } catch {
      showToast(`${ticker} tidak ditemukan di Yahoo Finance`);
      return;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Simpan ke Watchlist";
    }
  }
  if (!state.watchlistTickers.includes(ticker)) state.watchlistTickers.unshift(ticker);
  saveState();
  renderWatchlist();
  renderDashScanner();
  closeModals();
  e.target.reset();
  showToast(`${ticker} berhasil ditambahkan ke Watchlist (${group})`);
});

document.getElementById("customScannerForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = document.getElementById("scanNameInput").value.trim();
  const minVol = parseFloat(document.getElementById("scanMinVol").value) || 1.5;
  const maxRsi = parseFloat(document.getElementById("scanMaxRsi").value) || 65;
  const minChg = parseFloat(document.getElementById("scanMinChg").value) || 0;
  const id = `custom_${Date.now()}`;
  state.customScanners.push({ id, name, minVol, maxRsi, minChg });
  state.scannerTab = id;
  saveState();
  renderDashScanner();
  closeModals();
  e.target.reset();
  switchView("dashboard");
  showToast(`Scanner "${name}" aktif!`);
});

// === DATA LOADING, AUTO REFRESH & CLOCK ===
state.loading = true;
state.loadError = null;

// Pesan loading/error bila belum ada satu pun saham termuat; "" bila data siap.
function dataStatusHtml() {
  if (getAllStocks().length) return "";
  if (state.loading) return "Memuat data pasar dari Yahoo Finance...";
  return `Gagal memuat data pasar (${state.loadError || "tidak ada data"}). <button class="btn btn-secondary" style="height:26px;padding:0 10px;font-size:11px;margin-left:6px;" onclick="refreshAll()">Coba lagi</button>`;
}

const fmtTime = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "long" });

async function refreshTopTickers() {
  const pills = [["^JKSE", "topIhsgVal", "topIhsgChg", 2], ["^JKLQ45", "topLq45Val", "topLq45Chg", 2], ["IDR=X", "topUsdVal", "topUsdChg", 0]];
  await Promise.all(pills.map(async ([sym, valId, chgId, dec]) => {
    try {
      const { meta } = await fetchChart(sym, "5d", "1d");
      const pct = meta.regularMarketChangePercent ?? 0;
      document.getElementById(valId).textContent = fmtNum(meta.regularMarketPrice, dec);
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
  const failed = await loadStocks(metas);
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
  if (asOf) document.getElementById("dataAsOf").textContent = `Data per ${fmtTime.format(asOf)} WIB`;
  renderWatchlist();
  renderDashScanner();
  if (state.view === "scanner") renderStudioGrid();
  if (state.view === "watchlist") renderFullWatchlist();
  refreshing = false;
}

document.getElementById("simToggleBtn").addEventListener("click", () => {
  state.simLive = !state.simLive;
  document.getElementById("simToggleBtn").classList.toggle("on", state.simLive);
  showToast(state.simLive ? "Refresh otomatis tiap 60 detik aktif" : "Refresh otomatis dijeda");
});

let lastRefresh = Date.now();
function tickMarket() {
  document.getElementById("sidebarClock").textContent = `${fmtTime.format(new Date())} WIB`;
  if (state.simLive && Date.now() - lastRefresh >= 60_000) {
    lastRefresh = Date.now();
    refreshAll();
  }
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
const urlParams = new URLSearchParams(window.location.search);
const initialView = urlParams.get("view") || (window.location.hash ? window.location.hash.slice(1) : "");
if (["dashboard", "watchlist", "ihsg", "scanner", "portofolio"].includes(initialView)) {
  switchView(initialView);
}
renderIHSGChart(null);
refreshAll();
tickMarket();
setInterval(tickMarket, 1000);
