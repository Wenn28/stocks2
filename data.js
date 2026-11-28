// === DATA PASAR ASLI (Yahoo Finance lewat /api/chart, tidak resmi, tertunda ~10 menit) ===
// Metadata statis saja. Harga, perubahan, vol ratio, RSI, sinyal dihitung dari data harian Yahoo.
// foreignNum/foreign = SIMULASI: Yahoo tidak punya data asing, ditandai "Simulasi" di UI.
const IDX_UNIVERSE = [
  { ticker: "BBCA", name: "Bank Central Asia", group: "Blue Chip", tag: "LQ45", avatarBg: "#1D4ED8", syariah: false, foreignNum: 312 },
  { ticker: "BBRI", name: "Bank Rakyat Indo.", group: "Blue Chip", tag: "LQ45", avatarBg: "#0284C7", syariah: false, foreignNum: 185 },
  { ticker: "BMRI", name: "Bank Mandiri", group: "Blue Chip", tag: "LQ45", avatarBg: "#2563EB", syariah: false, foreignNum: 248 },
  { ticker: "TLKM", name: "Telkom Indonesia", group: "Dividen", tag: "LQ45", avatarBg: "#DC2626", syariah: true, foreignNum: -42 },
  { ticker: "ASII", name: "Astra International", group: "Dividen", tag: "LQ45", avatarBg: "#0D9488", syariah: true, foreignNum: 94 },
  { ticker: "BREN", name: "Barito Renewables", group: "Swing", tag: "IDX", avatarBg: "#D97706", syariah: true, foreignNum: 118 },
  { ticker: "GOTO", name: "GoTo Gojek", group: "Swing", tag: "IDX", avatarBg: "#059669", syariah: true, foreignNum: -19 },
  { ticker: "ANTM", name: "Aneka Tambang", group: "Swing", tag: "LQ45", avatarBg: "#7C3AED", syariah: true, foreignNum: 64 },
  { ticker: "AMMN", name: "Amman Mineral", group: "Swing", tag: "LQ45", avatarBg: "#0891B2", syariah: true, foreignNum: 88 },
  { ticker: "ADRO", name: "Alamtri Resources", group: "Dividen", tag: "LQ45", avatarBg: "#059669", syariah: true, foreignNum: 76 },
  { ticker: "PGAS", name: "Perusahaan Gas", group: "Dividen", tag: "LQ45", avatarBg: "#4F46E5", syariah: true, foreignNum: 41 },
  { ticker: "PTRO", name: "Petrosea Tbk", group: "Swing", tag: "IDX", avatarBg: "#0D9488", syariah: true, foreignNum: 53 },
  { ticker: "CUAN", name: "Petrindo Jaya Kreasi", group: "Swing", tag: "IDX", avatarBg: "#2563EB", syariah: true, foreignNum: 47 },
  { ticker: "UNVR", name: "Unilever Indonesia", group: "Dividen", tag: "LQ45", avatarBg: "#4F46E5", syariah: true, foreignNum: -15 },
  { ticker: "ICBP", name: "Indofood CBP", group: "Blue Chip", tag: "LQ45", avatarBg: "#059669", syariah: true, foreignNum: 29 },
  { ticker: "KLBF", name: "Kalbe Farma", group: "Blue Chip", tag: "LQ45", avatarBg: "#0891B2", syariah: true, foreignNum: 22 },
  { ticker: "MDKA", name: "Merdeka Copper Gold", group: "Swing", tag: "LQ45", avatarBg: "#D97706", syariah: true, foreignNum: 38 },
  { ticker: "BBNI", name: "Bank Negara Indonesia", group: "Blue Chip", tag: "LQ45", avatarBg: "#EA580C", syariah: false, foreignNum: 112 },
];

const DEFAULT_WL_TICKERS = ["BBCA", "BBRI", "BMRI", "TLKM", "ASII", "BREN", "GOTO", "ANTM"];

// Timeframe IHSG -> parameter Yahoo. Asing net per timeframe = SIMULASI.
const IHSG_TF = {
  "1D": { range: "1d", interval: "5m", fmt: { hour: "2-digit", minute: "2-digit" }, foreign: "+Rp 642 M" },
  "1W": { range: "5d", interval: "30m", fmt: { weekday: "short", hour: "2-digit" }, foreign: "+Rp 2,18 T" },
  "1M": { range: "1mo", interval: "1d", fmt: { day: "2-digit", month: "short" }, foreign: "+Rp 5,64 T" },
  "3M": { range: "3mo", interval: "1d", fmt: { day: "2-digit", month: "short" }, foreign: "+Rp 11,2 T" },
  "1Y": { range: "1y", interval: "1wk", fmt: { month: "short", year: "2-digit" }, foreign: "+Rp 18,9 T" },
  "YTD": { range: "ytd", interval: "1d", fmt: { day: "2-digit", month: "short" }, foreign: "+Rp 14,3 T" },
};
const IHSG_DATASETS = {}; // diisi loadIhsg(tf)

async function fetchChart(symbol, range, interval) {
  const r = await fetch(`/api/chart?s=${encodeURIComponent(symbol)}&range=${range}&interval=${interval}`);
  if (!r.ok) throw new Error(`${symbol}: HTTP ${r.status}`);
  const res = (await r.json()).chart?.result?.[0];
  if (!res?.timestamp) throw new Error(`${symbol}: data kosong`);
  const q = res.indicators.quote[0];
  const bars = res.timestamp
    .map((t, i) => ({ t: t * 1000, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] ?? 0 }))
    .filter((b) => b.c != null && b.o != null);
  return { meta: res.meta, bars };
}

const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;

function ema(values, n) {
  const k = 2 / (n + 1), out = [values[0]];
  for (let i = 1; i < values.length; i++) out.push(values[i] * k + out[i - 1] * (1 - k));
  return out;
}

// RSI Wilder. null bila kurang dari n+1 data.
function rsi(closes, n = 14) {
  if (closes.length <= n) return null;
  let up = 0, dn = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) up += d; else dn -= d;
  }
  up /= n; dn /= n;
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    up = (up * (n - 1) + Math.max(d, 0)) / n;
    dn = (dn * (n - 1) + Math.max(-d, 0)) / n;
  }
  return dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
}

// EMA9 memotong ke atas EMA21 dalam `within` bar terakhir.
function goldenCross(closes, within = 5) {
  if (closes.length < 22) return false;
  const e9 = ema(closes, 9), e21 = ema(closes, 21), n = closes.length;
  for (let i = Math.max(1, n - within); i < n; i++) {
    if (e9[i - 1] <= e21[i - 1] && e9[i] > e21[i]) return true;
  }
  return false;
}

// Gabungkan metadata + bar harian 3 bulan jadi baris saham untuk UI.
function buildStock(meta, { meta: ym, bars }) {
  const closes = bars.map((b) => b.c);
  const n = bars.length;
  const price = ym.regularMarketPrice ?? closes[n - 1];
  const prev = closes[n - 2] ?? price;
  const volToday = ym.regularMarketVolume ?? bars[n - 1].v;
  const prior = bars.slice(-21, -1);
  // shortcut: rata-rata 20 hari penuh tanpa koreksi jam sesi, jadi vol ratio rendah di pagi hari; pakai profil volume (lihat proyek Saham) bila perlu akurat
  const volRatio = prior.length ? volToday / (avg(prior.map((b) => b.v)) || 1) : 0;
  const breakout = prior.length >= 20 && price > Math.max(...prior.map((b) => b.h));
  const golden = goldenCross(closes);
  const r = rsi(closes) ?? 50;
  const ma20 = avg(closes.slice(-20));
  let signal = price >= ma20 ? ["Di atas MA20", "cyan"] : ["Di bawah MA20", "muted"];
  if (r < 30) signal = ["RSI Oversold", "amber"];
  if (volRatio >= 2) signal = ["Volume Spike", "blue"];
  if (golden) signal = ["Golden Cross", "violet"];
  if (breakout) signal = ["Breakout Resisten", "green"];
  return Object.assign(meta, {
    price,
    chgPct: ym.regularMarketChangePercent ?? ((price - prev) / prev) * 100,
    volRatio, rsi: r, breakout, golden,
    value: price * volToday,
    spark: closes.slice(-10),
    signal: signal[0], sigType: signal[1],
    foreign: meta.foreignNum == null ? "-" : `${meta.foreignNum >= 0 ? "+" : "-"}Rp ${Math.abs(meta.foreignNum)} M`,
    asOf: ym.regularMarketTime * 1000,
  });
}

// Ambil banyak saham, maks 4 paralel. Kembalikan daftar kode yang gagal.
async function loadStocks(metas) {
  const failed = [], queue = [...metas];
  const worker = async () => {
    for (let m; (m = queue.shift()); ) {
      try { buildStock(m, await fetchChart(`${m.ticker}.JK`, "3mo", "1d")); }
      catch { failed.push(m.ticker); }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return failed;
}

function buildIhsg({ meta, bars }, tf) {
  const cfg = IHSG_TF[tf];
  const fmt = new Intl.DateTimeFormat("id-ID", { ...cfg.fmt, timeZone: "Asia/Jakarta" });
  const series = bars.map((b) => b.c);
  // shortcut: MA20 memakai jendela parsial di 19 titik pertama; ambil data ekstra bila garis awal harus tepat
  const ma20 = series.map((_, i) => avg(series.slice(Math.max(0, i - 19), i + 1)));
  const times = bars.map((b) => fmt.format(b.t));
  const step = Math.max(1, Math.round((times.length - 1) / 6));
  return {
    prevClose: meta.chartPreviousClose ?? bars[0].o,
    open: bars[0].o,
    high: Math.max(...bars.map((b) => b.h)),
    low: Math.min(...bars.map((b) => b.l)),
    volume: bars.reduce((s, b) => s + b.v, 0),
    foreign: cfg.foreign,
    labels: times.filter((_, i) => i % step === 0),
    times, series, ma20,
    opens: bars.map((b) => b.o), highs: bars.map((b) => b.h), lows: bars.map((b) => b.l),
    vols: bars.map((b) => b.v),
    asOf: meta.regularMarketTime * 1000,
  };
}

async function loadIhsg(tf) {
  const cfg = IHSG_TF[tf];
  IHSG_DATASETS[tf] = buildIhsg(await fetchChart("^JKSE", cfg.range, cfg.interval), tf);
}

if (typeof module !== "undefined") module.exports = { rsi, ema, goldenCross, buildStock, buildIhsg };
