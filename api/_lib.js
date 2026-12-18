// Bersama untuk fungsi api/ dan scripts/: PIN admin + sesi, Redis Upstash, API Telegram, HTTP.
const { createHash, createHmac, timingSafeEqual } = require('node:crypto');

// PIN admin hanya dari env ADMIN_PIN (Vercel: Settings > Environment Variables; lokal: file .env).
// Sengaja tanpa nilai bawaan di kode: PIN di kode ikut terbaca siapa pun yang membuka repo.
const SESSION_MS = 7 * 86_400_000;
const sha = (s) => createHash('sha256').update(String(s)).digest();
// Kunci tanda tangan diturunkan dari PIN, jadi mengganti PIN membatalkan semua sesi lama.
const sign = (exp) => createHmac('sha256', sha(`sesi:${process.env.ADMIN_PIN}`)).update(String(exp)).digest('hex');

const pinOk = (pin) => !!process.env.ADMIN_PIN && typeof pin === 'string' && timingSafeEqual(sha(pin), sha(process.env.ADMIN_PIN));

// Token sesi = "<kedaluwarsa ms>.<hmac>", disimpan browser dan dikirim sebagai Authorization: Bearer.
function makeToken(now = Date.now()) {
  const exp = now + SESSION_MS;
  return `${exp}.${sign(exp)}`;
}

function authed(req) {
  if (!process.env.ADMIN_PIN) return false;
  const m = /^Bearer (\d{13})\.([0-9a-f]{64})$/.exec(req.headers.authorization || '');
  if (!m || Number(m[1]) < Date.now()) return false;
  return timingSafeEqual(Buffer.from(m[2], 'hex'), Buffer.from(sign(m[1]), 'hex'));
}

// Upstash Redis lewat REST: redis([cmd...], [cmd...]) -> hasil per perintah. Env dipasang integrasi Vercel.
async function redis(...cmds) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('Redis belum dipasang');
  const r = await fetch(`${url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(cmds),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`Redis HTTP ${r.status}`);
  return (await r.json()).map((x) => {
    if (x.error) throw new Error(`Redis: ${x.error}`);
    return x.result;
  });
}

// API Bot Telegram -> { ok, result } atau { ok: false, error_code, description }.
async function tg(method, payload) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN belum dipasang');
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  return r.json();
}

// API Sectors v2 (paket Insider, 5.000 kredit/bulan): sectors('/v2/broker-summary/BBCA/', { start, end }) -> JSON.
// Tiap jawaban 2xx dan 404 memakan 1 kredit, jadi panggil dari batch malam, bukan dari refresh halaman.
async function sectors(path, params = {}) {
  const key = process.env.SECTORS_API_KEY;
  if (!key) throw new Error('SECTORS_API_KEY belum dipasang');
  const r = await fetch(`https://api.sectors.app${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: key },
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`Sectors ${path}: HTTP ${r.status}`);
  return r.json();
}

// Baris /v2/daily Sectors -> bar { t, o, h, l, c, v }. t = 09.00 WIB tanggal itu (sama dengan bar harian Yahoo).
// open/high/low bisa null di Sectors: diisi close.
const dailyBars = (rows) => rows.filter((r) => r.close != null).map((r) => ({
  t: Date.parse(`${r.date}T02:00:00Z`), o: r.open ?? r.close, h: r.high ?? r.close, l: r.low ?? r.close, c: r.close, v: r.volume ?? 0,
}));

const TICKER = /^[A-Z0-9]{2,8}$/; // kode Emiten BEI tanpa .JK

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));
}

// Body JSON: Vercel sudah mengurainya ke req.body; server.js lokal membaca stream.
async function readJson(req) {
  if (req.body !== undefined) {
    const b = Buffer.isBuffer(req.body) ? req.body.toString() : req.body;
    return typeof b === 'string' ? (b ? JSON.parse(b) : {}) : b;
  }
  let s = '';
  for await (const chunk of req) {
    s += chunk;
    if (s.length > 50_000) throw new Error('Body terlalu besar');
  }
  return s ? JSON.parse(s) : {};
}

module.exports = { pinOk, makeToken, authed, redis, tg, sectors, dailyBars, TICKER, json, readJson };
