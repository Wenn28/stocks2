// === DATA PASAR ===
// Harga Emiten dan data Broker: Sectors, data akhir hari yang disimpan batch malam di Redis (ADR 0006).
// Grafik IHSG: Yahoo lewat /api/chart, karena Sectors tidak punya data intraday.
// shortcut: universe 45 Emiten likuid pilihan tangan (bukan daftar indeks resmi); harga Emiten lain diambil saat dibuka
// Nama Emiten diambil dari daftar perusahaan Sectors saat data termuat (buildStock).
const IDX_UNIVERSE = [
  "BBCA", "BBRI", "BMRI", "TLKM", "ASII", "BREN", "GOTO", "ANTM", "AMMN", "ADRO", "PGAS", "PTRO", "CUAN", "UNVR", "ICBP", "KLBF", "MDKA", "BBNI",
  "AMRT", "ADMR", "AKRA", "ARTO", "BBTN", "BRIS", "BRMS", "BRPT", "BUMI", "CPIN", "CTRA", "EXCL", "INCO", "INDF",
  "INKP", "ISAT", "ITMG", "JPFA", "JSMR", "MAPI", "MBMA", "MEDC", "PGEO", "PTBA", "SMGR", "TOWR", "UNTR",
].map((ticker) => ({ ticker, name: ticker }));

const DEFAULT_WL_TICKERS = ["BBCA", "BBRI", "BMRI", "TLKM", "ASII", "BREN", "GOTO", "ANTM"];

// Timeframe IHSG -> parameter Yahoo.
const IHSG_TF = {
  "1D": { range: "1d", interval: "5m", fmt: { hour: "2-digit", minute: "2-digit" } },
  "1W": { range: "5d", interval: "30m", fmt: { weekday: "short", hour: "2-digit" } },
  "1M": { range: "1mo", interval: "1d", fmt: { day: "2-digit", month: "short" } },
  "1Y": { range: "1y", interval: "1wk", fmt: { month: "short", year: "2-digit" } },
};
const IHSG_DATASETS = {}; // diisi loadIhsg(tf)

// Semua data lewat /api butuh token sesi PIN (ADR 0005). 401 = sesi habis: app.js menampilkan layar PIN.
const TOKEN_KEY = "sahampulse_token";
async function apiFetch(url) {
  let token = "";
  try { token = localStorage.getItem(TOKEN_KEY) || ""; } catch {}
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 401) {
    window.dispatchEvent(new Event("auth-required"));
    throw new Error("Masukkan PIN");
  }
  return r;
}

// Bar harian Emiten dari Sectors (lewat Redis) -> { meta, bars } berbentuk sama dengan parseChart.
async function fetchDaily(ticker) {
  const r = await apiFetch(`/api/daily?s=${encodeURIComponent(ticker)}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `${ticker}: HTTP ${r.status}`);
  if (!j.bars?.length) throw new Error(`${ticker}: data kosong`);
  return { meta: { shortName: j.name, regularMarketTime: j.bars.at(-1).t / 1000 }, bars: j.bars };
}

async function fetchChart(symbol, range, interval) {
  const r = await apiFetch(`/api/chart?s=${encodeURIComponent(symbol)}&range=${range}&interval=${interval}`);
  if (!r.ok) throw new Error(`${symbol}: HTTP ${r.status}`);
  return parseChart(symbol, await r.json());
}

// JSON chart Yahoo -> {meta, bars}; diekspor supaya bisa dipakai di Node (selftest, nanti bot Telegram).
function parseChart(symbol, json) {
  const res = json.chart?.result?.[0];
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

// === DATA BROKER (Sectors, disimpan batch malam; lewat /api/broker) ===
// Hari Broker: { date, f, b: { KODE: [netLot, netNilai, lotBeli+Jual, nilaiBeli+Jual] } }, f = Net Asing (lot) atau null.
async function fetchBroker(ticker) {
  const r = await apiFetch(`/api/broker?s=${encodeURIComponent(ticker)}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j.days;
}

// Satu Broker satu hari -> lembar dan nilai: net (positif = net buy) dan gross (beli + jual).
const ZERO_FLOW = { lots: 0, value: 0, gross: 0, grossValue: 0 }; // Broker tanpa transaksi hari itu
const flowOf = (x) => (x ? { lots: x[0] * 100, value: x[1], gross: x[2] * 100, grossValue: x[3] } : ZERO_FLOW);
const codesOf = (days) => [...new Set(days.flatMap((d) => Object.keys(d.b)))].sort();

// Data Scanner dari hari Broker saja (tanpa harga): { bars, flow } sejajar dengan days.
// bar.v = Volume Harian (lembar beli semua Broker); bar.c = Harga Rata-rata Transaksi, hari tanpa transaksi
// memakai harga hari sebelumnya. Dipakai batch untuk seluruh BEI dan browser untuk Emiten yang termuat.
function brokerCtx(days) {
  let last = null;
  const bars = days.map((d) => {
    const xs = Object.values(d.b);
    const lots = sum(xs.map((x) => (x[2] + x[0]) / 2)), value = sum(xs.map((x) => (x[3] + x[1]) / 2)); // beli = (gross + net) / 2
    if (lots > 0) last = value / (lots * 100);
    return { t: Date.parse(`${d.date}T02:00:00Z`), v: lots * 100, value, c: last }; // 09.00 WIB
  });
  const broker = Object.fromEntries(codesOf(days).map((c) => [c, days.map((d) => flowOf(d.b[c]))]));
  return { bars, flow: { broker, asing: days.map((d) => (d.f == null ? null : d.f * 100)) } };
}

// Hari Broker -> { flow, from, to } sejajar dengan bars harga (drawer Detail Emiten), lembar bukan lot.
// from..to = indeks bar pertama dan terakhir yang punya data Broker; null bila tidak ada hari yang cocok.
const wibDay = (t) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(t);
function brokerFlow(bars, days) {
  const byDay = new Map(days.map((d) => [d.date, d]));
  const day = bars.map((b) => byDay.get(wibDay(b.t)));
  const from = day.findIndex(Boolean), to = day.findLastIndex(Boolean);
  if (from < 0) return null;
  const broker = Object.fromEntries(codesOf(days).map((c) => [c, day.map((d) => flowOf(d?.b[c]))]));
  // asing null = Sectors belum merilis data asing hari itu
  return { flow: { broker, asing: day.map((d) => (d?.f == null ? (d ? null : 0) : d.f * 100)) }, from, to };
}

// Bar from..to yang diperdagangkan tetapi tanpa satu pun Broker: Sectors kadang hanya memberi total dengan kode "--".
const emptyBrokerDays = ({ flow }, bars, from, to) =>
  bars.filter((b, i) => i >= from && i <= to && b.v > 0 && !Object.values(flow.broker).some((d) => d[i].gross > 0));

// Harga Rata-rata Broker: nilai bersih / lembar bersih selama `days` hari bursa sampai hari ke-i.
function brokerAvgPrice(days, i, n = 20) {
  const w = days.slice(Math.max(0, i - n + 1), i + 1);
  const lots = sum(w.map((d) => d.lots));
  return lots === 0 ? null : sum(w.map((d) => d.value)) / lots;
}

// Broker Summary hari ke-from sampai ke-to: semua Broker (tabel rekap), 5 net buy dan 5 net sell terbesar
// urut lembar bersih, volume (lembar beli semua Broker), plus net asing. avg = Harga Rata-rata Broker; grossAvg = rata-rata harga semua transaksinya.
function brokerSummary({ flow }, from, to) {
  const all = Object.entries(flow.broker).map(([code, d]) => {
    const w = d.slice(from, to + 1);
    const lots = sum(w.map((x) => x.lots)), value = sum(w.map((x) => x.value)), gross = sum(w.map((x) => x.gross));
    return { code, lots, value, avg: lots === 0 ? null : value / lots, gross, grossAvg: gross ? sum(w.map((x) => x.grossValue)) / gross : null };
  });
  const top = (sign) => all.filter((r) => Math.sign(r.lots) === sign).sort((a, b) => sign * (b.lots - a.lots)).slice(0, 5);
  return { all, buy: top(1), sell: top(-1), volume: sum(all.map((r) => (r.gross + r.lots) / 2)), asing: sum(flow.asing.slice(from, to + 1)) };
}

// Broker yang net buy di setiap hari dari n hari bursa sampai hari ke-i.
const consistentBuyers = ({ flow }, i, n = 5) =>
  i < n - 1 ? [] : Object.keys(flow.broker).filter((c) => flow.broker[c].slice(i - n + 1, i + 1).every((x) => x.lots > 0));

// Rata-rata close n hari sampai hari ke-i; null bila riwayat kurang.
const maAt = (bars, i, n) => (i < n - 1 ? null : avg(bars.slice(i - n + 1, i + 1).map((b) => b.c)));

// Broker Dominan selama `days` hari bursa sampai hari ke-to: berapa hari ia net buyer terbesar,
// dan porsi lembarnya (beli + jual) dari semua Broker tercatat. Urut hari dominan, lalu porsi.
function dominantBrokers({ flow }, to, days = 60) {
  const from = Math.max(0, to - days + 1), codes = Object.keys(flow.broker);
  const topDays = Object.fromEntries(codes.map((c) => [c, 0]));
  for (let k = from; k <= to; k++) {
    const best = codes.reduce((a, c) => (flow.broker[c][k].lots > flow.broker[a][k].lots ? c : a));
    if (flow.broker[best][k].lots > 0) topDays[best]++;
  }
  const gross = Object.fromEntries(codes.map((c) => [c, sum(flow.broker[c].slice(from, to + 1).map((x) => x.gross))]));
  const total = sum(Object.values(gross)) || 1;
  return codes
    .map((code) => ({ code, topDays: topDays[code], share: gross[code] / total }))
    .sort((a, b) => b.topDays - a.topDays || b.share - a.share)
    .slice(0, 5);
}

const allSigns = (arr, sign) =>arr.every((x) => Math.sign(x) === sign);
const fmtP = (n) => n.toLocaleString("id-ID", { maximumFractionDigits: 2 });

// === SCANNER ===
// params: nilai bawaan yang bisa diubah tiap pengguna (GLOSSARY). Batas max menjaga lookback <= BACKTEST_START.
// test(ctx, i, p) -> false, true, atau { broker } untuk Scanner berbasis Broker.
// Riwayat Broker tersimpan sekitar 35 hari bursa (ADR 0006): batas max Scanner aktif menjaga lookback di bawahnya.
const pHari = (def, max, label = "Jumlah hari bursa") => ({ key: "hari", label, def, min: 1, max, step: 1 });
const pAvg = { key: "avgHari", label: "Hari Harga Rata-rata Broker", def: 20, min: 1, max: 30, step: 1 };

// Semua Scanner yang pernah dibuat. Hanya ACTIVE yang berjalan; sisanya disembunyikan (ADR 0006), kodenya disimpan.
const ACTIVE = ["akm_pasif", "dis_pasif", "beli_masif", "jual_masif"];
const ALL_SCANNERS = [
  {
    id: "lonjakan", name: "Lonjakan Volume",
    params: [
      { key: "rvol", label: "RVOL minimal", def: 3.5, min: 1, max: 20, step: 0.1 },
      { key: "nilai", label: "Nilai transaksi minimal (Rp miliar)", def: 5, min: 0, max: 1000, step: 0.5 },
    ],
    rule: (p) => `RVOL ≥ ${fmtP(p.rvol)} dan nilai transaksi ≥ Rp${fmtP(p.nilai)} miliar`,
    test: ({ bars }, i, p) => (rvolAt(bars, i) ?? 0) >= p.rvol && bars[i].c * bars[i].v >= p.nilai * 1e9,
  },
  {
    id: "nilai_besar", name: "Nilai Transaksi Besar",
    params: [{ key: "nilai", label: "Nilai transaksi minimal (Rp miliar)", def: 50, min: 1, max: 5000, step: 1 }],
    rule: (p) => `Nilai transaksi ≥ Rp${fmtP(p.nilai)} miliar`,
    test: ({ bars }, i, p) => bars[i].c * bars[i].v >= p.nilai * 1e9,
  },
  {
    id: "spring", name: "Spring",
    params: [pHari(20, 40, "Hari range support")],
    rule: (p) => `Tembus support ${p.hari} hari, lalu close kembali di atasnya`,
    test: ({ bars }, i, p) => {
      if (i < p.hari + 1) return false;
      const sup = (k) => Math.min(...bars.slice(k - p.hari, k).map((b) => b.l));
      const s = sup(i), sPrev = sup(i - 1);
      return (bars[i].l < s && bars[i].c > s) || (bars[i - 1].c < sPrev && bars[i].c > sPrev);
    },
  },
  {
    id: "sos", name: "Sign of Strength",
    params: [pHari(20, 40, "Hari range resistance"), { key: "rvol", label: "RVOL minimal", def: 2, min: 1, max: 20, step: 0.1 }],
    rule: (p) => `Close tembus resistance ${p.hari} hari dengan RVOL ≥ ${fmtP(p.rvol)}`,
    test: ({ bars }, i, p) => i >= p.hari && bars[i].c > Math.max(...bars.slice(i - p.hari, i).map((b) => b.h)) && (rvolAt(bars, i) ?? 0) >= p.rvol,
  },
  {
    id: "wyckoff", name: "Wyckoff Akumulasi",
    params: [pHari(20, 40, "Hari sideways minimal"), { key: "range", label: "Range harga maksimal (%)", def: 20, min: 1, max: 100, step: 1 }],
    rule: (p) => `Range ${p.hari} hari ≤ ${fmtP(p.range)}%, volume hari naik > hari turun`,
    test: ({ bars }, i, p) => {
      if (i < p.hari) return false;
      const w = bars.slice(i - p.hari + 1, i + 1);
      if (Math.max(...w.map((b) => b.h)) > (1 + p.range / 100) * Math.min(...w.map((b) => b.l))) return false;
      const up = [], dn = [];
      w.forEach((b, k) => { const prev = bars[i - p.hari + k].c; (b.c > prev ? up : b.c < prev ? dn : []).push(b.v); });
      return up.length > 0 && dn.length > 0 && avg(up) > avg(dn);
    },
  },
  {
    id: "akm_asing", name: "Akumulasi Asing",
    params: [pHari(3, 10, "Hari net buy berturut-turut")],
    rule: (p) => `Net buy asing ${p.hari} hari bursa berturut-turut`,
    test: ({ flow }, i, p) => i >= p.hari - 1 && allSigns(flow.asing.slice(i - p.hari + 1, i + 1), 1),
  },
  {
    id: "dis_asing", name: "Distribusi Asing",
    params: [pHari(3, 10, "Hari net sell berturut-turut")],
    rule: (p) => `Net sell asing ${p.hari} hari bursa berturut-turut`,
    test: ({ flow }, i, p) => i >= p.hari - 1 && allSigns(flow.asing.slice(i - p.hari + 1, i + 1), -1),
  },
  {
    id: "akm_broker", name: "Akumulasi Broker",
    params: [pHari(3, 10, "Hari net buy berturut-turut"), pAvg],
    rule: (p) => `Satu Broker net buy ${p.hari} hari bursa berturut-turut`,
    test: (ctx, i, p) => brokerWhere(ctx, i, (d) => i >= p.hari - 1 && allSigns(d.slice(i - p.hari + 1, i + 1).map((x) => x.lots), 1)),
  },
  {
    id: "dis_broker", name: "Distribusi Broker",
    params: [pHari(3, 10, "Hari net sell berturut-turut"), pAvg],
    rule: (p) => `Satu Broker net sell ${p.hari} hari bursa berturut-turut`,
    test: (ctx, i, p) => brokerWhere(ctx, i, (d) => i >= p.hari - 1 && allSigns(d.slice(i - p.hari + 1, i + 1).map((x) => x.lots), -1)),
  },
  {
    id: "ma5_broker", name: "MA-5 + Broker Konsisten",
    params: [pHari(5, 10, "Hari net buy berturut-turut"), pAvg],
    rule: (p) => `Close di atas MA-5 dan satu Broker net buy ${p.hari} hari bursa berturut-turut`,
    test: (ctx, i, p) => i >= p.hari - 1 && ctx.bars[i].c > (maAt(ctx.bars, i, 5) ?? Infinity)
      && brokerWhere(ctx, i, (d) => d.slice(i - p.hari + 1, i + 1).every((x) => x.lots > 0)),
  },
  {
    id: "top5_akm", name: "Akumulasi Top 5 Broker",
    params: [
      pHari(5, 20, "Jendela hari"),
      { key: "rasio", label: "Net buy 5 pembeli terbesar ÷ net sell 5 penjual terbesar, minimal", def: 1.5, min: 1, max: 10, step: 0.1 },
      pAvg,
    ],
    rule: (p) => `Selama ${p.hari} hari, net buy 5 Broker pembeli terbesar ≥ ${fmtP(p.rasio)}× net sell 5 Broker penjual terbesar`,
    test: ({ flow }, i, p) => {
      if (i < p.hari - 1) return false;
      const s = brokerSummary({ flow }, i - p.hari + 1, i);
      const buy = sum(s.buy.map((r) => r.lots)), sell = -sum(s.sell.map((r) => r.lots));
      return buy > 0 && buy >= p.rasio * sell && { broker: s.buy[0].code };
    },
  },
  ...["akm_pasif", "dis_pasif"].map((id) => {
    const buy = id === "akm_pasif";
    return {
      id, name: buy ? "Akumulasi Pasif" : "Distribusi Pasif",
      params: [
        pHari(10, 15, "Jendela hari"), // jendela + Baseline 20 hari harus muat di riwayat Broker
        { key: "minHari", label: `Hari net ${buy ? "buy" : "sell"} minimal`, def: 7, min: 1, max: 15, step: 1 },
        { key: "rvolMax", label: "RVOL rata-rata maksimal", def: 1.5, min: 0.1, max: 10, step: 0.1 },
        { key: "gerak", label: "Pergerakan harga maksimal (%)", def: 5, min: 1, max: 50, step: 1 },
        pAvg,
      ],
      rule: (p) => `Broker net ${buy ? "buy" : "sell"} ≥ ${p.minHari} dari ${p.hari} hari, RVOL rata-rata < ${fmtP(p.rvolMax)}, Harga Rata-rata Transaksi bergerak < ${fmtP(p.gerak)}%`,
      test: (ctx, i, p) => quiet(ctx, i, p) && brokerWhere(ctx, i, (d) => d.slice(i - p.hari + 1, i + 1).filter((x) => (buy ? x.lots > 0 : x.lots < 0)).length >= p.minHari),
    };
  }),
  ...["beli_masif", "jual_masif"].map((id) => {
    const buy = id === "beli_masif";
    return {
      id, name: buy ? "Beli Masif" : "Jual Masif",
      params: [{ key: "persen", label: "Net minimal (% Volume Harian)", def: 20, min: 1, max: 100, step: 1 }, pAvg],
      rule: (p) => `Satu Broker net ${buy ? "buy" : "sell"} ≥ ${fmtP(p.persen)}% Volume Harian`,
      test: (ctx, i, p) => brokerWhere(ctx, i, (d) => (buy ? d[i].lots : -d[i].lots) >= (p.persen / 100) * ctx.bars[i].v),
    };
  }),
];
const SCANNERS = ALL_SCANNERS.filter((sc) => ACTIVE.includes(sc.id));

// Parameter pengguna per Scanner (diisi app.js dari penyimpanan); kosong = bawaan.
const SCANNER_PARAMS = {};

// Bawaan digabung dengan nilai pengguna, dijepit ke batas min/max.
function paramsOf(sc) {
  const user = SCANNER_PARAMS[sc.id] || {};
  return Object.fromEntries(sc.params.map((d) => {
    const v = Number(user[d.key]);
    return [d.key, Number.isFinite(v) ? Math.min(d.max, Math.max(d.min, v)) : d.def];
  }));
}

// Broker pertama (lembar bersih hari itu terbesar) yang memenuhi syarat, atau false.
function brokerWhere({ flow }, i, ok) {
  const hits = Object.entries(flow.broker).filter(([, d]) => ok(d));
  if (!hits.length) return false;
  hits.sort((a, b) => Math.abs(b[1][i].lots) - Math.abs(a[1][i].lots));
  return { broker: hits[0][0] };
}

// Jendela hari terakhir sepi: RVOL rata-rata di bawah batas dan harga bergerak di bawah batas.
function quiet({ bars }, i, p) {
  if (i < p.hari + 19) return false; // RVOL hari pertama jendela (i - hari + 1) butuh 20 hari sebelumnya
  const r = [];
  for (let k = i - p.hari + 1; k <= i; k++) r.push(rvolAt(bars, k) ?? 0);
  const closes = bars.slice(i - p.hari + 1, i + 1).map((b) => b.c);
  return avg(r) < p.rvolMax && Math.max(...closes) < (1 + p.gerak / 100) * Math.min(...closes);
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
// Disembunyikan (ADR 0006): tidak dipanggil, karena riwayat Broker terlalu pendek untuk Scanner yang aktif.
const BACKTEST_START = 70; // hari pertama yang dinilai; cukup untuk lookback parameter terbesar (Pasif 30 hari + Baseline 20 Hari)

function computeProbabilities(stocks) {
  const all = stocks.flatMap((s) => s.bars.slice(BACKTEST_START, -10).map((_, k) => ({ out: outcome(s.bars, k + BACKTEST_START) })));
  const base = all.length ? { up: rate(all, "up"), down: rate(all, "down") } : { up: 1, down: 1 };
  for (const sc of SCANNERS.filter((x) => !x.sample)) {
    const p = paramsOf(sc);
    const perStock = new Map(stocks.map((s) => [s, []]));
    for (const s of stocks) {
      if (s.bars.length < BACKTEST_START + 11) continue; // riwayat terlalu pendek (mis. baru IPO): tanpa kejadian
      const ctx = { bars: s.bars, flow: s.flow };
      // kejadian = hari pertama Scanner lolos; hari-hari lanjutan dari pola yang sama tidak dihitung ulang
      let prev = !!sc.test(ctx, BACKTEST_START - 1, p);
      for (let i = BACKTEST_START; i < s.bars.length - 10; i++) {
        const now = !!sc.test(ctx, i, p);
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

// Scanner aktif yang diloloskan pada hari terakhir ctx (brokerCtx), dengan parameter pengguna.
// Emiten dengan Nilai Transaksi hari itu di bawah `minNilai` tidak diperiksa: saham sepi mudah dikuasai satu Broker.
const MIN_NILAI = 1e9;
function computeHits(ctx, minNilai = MIN_NILAI) {
  const { bars, flow } = ctx, last = bars.length - 1, hits = [];
  if (!(bars[last]?.value >= minNilai)) return hits;
  for (const sc of SCANNERS) {
    const p = paramsOf(sc);
    const r = sc.test(ctx, last, p);
    if (!r) continue;
    const hit = { id: sc.id, name: sc.name };
    if (r.broker) {
      hit.broker = r.broker;
      hit.brokerLots = flow.broker[r.broker][last].lots;
      hit.avgPrice = brokerAvgPrice(flow.broker[r.broker], last, p.avgHari);
      hit.avgHari = p.avgHari;
    }
    hits.push(hit);
  }
  return hits;
}

// Hitung ulang hits semua Emiten setelah parameter berubah.
function rescan(stocks) {
  for (const s of stocks) { s.hits = s.bctx ? computeHits(s.bctx) : []; s.mava = computeMava(s.bars); }
}

// === SCANNER MAVA ===
// Aturan Scanner MAVA yang bisa dihitung dari bar harian Yahoo. Nomor mengikuti katalog MAVA.
// Scanner MAVA yang butuh data server MAVA (SSV, Gold Think, BMX, VI, TQI, Order Block, sinyal BUY, pola chart)
// atau data fundamental dan kepemilikan (EPS, SID, KSEI, float, underwriter) sengaja tidak dibuat.
// shortcut: BM = candle hijau dengan nilai transaksi >= pengali x rata-rata nilai 20 hari sebelumnya; ambang asli MAVA ada di server dan tidak diketahui
// Pengali dipakai bersama semua Scanner MAVA berbasis BM, jadi diatur terpisah dari parameter per Scanner.
const MAVA_BM = { id: "mava_bm", name: "Big Money", params: [{ key: "kali", label: "Nilai transaksi minimal (kali rata-rata 20 hari)", def: 5, min: 1.5, max: 50, step: 0.5 }] };
const JT = 1e6;
const valueOf = (b) => b.c * b.v;
const fmtRp = (n) => `Rp${n.toLocaleString("id-ID", { notation: "compact", maximumFractionDigits: 1 })}`;
const signPct = (n) => `${n >= 0 ? "+" : ""}${fmtP(Math.round(n * 10) / 10)}%`;
const digitJump = (v, base) => (v > 0 && base > 0 ? Math.max(0, Math.floor(Math.log10(v)) - Math.floor(Math.log10(base))) : 0);
const hl2 = (bars, from, to) => (Math.max(...bars.slice(from, to).map((b) => b.h)) + Math.min(...bars.slice(from, to).map((b) => b.l))) / 2;

// Semua angka yang dipakai aturan MAVA, dihitung sekali untuk hari bursa terakhir.
function mavaContext(bars) {
  const i = bars.length - 1, b = bars[i], prev = bars[i - 1];
  const base = (k) => (k >= 20 ? avg(bars.slice(k - 20, k).map(valueOf)) : null);
  const { kali } = paramsOf(MAVA_BM);
  const isBm = (k) => base(k) != null && bars[k].c > bars[k].o && valueOf(bars[k]) >= kali * base(k);

  // Hari BM terakhir dalam 400 bar; SAV = Low hari BM; TBM = ada close di bawah SAV sejak itu.
  let bm = null;
  for (let k = i; k >= Math.max(20, i - 400); k--) {
    if (!isBm(k)) continue;
    const sav = bars[k].l;
    bm = {
      days: i - k, sav, close: bars[k].c, value: valueOf(bars[k]), jump: digitJump(valueOf(bars[k]), base(k)),
      volPct: (b.v / bars[k].v) * 100, tbm: bars.slice(k + 1).some((x) => x.c < sav),
    };
    break;
  }
  let bmCount = 0;
  for (let k = Math.max(20, i - 251); k <= i; k++) if (isBm(k)) bmCount++;

  // MFI 14 hari
  let pos = 0, neg = 0;
  for (let k = Math.max(1, i - 13); k <= i; k++) {
    const tp = (bars[k].h + bars[k].l + bars[k].c) / 3, tpPrev = (bars[k - 1].h + bars[k - 1].l + bars[k - 1].c) / 3;
    if (tp > tpPrev) pos += tp * bars[k].v; else if (tp < tpPrev) neg += tp * bars[k].v;
  }
  const mfi = neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);

  // POC: volume 126 hari dibagi 7 blok harga menurut close; POC = tengah blok terbesar.
  const w = bars.slice(-126), lo = Math.min(...w.map((x) => x.l)), hi = Math.max(...w.map((x) => x.h));
  const size = (hi - lo) / 7 || 1, vol = Array(7).fill(0);
  for (const x of w) vol[Math.min(6, Math.floor((x.c - lo) / size))] += x.v;
  const blk = vol.indexOf(Math.max(...vol));
  const poc = lo + (blk + 0.5) * size, pocTop = lo + (blk + 1) * size;

  // Ichimoku 9/26/52: Tenkan > Kijun, close > Kumo, Kumo hijau, Chikou > close 26 bar lalu.
  let ichimoku = null;
  if (i >= 26 + 52) {
    const tenkan = (k) => hl2(bars, k - 8, k + 1), kijun = (k) => hl2(bars, k - 25, k + 1);
    const spanA = (k) => (tenkan(k) + kijun(k)) / 2, spanB = (k) => hl2(bars, k - 51, k + 1);
    const kumoTop = Math.max(spanA(i - 26), spanB(i - 26));
    ichimoku = [tenkan(i) > kijun(i), b.c > kumoTop, spanA(i) > spanB(i), b.c > bars[i - 26].c].filter(Boolean).length;
  }

  return {
    bars, i, b, prev, bm, bmCount, mfi, poc, pocTop,
    value: valueOf(b), base: base(i), chg: ((b.c - prev.c) / prev.c) * 100,
    low126: Math.min(...bars.slice(-126).map((x) => x.l)), low252: Math.min(...bars.slice(-252).map((x) => x.l)),
    ichimoku,
  };
}

// BM masih utuh: belum TBM dan close di atas SAV.
const bmOk = (x) => x.bm && !x.bm.tbm && x.b.c >= x.bm.sav;
const savDist = (x) => ((x.b.c - x.bm.sav) / x.bm.sav) * 100;
const vsBm = (x) => ((x.b.c - x.bm.close) / x.bm.close) * 100;

const pMava = (key, label, def, min, max, step = 1) => ({ key, label, def, min, max, step });
const pVolPct = (def) => pMava("volPct", "Vol% maksimal", def, 1, 1000);
const pMfi = pMava("mfi", "MFI minimal", 15, 0, 100);
const pNilai = (def) => pMava("nilai", "Nilai transaksi hari ini minimal (Rp juta)", def, 0, 1000000);

// params: nilai bawaan yang bisa diubah tiap pengguna. test(x, p) -> false atau { txt, key }; key besar = urutan atas.
const MAVA_SCANNERS = [
  {
    num: 1, id: "under20_bm", name: "Under 20 After Big Money",
    params: [pVolPct(20), pMfi, pMava("nilaiBm", "Nilai transaksi hari BM minimal (Rp juta)", 700, 0, 1000000), pNilai(200)],
    rule: (p) => `BM masih utuh • Vol% ≤ ${fmtP(p.volPct)} • Close ≥ SAV • MFI ≥ ${fmtP(p.mfi)} • nilai BM ≥ Rp${fmtP(p.nilaiBm)} juta • nilai hari ini ≥ Rp${fmtP(p.nilai)} juta`,
    test: (x, p) => bmOk(x) && x.bm.volPct <= p.volPct && x.mfi >= p.mfi && x.bm.value >= p.nilaiBm * JT && x.value >= p.nilai * JT
      && { txt: `Vol% ${fmtP(Math.round(x.bm.volPct))} • ${signPct(savDist(x))} dari SAV`, key: -x.bm.volPct },
  },
  {
    num: 4, id: "most_wanted", name: "Most Wanted",
    params: [pVolPct(100), pMfi, pNilai(200)],
    rule: (p) => `Versi longgar #1: BM masih utuh • Vol% ≤ ${fmtP(p.volPct)} • MFI ≥ ${fmtP(p.mfi)} • nilai hari ini ≥ Rp${fmtP(p.nilai)} juta`,
    test: (x, p) => bmOk(x) && x.bm.volPct <= p.volPct && x.mfi >= p.mfi && x.value >= p.nilai * JT
      && { txt: `Vol% ${fmtP(Math.round(x.bm.volPct))} • nilai ${fmtRp(x.value)}`, key: -x.bm.volPct },
  },
  {
    num: 5, id: "days_after_bm", name: "Days After Big Money",
    params: [],
    rule: () => "Ada BM dalam 400 hari bursa • jarak hari dan selisih close terhadap close BM",
    test: (x) => x.bm && { txt: `${x.bm.days} hari lalu • ${signPct(vsBm(x))} vs close BM${x.bm.tbm ? " • TBM" : ""}`, key: -x.bm.days },
  },
  ...[6, 7].map((num) => ({
    num, id: num === 6 ? "above_bm_close" : "below_bm_close", name: `3 Days ${num === 6 ? ">" : "<"} BM Close`,
    params: [pMava("dari", "Hari sejak BM, paling cepat", 3, 0, 400), pMava("sampai", "Hari sejak BM, paling lama", 10, 0, 400), pNilai(1000)],
    rule: (p) => `${p.dari} sampai ${p.sampai} hari sejak BM • close ${num === 6 ? "di atas" : "di bawah"} close BM • close naik dari kemarin • close > SAV • volume naik • nilai ≥ Rp${fmtP(p.nilai)} juta`,
    test: (x, p) => x.bm && x.bm.days >= p.dari && x.bm.days <= p.sampai && (num === 6 ? x.b.c > x.bm.close : x.b.c < x.bm.close)
      && x.b.c > x.prev.c && x.b.c > x.bm.sav && x.b.v > x.prev.v && x.value >= p.nilai * JT
      && { txt: `${x.bm.days} hari • ${signPct(vsBm(x))} vs close BM`, key: -x.bm.days },
  })),
  {
    num: 8, id: "bm_repeat", name: "Big Money Berulang",
    params: [pMava("kali", "Jumlah BM minimal", 2, 1, 50)],
    rule: (p) => `BM muncul ${p.kali} kali atau lebih dalam 252 hari bursa`,
    test: (x, p) => x.bmCount >= p.kali && { txt: `${x.bmCount}× BM dalam 252 hari`, key: x.bmCount },
  },
  {
    num: 9, id: "lift_lock", name: "Lift & Lock",
    params: [pMava("hari", "Hari sejak BM, paling lama", 20, 0, 400), pVolPct(100), pMfi, pNilai(200)],
    rule: (p) => `BM ≤ ${p.hari} hari lalu dan masih utuh • Vol% ≤ ${fmtP(p.volPct)} • MFI ≥ ${fmtP(p.mfi)} • nilai hari ini ≥ Rp${fmtP(p.nilai)} juta • tanda lompatan digit nilai BM`,
    test: (x, p) => bmOk(x) && x.bm.days <= p.hari && x.bm.volPct <= p.volPct && x.mfi >= p.mfi && x.value >= p.nilai * JT
      && { txt: `${x.bm.jump ? `Nilai BM +${x.bm.jump} digit` : "Terkunci"} • ${x.bm.days} hari`, key: x.bm.jump * 100 - x.bm.days },
  },
  {
    num: 11, id: "price_vol_up", name: "Price Rise + Volume Up",
    params: [pMava("naik", "Kenaikan harga minimal (%)", 10, 0.5, 35, 0.5)],
    rule: (p) => `Naik ≥ ${fmtP(p.naik)}% hari ini • volume ≥ volume kemarin`,
    test: (x, p) => x.chg >= p.naik && x.b.v >= x.prev.v && { txt: `${signPct(x.chg)} • volume ${fmtP(Math.round((x.b.v / x.prev.v) * 10) / 10)}×`, key: x.chg },
  },
  {
    num: 12, id: "fca_jump", name: "FCA Jump (Value Digit)",
    params: [pMava("digit", "Lompatan digit minimal", 1, 1, 5)],
    rule: (p) => `Nilai transaksi hari ini melompat ${p.digit} digit atau lebih dari rata-rata nilai 20 hari`,
    test: (x, p) => digitJump(x.value, x.base) >= p.digit && { txt: `+${digitJump(x.value, x.base)} digit • ${fmtRp(x.value)}`, key: x.value / x.base },
  },
  {
    num: 13, id: "gold_begin", name: "Gold Begin",
    params: [pMava("hari", "Jendela hari", 20, 1, 126), pMava("kali", "Volume minimal (kali rata-rata 20 hari)", 10, 1, 100, 0.5), pMava("jarak", "Jarak maksimal dari low 126 hari (%)", 20, 0, 200)],
    rule: (p) => `Dalam ${p.hari} hari ada candle volume ≥ ${fmtP(p.kali)}× rata-rata 20 hari di dekat low 126 hari (≤ ${fmtP(p.jarak)}%) • close belum di bawah low candle itu`,
    test: ({ bars, i, b, low126 }, p) => {
      for (let k = Math.max(20, i - p.hari + 1); k <= i; k++) {
        const mult = bars[k].v / avg(bars.slice(k - 20, k).map((x) => x.v));
        if (mult >= p.kali && bars[k].l <= low126 * (1 + p.jarak / 100) && b.c >= bars[k].l) {
          return { txt: `Volume ${fmtP(Math.round(mult))}× • ${i - k} hari lalu`, key: mult };
        }
      }
      return false;
    },
  },
  {
    num: 15, id: "biografi_poc", name: "Biografi Volume (POC)",
    params: [pMava("jarak", "Jarak maksimal dari POC (%)", 10, 0, 100, 0.5)],
    rule: (p) => `Close dalam ±${fmtP(p.jarak)}% dari POC 126 hari (7 blok harga) • BM masih utuh`,
    test: (x, p) => bmOk(x) && Math.abs((x.b.c - x.poc) / x.poc) <= p.jarak / 100
      && { txt: `POC ${fmtP(Math.round(x.poc))} • ${signPct(((x.b.c - x.poc) / x.poc) * 100)}`, key: -Math.abs(x.b.c - x.poc) / x.poc },
  },
  {
    num: 16, id: "poc_break", name: "POC Break",
    params: [pMava("hari", "Tembus dalam berapa hari terakhir", 3, 1, 60)],
    rule: (p) => `Close menembus batas atas blok POC dalam ${p.hari} hari terakhir dan masih di atasnya`,
    test: ({ bars, i, b, pocTop }, p) => {
      if (b.c <= pocTop) return false;
      for (let k = i; k >= Math.max(1, i - p.hari + 1); k--) {
        if (bars[k].c > pocTop && bars[k - 1].c <= pocTop) return { txt: `Tembus ${fmtP(Math.round(pocTop))} • ${i - k} hari lalu`, key: -(i - k) };
      }
      return false;
    },
  },
  {
    num: 17, id: "week52_low", name: "52 Week Low",
    params: [pMava("jarak", "Jarak maksimal di atas low 52 minggu (%)", 20, 0, 500)],
    rule: (p) => `Close 0% sampai ${fmtP(p.jarak)}% di atas low 52 minggu • BM masih utuh`,
    test: (x, p) => {
      const d = ((x.b.c - x.low252) / x.low252) * 100;
      return bmOk(x) && d <= p.jarak && { txt: `${signPct(d)} dari low 52 minggu`, key: -d };
    },
  },
  {
    num: 20, id: "ichimoku", name: "Ichimoku Kinko Hyo",
    params: [pMava("syarat", "Syarat terpenuhi minimal", 3, 1, 4)],
    rule: (p) => `BUY = 4 syarat: Tenkan > Kijun, close > Kumo, Kumo hijau, Chikou > close 26 hari lalu • tampil bila ≥ ${p.syarat} syarat`,
    test: (x, p) => x.ichimoku >= p.syarat && { txt: `${x.ichimoku === 4 ? "BUY" : x.ichimoku === 3 ? "Hampir BUY" : "Sebagian"} (${x.ichimoku}/4)`, key: x.ichimoku },
  },
  {
    num: 30, id: "top_rank", name: "Top Rank",
    params: [],
    rule: () => "Semua Emiten, urut nilai transaksi hari ini",
    test: (x) => ({ txt: fmtRp(x.value), key: x.value }),
  },
];

// Scanner MAVA yang diloloskan Emiten pada hari bursa terakhir: [{ id, txt, key }].
function computeMava(bars) {
  if (bars.length < 30) return [];
  const x = mavaContext(bars);
  return MAVA_SCANNERS.flatMap((sc) => {
    const r = sc.test(x, paramsOf(sc));
    return r ? [{ id: sc.id, ...r }] : [];
  });
}

// Gabungkan metadata + bar harian + hari Broker jadi baris Emiten untuk UI.
// days kosong (Broker belum tersimpan): tanpa hits dan Net Asing.
function buildStock(meta, { meta: ym, bars }, days = []) {
  const n = bars.length, last = n - 1;
  const price = ym.regularMarketPrice ?? bars[last].c;
  const prev = bars[last - 1]?.c ?? price;
  const bctx = days.length ? brokerCtx(days) : null;
  return Object.assign(meta, {
    flash: meta.price == null ? 0 : Math.sign(price - meta.price), // arah perubahan sejak muat sebelumnya
    name: ym.shortName || ym.longName || meta.name || meta.ticker,
    bars, bctx, hits: bctx ? computeHits(bctx) : [], mava: computeMava(bars),
    brokerLoad: days.length ? { days, at: Date.now() } : undefined, // drawer memakai hari Broker yang sama; kosong = drawer mengambil sendiri
    price,
    chgPct: ym.regularMarketChangePercent ?? ((price - prev) / prev) * 100,
    volume: bars[last].v,
    rvol: rvolAt(bars, last),
    value: price * bars[last].v,
    asingNet: bctx ? bctx.flow.asing.at(-1) : null,
    spark: bars.slice(-10).map((b) => b.c),
    asOf: ym.regularMarketTime * 1000,
  });
}

// Harga + hari Broker satu Emiten. Broker gagal tidak menggagalkan harga.
const loadOne = async (m) => buildStock(m, ...(await Promise.all([fetchDaily(m.ticker), fetchBroker(m.ticker).catch(() => [])])));

// Hasil Scanner batch malam untuk seluruh BEI (Parameter Scanner bawaan): { date, rows: [{ ticker, name, avgPrice, volume, value, asingNet, hits }] }.
async function fetchScan() {
  const r = await apiFetch("/api/scan");
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// Ambil banyak Emiten, maks 4 paralel. Kembalikan daftar kode yang gagal.
async function loadStocks(metas) {
  const failed = [], queue = [...metas];
  const worker = async () => {
    for (let m; (m = queue.shift()); ) {
      try { await loadOne(m); }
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
  module.exports = { parseChart, trimmedMean, rvolAt, outcome, evaluate, SCANNERS, ALL_SCANNERS, SCANNER_PARAMS, paramsOf, computeHits, rescan, buildStock, buildIhsg, brokerAvgPrice, brokerSummary, brokerFlow, emptyBrokerDays, brokerCtx, consistentBuyers, maAt, dominantBrokers, computeProbabilities, MAVA_SCANNERS, MAVA_BM, computeMava, IDX_UNIVERSE };
}
