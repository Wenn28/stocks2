// === DATA PASAR (PENGEMBANGAN) ===
// Harga dan volume: Yahoo Finance lewat /api/chart, hanya untuk pengembangan lokal (ADR 0002).
// Data asing dan broker: DATA CONTOH buatan generator di bawah, sampai lisensi IDX ada.
// shortcut: universe 18 Emiten, bukan semua Emiten tercatat; ganti dengan daftar IDX saat data berlisensi tersedia
const IDX_UNIVERSE = [
  { ticker: "BBCA", name: "Bank Central Asia", avatarBg: "#1D4ED8" },
  { ticker: "BBRI", name: "Bank Rakyat Indonesia", avatarBg: "#0284C7" },
  { ticker: "BMRI", name: "Bank Mandiri", avatarBg: "#2563EB" },
  { ticker: "TLKM", name: "Telkom Indonesia", avatarBg: "#DC2626" },
  { ticker: "ASII", name: "Astra International", avatarBg: "#0D9488" },
  { ticker: "BREN", name: "Barito Renewables", avatarBg: "#D97706" },
  { ticker: "GOTO", name: "GoTo Gojek Tokopedia", avatarBg: "#059669" },
  { ticker: "ANTM", name: "Aneka Tambang", avatarBg: "#7C3AED" },
  { ticker: "AMMN", name: "Amman Mineral", avatarBg: "#0891B2" },
  { ticker: "ADRO", name: "Alamtri Resources", avatarBg: "#059669" },
  { ticker: "PGAS", name: "Perusahaan Gas Negara", avatarBg: "#4F46E5" },
  { ticker: "PTRO", name: "Petrosea", avatarBg: "#0D9488" },
  { ticker: "CUAN", name: "Petrindo Jaya Kreasi", avatarBg: "#2563EB" },
  { ticker: "UNVR", name: "Unilever Indonesia", avatarBg: "#4F46E5" },
  { ticker: "ICBP", name: "Indofood CBP", avatarBg: "#059669" },
  { ticker: "KLBF", name: "Kalbe Farma", avatarBg: "#0891B2" },
  { ticker: "MDKA", name: "Merdeka Copper Gold", avatarBg: "#D97706" },
  { ticker: "BBNI", name: "Bank Negara Indonesia", avatarBg: "#EA580C" },
];

const DEFAULT_WL_TICKERS = ["BBCA", "BBRI", "BMRI", "TLKM", "ASII", "BREN", "GOTO", "ANTM"];

// Timeframe IHSG -> parameter Yahoo.
const IHSG_TF = {
  "1D": { range: "1d", interval: "5m", fmt: { hour: "2-digit", minute: "2-digit" } },
  "1W": { range: "5d", interval: "30m", fmt: { weekday: "short", hour: "2-digit" } },
  "1M": { range: "1mo", interval: "1d", fmt: { day: "2-digit", month: "short" } },
  "3M": { range: "3mo", interval: "1d", fmt: { day: "2-digit", month: "short" } },
  "1Y": { range: "1y", interval: "1wk", fmt: { month: "short", year: "2-digit" } },
  "YTD": { range: "ytd", interval: "1d", fmt: { day: "2-digit", month: "short" } },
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
const sum = (a) => a.reduce((s, x) => s + x, 0);

// Rata-rata terpangkas: buang 10% tertinggi dan 10% terendah (GLOSSARY: Baseline 20 Hari).
function trimmedMean(values) {
  const s = [...values].sort((a, b) => a - b), k = Math.floor(s.length * 0.1);
  return avg(s.slice(k, s.length - k));
}

// RVOL hari ke-i = Volume Harian / Baseline 20 Hari sebelumnya. null bila riwayat < 20 hari.
function rvolAt(bars, i) {
  if (i < 20) return null;
  const base = trimmedMean(bars.slice(i - 20, i).map((b) => b.v));
  return base > 0 ? bars[i].v / base : null;
}

// === DATA CONTOH ASING & BROKER ===
const SAMPLE_BROKERS = ["YP", "CC", "PD", "BK", "AK", "ZP"];

function seededRandom(seed) {
  let x = 0;
  for (const ch of seed) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Net lembar per hari (positif = net buy). Deterministik per kode Emiten. Bukan data asli.
function sampleFlow(ticker, bars) {
  const rnd = seededRandom(ticker);
  const drift = () => (rnd() - 0.5) * 0.08; // kecenderungan tiap pihak, supaya ada rangkaian beli/jual beruntun
  const asingBias = drift();
  const brokerBias = Object.fromEntries(SAMPLE_BROKERS.map((b) => [b, drift()]));
  const asing = bars.map((b) => Math.round(b.v * (asingBias + (rnd() - 0.5) * 0.3)));
  const broker = {};
  for (const code of SAMPLE_BROKERS) {
    broker[code] = bars.map((b) => {
      const lots = Math.round(b.v * (brokerBias[code] + (rnd() - 0.5) * 0.25));
      return { lots, value: lots * b.c * (0.99 + rnd() * 0.02) };
    });
  }
  return { asing, broker };
}

// Harga Rata-rata Broker: nilai bersih / lembar bersih selama 20 hari bursa sampai hari ke-i.
function brokerAvgPrice(days, i) {
  const w = days.slice(Math.max(0, i - 19), i + 1);
  const lots = sum(w.map((d) => d.lots));
  return lots === 0 ? null : sum(w.map((d) => d.value)) / lots;
}

const allSigns = (arr, sign) => arr.every((x) => Math.sign(x) === sign);

// === SCANNER ===
// test(ctx, i) -> false, true, atau { broker } untuk Scanner berbasis Broker.
// sample: true bila memakai data contoh (probabilitas tidak dihitung).
const SCANNERS = [
  {
    id: "lonjakan", name: "Lonjakan Volume", rule: "RVOL ≥ 3,5 dan nilai transaksi ≥ Rp5 miliar",
    test: ({ bars }, i) => (rvolAt(bars, i) ?? 0) >= 3.5 && bars[i].c * bars[i].v >= 5e9,
  },
  {
    id: "spring", name: "Spring", rule: "Tembus support 20 hari, lalu close kembali di atasnya",
    test: ({ bars }, i) => {
      if (i < 21) return false;
      const sup = (k) => Math.min(...bars.slice(k - 20, k).map((b) => b.l));
      const s = sup(i), sPrev = sup(i - 1);
      return (bars[i].l < s && bars[i].c > s) || (bars[i - 1].c < sPrev && bars[i].c > sPrev);
    },
  },
  {
    id: "sos", name: "Sign of Strength", rule: "Close tembus resistance 20 hari dengan RVOL ≥ 2",
    test: ({ bars }, i) => i >= 20 && bars[i].c > Math.max(...bars.slice(i - 20, i).map((b) => b.h)) && (rvolAt(bars, i) ?? 0) >= 2,
  },
  {
    id: "wyckoff", name: "Wyckoff Akumulasi", rule: "Range 20 hari ≤ 20%, volume hari naik > hari turun",
    test: ({ bars }, i) => {
      if (i < 20) return false;
      const w = bars.slice(i - 19, i + 1);
      if (Math.max(...w.map((b) => b.h)) > 1.2 * Math.min(...w.map((b) => b.l))) return false;
      const up = [], dn = [];
      w.forEach((b, k) => { const prev = bars[i - 19 + k - 1].c; (b.c > prev ? up : b.c < prev ? dn : []).push(b.v); });
      return up.length > 0 && dn.length > 0 && avg(up) > avg(dn);
    },
  },
  {
    id: "akm_asing", name: "Akumulasi Asing", rule: "Net buy asing 3 hari bursa berturut-turut", sample: true,
    test: ({ flow }, i) => i >= 2 && allSigns(flow.asing.slice(i - 2, i + 1), 1),
  },
  {
    id: "dis_asing", name: "Distribusi Asing", rule: "Net sell asing 3 hari bursa berturut-turut", sample: true,
    test: ({ flow }, i) => i >= 2 && allSigns(flow.asing.slice(i - 2, i + 1), -1),
  },
  {
    id: "akm_broker", name: "Akumulasi Broker", rule: "Satu Broker net buy 3 hari bursa berturut-turut", sample: true,
    test: (ctx, i) => brokerWhere(ctx, i, (d) => i >= 2 && allSigns(d.slice(i - 2, i + 1).map((x) => x.lots), 1)),
  },
  {
    id: "dis_broker", name: "Distribusi Broker", rule: "Satu Broker net sell 3 hari bursa berturut-turut", sample: true,
    test: (ctx, i) => brokerWhere(ctx, i, (d) => i >= 2 && allSigns(d.slice(i - 2, i + 1).map((x) => x.lots), -1)),
  },
  {
    id: "akm_pasif", name: "Akumulasi Pasif", rule: "Broker net buy ≥ 7 dari 10 hari, RVOL rata-rata < 1,5, harga bergerak < 5%", sample: true,
    test: (ctx, i) => quiet(ctx, i) && brokerWhere(ctx, i, (d) => d.slice(i - 9, i + 1).filter((x) => x.lots > 0).length >= 7),
  },
  {
    id: "dis_pasif", name: "Distribusi Pasif", rule: "Broker net sell ≥ 7 dari 10 hari, RVOL rata-rata < 1,5, harga bergerak < 5%", sample: true,
    test: (ctx, i) => quiet(ctx, i) && brokerWhere(ctx, i, (d) => d.slice(i - 9, i + 1).filter((x) => x.lots < 0).length >= 7),
  },
  {
    id: "beli_masif", name: "Beli Masif", rule: "Satu Broker net buy ≥ 20% Volume Harian", sample: true,
    test: (ctx, i) => brokerWhere(ctx, i, (d) => d[i].lots >= 0.2 * ctx.bars[i].v),
  },
  {
    id: "jual_masif", name: "Jual Masif", rule: "Satu Broker net sell ≥ 20% Volume Harian", sample: true,
    test: (ctx, i) => brokerWhere(ctx, i, (d) => -d[i].lots >= 0.2 * ctx.bars[i].v),
  },
];

// Broker pertama (lembar bersih hari itu terbesar) yang memenuhi syarat, atau false.
function brokerWhere({ flow }, i, ok) {
  const hits = Object.entries(flow.broker).filter(([, d]) => ok(d));
  if (!hits.length) return false;
  hits.sort((a, b) => Math.abs(b[1][i].lots) - Math.abs(a[1][i].lots));
  return { broker: hits[0][0] };
}

// 10 hari terakhir sepi: RVOL rata-rata < 1,5 dan harga bergerak < 5%.
function quiet({ bars }, i) {
  if (i < 30) return false;
  const r = [];
  for (let k = i - 9; k <= i; k++) r.push(rvolAt(bars, k) ?? 0);
  const closes = bars.slice(i - 9, i + 1).map((b) => b.c);
  return avg(r) < 1.5 && Math.max(...closes) < 1.05 * Math.min(...closes);
}

// === PROBABILITAS (statistik historis) ===
// Hasil 10 hari bursa setelah hari ke-i: "up" bila +5% tersentuh lebih dulu, "down" bila -5%, selain itu "flat".
function outcome(bars, i) {
  const c = bars[i].c;
  for (let k = i + 1; k <= i + 10 && k < bars.length; k++) {
    const up = bars[k].h >= c * 1.05, dn = bars[k].l <= c * 0.95;
    if (up && dn) return "flat"; // urutan dalam hari tidak diketahui dari bar harian
    if (up) return "up";
    if (dn) return "down";
  }
  return "flat";
}

const rate = (evs, dir) => evs.filter((e) => e.out === dir).length / evs.length;

// Lolos uji: >= 20 kejadian; arah dominan pada 70% data awal (train) terkalibrasi +-5 poin
// di 30% data akhir (test), dan test lebih baik dari peluang dasar pasar untuk arah itu.
function evaluate(events, base) {
  if (events.length < 20) return { reason: `Data historis belum cukup (${events.length} kejadian)` };
  const evs = [...events].sort((a, b) => a.t - b.t);
  const cut = Math.floor(evs.length * 0.7);
  const train = evs.slice(0, cut), test = evs.slice(cut);
  const dir = rate(train, "up") >= rate(train, "down") ? "up" : "down";
  const pTrain = rate(train, dir), pTest = rate(test, dir);
  if (Math.abs(pTrain - pTest) > 0.05 || pTest <= base[dir]) {
    return { reason: `Belum lolos uji (${events.length} kejadian)` };
  }
  return { up: rate(evs, "up"), down: rate(evs, "down"), n: evs.length };
}

// Isi s.hits[k].prob untuk Scanner berbasis harga: coba per Emiten, lalu semua Emiten.
function computeProbabilities(stocks) {
  const all = stocks.flatMap((s) => s.bars.slice(40, -10).map((_, k) => ({ out: outcome(s.bars, k + 40) })));
  const base = all.length ? { up: rate(all, "up"), down: rate(all, "down") } : { up: 1, down: 1 };
  for (const sc of SCANNERS.filter((x) => !x.sample)) {
    const perStock = new Map(stocks.map((s) => [s, []]));
    for (const s of stocks) {
      const ctx = { bars: s.bars, flow: s.flow };
      // kejadian = hari pertama Scanner lolos; hari-hari lanjutan dari pola yang sama tidak dihitung ulang
      let prev = !!sc.test(ctx, 39);
      for (let i = 40; i < s.bars.length - 10; i++) {
        const now = !!sc.test(ctx, i);
        if (now && !prev) perStock.get(s).push({ t: s.bars[i].t, out: outcome(s.bars, i) });
        prev = now;
      }
    }
    const pooled = evaluate([...perStock.values()].flat(), base);
    for (const s of stocks) {
      const hit = s.hits.find((h) => h.id === sc.id);
      if (!hit) continue;
      const own = evaluate(perStock.get(s), base);
      if (own.n) hit.prob = { ...own, basis: "Emiten ini" };
      else if (pooled.n) hit.prob = { ...pooled, basis: "semua Emiten" };
      else hit.prob = { reason: pooled.reason }; // gabungan punya kejadian terbanyak, jadi alasannya paling informatif
    }
  }
}

// Gabungkan metadata + bar harian 2 tahun jadi baris Emiten untuk UI.
function buildStock(meta, { meta: ym, bars }) {
  const n = bars.length, last = n - 1;
  const price = ym.regularMarketPrice ?? bars[last].c;
  const prev = bars[last - 1]?.c ?? price;
  const flow = sampleFlow(meta.ticker, bars);
  const ctx = { bars, flow };
  const hits = [];
  for (const sc of SCANNERS) {
    const r = sc.test(ctx, last);
    if (!r) continue;
    const hit = { id: sc.id, name: sc.name, sample: !!sc.sample };
    if (r.broker) {
      hit.broker = r.broker;
      hit.brokerLots = flow.broker[r.broker][last].lots;
      hit.avgPrice = brokerAvgPrice(flow.broker[r.broker], last);
    }
    hits.push(hit);
  }
  return Object.assign(meta, {
    bars, flow, hits,
    price,
    chgPct: ym.regularMarketChangePercent ?? ((price - prev) / prev) * 100,
    volume: bars[last].v,
    rvol: rvolAt(bars, last),
    value: price * bars[last].v,
    asingNet: flow.asing[last],
    spark: bars.slice(-10).map((b) => b.c),
    asOf: ym.regularMarketTime * 1000,
  });
}

// Ambil banyak Emiten, maks 4 paralel, lalu hitung probabilitas. Kembalikan daftar kode yang gagal.
async function loadStocks(metas) {
  const failed = [], queue = [...metas];
  const worker = async () => {
    for (let m; (m = queue.shift()); ) {
      try { buildStock(m, await fetchChart(`${m.ticker}.JK`, "2y", "1d")); }
      catch { failed.push(m.ticker); }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  computeProbabilities(metas.filter((m) => m.bars));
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

if (typeof module !== "undefined") {
  module.exports = { trimmedMean, rvolAt, outcome, evaluate, SCANNERS, buildStock, buildIhsg, brokerAvgPrice, computeProbabilities };
}
