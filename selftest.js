// Cek kecil untuk perhitungan di public/data.js. Jalankan: npm test
const assert = require('node:assert');
const { trimmedMean, rvolAt, outcome, evaluate, SCANNERS, SCANNER_PARAMS, paramsOf, rescan, buildStock, buildIhsg, brokerAvgPrice } = require('./public/data.js');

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

// Scanner harga
const sc = (id) => SCANNERS.find((s) => s.id === id);
const run = (id, ctx, i) => sc(id).test(ctx, i, paramsOf(sc(id)));
const surge = [...flat, bar(100, 60_000_000)]; // RVOL 60000, nilai Rp6 M
assert.ok(run('lonjakan', { bars: surge }, 40));
assert.ok(!run('lonjakan', { bars: [...flat, bar(100, 4000)] }, 40), 'nilai transaksi di bawah Ambang Likuiditas');
const spring = [...flat, { ...bar(100), l: 95, c: 100 }]; // tembus support 99 lalu close 100
assert.ok(run('spring', { bars: spring }, 40));
const sos = [...flat, bar(110, 3000)];
assert.ok(run('sos', { bars: sos }, 40));
assert.ok(!run('sos', { bars: [...flat, bar(110, 1000)] }, 40), 'butuh RVOL >= 2');

// Parameter pengguna: menggeser ambang mengubah hasil; nilai di luar batas dijepit
SCANNER_PARAMS.sos = { rvol: 4 };
assert.ok(!run('sos', { bars: sos }, 40), 'RVOL 3 < ambang pengguna 4');
SCANNER_PARAMS.sos = { rvol: 999 };
assert.strictEqual(paramsOf(sc('sos')).rvol, 20, 'dijepit ke max');
delete SCANNER_PARAMS.sos;
assert.ok(run('sos', { bars: sos }, 40), 'kembali ke bawaan');
assert.ok(sc('lonjakan').rule(paramsOf(sc('lonjakan'))).includes('3,5'));

// Harga Rata-rata Broker net: (nilai beli - nilai jual) / (lembar beli - lembar jual)
assert.strictEqual(brokerAvgPrice([{ lots: 100, value: 10000 }, { lots: -50, value: -4000 }], 1), 120);
assert.strictEqual(brokerAvgPrice([{ lots: 10, value: 1000 }, { lots: -10, value: -1100 }], 1), null);
assert.strictEqual(brokerAvgPrice([{ lots: 100, value: 10000 }, { lots: 100, value: 30000 }], 1, 1), 300, 'jendela 1 hari');

// buildStock memberi hits dan RVOL
const s = buildStock({ ticker: 'TEST' }, { meta: { regularMarketPrice: 100, regularMarketTime: 1 }, bars: surge });
assert.ok(s.hits.some((h) => h.id === 'lonjakan'));
assert.strictEqual(Math.round(s.rvol), 60000);
assert.strictEqual(s.name, 'TEST', 'tanpa nama Yahoo: kode Emiten');
assert.strictEqual(buildStock({ ticker: 'X' }, { meta: { shortName: 'Bank X Tbk', regularMarketPrice: 1, regularMarketTime: 1 }, bars: surge }).name, 'Bank X Tbk');
SCANNER_PARAMS.lonjakan = { nilai: 100 }; // Rp100 miliar, di atas nilai transaksi Rp6 miliar
rescan([s]);
assert.ok(!s.hits.some((h) => h.id === 'lonjakan'), 'rescan memakai parameter baru');
delete SCANNER_PARAMS.lonjakan;

const ds = buildIhsg({ meta: { chartPreviousClose: 99, regularMarketTime: 1 }, bars: flat }, '1M');
assert.strictEqual(ds.series.length, ds.ma20.length);
console.log('selftest OK');
