// Bersama untuk bot Telegram (sync, telegram, notify): Redis Upstash, API Telegram, validasi, HTTP.
const { createHash } = require('node:crypto');
const { SCANNERS } = require('../public/data.js');

const KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TICKER_RE = /^[A-Z0-9]{1,8}$/;
const MAX_TICKERS = 200;

// Server hanya menyimpan hash kunci browser, bukan kuncinya.
const hashKey = (key) => createHash('sha256').update(key).digest('hex');

// Isi sinkron dari browser -> bentuk bersih. Emiten, Scanner, dan parameter yang tidak dikenal dibuang.
function cleanAccount(body) {
  const b = body && typeof body === 'object' ? body : {};
  const tickers = Array.isArray(b.tickers) ? b.tickers.filter((t) => typeof t === 'string' && TICKER_RE.test(t)) : [];
  const ids = new Set(SCANNERS.map((s) => s.id));
  const hidden = Array.isArray(b.hidden) ? b.hidden.filter((id) => ids.has(id)) : [];
  const params = {};
  for (const sc of SCANNERS) {
    const user = b.params && typeof b.params === 'object' ? b.params[sc.id] : null;
    if (!user || typeof user !== 'object') continue;
    const p = {};
    for (const d of sc.params) {
      const v = Number(user[d.key]);
      if (Number.isFinite(v)) p[d.key] = Math.min(d.max, Math.max(d.min, v));
    }
    if (Object.keys(p).length) params[sc.id] = p;
  }
  return { tickers: [...new Set(tickers)].slice(0, MAX_TICKERS), hidden: [...new Set(hidden)], params };
}

// "/start abc" atau "/start@Bot abc" -> { cmd: "start", arg: "abc" }
function parseCommand(text) {
  const m = /^\/(\w+)(?:@\w+)?(?:\s+(\S+))?/.exec(typeof text === 'string' ? text.trim() : '');
  return m ? { cmd: m[1].toLowerCase(), arg: m[2] || '' } : { cmd: '', arg: '' };
}

// Teks Notifikasi satu pengguna. rows = [{ ticker, close, chgPct, scanners: [nama] }]. Batas Telegram 4096 karakter.
function buildMessage(rows, dateLabel, appUrl) {
  const num = (n, d) => n.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
  const head = `SahamPulse: Alert ${dateLabel}`;
  const tail = appUrl ? `\n\nBuka ${appUrl}` : '';
  let body = '', shown = 0;
  for (const r of rows) {
    const line = `\n\n${r.ticker} Rp${num(r.close, 0)} (${r.chgPct >= 0 ? '+' : ''}${num(r.chgPct, 2)}%)\nLolos ${r.scanners.join(', ')}`;
    if (head.length + body.length + line.length + tail.length + 60 > 4096) break;
    body += line;
    shown++;
  }
  const more = shown < rows.length ? `\n\nDan ${rows.length - shown} Emiten lain, lihat di aplikasi.` : '';
  return head + body + more + tail;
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

async function getUser(h) {
  const [raw] = await redis(['GET', `user:${h}`]);
  return raw ? JSON.parse(raw) : null;
}

// Lepas chat Telegram dari akun; Watchlist di server tetap ada sampai browser menghapusnya.
async function unlinkUser(h) {
  const u = await getUser(h);
  const cmds = [['SREM', 'users', h]];
  if (u?.chat) {
    cmds.push(['DEL', `chat:${u.chat}`], ['SET', `user:${h}`, JSON.stringify({ ...u, chat: null })]);
  }
  await redis(...cmds);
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

// Rahasia webhook diturunkan dari token bot, jadi tidak perlu env var tambahan.
// Tanpa token: null, sehingga tidak ada header yang cocok.
const webhookSecret = () => process.env.TELEGRAM_BOT_TOKEN ? createHash('sha256').update(`webhook:${process.env.TELEGRAM_BOT_TOKEN}`).digest('hex') : null;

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

module.exports = { KEY_RE, hashKey, cleanAccount, parseCommand, buildMessage, redis, getUser, unlinkUser, tg, webhookSecret, json, readJson };
