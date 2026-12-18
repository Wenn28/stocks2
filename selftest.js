// Cek kecil untuk perhitungan di public/data.js, PIN di api/, dan batch Alert di scripts/. Jalankan: npm test
const assert = require('node:assert');
const { trimmedMean, rvolAt, outcome, evaluate, SCANNERS, SCANNER_PARAMS, paramsOf, rescan, buildStock, buildIhsg, brokerAvgPrice, brokerSummary, brokerFlow, consistentBuyers, maAt, dominantBrokers, computeMava, MAVA_SCANNERS, MAVA_BM, sessionRunning, IDX_UNIVERSE } = require('./public/data.js');

// Broker Summary hari ke-1 sampai ke-2: net buy dan net sell terpisah, urut nilai bersih, avg = nilai bersih / lembar bersih
const d = (lots, value, gross = Math.abs(lots), grossValue = Math.abs(value)) => ({ lots, value, gross, grossValue });
{
  const flow = { asing: [5, -2, 1], broker: { AA: [d(10, 1000), d(10, 1200), d(0, 0)], BB: [d(-5, -500), d(-5, -500), d(0, 0)], CC: [d(0, 0), d(1, 90), d(1, 110, 3, 330)] } };
  const bs = brokerSummary({ flow }, 1, 2);
  assert.deepStrictEqual(bs.buy.map((r) => r.code), ['AA', 'CC']);
  assert.strictEqual(bs.buy[0].avg, 120);
  assert.deepStrictEqual(bs.sell.map((r) => r.code), ['BB']);
  assert.strictEqual(bs.asing, -1);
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

// RVOL sementara hanya saat bar terakhir hari ini (WIB) dan belum 16.15
{
  const at = (iso) => Date.parse(iso + '+07:00');
  assert.ok(sessionRunning(at('2026-03-02T09:00'), at('2026-03-02T11:00')));
  assert.ok(!sessionRunning(at('2026-03-02T09:00'), at('2026-03-02T16:15')), 'bursa tutup');
  assert.ok(!sessionRunning(at('2026-03-02T09:00'), at('2026-03-03T10:00')), 'bar kemarin');
  assert.strictEqual(new Set(IDX_UNIVERSE.map((x) => x.ticker)).size, 45, '45 Emiten tanpa ganda');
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

// Scanner harga
const sc = (id) => SCANNERS.find((s) => s.id === id);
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

// Scanner Broker baru (data contoh): MA-5 + Broker Konsisten, Akumulasi Top 5 Broker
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
for (const s of SCANNERS) assert.ok(s.rule(paramsOf(s)) && s.params.every((p) => p.def >= p.min && p.def <= p.max), s.id);

// Harga Rata-rata Broker net: (nilai beli - nilai jual) / (lembar beli - lembar jual)
assert.strictEqual(brokerAvgPrice([{ lots: 100, value: 10000 }, { lots: -50, value: -4000 }], 1), 120);
assert.strictEqual(brokerAvgPrice([{ lots: 10, value: 1000 }, { lots: -10, value: -1100 }], 1), null);
assert.strictEqual(brokerAvgPrice([{ lots: 100, value: 10000 }, { lots: 100, value: 30000 }], 1, 1), 300, 'jendela 1 hari');

// buildStock memberi hits dan RVOL; data contoh Broker punya 8 kode dengan gross >= |net|
const s = buildStock({ ticker: 'TEST' }, { meta: { regularMarketPrice: 100, regularMarketTime: 1 }, bars: surge });
assert.ok(s.hits.some((h) => h.id === 'lonjakan'));
assert.strictEqual(Math.round(s.rvol), 60000);
assert.strictEqual(s.name, 'TEST', 'tanpa nama Yahoo: kode Emiten');
assert.deepStrictEqual(Object.keys(s.flow.broker), ['YP', 'CC', 'PD', 'BK', 'AK', 'ZP', 'MG', 'KZ']);
assert.ok(Object.values(s.flow.broker).every((days) => days.every((x) => x.gross >= Math.abs(x.lots))));
assert.strictEqual(buildStock({ ticker: 'X' }, { meta: { shortName: 'Bank X Tbk', regularMarketPrice: 1, regularMarketTime: 1 }, bars: surge }).name, 'Bank X Tbk');
SCANNER_PARAMS.lonjakan = { nilai: 100 }; // Rp100 miliar, di atas nilai transaksi Rp6 miliar
rescan([s]);
assert.ok(!s.hits.some((h) => h.id === 'lonjakan'), 'rescan memakai parameter baru');
delete SCANNER_PARAMS.lonjakan;

const ds = buildIhsg({ meta: { chartPreviousClose: 99, regularMarketTime: 1 }, bars: flat }, '1M');
assert.strictEqual(ds.series.length, ds.ma20.length);

// Scanner MAVA: BM = candle hijau nilai >= 5x rata-rata 20 hari; SAV = Low hari BM; close < SAV = TBM
{
  const day = (c, v, o = c) => ({ t: 0, o, h: Math.max(o, c) * 1.01, l: Math.min(o, c) * 0.99, c, v });
  const base = Array.from({ length: 40 }, () => day(100, 1e7)); // nilai Rp1 miliar per hari
  const bmDay = { t: 0, o: 100, h: 106, l: 99, c: 105, v: 1e8 }; // nilai Rp10,5 miliar, SAV 99
  const ids = (bars) => computeMava(bars).map((h) => h.id);
  assert.ok(ids([...base, bmDay]).includes('fca_jump'), 'nilai melompat 1 digit');
  const quiet = [...base, bmDay, day(104, 3e6), day(104, 3e6)]; // Vol% 3, nilai Rp312 juta
  assert.ok(ids(quiet).includes('under20_bm'));
  assert.ok(ids(quiet).includes('days_after_bm'));
  const broken = [...quiet, day(98, 3e6)]; // close di bawah SAV 99
  assert.ok(!ids(broken).includes('under20_bm'), 'TBM tidak lolos #1');
  assert.match(computeMava(broken).find((h) => h.id === 'days_after_bm').txt, /TBM/);
  assert.ok(!ids([...base, day(104, 3e6)]).includes('days_after_bm'), 'tanpa BM');

  // Parameter pengguna Scanner MAVA: mengubah angka mengubah hasil, rescan ikut menghitung ulang
  SCANNER_PARAMS.under20_bm = { volPct: 2 };
  assert.ok(!ids(quiet).includes('under20_bm'), 'Vol% 3 > batas pengguna 2');
  const st = { bars: quiet, flow: { asing: quiet.map(() => 0), broker: {} }, hits: [], mava: [] };
  delete SCANNER_PARAMS.under20_bm;
  rescan([st]);
  assert.ok(st.mava.some((h) => h.id === 'under20_bm'), 'rescan menghitung ulang MAVA');
  SCANNER_PARAMS[MAVA_BM.id] = { kali: 20 }; // nilai BM 10,5x rata-rata
  assert.ok(!ids(quiet).includes('days_after_bm'), 'pengali BM pengguna');
  delete SCANNER_PARAMS[MAVA_BM.id];
  for (const m of MAVA_SCANNERS) assert.ok(m.rule(paramsOf(m)) && m.params.every((p) => p.def >= p.min && p.def <= p.max), m.id);
}

// === PIN admin, endpoint data, batch Alert (Redis dan Telegram tiruan) ===
const { pinOk, makeToken, authed } = require('./api/_lib.js');
const { buildAlerts } = require('./scripts/sync.js');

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

// Alert: format ringkas, dipecah di batas 4096 karakter Telegram tanpa memotong Emiten
const row = { ticker: 'BBCA', close: 9875, chgPct: 2.3, high: 9900, low: 9700, volume: 12_300_000, value: 121.5e9, hits: [{ name: 'Lonjakan Volume' }, { name: 'Spring' }], topBuy: ['YP', 'CC', 'PD'] };
const [one] = buildAlerts([row], 'Jumat, 11 Des 2026', false);
assert.strictEqual(one.replace(/ /g, ' '), 'SahamPulse: Alert Jumat, 11 Des 2026\n\nBBCA Rp9.875 (+2,30%)\nH 9.900 · L 9.700 · Vol 123 rb lot · Nilai Rp121,5 M\nLolos: Lonjakan Volume, Spring\nTop net buy Broker (data contoh): YP, CC, PD');
const many = buildAlerts(Array(80).fill(row), 'Senin', true);
assert.ok(many.length > 1 && many.every((m) => m.length <= 4096 && m.startsWith('DATA CONTOH.')));
assert.strictEqual(many.join('').split('BBCA Rp').length - 1, 80, 'semua Emiten terkirim');

(async () => {
  const db = new Map(), sent = [];
  const exec = ([cmd, k, ...a]) => {
    switch (cmd) {
      case 'GET': return db.get(k) ?? null;
      case 'SET': if (a.includes('NX') && db.has(k)) return null; db.set(k, a[0]); return 'OK';
      case 'INCR': db.set(k, String(Number(db.get(k) ?? 0) + 1)); return Number(db.get(k));
      case 'EXPIRE': return 1;
      case 'DEL': return [k, ...a].filter((x) => db.delete(x)).length;
    }
    throw new Error(`perintah tiruan belum ada: ${cmd}`);
  };
  let tgOk = true;
  global.fetch = async (url, opt) => {
    if (url.endsWith('/pipeline')) return { ok: true, json: async () => JSON.parse(opt.body).map((c) => ({ result: exec(c) })) };
    sent.push(JSON.parse(opt.body));
    return { ok: true, json: async () => (tgOk ? { ok: true } : { ok: false, description: 'chat not found' }) };
  };
  Object.assign(process.env, { KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', TELEGRAM_BOT_TOKEN: '1:abc', TELEGRAM_CHAT_ID: '-100123' });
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
  const chart = require('./api/chart.js');
  const noTok = await call(chart, { url: '/api/chart?s=BBCA.JK&range=1y&interval=1d' });
  assert.strictEqual(noTok.status, 401);
  const badParam = await call(chart, { url: '/api/chart?s=BBCA.JK&range=99y&interval=1d', headers: { authorization: `Bearer ${good.body.token}` } });
  assert.strictEqual(badParam.status, 400, 'dengan token: lanjut ke validasi parameter');

  // Batch Alert: data contoh dikirim ke grup; run kedua di hari yang sama tidak mengirim ulang (anti-spam)
  const { run: sync } = require('./scripts/sync.js');
  const quiet = { log: () => {}, wait: async () => {} };
  const first = await sync({ mock: true, sendMock: true, ...quiet });
  assert.ok(first.alerts > 0 && first.messages === sent.length, 'ada Alert terkirim');
  assert.ok(sent.every((m) => m.chat_id === '-100123' && m.text.startsWith('DATA CONTOH.')));
  assert.match(sent[0].text, /Lolos: .*Lonjakan Volume/);
  const again = await sync({ mock: true, sendMock: true, ...quiet });
  assert.strictEqual(again.alerts, 0, 'Emiten + Scanner yang sama tidak dikirim dua kali sehari');
  assert.strictEqual(sent.length, first.messages);
  assert.strictEqual((await sync({ mock: true, ...quiet })).messages, 0, 'mode contoh tanpa --send hanya mencetak');

  // Telegram gagal: tanda terkirim dihapus supaya run berikutnya mencoba lagi
  db.clear();
  tgOk = false;
  await assert.rejects(sync({ mock: true, sendMock: true, ...quiet }), /chat not found/);
  assert.ok(![...db.keys()].some((k) => k.startsWith('alert:')), 'tanda anti-spam dibatalkan');
  tgOk = true;
  assert.ok((await sync({ mock: true, sendMock: true, ...quiet })).alerts > 0, 'run berikutnya mengirim');
  console.log('selftest OK');
})().catch((e) => { console.error(e); process.exit(1); });
