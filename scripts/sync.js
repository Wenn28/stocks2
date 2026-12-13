// Batch harian, dijalankan GitHub Actions setelah bursa tutup (.github/workflows/sync.yml):
// ambil bar harian Emiten, jalankan Scanner, kirim Alert ke satu Grup Telegram (TELEGRAM_CHAT_ID).
// Di luar Vercel supaya 45 Emiten x jeda antar-request tidak kena batas waktu fungsi.
//   npm run sync                 data Yahoo; kirim bila TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID terisi, selain itu hanya dicetak
//   npm run sync:mock            18 Emiten data contoh, hanya dicetak
//   npm run sync:mock -- --send  data contoh dikirim ke grup (pesan diberi tanda DATA CONTOH)
const { parseChart, buildStock, brokerSummary, IDX_UNIVERSE } = require('../public/data.js');
const { redis, tg } = require('../api/_lib.js');

const dayWib = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(t); // YYYY-MM-DD
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (n, d = 0) => n.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
const compact = (n) => n.toLocaleString('id-ID', { notation: 'compact', maximumFractionDigits: 1 });

// Bar harian 2 tahun dari Yahoo. Jawaban 403/429/5xx, timeout, atau jaringan putus dicoba ulang setelah 2, 4, 8 detik.
async function fetchBars(ticker, wait = sleep, tries = 4) {
  for (let k = 1; ; k++) {
    let r = null;
    try {
      r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${ticker}.JK?range=2y&interval=1d`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {}
    if (r?.ok) return parseChart(ticker, await r.json());
    const retry = !r || r.status === 403 || r.status === 429 || r.status >= 500;
    if (!retry || k >= tries) throw new Error(`${ticker}: ${r ? `HTTP ${r.status}` : 'tidak ada jawaban'}`);
    await wait(2000 * 2 ** (k - 1));
  }
}

// Data contoh: 120 hari kalender sampai hari ini, acak tapi tetap per kode. Tiga Emiten pertama diberi
// volume 6x di hari terakhir supaya Lonjakan Volume ikut teruji.
const MOCK_TICKERS = ['BBCA', 'BBRI', 'BMRI', 'TLKM', 'ASII', 'BREN', 'GOTO', 'ANTM', 'ADRO', 'PGAS', 'UNVR', 'ICBP', 'KLBF', 'MDKA', 'BBNI', 'AMRT', 'INCO', 'PTBA'];
function mockChart(ticker, k, now = Date.now()) {
  let x = [...ticker].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const rnd = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  let c = Math.round(500 + rnd() * 9000);
  const bars = [];
  for (let d = 119; d >= 0; d--) {
    const o = c;
    c = Math.max(50, Math.round(c * (1 + (rnd() - 0.48) * 0.04)));
    const v = Math.round((5e6 + rnd() * 2e7) * (d === 0 && k < 3 ? 6 : 1));
    bars.push({ t: now - d * 86_400_000, o, h: Math.round(Math.max(o, c) * (1 + rnd() * 0.01)), l: Math.round(Math.min(o, c) * (1 - rnd() * 0.01)), c, v });
  }
  return { meta: { shortName: ticker, regularMarketTime: Math.floor(now / 1000) }, bars };
}

// Teks Alert, dipecah per 4096 karakter (batas Telegram) supaya tidak ada Emiten yang terpotong.
function buildAlerts(rows, dateLabel, sample) {
  const head = `${sample ? 'DATA CONTOH. ' : ''}SahamPulse: Alert ${dateLabel}`;
  const msgs = [];
  let cur = head;
  for (const r of rows) {
    const block = `\n\n${r.ticker} Rp${num(r.close)} (${r.chgPct >= 0 ? '+' : ''}${num(r.chgPct, 2)}%)`
      + `\nH ${num(r.high)} · L ${num(r.low)} · Vol ${compact(r.volume / 100)} lot · Nilai Rp${compact(r.value)}`
      + `\nLolos: ${r.hits.map((h) => h.name).join(', ')}`
      + (r.topBuy.length ? `\nTop net buy Broker (data contoh): ${r.topBuy.join(', ')}` : '');
    if (cur.length + block.length > 4096) {
      msgs.push(cur);
      cur = `${head} (lanjutan)`;
    }
    cur += block;
  }
  msgs.push(cur);
  return msgs;
}

async function run({ mock = false, sendMock = false, wait = sleep, log = console.log, now = Date.now() } = {}) {
  const tickers = mock ? MOCK_TICKERS : IDX_UNIVERSE.map((m) => m.ticker);
  const today = dayWib(now), rows = [], failed = [];
  for (const [k, t] of tickers.entries()) {
    try {
      if (!mock && k) await wait(1000 + Math.random() * 1500); // jeda acak 1 sampai 2,5 detik antar-request
      const c = mock ? mockChart(t, k, now) : await fetchBars(t, wait);
      if (dayWib(c.bars.at(-1).t) !== today) continue; // hari libur bursa: tidak ada bar hari ini
      const s = buildStock({ ticker: t }, c), last = s.bars.length - 1;
      // Scanner berbasis data contoh (asing, broker) hanya ikut di mode contoh: datanya bukan data asli
      const hits = s.hits.filter((h) => mock || !h.sample);
      if (!hits.length) continue;
      const b = s.bars[last];
      rows.push({ ticker: t, close: s.price, chgPct: s.chgPct, high: b.h, low: b.l, volume: b.v, value: s.value, hits,
        topBuy: brokerSummary(s, last, last).buy.slice(0, 3).map((x) => x.code) });
    } catch (e) {
      failed.push(t);
      log(`gagal: ${e.message}`);
    }
  }
  const result = { total: tickers.length, failed, alerts: 0, messages: 0 };
  if (!rows.length) return result;

  const send = !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) && (!mock || sendMock);
  let fresh = rows, keys = [];
  if (send) {
    // Anti-spam: satu Emiten + Scanner sekali per hari. SET NX tanpa "OK" = sudah terkirim hari ini.
    const pairs = rows.flatMap((r) => r.hits.map((h) => [r, h, `alert:${mock ? 'contoh:' : ''}${today}:${r.ticker}:${h.id}`]));
    const res = await redis(...pairs.map(([, , key]) => ['SET', key, '1', 'NX', 'EX', 172800]));
    const isNew = pairs.filter((_, i) => res[i] === 'OK');
    keys = isNew.map(([, , key]) => key);
    fresh = rows.map((r) => ({ ...r, hits: r.hits.filter((h) => isNew.some(([r2, h2]) => r2 === r && h2 === h)) })).filter((r) => r.hits.length);
  }
  if (!fresh.length) return result;

  const dateLabel = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }).format(now);
  const msgs = buildAlerts(fresh, dateLabel, mock);
  if (!send) {
    log(mock && !sendMock ? 'Mode contoh: pesan hanya dicetak.' : 'TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID belum diisi: pesan hanya dicetak.');
    msgs.forEach((m) => log(`\n${m}`));
  } else {
    for (const text of msgs) {
      const r = await tg('sendMessage', { chat_id: process.env.TELEGRAM_CHAT_ID, text, link_preview_options: { is_disabled: true } });
      if (!r.ok) {
        await redis(['DEL', ...keys]); // gagal kirim: tandai belum terkirim supaya run berikutnya mencoba lagi
        throw new Error(`Telegram: ${r.description || 'gagal mengirim'}`);
      }
    }
  }
  return { ...result, alerts: fresh.reduce((n, r) => n + r.hits.length, 0), messages: send ? msgs.length : 0 };
}

if (require.main === module) {
  run({ mock: process.argv.includes('--mock'), sendMock: process.argv.includes('--send') })
    .then((r) => {
      console.log(JSON.stringify(r));
      if (r.failed.length === r.total) process.exitCode = 1;
    })
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
}

module.exports = { run, buildAlerts, fetchBars, mockChart };
