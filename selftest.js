// Cek kecil untuk perhitungan di public/data.js, PIN di api/, dan batch Alert di scripts/. Jalankan: npm test
const assert = require('node:assert');
const { trimmedMean, rvolAt, outcome, evaluate, SCANNERS, ALL_SCANNERS, SCANNER_PARAMS, paramsOf, computeHits, rescan, buildStock, buildIhsg, lastSession, brokerAvgPrice, brokerSummary, brokerFlow, emptyBrokerDays, brokerCtx, consistentBuyers, maAt, dominantBrokers, computeSmc, SMC_SCANNERS, SMC_STRUCT, IDX_UNIVERSE } = require('./public/data.js');

// Broker Summary hari ke-1 sampai ke-2: net buy dan net sell terpisah, urut lembar bersih, avg = nilai bersih / lembar bersih
const d = (lots, value, gross = Math.abs(lots), grossValue = Math.abs(value)) => ({ lots, value, gross, grossValue });
{
  const flow = { asing: [5, -2, 1], broker: { AA: [d(10, 1000), d(10, 1200), d(0, 0)], BB: [d(-5, -500), d(-5, -500), d(0, 0)], CC: [d(0, 0), d(1, 90), d(1, 110, 3, 330)] } };
  const bs = brokerSummary({ flow }, 1, 2);
  assert.deepStrictEqual(bs.buy.map((r) => r.code), ['AA', 'CC']);
  assert.strictEqual(bs.buy[0].avg, 120);
  assert.deepStrictEqual(bs.sell.map((r) => r.code), ['BB']);
  assert.strictEqual(bs.asing, -1);
  assert.strictEqual(bs.volume, 13, 'volume = lembar beli AA 10 + CC 3, jual tidak dihitung ganda');
  const byLots = { asing: [0], broker: { BB: [d(9, 2000)], AA: [d(10, 1000)] } };
  assert.deepStrictEqual(brokerSummary({ flow: byLots }, 0, 0).buy.map((r) => r.code), ['AA', 'BB'], 'urut lembar, bukan nilai');
  assert.strictEqual(bs.all.length, 3, 'rekap memuat semua Broker');
  const cc = bs.all.find((r) => r.code === 'CC');
  assert.deepStrictEqual([cc.gross, cc.grossAvg], [4, 105], 'total vol = beli + jual, avg = nilai gross / lembar gross');
  assert.strictEqual(brokerSummary({ flow }, 0, 0).sell.length, 1, 'periode 1 hari');
}

// Data Broker asli: hari Sectors dipasang ke indeks bar per tanggal WIB, lot -> lembar, Broker absen = nol
{
  const bars = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'].map((x) => ({ t: Date.parse(`${x}T02:00:00Z`) })); // 09.00 WIB
  const days = [{ date: '2026-12-16', f: 3, b: { AG: [10, 6000, 12, 7200] } }, { date: '2026-12-17', f: -1, b: { AG: [-2, -1200, 2, 1200], ZP: [5, 3000, 5, 3000] } }];
  const real = brokerFlow(bars, days);
  assert.deepStrictEqual([real.from, real.to], [1, 2]);
  assert.deepStrictEqual(real.flow.broker.AG[1], { lots: 1000, value: 6000, gross: 1200, grossValue: 7200 });
  assert.deepStrictEqual(real.flow.broker.ZP[1], { lots: 0, value: 0, gross: 0, grossValue: 0 }, 'Broker absen hari itu');
  assert.deepStrictEqual(real.flow.asing, [0, 300, -100, 0]);
  assert.deepStrictEqual(brokerSummary(real, 1, 2).buy.map((r) => [r.code, r.value]), [['AG', 4800], ['ZP', 3000]]);
  assert.strictEqual(brokerFlow(bars, [{ date: '2025-01-02', f: 0, b: {} }]), null, 'tidak ada tanggal yang cocok');
  assert.deepStrictEqual(brokerFlow(bars, [{ date: '2026-12-18', f: null, b: {} }]).flow.asing, [0, 0, 0, null], 'data asing belum dirilis');
  const traded = [5, 5, 0, 5].map((v) => ({ v })), gap = { flow: { broker: { AG: [d(1, 1), d(0, 0), d(0, 0), d(0, 0)] } } };
  assert.deepStrictEqual(emptyBrokerDays(gap, traded, 0, 2), [traded[1]], 'hari tanpa transaksi dan hari di luar periode bukan data kosong');
}

// Broker konsisten, MA-5, Broker Dominan
{
  const flow = { asing: [0, 0, 0, 0, 0], broker: { AA: [d(1, 1), d(1, 1), d(1, 1), d(1, 1), d(1, 1)], BB: [d(5, 5), d(-1, -1), d(9, 9), d(9, 9), d(9, 9)] } };
  assert.deepStrictEqual(consistentBuyers({ flow }, 4, 5), ['AA']);
  assert.deepStrictEqual(consistentBuyers({ flow }, 3, 5), [], 'riwayat kurang dari 5 hari');
  const dom = dominantBrokers({ flow }, 4, 60);
  assert.deepStrictEqual(dom.map((r) => [r.code, r.topDays]), [['BB', 4], ['AA', 1]]);
  assert.strictEqual(Math.round(dom[0].share * 100), 87, 'porsi BB 33 dari 38 lembar');
  const bars = [1, 2, 3, 4, 5].map((c) => ({ c }));
  assert.strictEqual(maAt(bars, 4, 5), 3);
  assert.strictEqual(maAt(bars, 3, 5), null);
}

assert.strictEqual(new Set(IDX_UNIVERSE.map((x) => x.ticker)).size, 45, '45 Emiten tanpa ganda');

// brokerCtx: Volume Harian = lot beli semua Broker; Harga Rata-rata Transaksi = nilai beli / lembar beli,
// hari tanpa transaksi memakai harga hari sebelumnya; Net Asing lot -> lembar, null tetap null
{
  const ctx = brokerCtx([
    { date: '2026-12-16', f: 2, b: { AA: [10, 100_000, 10, 100_000], BB: [-10, -100_000, 10, 100_000] } }, // AA beli 10 lot @100 dari BB
    { date: '2026-12-17', f: null, b: {} },
  ]);
  assert.deepStrictEqual(ctx.bars.map((b) => [b.v, b.value, b.c]), [[1000, 100_000, 100], [0, 0, 100]]);
  assert.deepStrictEqual(ctx.flow.asing, [200, null]);
  assert.deepStrictEqual(ctx.flow.broker.BB[0], { lots: -1000, value: -100_000, gross: 1000, grossValue: 100_000 });
  assert.deepStrictEqual(ctx.flow.broker.AA[1], { lots: 0, value: 0, gross: 0, grossValue: 0 });
}

// Baseline 20 Hari: buang 2 tertinggi dan 2 terendah dari 20 nilai
assert.strictEqual(trimmedMean([1000, 1000, ...Array(16).fill(10), 0, 0]), 10);

const bar = (c, v = 1000, t = 0) => ({ t, o: c, h: c * 1.01, l: c * 0.99, c, v });
const flat = Array.from({ length: 40 }, (_, i) => bar(100, 1000, i));
assert.strictEqual(rvolAt(flat, 10), null, 'RVOL butuh 20 hari');
assert.strictEqual(rvolAt([...flat, bar(100, 4000)], 40), 4);

// outcome: +5% lebih dulu = up, -5% lebih dulu = down, keduanya sehari = flat
assert.strictEqual(outcome([bar(100), { ...bar(100), h: 106 }], 0), 'up');
assert.strictEqual(outcome([bar(100), { ...bar(100), l: 94 }], 0), 'down');
assert.strictEqual(outcome([bar(100), { ...bar(100), h: 106, l: 94 }], 0), 'flat');
assert.strictEqual(outcome([bar(100), bar(101)], 0), 'flat');

// evaluate: < 20 kejadian tidak ditampilkan; kejadian konsisten di atas peluang dasar lolos
const ev = (out, t) => ({ out, t });
assert.match(evaluate(Array(19).fill(ev('up', 0)), { up: 0.3, down: 0.3 }).reason, /belum cukup/);
const steady = Array.from({ length: 40 }, (_, t) => ev(t % 5 === 0 ? 'down' : 'up', t)); // 80% up di train dan test
const ok = evaluate(steady, { up: 0.3, down: 0.3 });
assert.strictEqual(ok.n, 40);
assert.strictEqual(ok.up, 0.8);
assert.match(evaluate(steady, { up: 0.9, down: 0.3 }).reason, /Belum lolos/, 'tidak lebih baik dari peluang dasar');
const drifting = Array.from({ length: 40 }, (_, t) => ev(t < 28 ? 'up' : 'down', t)); // train semua up, test semua down
assert.match(evaluate(drifting, { up: 0.3, down: 0.3 }).reason, /Belum lolos/, 'tidak terkalibrasi');

// Scanner harga (disembunyikan, ADR 0006; kodenya tetap diuji supaya bisa dinyalakan lagi)
assert.deepStrictEqual(SCANNERS.map((s) => s.id), ['akm_pasif', 'dis_pasif', 'beli_masif', 'jual_masif', 'akm_belum'], 'hanya 5 Scanner aktif');
const sc = (id) => ALL_SCANNERS.find((s) => s.id === id);
const run = (id, ctx, i) => sc(id).test(ctx, i, paramsOf(sc(id)));
const surge = [...flat, bar(100, 60_000_000)]; // RVOL 60000, nilai Rp6 M
assert.ok(run('lonjakan', { bars: surge }, 40));
assert.ok(!run('lonjakan', { bars: [...flat, bar(100, 4000)] }, 40), 'nilai transaksi di bawah Ambang Likuiditas');
assert.ok(!run('nilai_besar', { bars: surge }, 40), 'Rp6 miliar < Rp50 miliar');
assert.ok(run('nilai_besar', { bars: [...flat, bar(1000, 60_000_000)] }, 40), 'Rp60 miliar');
const spring = [...flat, { ...bar(100), l: 95, c: 100 }]; // tembus support 99 lalu close 100
assert.ok(run('spring', { bars: spring }, 40));
const sos = [...flat, bar(110, 3000)];
assert.ok(run('sos', { bars: sos }, 40));
assert.ok(!run('sos', { bars: [...flat, bar(110, 1000)] }, 40), 'butuh RVOL >= 2');

// Scanner Broker yang disembunyikan: MA-5 + Broker Konsisten, Akumulasi Top 5 Broker
{
  const up = [100, 100, 100, 100, 100, 110].map((c) => bar(c));
  const buyAll = (n) => Array.from({ length: n }, () => d(10, 1000));
  const flow = { asing: up.map(() => 0), broker: { AA: buyAll(6), BB: [d(-1, -1), ...buyAll(4), d(-1, -1)] } };
  assert.deepStrictEqual(run('ma5_broker', { bars: up, flow }, 5), { broker: 'AA' });
  assert.ok(!run('ma5_broker', { bars: up.map((b) => ({ ...b, c: 90 })), flow }, 5), 'close di bawah MA-5');
  assert.ok(!run('ma5_broker', { bars: up, flow }, 3), 'riwayat kurang dari 5 hari');
  assert.deepStrictEqual(run('top5_akm', { bars: up, flow }, 5), { broker: 'AA' }, '60 net buy vs 2 net sell');
  const even = { asing: flow.asing, broker: { AA: buyAll(6), BB: Array.from({ length: 6 }, () => d(-10, -1000)) } };
  assert.ok(!run('top5_akm', { bars: up, flow: even }, 5), 'beli = jual, rasio 1 < 1,5');
}

// Parameter pengguna: menggeser ambang mengubah hasil; nilai di luar batas dijepit
SCANNER_PARAMS.sos = { rvol: 4 };
assert.ok(!run('sos', { bars: sos }, 40), 'RVOL 3 < ambang pengguna 4');
SCANNER_PARAMS.sos = { rvol: 999 };
assert.strictEqual(paramsOf(sc('sos')).rvol, 20, 'dijepit ke max');
delete SCANNER_PARAMS.sos;
assert.ok(run('sos', { bars: sos }, 40), 'kembali ke bawaan');
assert.ok(sc('lonjakan').rule(paramsOf(sc('lonjakan'))).includes('3,5'));
for (const s of ALL_SCANNERS) assert.ok(s.rule(paramsOf(s)) && s.params.every((p) => p.def >= p.min && p.def <= p.max), s.id);

// 4 Scanner aktif dari hari Broker: AA beli 5 lot dari BB @100 setiap hari, volume rata (RVOL 1), harga diam
const steadyDays = (n, last = '2026-12-18') => Array.from({ length: n }, (_, k) => ({
  date: new Date(Date.parse(last) - (n - 1 - k) * 86_400_000).toISOString().slice(0, 10),
  f: 1, b: { AA: [100_000, 1e9, 100_000, 1e9], BB: [-100_000, -1e9, 100_000, 1e9] },
}));
{
  const ids = (days) => computeHits(brokerCtx(days), 0).map((h) => [h.id, h.broker]);
  assert.deepStrictEqual(ids(steadyDays(30)), [['akm_pasif', 'AA'], ['dis_pasif', 'BB'], ['beli_masif', 'AA'], ['jual_masif', 'BB'], ['akm_belum', 'AA']]);
  const thin = steadyDays(30).map((d) => ({ ...d, b: { AA: [5, 50_000, 5, 50_000], BB: [-5, -50_000, 5, 50_000] } }));
  assert.deepStrictEqual(computeHits(brokerCtx(thin)), [], 'Nilai Transaksi Rp50 ribu < minimal Rp1 miliar: tidak diperiksa');
  assert.strictEqual(computeHits(brokerCtx(steadyDays(30))).length, 5, 'tepat Rp1 miliar: lolos');
  assert.deepStrictEqual(ids(steadyDays(29)).map(([id]) => id), ['beli_masif', 'jual_masif', 'akm_belum'], 'Pasif butuh 10 hari + Baseline 20 Hari = 30 hari bursa');
  const moving = steadyDays(30).map((d, k) => ({ ...d, b: { AA: [5, 50_000 + k * 500, 5, 50_000 + k * 500], BB: [-5, -50_000 - k * 500, 5, 50_000 + k * 500] } }));
  assert.ok(!ids(moving).some(([id]) => id === 'akm_pasif'), 'Harga Rata-rata Transaksi naik 120 -> 129 dalam jendela 10 hari: bergerak > 5%');
  // volume 21 lot: AA net buy 1 lot (< 20%), CC net buy 20 lot (>= 20%) -> Beli Masif lewat CC
  const big = [{ date: '2026-12-18', f: 0, b: { AA: [1, 100, 1, 100], BB: [-1, -100, 1, 100], CC: [20, 2000, 20, 2000], DD: [-20, -2000, 20, 2000] } }];
  assert.deepStrictEqual(ids(big).filter(([id]) => id === 'beli_masif'), [['beli_masif', 'CC']]);

  // Akumulasi Belum Naik: kategori dan harga dibanding hari pertama periodenya
  const belum = (days) => computeHits(brokerCtx(days), 0).find((h) => h.id === 'akm_belum');
  assert.deepStrictEqual(belum(steadyDays(30)).cats.map((c) => [c.key, c.broker, c.base, c.chg]), [['asing', undefined, 100, 0], ['bandar', 'AA', 100, 0], ['pasif', 'AA', 100, 0]]);
  const noAsing = steadyDays(30).map((d, k) => (k === 25 ? { ...d, f: null } : d)); // asing belum rilis memutus deret 10 hari
  assert.ok(!belum(noAsing).cats.some((c) => c.key === 'asing'));
  // AA net buy 10 rb lot/hari dari volume 200 rb lot = 5% < 10%: bukan Bandar 1 besar, tapi tetap Pasif
  const small = steadyDays(30).map((d) => ({ ...d, f: 0, b: { AA: [10_000, 1e8, 190_000, 1.9e9], BB: [-10_000, -1e8, 210_000, 2.1e9] } }));
  assert.deepStrictEqual(belum(small).cats.map((c) => c.key), ['pasif']);
  // harga naik 100 -> 109,7 dalam 30 hari: Bandar 1 (+9,7% dari hari pertama) gugur, Asing dan Pasif 10 hari (+2,8%) tetap
  const up = steadyDays(30).map((d, k) => ({ ...d, b: { AA: [100_000, 1e9 * (1 + k / 300), 100_000, 1e9 * (1 + k / 300)], BB: [-100_000, -1e9 * (1 + k / 300), 100_000, 1e9 * (1 + k / 300)] } }));
  assert.deepStrictEqual(belum(up).cats.map((c) => c.key), ['asing', 'pasif']);
  const down = steadyDays(30).map((d, k) => ({ ...d, b: { AA: [100_000, 1e9 * (1 - k / 100), 100_000, 1e9 * (1 - k / 100)], BB: [-100_000, -1e9 * (1 - k / 100), 100_000, 1e9 * (1 - k / 100)] } }));
  assert.ok(belum(down).cats.every((c) => c.chg < 0), 'harga di bawah patokan tetap lolos');
}

// Harga Rata-rata Broker net: (nilai beli - nilai jual) / (lembar beli - lembar jual)
assert.strictEqual(brokerAvgPrice([{ lots: 100, value: 10000 }, { lots: -50, value: -4000 }], 1), 120);
assert.strictEqual(brokerAvgPrice([{ lots: 10, value: 1000 }, { lots: -10, value: -1100 }], 1), null);
assert.strictEqual(brokerAvgPrice([{ lots: 100, value: 10000 }, { lots: 100, value: 30000 }], 1, 1), 300, 'jendela 1 hari');

// buildStock: RVOL dari bar harga, hits dan Net Asing dari hari Broker; tanpa hari Broker tidak ada hits
const s = buildStock({ ticker: 'TEST' }, { meta: { regularMarketPrice: 100, regularMarketTime: 1 }, bars: surge }, steadyDays(30));
assert.deepStrictEqual(s.hits.map((h) => h.id), ['akm_pasif', 'dis_pasif', 'beli_masif', 'jual_masif', 'akm_belum']);
assert.strictEqual(Math.round(s.rvol), 60000);
assert.strictEqual(s.asingNet, 100, 'Net Asing 1 lot = 100 lembar');
assert.strictEqual(s.brokerLoad.days.length, 30, 'drawer memakai hari Broker yang sama');
assert.strictEqual(s.name, 'TEST', 'tanpa nama perusahaan: kode Emiten');
const bare = buildStock({ ticker: 'X' }, { meta: { shortName: 'Bank X Tbk', regularMarketPrice: 1, regularMarketTime: 1 }, bars: surge });
assert.deepStrictEqual([bare.name, bare.hits, bare.asingNet, bare.brokerLoad], ['Bank X Tbk', [], null, undefined]);
SCANNER_PARAMS.akm_pasif = { minHari: 11 }; // lebih dari jendela 10 hari: tidak mungkin lolos
rescan([s]);
assert.ok(!s.hits.some((h) => h.id === 'akm_pasif'), 'rescan memakai parameter baru');
delete SCANNER_PARAMS.akm_pasif;

// IHSG 1D: hanya hari bursa terakhir; prevClose dari close terakhir hari sebelumnya (data 5 hari)
const at = (d, hm) => Date.parse(`${d}T${hm}:00+07:00`);
const ses = lastSession({ meta: { symbol: '^JKSE', chartPreviousClose: 1 }, bars: [{ t: at('2026-12-21', '15:55'), c: 10 }, { t: at('2026-12-22', '09:00'), c: 11 }, { t: at('2026-12-22', '15:55'), c: 12 }] });
assert.deepStrictEqual([ses.bars.map((b) => b.c), ses.meta.chartPreviousClose], [[11, 12], 10]);
assert.strictEqual(lastSession({ meta: { chartPreviousClose: 7 }, bars: [{ t: at('2026-12-22', '09:00'), c: 11 }] }).meta.chartPreviousClose, 7, 'tanpa hari sebelumnya: prevClose Yahoo');
assert.throws(() => lastSession({ meta: { symbol: '^JKSE' }, bars: [] }), /data kosong/);
const ds = buildIhsg({ meta: { chartPreviousClose: 99, regularMarketTime: 1 }, bars: flat }, '1M');
assert.strictEqual(ds.series.length, ds.ma20.length);

// Scanner SMC: CHoCH, Order Block, FVG bullish, dan filter nilai (swing 3 candle)
{
  const bar = (c, o = c) => ({ o, h: Math.max(o, c) + 1, l: Math.min(o, c) - 1, c, v: 1e8 });
  const ids = (bars) => computeSmc(bars).map((h) => h.id);
  // naik ke 120, turun tembus swing low (tren turun), naik lagi tembus 120 = CHoCH
  const up = [100, 102, 104, 106, 108, 110, 112, 115, 120, 117, 114, 111, 108, 105, 102, 99, 96, 93, 90, 92, 94, 96, 98, 100, 102, 104, 106, 108, 110, 112, 114, 116, 118, 121, 124, 126].map((c) => bar(c));
  SCANNER_PARAMS[SMC_STRUCT.id] = { len: 3 };
  assert.deepStrictEqual(ids(up), ['smc_choch']);
  assert.deepStrictEqual(ids([...up, bar(120), bar(100), bar(92)]), ['smc_ob'], 'low turun menyentuh zona 89 sampai 91');
  SCANNER_PARAMS.smc_ob = { diskon: 5 }; // close 92 ada di posisi 8% rentang 89 sampai 127
  assert.deepStrictEqual(ids([...up, bar(120), bar(100), bar(92)]), [], 'di atas batas Discount tidak lolos');
  delete SCANNER_PARAMS.smc_ob;
  const flat = Array.from({ length: 35 }, () => bar(100));
  assert.deepStrictEqual(ids([...flat, bar(110, 100), bar(105), bar(104)]), ['smc_fvg'], 'low masuk celah 101 sampai 104');
  assert.deepStrictEqual(ids([...flat, bar(110, 100), bar(105), bar(100)]), [], 'wick ke bawah celah = tertutup');
  assert.deepStrictEqual(ids(up.map((b) => ({ ...b, v: 1e6 }))), [], 'nilai transaksi < Rp1 miliar');
  // Notifikasi SMC siang: close di dalam zona OB 89 sampai 91, atau maksimal 2% di atasnya
  const { nearOb, buildSiang, buildMalam } = require('./scripts/smc-alert.js');
  const near = (c) => nearOb([...up, bar(120), bar(100), bar(c)]);
  assert.deepStrictEqual([near(90).inside, near(92).inside, near(95)], [true, false, null], 'di zona, dekat, terlalu jauh');
  assert.ok(Math.abs(near(92).gap - (1 / 91) * 100) < 1e-9);
  assert.strictEqual(near(88.5), null, 'close di bawah zona: OB hilang');
  SCANNER_PARAMS.smc_ob = { diskon: 5 }; // close 92 di posisi 8% rentang swing
  assert.strictEqual(near(92), null, 'Siang: di atas batas Discount tidak dikirim');
  delete SCANNER_PARAMS.smc_ob;
  const r = (ticker, c, ob) => ({ ticker, close: c, chg: -1.5, ob: { btm: 89, top: 91, ...ob } });
  assert.strictEqual(buildSiang([r('AAA', 90, { inside: true, gap: -1 }), r('BBB', 92, { inside: false, gap: 1.1 })], 'Rabu, 23 Des, 10.15 WIB')[0],
    '🔔 SMC Siang: Dekat Bullish OB\nRabu, 23 Des, 10.15 WIB\n\n📍 Di dalam zona (1)\n#AAA · Rp90 (-1,50%)\n   Zona OB Rp89 sampai Rp91\n\n👀 Dekat zona, maks 2% di atas (1)\n#BBB · Rp92 (-1,50%)\n   Zona OB Rp89 sampai Rp91 · jarak 1,1%\n\nTotal: 2 Emiten');
  const m = buildMalam([{ ticker: 'AAA', close: 92, chg: 2, smc: [{ id: 'smc_ob', txt: 'Zona 89 sampai 91' }, { id: 'smc_choch', txt: 'tembus 120' }] }], 'Rabu, 23 Des 2026');
  assert.strictEqual(m[0], '🌙 SMC Malam: Bullish Hari Ini\nRabu, 23 Des 2026\n\n🧲 Retrace ke Bullish OB (1)\n#AAA · Rp92 (+2,00%)\n   Zona 89 sampai 91\n\n🔄 CHoCH Bullish (tren berbalik naik) (1)\n#AAA · Rp92 (+2,00%)\n   tembus 120\n\nTotal: 1 Emiten');
  const big = buildSiang(Array.from({ length: 120 }, (_, k) => r(`T${k}`, 90, { inside: true })), 'x');
  assert.ok(big.length > 1 && big.every((x) => x.length <= 4096) && big[1].startsWith('🔔 SMC Siang: Dekat Bullish OB (lanjutan)'));
  delete SCANNER_PARAMS[SMC_STRUCT.id];
  for (const m of [SMC_STRUCT, ...SMC_SCANNERS]) assert.ok(m.params.every((p) => p.def >= p.min && p.def <= p.max), m.id);
}

// === PIN admin, endpoint data, batch Alert (Redis dan Telegram tiruan) ===
const { pinOk, makeToken, authed } = require('./api/_lib.js');
const { buildAlerts, buildBelum, bandarOf } = require('./scripts/sync.js');

delete process.env.ADMIN_PIN;
assert.ok(!pinOk(''), 'tanpa ADMIN_PIN tidak ada PIN yang benar');
assert.ok(!authed({ headers: { authorization: `Bearer ${makeToken()}` } }), 'tanpa ADMIN_PIN tidak ada sesi yang sah');
process.env.ADMIN_PIN = '482913';
assert.ok(pinOk('482913') && !pinOk('482914') && !pinOk(482913) && !pinOk(undefined));
const tok = makeToken();
const as = (t) => ({ headers: { authorization: `Bearer ${t}` } });
assert.ok(authed(as(tok)));
assert.ok(!authed(as(makeToken(Date.now() - 8 * 86_400_000))), 'sesi lebih dari 7 hari kedaluwarsa');
assert.ok(!authed(as(tok.replace(/.$/, (c) => (c === '0' ? '1' : '0')))), 'tanda tangan diubah');
assert.ok(!authed(as(`${Date.now() + 9e12}.${tok.split('.')[1]}`)), 'kedaluwarsa diubah');
assert.ok(!authed({ headers: {} }));
process.env.ADMIN_PIN = '111111';
assert.ok(!authed(as(tok)), 'ganti PIN membatalkan sesi lama');
process.env.ADMIN_PIN = '482913';

// Notifikasi: Broker Akumulasi Pasif lalu Broker Beli Masif, dipecah di batas 4096 karakter Telegram tanpa memotong Emiten
const row = { ticker: 'BBCA', bandar: { hari: 35, satu: { code: 'AK', lots: 1_234_500, avg: 9640.4 }, dua: { code: 'SQ', lots: -20_000, avg: 9800 } }, sector: 'Financials', close: 9875, hits: [{ id: 'akm_pasif', broker: 'AK', avgPrice: 9640.4 }, { id: 'dis_pasif', broker: 'YP' }, { id: 'beli_masif', broker: 'ZP', avgPrice: 9810 }] };
const [one] = buildAlerts([row], 'Jumat, 11 Des 2026');
assert.strictEqual(one, 'SahamPulse: Jumat, 11 Des 2026\n\n🟢 Pasif = dibeli bertahap beberapa hari\n🔴 Masif = diborong dalam satu hari\n🎯 Bandar 1 = Broker dengan barang terbanyak\n🏢 Bandar 2 = Broker milik grup emiten itu sendiri\n\n#BBCA · Rp9.875\nFinancials\n🟢 Pasif: Broker AK, avg Rp9.640\n🔴 Masif: Broker ZP, avg Rp9.810\n🎯 Bandar 1 (35 hari terakhir): Broker AK, net beli 12.345 lot, avg Rp9.640\n🏢 Bandar 2 (35 hari terakhir): Broker SQ, net jual 200 lot, avg Rp9.800');
const same = { ...row, bandar: { ...row.bandar, dua: undefined }, sector: undefined, hits: [{ id: 'akm_pasif', broker: 'AK', avgPrice: 100 }, { id: 'beli_masif', broker: 'AK', avgPrice: 100 }] };
assert.strictEqual(buildAlerts([same], 'x')[0], 'SahamPulse: x\n\n🟢 Pasif = dibeli bertahap beberapa hari\n🔴 Masif = diborong dalam satu hari\n🎯 Bandar 1 = Broker dengan barang terbanyak\n🏢 Bandar 2 = Broker milik grup emiten itu sendiri\n\n#BBCA · Rp9.875\n🟢 Pasif: Broker AK, avg Rp100\n🔴 Masif: Broker AK, avg Rp100\n🎯 Bandar 1 (35 hari terakhir): Broker AK, net beli 12.345 lot, avg Rp9.640', 'tanpa sektor dan Broker grup: barisnya dilewati');
// Bandar 1 dari total semua hari (AK 10 + 1 lot), bukan pembeli terbesar hari terakhir (YP 5 lot)
const bd = bandarOf('BBCA', [{ date: '2026-12-17', f: 0, b: { AK: [10, 1e5, 10, 1e5], SQ: [-10, -1e5, 10, 1e5] } }, { date: '2026-12-18', f: 0, b: { AK: [1, 1e4, 1, 1e4], YP: [5, 5e4, 5, 5e4], SQ: [-6, -6e4, 6, 6e4] } }]);
assert.deepStrictEqual([bd.hari, bd.satu.code, bd.satu.lots, bd.dua.code, bd.dua.lots], [2, 'AK', 1100, 'SQ', -1600]);
assert.strictEqual(bandarOf('XYZ', [{ date: '2026-12-18', f: 0, b: { AK: [1, 1e4, 1, 1e4] } }]).dua, undefined);
// Notifikasi Akumulasi Belum Naik: lolos 2+ kategori di atas, sisanya per kategori
const bn = (ticker, cats) => ({ ticker, avgPrice: 1000, cats: cats.map(([key, name, chg, broker]) => ({ key, name, chg, base: 1000, broker })) });
assert.strictEqual(buildBelum([bn('BBB', [['pasif', 'Pasif', 1, 'YP']]), bn('AAA', [['asing', 'Asing', -2.5], ['bandar', 'Bandar 1', 0, 'AK']])], 'Jumat, 18 Des 2026')[0],
  '⏳ Akumulasi Belum Naik: Jumat, 18 Des 2026\nHarga = Harga Rata-rata Transaksi, dibanding hari pertama periode akumulasi.'
  + '\n\n⭐ Lolos 2 kategori atau lebih (1)\n#AAA · Rp1.000\n   Asing: -2,5% dari Rp1.000\n   Bandar 1 AK: +0,0% dari Rp1.000'
  + '\n\n🟢 Akumulasi Pasif (1)\n#BBB · Rp1.000\n   Pasif YP: +1,0% dari Rp1.000');
assert.ok(buildBelum(Array(200).fill(bn('ZZZ', [['pasif', 'Pasif', 1, 'YP']])), 'x').every((m) => m.length <= 4096));
const many = buildAlerts(Array(80).fill(row), 'Senin');
assert.ok(many.length > 1 && many.every((m) => m.length <= 4096 && m.startsWith('SahamPulse: Senin')));
assert.strictEqual(many.join('').split('#BBCA').length - 1, 80, 'semua Emiten terkirim');

(async () => {
  const db = new Map(), sent = [], hits = [];
  const hash = (k) => (db.has(k) ? db.get(k) : db.set(k, new Map()).get(k));
  const exec = ([cmd, k, ...a]) => {
    switch (cmd) {
      case 'GET': return db.get(k) ?? null;
      case 'SET': if (a.includes('NX') && db.has(k)) return null; db.set(k, a[0]); return 'OK';
      case 'INCR': db.set(k, String(Number(db.get(k) ?? 0) + 1)); return Number(db.get(k));
      case 'EXISTS': return db.has(k) ? 1 : 0;
      case 'HSET': for (let i = 0; i < a.length; i += 2) hash(k).set(a[i], a[i + 1]); return a.length / 2;
      case 'HGET': return db.get(k)?.get(a[0]) ?? null;
      case 'HGETALL': return [...(db.get(k) ?? [])].flat();
      case 'EXPIRE': return 1;
      case 'DEL': return [k, ...a].filter((x) => db.delete(x)).length;
    }
    throw new Error(`perintah tiruan belum ada: ${cmd}`);
  };
  // Sectors tiruan: AA beli 5 lot XYZ dari BB @100 setiap hari; data asing hari terakhir belum dirilis
  const LAST = '2026-12-18';
  const range = (a, b) => { const out = []; for (let d = a; d <= b; d = new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10)) out.push(d); return out; };
  const late = { broker: 0, price: 0 }; // berapa kali cek rilis dijawab "belum ada"
  const fakeSectors = (u) => {
    const p = u.pathname, q = u.searchParams;
    hits.push(p);
    if (p === '/v2/broker-activity/YP/' && late.broker-- > 0) return { data: [] };
    if (p === '/v2/daily/BBCA/') return late.price-- > 0 ? null : [{ date: LAST, open: 1, high: 1, low: 1, close: 1, volume: 1 }];
    if (p === '/v2/brokers/') return [{ code: 'AA' }, { code: 'BB' }];
    if (p === '/v2/companies/') return { results: [{ symbol: 'XYZ.JK', company_name: 'PT XYZ Tbk', query_values: { sector: 'Energy', sub_sector: 'Coal' } }], pagination: { has_next: false } };
    const ba = /^\/v2\/broker-activity\/(\w+)\/$/.exec(p);
    if (ba) {
      const sign = ba[1] === 'AA' ? 1 : -1, f = (d) => (d === LAST ? {} : { f_blot: 1, f_slot: 0 });
      return { data: range(q.get('start'), q.get('end')).map((date) => ({ date, summary: [{ symbol: 'XYZ.JK', nlot: 100_000 * sign, nval: 1e9 * sign, blot: sign > 0 ? 100_000 : 0, slot: sign > 0 ? 0 : 100_000, bval: sign > 0 ? 1e9 : 0, sval: sign > 0 ? 0 : 1e9, ...f(date) }] })) };
    }
    if (p === '/v2/daily/XYZ/') return [{ date: '2026-12-17', open: 100, high: 101, low: 99, close: 100, volume: 1000 }, { date: LAST, open: null, high: null, low: null, close: 102, volume: 1000 }];
    if (p !== '/v2/daily/NOPE/' && /^\/v2\/daily\/\w+\/$/.test(p)) return []; // universe tiruan tanpa harga; NOPE = kode tidak dikenal (404)
    return null;
  };
  let tgOk = true, open = true;
  global.fetch = async (url, opt) => {
    if (url.endsWith('/pipeline')) return { ok: true, json: async () => JSON.parse(opt.body).map((c) => ({ result: exec(c) })) };
    const u = new URL(url);
    if (u.host === 'query1.finance.yahoo.com') return { ok: true, json: async () => ({ chart: { result: [{ timestamp: open ? [Date.parse(`${LAST}T02:00:00Z`) / 1000] : [Date.parse('2026-12-17T02:00:00Z') / 1000] }] } }) };
    if (u.host === 'api.sectors.app') {
      const body = fakeSectors(u);
      return { ok: body !== null, status: body === null ? 404 : 200, json: async () => body };
    }
    sent.push(JSON.parse(opt.body));
    return { ok: true, json: async () => (tgOk ? { ok: true } : { ok: false, description: 'chat not found' }) };
  };
  Object.assign(process.env, { KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', TELEGRAM_BOT_TOKEN: '1:abc', TELEGRAM_CHAT_ID: '-100123', SECTORS_API_KEY: 'k' });
  const call = (fn, req) => new Promise((done) => {
    const res = { writeHead(status) { this.status = status; return this; }, end(b) { let body = b ?? null; try { body = JSON.parse(b); } catch {} done({ status: this.status, body }); } };
    fn({ headers: {}, ...req }, res);
  });

  // /api/auth: PIN benar memberi token sah; 5 PIN salah dari IP yang sama mengunci 15 menit
  const auth = require('./api/auth.js');
  const login = (pin, ip = '1.2.3.4') => call(auth, { method: 'POST', headers: { 'x-forwarded-for': ip }, body: { pin } });
  assert.strictEqual((await call(auth, { method: 'GET' })).status, 405);
  const good = await login('482913');
  assert.ok(good.status === 200 && authed(as(good.body.token)));
  for (let k = 0; k < 5; k++) assert.strictEqual((await login('000000')).status, 401);
  assert.strictEqual((await login('482913')).status, 429, 'PIN benar pun ditolak selama terkunci');
  assert.strictEqual((await login('482913', '5.6.7.8')).status, 200, 'IP lain tidak ikut terkunci');

  // Endpoint data menolak request tanpa sesi PIN
  const bearer = { authorization: `Bearer ${good.body.token}` };
  const chart = require('./api/chart.js');
  assert.strictEqual((await call(chart, { url: '/api/chart?s=BBCA.JK&range=1y&interval=1d' })).status, 401);
  const badParam = await call(chart, { url: '/api/chart?s=BBCA.JK&range=99y&interval=1d', headers: bearer });
  assert.strictEqual(badParam.status, 400, 'dengan token: lanjut ke validasi parameter');

  // Batch malam run pertama: 56 hari kalender Broker, Scanner, Notifikasi XYZ (Akumulasi Pasif + Beli Masif)
  const { run: sync } = require('./scripts/sync.js');
  const quiet = { log: () => {}, wait: async () => {}, now: Date.parse(`${LAST}T14:00:00Z`) };
  const first = await sync(quiet);
  assert.deepStrictEqual(first.failed, []);
  assert.strictEqual(hits.filter((p) => p.startsWith('/v2/broker-activity/')).length, 1 + 8, 'cek rilis + 2 Broker x 4 potongan 14 hari');
  assert.ok(first.notified === 1 && first.belumNotified === 1 && first.messages === 2 && sent.length === 2, 'pesan Pasif + Masif, lalu pesan Akumulasi Belum Naik');
  assert.match(sent[1].text, /\n\n⭐ Lolos 2 kategori atau lebih \(1\)\n#XYZ · Rp100\n   Bandar 1 AA: \+0,0% dari Rp100\n   Pasif AA: \+0,0% dari Rp100$/, 'asing hari terakhir belum rilis: tanpa kategori Asing');
  assert.strictEqual(sent[0].chat_id, '-100123');
  assert.match(sent[0].text, /\n\n#XYZ · Rp102\nEnergy\n🟢 Pasif: Broker AA, avg Rp100\n🔴 Masif: Broker AA, avg Rp100\n🎯 Bandar 1 \(35 hari terakhir\): Broker AA, net beli 3\.500\.000 lot, avg Rp100$/);
  const days = JSON.parse(db.get('broker:sym:XYZ'));
  assert.strictEqual(days.length, 35, 'disimpan 35 hari bursa');
  assert.deepStrictEqual([days.at(-1).f, days.at(-2).f], [null, 2], 'asing hari terakhir belum dirilis; AA dan BB masing-masing f_blot 1');
  const scan = JSON.parse(db.get('scan:latest'));
  assert.strictEqual(scan.date, LAST);
  assert.deepStrictEqual(scan.rows.map((r) => [r.ticker, r.name, r.avgPrice, r.asingNet]), [['XYZ', 'PT XYZ Tbk', 100, null]]);

  // Batch hari itu sudah selesai: run cadangan berhenti tanpa kredit, termasuk yang terlambat lewat tengah malam
  hits.length = 0;
  assert.strictEqual((await sync(quiet)).skipped, true);
  assert.strictEqual((await sync({ ...quiet, now: Date.parse(`${LAST}T19:34:00Z`) })).skipped, true);
  assert.strictEqual(hits.length, 0, 'run ganda: 0 kredit');

  // Belum ditandai selesai: hanya hari terakhir diambil ulang, tanpa kirim ulang (anti-spam)
  db.delete('sync:done');
  const again = await sync(quiet);
  assert.strictEqual(hits.filter((p) => p.startsWith('/v2/broker-activity/')).length, 1 + 2);
  assert.ok(!hits.includes('/v2/brokers/') && !hits.includes('/v2/companies/'), 'daftar Broker dan nama dari simpanan');
  assert.strictEqual(again.notified, 0);
  assert.strictEqual(sent.length, 2);
  assert.strictEqual(JSON.parse(db.get('broker:sym:XYZ')).length, 35);

  // Telegram gagal: tanda terkirim dihapus supaya run berikutnya mencoba lagi
  for (const k of [...db.keys()]) if (k.startsWith('alert:')) db.delete(k);
  db.delete('sync:done');
  tgOk = false;
  await assert.rejects(sync(quiet), /chat not found/);
  assert.ok(![...db.keys()].some((k) => k.startsWith('alert:')), 'tanda anti-spam dibatalkan');
  assert.ok(!db.has('sync:done'), 'batch gagal tidak ditandai selesai');
  tgOk = true;
  assert.strictEqual((await sync(quiet)).notified, 1, 'run berikutnya mengirim');

  // Menunggu rilis: mulai 18.30, Broker muncul di cek ketiga, harga di cek keempat
  const waits = [], evening = { ...quiet, now: Date.parse(`${LAST}T11:31:00Z`), wait: async (ms) => { waits.push(ms); } };
  const probes = () => hits.filter((p) => p === '/v2/broker-activity/YP/').length;
  db.delete('sync:done');
  hits.length = 0;
  Object.assign(late, { broker: 2, price: 1 });
  assert.ok(!(await sync(evening)).skipped);
  assert.deepStrictEqual([waits, probes()], [[1_800_000, 1_800_000, 1_800_000], 3]);
  assert.strictEqual(db.get('sync:done'), LAST);

  // Tidak rilis sampai 23.00: 10 cek lalu berhenti, tidak ditandai selesai
  db.delete('sync:done');
  hits.length = 0;
  late.broker = 99;
  await assert.rejects(sync(evening), /belum merilis data Broker/);
  assert.deepStrictEqual([hits.length, probes(), db.has('sync:done')], [10, 10, false]);

  // Run terlambat lewat tengah malam tetap memproses hari bursa kemarin, dengan sekali cek
  waits.length = 0;
  late.broker = 0;
  assert.ok(!(await sync({ ...evening, now: Date.parse(`${LAST}T19:34:00Z`) })).skipped);
  assert.deepStrictEqual([waits.length, db.get('sync:done')], [0, LAST]);

  // Harga tidak rilis sampai 23.00: batch tetap jalan dengan data Broker
  db.delete('sync:done');
  late.price = 10;
  assert.ok(!(await sync(evening)).skipped);
  db.delete('sync:done');

  // Libur bursa (IHSG tanpa bar hari ini): batch dilewati, tidak ada panggilan Sectors
  hits.length = 0;
  open = false;
  assert.strictEqual((await sync(quiet)).skipped, true);
  assert.strictEqual(hits.length, 0, 'libur: 0 kredit');
  open = true;

  // API dari Redis batch: Broker dan hasil Scanner tanpa kredit
  const broker = require('./api/broker.js'), scanApi = require('./api/scan.js'), daily = require('./api/daily.js');
  assert.strictEqual((await call(broker, { url: '/api/broker?s=XYZ' })).status, 401);
  assert.strictEqual((await call(broker, { url: '/api/broker?s=xyz.jk', headers: bearer })).status, 400);
  assert.strictEqual((await call(broker, { url: '/api/broker?s=XYZ', headers: bearer })).body.days.length, 35);
  assert.deepStrictEqual((await call(broker, { url: '/api/broker?s=ZZZZ', headers: bearer })).body, { days: [] });
  assert.strictEqual((await call(scanApi, { url: '/api/scan', headers: bearer })).body.rows[0].ticker, 'XYZ');
  // /api/daily: Emiten di luar universe diambil 90 hari dari Sectors sekali, lalu dari simpanan 6 jam
  hits.length = 0;
  const d1 = await call(daily, { url: '/api/daily?s=XYZ', headers: bearer });
  assert.deepStrictEqual([d1.status, d1.body.name, d1.body.bars.map((b) => b.c), d1.body.bars[1].h], [200, 'PT XYZ Tbk', [100, 102], 102]);
  await call(daily, { url: '/api/daily?s=XYZ', headers: bearer });
  assert.strictEqual(hits.length, 1, 'membuka ulang tidak memakan kredit');
  const nf = await call(daily, { url: '/api/daily?s=NOPE', headers: bearer });
  assert.deepStrictEqual([nf.status, nf.body.error], [404, 'NOPE tidak ditemukan di Sectors']);
  console.log('selftest OK');
})().catch((e) => { console.error(e); process.exit(1); });
