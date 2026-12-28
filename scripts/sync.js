// Batch malam di GitHub Actions (.github/workflows/sync.yml), dipicu cron-job.org pukul 18.30 WIB, ADR 0006:
// 0. Menunggu Sectors merilis data hari itu, dicek tiap 30 menit sampai 23.00 WIB (1 kredit per cek)
// 1. Broker seluruh BEI dari Sectors broker-activity (1 kredit per Broker per 14 hari) -> Redis broker:sym:<KODE>
// 2. Harga harian 45 Emiten universe (1 kredit per Emiten per 90 hari) -> Redis daily:<KODE>
// 3. Scanner aktif untuk seluruh BEI dengan Parameter Scanner bawaan -> Redis scan:latest
// 4. Notifikasi ke Grup Telegram untuk Emiten yang lolos Akumulasi Pasif dan Beli Masif sekaligus.
// 5. Notifikasi terpisah untuk Emiten yang lolos Akumulasi Belum Naik.
//   npm run sync    kirim bila TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID terisi, selain itu pesan hanya dicetak
const { brokerCtx, computeHits, brokerSummary, IDX_UNIVERSE } = require('../public/data.js');
const { redis, tg, sectors, dailyBars } = require('../api/_lib.js');

const KEEP_DAYS = 35; // hari bursa Broker yang disimpan: jendela Pasif (maks 15) + Baseline 20 Hari
const FIRST_DAYS = 55; // run pertama: 56 hari kalender termasuk hari ini = 4 potongan 14 hari, sekitar 40 hari bursa
const BAR_DAYS = 260; // bar harga universe yang disimpan, sekitar 1 tahun bursa
const NOTIFY = ['akm_pasif', 'beli_masif']; // GLOSSARY Notifikasi: lolos keduanya sekaligus

const POLL = 30 * 60_000; // jarak cek rilis data Sectors
const PROBE = { broker: 'YP', emiten: 'BBCA' }; // hampir pasti bertransaksi setiap hari bursa

const DAY = 86_400_000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (d, n) => iso(Date.parse(d) + n * DAY);
const dayWib = (t) => iso(t + 7 * 3_600_000);
const minDay = (a, b) => (a < b ? a : b);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (n, d = 0) => n.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });

// [a, b] per `span` hari kalender, menutup from..to.
function windows(from, to, span) {
  const out = [];
  for (let a = from; a <= to; a = addDays(a, span)) out.push([a, minDay(addDays(a, span - 1), to)]);
  return out;
}

// Sectors dengan coba ulang untuk 429, 5xx, dan jaringan; jawaban itu tidak memakan kredit.
async function call(path, params, wait) {
  for (let k = 1; ; k++) {
    try {
      return await sectors(path, params);
    } catch (e) {
      if (k >= 8 || !/HTTP (429|5\d\d)|abort|timeout|fetch failed/i.test(e.message)) throw e;
      await wait(Math.min(60_000, 5000 * 2 ** (k - 1))); // 5, 10, 20, 40, lalu 60 detik: batas kecepatan Sectors tidak diumumkan
    }
  }
}

// fn untuk setiap item, maksimal n berjalan bersamaan.
async function pool(items, n, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}

// Redis per kelompok kecil: batas ukuran request Upstash.
async function getMany(keys) {
  const out = [];
  for (let i = 0; i < keys.length; i += 50) out.push(...(await redis(...keys.slice(i, i + 50).map((k) => ['GET', k]))));
  return out.map((v) => (v ? JSON.parse(v) : null));
}
async function setMany(pairs) {
  let batch = [], size = 0;
  for (const [k, v] of pairs) {
    if (size + v.length > 800_000 && batch.length) { await redis(...batch); batch = []; size = 0; }
    batch.push(['SET', k, v]);
    size += v.length;
  }
  if (batch.length) await redis(...batch);
}

// Broker seluruh BEI from..to -> { date: { KODE_EMITEN: { date, f, b } } }.
// Hari yang data asingnya belum dirilis Sectors (tidak ada satu pun kolom f_* terisi) diberi f = null.
async function fetchBrokerDays(codes, from, to, wait) {
  const acc = {}, released = new Set();
  const jobs = codes.flatMap((code) => windows(from, to, 14).map(([a, b]) => [code, a, b]));
  await pool(jobs, 2, async ([code, a, b]) => {
    const r = await call(`/v2/broker-activity/${code}/`, { start: a, end: b }, wait);
    for (const { date, summary } of r.data) {
      for (const x of summary) {
        const sym = x.symbol.replace(/\.JK$/i, '');
        const day = ((acc[date] ??= {})[sym] ??= { date, f: 0, b: {} });
        day.b[code] = [x.nlot, x.nval, x.blot + x.slot, x.bval + x.sval];
        if (x.f_blot != null || x.f_slot != null) {
          released.add(date);
          day.f += (x.f_blot ?? 0) - (x.f_slot ?? 0);
        }
      }
    }
  });
  for (const date in acc) if (!released.has(date)) for (const s in acc[date]) acc[date][s].f = null;
  return { acc, released };
}

// Nama dan sektor Emiten dari daftar perusahaan Sectors (1 kredit per 200), disimpan 30 hari.
// `where` yang selalu benar hanya supaya Sectors ikut mengembalikan sektor di query_values.
async function refreshNames(wait) {
  const names = [], sectorsOf = [];
  for (let offset = 0; offset < 2000; offset += 200) {
    const r = await call('/v2/companies/', { where: "sector like '%'", include_query_values: true, limit: 200, offset }, wait);
    const list = r.results ?? r.data ?? r;
    for (const c of list) {
      const s = c.symbol.replace(/\.JK$/i, '');
      names.push(s, c.company_name);
      if (c.query_values?.sector) sectorsOf.push(s, c.query_values.sector);
    }
    if (list.length < 200 || r.pagination?.has_next === false) break;
  }
  if (names.length) await redis(['HSET', 'names', ...names], ['EXPIRE', 'names', 30 * 86400]);
  if (sectorsOf.length) await redis(['HSET', 'sectors', ...sectorsOf], ['EXPIRE', 'sectors', 30 * 86400]);
}

// Harga harian 45 Emiten universe sampai `today`: lanjut dari bar terakhir yang tersimpan, run pertama 1 tahun.
async function syncDaily(today, wait, failed) {
  const stored = await getMany(IDX_UNIVERSE.map((m) => `daily:${m.ticker}`));
  const out = {};
  await pool(IDX_UNIVERSE.map((m, k) => [m.ticker, stored[k] || []]), 2, async ([t, bars]) => {
    const from = bars.length ? addDays(iso(bars.at(-1).t), 1) : addDays(today, -365);
    try {
      for (const [a, b] of windows(from, today, 90)) bars.push(...dailyBars(await call(`/v2/daily/${t}/`, { start: a, end: b }, wait)));
    } catch (e) {
      failed.push(`${t}: ${e.message}`);
    }
    out[t] = bars.filter((x, i) => i === 0 || x.t > bars[i - 1].t).slice(-BAR_DAYS); // urut naik, tanpa tanggal ganda
  });
  await setMany(Object.entries(out).map(([t, bars]) => [`daily:${t}`, JSON.stringify(bars)]));
  return out;
}

// Bandar 2: Broker yang satu grup dengan Emiten itu sendiri.
// shortcut: daftar tangan, hanya yang diketahui; tambah baris bila ada Emiten lain yang grupnya punya Broker.
const OWN_BROKER = {
  BBCA: 'SQ', BBRI: 'OD', BMRI: 'CC', BBNI: 'NI', NISP: 'TP', PNBN: 'GR', PANS: 'GR',
  SMMA: 'DH', BCAP: 'EP', TRIM: 'LG', RELI: 'LS',
};
const LABELS = [['akm_pasif', '🟢 Pasif'], ['beli_masif', '🔴 Masif']]; // label mengikuti Scanner yang meloloskan Broker itu

// Bandar 1 = Broker dengan net buy terbanyak (lembar) selama semua hari yang tersimpan; Bandar 2 = Broker grup Emiten.
function bandarOf(ticker, days) {
  const { all } = brokerSummary(brokerCtx(days), 0, days.length - 1);
  return { hari: days.length, satu: all.reduce((a, b) => (b.lots > a.lots ? b : a)), dua: all.find((x) => x.code === OWN_BROKER[ticker]) };
}
const bandarText = (x) => `Broker ${x.code}, net ${x.lots < 0 ? 'jual' : 'beli'} ${num(Math.abs(x.lots) / 100)} lot${x.avg > 0 ? `, avg Rp${num(Math.round(x.avg))}` : ''}`;

// Teks Notifikasi, dipecah per 4096 karakter (batas Telegram) supaya tidak ada Emiten yang terpotong.
function buildAlerts(rows, dateLabel) {
  const head = `SahamPulse: ${dateLabel}`;
  const msgs = [];
  let cur = `${head}\n\n🟢 Pasif = dibeli bertahap beberapa hari\n🔴 Masif = diborong dalam satu hari\n🎯 Bandar 1 = Broker dengan barang terbanyak\n🏢 Bandar 2 = Broker milik grup emiten itu sendiri`;
  for (const r of rows) {
    const block = `\n\n#${r.ticker} · Rp${num(r.close)}` + (r.sector ? `\n${r.sector}` : '')
      + LABELS.map(([id, label]) => {
        const h = r.hits.find((x) => x.id === id);
        return h?.broker ? `\n${label}: Broker ${h.broker}${h.avgPrice ? `, avg Rp${num(Math.round(h.avgPrice))}` : ''}` : '';
      }).join('')
      + `\n🎯 Bandar 1 (${r.bandar.hari} hari terakhir): ${bandarText(r.bandar.satu)}`
      + (r.bandar.dua ? `\n🏢 Bandar 2 (${r.bandar.hari} hari terakhir): ${bandarText(r.bandar.dua)}` : '');
    if (cur.length + block.length > 4096) {
      msgs.push(cur);
      cur = `${head} (lanjutan)`;
    }
    cur += block;
  }
  msgs.push(cur);
  return msgs;
}

// Libur bursa: IHSG di Yahoo (gratis) tidak punya bar hari ini. Yahoo gagal dihubungi = anggap buka,
// lebih baik memakai kredit daripada melewatkan hari bursa.
async function marketOpen(today) {
  try {
    const r = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/%5EJKSE?range=5d&interval=1d', { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15_000) });
    return (await r.json()).chart.result[0].timestamp.some((t) => dayWib(t * 1000) === today);
  } catch {
    return true;
  }
}

// Menunggu data Broker lalu harga hari itu rilis. Harga ikut ditunggu karena drawer hanya menampilkan
// hari Broker yang punya bar harga. Run yang mulai setelah batas waktu mengecek sekali saja.
async function waitForData(today, now, wait, log) {
  const has = async (path, rowsOf) => {
    try {
      return rowsOf(await call(path, { start: today, end: today }, wait)).some((x) => x.date === today);
    } catch (e) {
      if (/HTTP 404/.test(e.message)) return false;
      throw e;
    }
  };
  const until = Date.parse(`${today}T16:05:00Z`); // 23.00 WIB, dengan 5 menit kelonggaran untuk waktu mulai run
  let broker = false;
  for (let t = now; ; t += POLL) {
    const at = new Date(t + 7 * 3_600_000).toISOString().slice(11, 16);
    broker ||= await has(`/v2/broker-activity/${PROBE.broker}/`, (r) => r.data.filter((d) => d.summary.length));
    if (broker && (await has(`/v2/daily/${PROBE.emiten}/`, (r) => r.filter((d) => d.close != null)))) return log(`${at} WIB: data ${today} sudah rilis.`);
    log(`${at} WIB: ${broker ? 'harga' : 'data Broker'} ${today} belum rilis.`);
    if (t + POLL > until) break;
    await wait(POLL);
  }
  if (!broker) throw new Error(`Sectors belum merilis data Broker ${today}, batch berhenti.`);
  log('Batch lanjut tanpa harga hari ini.');
}

async function run({ wait = sleep, log = console.log, now = Date.now() } = {}) {
  // Sebelum 16.00 WIB dihitung hari sebelumnya: jadwal GitHub bisa terlambat sampai lewat tengah malam.
  const today = dayWib(now - 16 * 3_600_000);
  const skip = { skipped: true, brokerDates: 0, emiten: 0, scanRows: 0, failed: [], notified: 0, belumNotified: 0, messages: 0 };
  const [done] = await redis(['GET', 'sync:done']);
  if (done === today) {
    log(`${today}: batch sudah selesai, dilewati tanpa memakai kredit.`);
    return skip;
  }
  if (!(await marketOpen(today))) {
    log(`${today}: bursa libur, batch dilewati tanpa memakai kredit.`);
    return skip;
  }
  await waitForData(today, now, wait, log);
  const result = await batch(today, wait, log);
  await redis(['SET', 'sync:done', today]); // hanya bila berhasil, supaya run berikutnya mengulang batch yang gagal
  return result;
}

async function batch(today, wait, log) {
  const failed = [];
  const [datesRaw, symsRaw, codesRaw, hasNames] = await redis(['GET', 'broker:dates'], ['GET', 'broker:symbols'], ['GET', 'brokers'], ['EXISTS', 'sectors']);
  const dates = JSON.parse(datesRaw || '[]'), symbols = JSON.parse(symsRaw || '[]');
  let codes = JSON.parse(codesRaw || 'null');
  if (!codes) {
    codes = (await call('/v2/brokers/', {}, wait)).map((b) => b.code);
    await redis(['SET', 'brokers', JSON.stringify(codes), 'EX', 30 * 86400]);
  }
  if (!hasNames) await refreshNames(wait).catch((e) => failed.push(`nama Emiten: ${e.message}`));

  // 1. Broker. Hari terakhir yang tersimpan diambil ulang: data asingnya bisa belum dirilis saat run sebelumnya.
  const { acc, released } = await fetchBrokerDays(codes, dates.length ? dates.at(-1) : addDays(today, -FIRST_DAYS), today, wait);
  const newDates = Object.keys(acc).sort();
  const allDates = [...new Set([...dates, ...newDates])].sort().slice(-KEEP_DAYS);
  const allSyms = [...new Set([...symbols, ...newDates.flatMap((d) => Object.keys(acc[d]))])].sort();
  const old = await getMany(allSyms.map((s) => `broker:sym:${s}`));
  const blobs = {};
  allSyms.forEach((s, k) => {
    const byDate = new Map((old[k] || []).map((d) => [d.date, d]));
    for (const d of newDates) byDate.set(d, acc[d][s] ?? { date: d, f: released.has(d) ? 0 : null, b: {} });
    // setiap Emiten memuat semua hari bursa, hari tanpa transaksi kosong, supaya indeks hari sama untuk semua
    const days = allDates.map((d) => byDate.get(d) ?? { date: d, f: 0, b: {} });
    if (days.some((d) => Object.keys(d.b).length)) blobs[s] = days;
  });
  const keep = Object.keys(blobs);
  await setMany(keep.map((s) => [`broker:sym:${s}`, JSON.stringify(blobs[s])]));
  const gone = allSyms.filter((s) => !blobs[s]);
  if (gone.length) await redis(['DEL', ...gone.map((s) => `broker:sym:${s}`)]);
  await redis(['SET', 'broker:dates', JSON.stringify(allDates)], ['SET', 'broker:symbols', JSON.stringify(keep)]);

  // 2. Harga universe
  const daily = await syncDaily(today, wait, failed);

  // 3. Scanner seluruh BEI, hanya Emiten yang ditransaksikan di hari bursa terakhir
  const last = allDates.at(-1), rows = [];
  const flat = last ? await redis(['HGETALL', 'names'], ['HGETALL', 'sectors']) : [[], []];
  const [names, sectorOf] = flat.map((f) => Object.fromEntries((f || []).flatMap((v, i, a) => (i % 2 ? [] : [[v, a[i + 1]]]))));
  for (const s of keep) {
    const days = blobs[s], i = days.length - 1;
    if (days[i].date !== last || !Object.keys(days[i].b).length) continue;
    const ctx = brokerCtx(days), hits = computeHits(ctx);
    if (!hits.length) continue;
    const b = ctx.bars[i];
    rows.push({
      ticker: s, name: names[s] || s, avgPrice: Math.round(b.c), volume: b.v, value: b.value, asingNet: ctx.flow.asing[i], hits,
      topBuy: brokerSummary(ctx, i, i).buy.slice(0, 3).map((x) => x.code),
    });
  }
  if (last) await redis(['SET', 'scan:latest', JSON.stringify({ date: last, rows })]);
  const result = { brokerDates: newDates.length, emiten: keep.length, scanRows: rows.length, failed };
  const send = !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);

  // 4. Notifikasi Pasif + Masif, lalu 5. Notifikasi Akumulasi Belum Naik dalam pesan terpisah
  const main = await notifyMain(rows, last, blobs, daily, sectorOf, failed, send, wait, log);
  const belum = await notifyBelum(rows, last, send, log);
  return { ...result, ...main, belumNotified: belum.notified, messages: main.messages + belum.messages };
}

async function notifyMain(rows, last, blobs, daily, sectorOf, failed, send, wait, log) {
  const none = { notified: 0, messages: 0 };
  const cands = rows.filter((r) => NOTIFY.every((id) => r.hits.some((h) => h.id === id)));
  if (!cands.length) return none;
  let fresh = cands, keys = [];
  if (send) {
    // Anti-spam: satu Emiten sekali per hari bursa. SET NX tanpa "OK" = sudah terkirim.
    const res = await redis(...cands.map((r) => ['SET', `alert:${last}:${r.ticker}`, '1', 'NX', 'EX', 172800]));
    fresh = cands.filter((_, k) => res[k] === 'OK');
    keys = fresh.map((r) => `alert:${last}:${r.ticker}`);
  }
  const msgRows = [];
  for (const r of fresh) {
    r.bandar = bandarOf(r.ticker, blobs[r.ticker]);
    try {
      // harga dari simpanan universe, Emiten lain diambil 1 kredit
      const bars = daily[r.ticker] || dailyBars(await call(`/v2/daily/${r.ticker}/`, { start: addDays(last, -10), end: last }, wait));
      const k = bars.findIndex((x) => iso(x.t) === last), bar = bars[k], prev = bars[k - 1];
      if (!bar) throw new Error('harga hari itu belum ada');
      msgRows.push({ ...r, sector: sectorOf[r.ticker], close: bar.c, chgPct: prev ? ((bar.c - prev.c) / prev.c) * 100 : 0, high: bar.h, low: bar.l, volume: bar.v, value: bar.c * bar.v });
    } catch (e) {
      failed.push(`${r.ticker}: ${e.message}`);
      msgRows.push({ ...r, sector: sectorOf[r.ticker], close: r.avgPrice, chgPct: 0, high: r.avgPrice, low: r.avgPrice }); // tetap dikabarkan dengan Harga Rata-rata Transaksi
    }
  }
  if (!msgRows.length) return none;
  const dateLabel = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }).format(Date.parse(`${last}T02:00:00Z`));
  return { notified: msgRows.length, messages: await sendAll(buildAlerts(msgRows, dateLabel), send, keys, log) };
}

// Kirim ke Grup Telegram, atau hanya cetak bila bot belum diisi.
async function sendAll(msgs, send, keys, log) {
  if (!send) {
    log('TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID belum diisi: pesan hanya dicetak.');
    msgs.forEach((m) => log(`\n${m}`));
    return 0;
  }
  for (const text of msgs) {
    const r = await tg('sendMessage', { chat_id: process.env.TELEGRAM_CHAT_ID, text, link_preview_options: { is_disabled: true } });
    if (!r.ok) {
      if (keys.length) await redis(['DEL', ...keys]); // gagal kirim: tandai belum terkirim supaya run berikutnya mencoba lagi
      throw new Error(`Telegram: ${r.description || 'gagal mengirim'}`);
    }
  }
  return msgs.length;
}

// Notifikasi Akumulasi Belum Naik: lolos 2 kategori atau lebih di atas, sisanya dikelompokkan per kategori.
const BELUM_GROUPS = [['asing', '🌏 Akumulasi Asing'], ['bandar', '🎯 Bandar 1 net buy besar'], ['pasif', '🟢 Akumulasi Pasif']];
function buildBelum(rows, dateLabel) {
  const head = `⏳ Akumulasi Belum Naik: ${dateLabel}`;
  const line = (r) => `\n#${r.ticker} · Rp${num(r.avgPrice)}` + r.cats.map((c) =>
    `\n   ${c.name}${c.broker ? ` ${c.broker}` : ''}: ${c.chg >= 0 ? '+' : ''}${num(c.chg, 1)}% dari Rp${num(Math.round(c.base))}`).join('');
  const multi = rows.filter((r) => r.cats.length > 1).sort((a, b) => b.cats.length - a.cats.length || a.ticker.localeCompare(b.ticker));
  const parts = [
    ...(multi.length ? [`\n\n⭐ Lolos 2 kategori atau lebih (${multi.length})`, ...multi.map(line)] : []),
    ...BELUM_GROUPS.flatMap(([key, title]) => {
      const one = rows.filter((r) => r.cats.length === 1 && r.cats[0].key === key);
      return one.length ? [`\n\n${title} (${one.length})`, ...one.map(line)] : [];
    }),
  ];
  const msgs = [];
  let cur = `${head}\nHarga = Harga Rata-rata Transaksi, dibanding hari pertama periode akumulasi.`;
  for (const p of parts) {
    if (cur.length + p.length > 4096) { msgs.push(cur); cur = `${head} (lanjutan)`; }
    cur += p;
  }
  return [...msgs, cur];
}

async function notifyBelum(rows, last, send, log) {
  let fresh = rows.flatMap((r) => {
    const h = r.hits.find((x) => x.id === 'akm_belum');
    return h ? [{ ...r, cats: h.cats }] : [];
  });
  let keys = [];
  if (send && fresh.length) {
    // Anti-spam sendiri, terpisah dari tanda alert: Pasif + Masif
    const res = await redis(...fresh.map((r) => ['SET', `belum:${last}:${r.ticker}`, '1', 'NX', 'EX', 172800]));
    fresh = fresh.filter((_, k) => res[k] === 'OK');
    keys = fresh.map((r) => `belum:${last}:${r.ticker}`);
  }
  if (!fresh.length) return { notified: 0, messages: 0 };
  const dateLabel = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }).format(Date.parse(`${last}T02:00:00Z`));
  return { notified: fresh.length, messages: await sendAll(buildBelum(fresh, dateLabel), send, keys, log) };
}

if (require.main === module) {
  run()
    .then((r) => {
      console.log(JSON.stringify(r));
      if (r.failed.length) console.error(r.failed.join('\n'));
    })
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
}

module.exports = { run, buildAlerts, buildBelum, bandarOf };
