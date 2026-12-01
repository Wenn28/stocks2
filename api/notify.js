// Dipanggil Vercel Cron tiap hari bursa setelah tutup: jalankan Scanner per pengguna, kirim Notifikasi Telegram.
const { parseChart, buildStock, SCANNER_PARAMS } = require('../public/data.js');
const { redis, unlinkUser, tg, buildMessage, json } = require('./_lib.js');

const dayWib = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(t); // YYYY-MM-DD

async function chartOf(ticker) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${ticker}.JK?range=2y&interval=1d`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`${ticker}: HTTP ${r.status}`);
  return parseChart(ticker, await r.json());
}

async function run() {
  const [hashes] = await redis(['SMEMBERS', 'users']);
  if (!hashes.length) return { users: 0, sent: 0 };
  const [raws] = await redis(['MGET', ...hashes.map((h) => `user:${h}`)]);
  const users = raws.map((raw, k) => raw && { h: hashes[k], ...JSON.parse(raw) }).filter((u) => u?.chat);

  // Tiap Emiten diambil sekali untuk semua pengguna, 4 paralel.
  // shortcut: semua Emiten dalam satu fungsi (maks 60 detik); pecah per batch bila Watchlist gabungan > ~300 Emiten
  const today = dayWib(new Date());
  const charts = new Map(), queue = [...new Set(users.flatMap((u) => u.tickers))];
  const worker = async () => {
    for (let t; (t = queue.shift()); ) {
      try {
        const c = await chartOf(t);
        if (c.bars.length && dayWib(c.bars.at(-1).t) === today) charts.set(t, c); // tanpa bar hari ini (libur) = lewati
      } catch {}
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (!charts.size) return { users: users.length, sent: 0, reason: 'Tidak ada data bursa hari ini' };

  const dateLabel = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date());
  const appUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '';
  let sent = 0;
  for (const u of users) {
    // SCANNER_PARAMS milik modul data.js: isi dengan Parameter Scanner pengguna ini
    for (const k of Object.keys(SCANNER_PARAMS)) delete SCANNER_PARAMS[k];
    Object.assign(SCANNER_PARAMS, u.params);
    const hidden = new Set(u.hidden);
    const rows = [];
    for (const t of u.tickers) {
      const c = charts.get(t);
      if (!c) continue;
      const s = buildStock({ ticker: t }, c);
      // Scanner berbasis data contoh (asing, broker) tidak dikirim: datanya bukan data asli
      const names = s.hits.filter((x) => !x.sample && !hidden.has(x.id)).map((x) => x.name);
      if (names.length) rows.push({ ticker: t, close: s.price, chgPct: s.chgPct, scanners: names });
    }
    if (!rows.length) continue;
    const r = await tg('sendMessage', { chat_id: u.chat, text: buildMessage(rows, dateLabel, appUrl), link_preview_options: { is_disabled: true } });
    if (r.ok) sent++;
    else if (r.error_code === 403) await unlinkUser(u.h); // pengguna memblokir bot
  }
  return { users: users.length, emiten: charts.size, sent };
}

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return json(res, 401, { error: 'Tidak diizinkan' });
  try {
    json(res, 200, await run());
  } catch (e) {
    json(res, 502, { error: e.message });
  }
};
