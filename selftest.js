// Cek kecil untuk perhitungan di public/data.js. Jalankan: npm test
const assert = require('node:assert');
const { trimmedMean, rvolAt, outcome, evaluate, SCANNERS, SCANNER_PARAMS, paramsOf, rescan, buildStock, buildIhsg, brokerAvgPrice, brokerSummary, computeMava, MAVA_SCANNERS, MAVA_BM, sessionRunning, IDX_UNIVERSE } = require('./public/data.js');

// Broker Summary 2 hari terakhir: net buy dan net sell terpisah, urut nilai bersih, avg = nilai bersih / lembar bersih
{
  const d = (lots, value) => ({ lots, value });
  const flow = { asing: [5, -2, 1], broker: { AA: [d(10, 1000), d(10, 1200), d(0, 0)], BB: [d(-5, -500), d(-5, -500), d(0, 0)], CC: [d(0, 0), d(1, 90), d(1, 110)] } };
  const bs = brokerSummary({ flow }, 2);
  assert.deepStrictEqual(bs.buy.map((r) => r.code), ['AA', 'CC']);
  assert.strictEqual(bs.buy[0].avg, 120);
  assert.deepStrictEqual(bs.sell.map((r) => r.code), ['BB']);
  assert.strictEqual(bs.asing, -1);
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

// === Bot Telegram ===
const { cleanAccount, parseCommand, buildMessage, webhookSecret } = require('./api/_lib.js');
const acc = cleanAccount({ tickers: ['BBCA', 'BBCA', 'bad<x>', 7], hidden: ['spring', 'palsu'], params: { sos: { rvol: 999, x: 1 }, palsu: { a: 1 } } });
assert.deepStrictEqual(acc, { tickers: ['BBCA'], hidden: ['spring'], params: { sos: { rvol: 20 } } }, 'input asing dibuang, parameter dijepit');
assert.deepStrictEqual(cleanAccount('x'), { tickers: [], hidden: [], params: {} });
assert.strictEqual(cleanAccount({ tickers: Array.from({ length: 300 }, (_, i) => `T${i}`) }).tickers.length, 200);
assert.deepStrictEqual(parseCommand('/start@Stocks2Plus_bot abc_-1'), { cmd: 'start', arg: 'abc_-1' });
assert.deepStrictEqual(parseCommand('halo'), { cmd: '', arg: '' });
const msg = buildMessage([{ ticker: 'BBCA', close: 9875, chgPct: 2.3, scanners: ['Spring', 'Sign of Strength'] }], 'Senin', 'https://x.app');
assert.ok(msg.includes('BBCA Rp9.875 (+2,30%)\nLolos Spring, Sign of Strength') && msg.endsWith('Buka https://x.app'));
const long = buildMessage(Array.from({ length: 200 }, () => ({ ticker: 'ABCD', close: 1, chgPct: -1, scanners: ['Lonjakan Volume, Spring, Sign of Strength'] })), 'Senin', '');
assert.ok(long.length <= 4096 && /Dan \d+ Emiten lain/.test(long), 'dipotong di batas Telegram');
delete process.env.TELEGRAM_BOT_TOKEN;
assert.strictEqual(webhookSecret(), null, 'tanpa token tidak ada rahasia yang bisa ditebak');

// Alur hubungkan -> /start -> /stop dengan Redis dan Telegram tiruan
(async () => {
  const db = new Map(), sets = new Map(), sentTo = [];
  const exec = ([cmd, k, ...a]) => {
    switch (cmd) {
      case 'GET': return db.get(k) ?? null;
      case 'GETDEL': { const v = db.get(k) ?? null; db.delete(k); return v; }
      case 'SET': db.set(k, a[0]); return 'OK';
      case 'DEL': return +db.delete(k);
      case 'MGET': return [k, ...a].map((x) => db.get(x) ?? null);
      case 'SADD': (sets.get(k) || sets.set(k, new Set()).get(k)).add(a[0]); return 1;
      case 'SREM': return +(sets.get(k)?.delete(a[0]) ?? 0);
      case 'SMEMBERS': return [...(sets.get(k) || [])];
    }
    throw new Error(`perintah tiruan belum ada: ${cmd}`);
  };
  global.fetch = async (url, opt) => {
    if (url.endsWith('/pipeline')) return { ok: true, json: async () => JSON.parse(opt.body).map((c) => ({ result: exec(c) })) };
    const p = JSON.parse(opt.body);
    sentTo.push(p);
    return { ok: true, json: async () => ({ ok: true }) };
  };
  Object.assign(process.env, { KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', TELEGRAM_BOT_TOKEN: '1:abc' });
  const call = (fn, req) => new Promise((done) => {
    const res = { headersSent: false, writeHead(status) { this.status = status; this.headersSent = true; return this; }, end(b) { done({ status: this.status, body: b ? JSON.parse(b) : null }); } };
    fn(req, res);
  });
  const sync = require('./api/sync.js'), telegram = require('./api/telegram.js');
  const key = '123e4567-e89b-42d3-a456-426614174000';
  const asBrowser = (method, body) => call(sync, { method, headers: { 'x-sync-key': key }, body });

  assert.strictEqual((await call(sync, { method: 'GET', headers: { 'x-sync-key': 'bukan-uuid' } })).status, 400);
  assert.strictEqual((await asBrowser('GET')).status, 404, 'belum ada akun');
  assert.strictEqual((await asBrowser('PUT', { tickers: ['BBCA'] })).status, 404, 'PUT tidak membuat akun');
  const { body: { code } } = await asBrowser('POST', { tickers: ['BBCA', 'TLKM'] });
  assert.ok(code && !JSON.stringify([...db]).includes(key), 'kunci asli tidak disimpan');

  const hook = (text, secret = webhookSecret()) => call(telegram, { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret }, body: { message: { chat: { id: 42, type: 'private' }, text } } });
  assert.strictEqual((await hook(`/start ${code}`, 'salah')).status, 401);
  await hook(`/start ${code}`);
  assert.match(sentTo.at(-1).text, /Terhubung.*2 Emiten/);
  assert.strictEqual((await asBrowser('GET')).body.linked, true);
  await hook(`/start ${code}`);
  assert.match(sentTo.at(-1).text, /kedaluwarsa/, 'kode sekali pakai');

  await asBrowser('PUT', { tickers: ['BBRI'] });
  assert.deepStrictEqual(JSON.parse([...db].find(([k]) => k.startsWith('user:'))[1]).tickers, ['BBRI']);
  assert.strictEqual(JSON.parse([...db].find(([k]) => k.startsWith('user:'))[1]).chat, 42, 'PUT menjaga chat');

  // notify: bar terakhir hari ini dengan lonjakan volume -> satu Notifikasi; Scanner tersembunyi tidak ikut
  const notify = require('./api/notify.js');
  const now = Date.now(), day = 86_400_000;
  const series = surge.map((b, i) => ({ ...b, t: Math.floor((now - (surge.length - 1 - i) * day) / 1000) }));
  const yahoo = { chart: { result: [{ meta: { regularMarketPrice: 100, regularMarketTime: 1 }, timestamp: series.map((b) => b.t),
    indicators: { quote: [{ open: series.map((b) => b.o), high: series.map((b) => b.h), low: series.map((b) => b.l), close: series.map((b) => b.c), volume: series.map((b) => b.v) }] } }] } };
  const tgFetch = global.fetch;
  global.fetch = async (url, opt) => url.includes('yahoo') ? { ok: true, json: async () => yahoo } : tgFetch(url, opt);
  process.env.CRON_SECRET = 'rahasia';
  assert.strictEqual((await call(notify, { method: 'GET', headers: {} })).status, 401, 'tanpa CRON_SECRET ditolak');
  await asBrowser('PUT', { tickers: ['BBRI'], hidden: ['sos'] });
  const before = sentTo.length;
  const out = await call(notify, { method: 'GET', headers: { authorization: 'Bearer rahasia' } });
  assert.deepStrictEqual(out.body, { users: 1, emiten: 1, sent: 1 });
  assert.match(sentTo.at(-1).text, /BBRI Rp100 .*\nLolos Lonjakan Volume$/m);
  assert.strictEqual(sentTo.length, before + 1);
  await asBrowser('PUT', { tickers: ['BBRI'], hidden: ['lonjakan'] });
  assert.strictEqual((await call(notify, { method: 'GET', headers: { authorization: 'Bearer rahasia' } })).body.sent, 0, 'Scanner tersembunyi tidak dikirim');
  global.fetch = tgFetch;

  await hook('/stop');
  assert.strictEqual((await asBrowser('GET')).body.linked, false);
  assert.strictEqual(sets.get('users').size, 0);
  await asBrowser('DELETE');
  assert.strictEqual((await asBrowser('GET')).status, 404);
  console.log('selftest OK');
})().catch((e) => { console.error(e); process.exit(1); });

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
  for (const m of MAVA_SCANNERS) assert.ok(m.rule(paramsOf(m)) && m.params.every((d) => d.def >= d.min && d.def <= d.max), m.id);
}
