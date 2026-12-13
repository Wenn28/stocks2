// Proxy Yahoo Finance bersama untuk server.js (lokal) dan fungsi Vercel di api/.
// Awalan _ membuat Vercel tidak menjadikan file ini endpoint.
const { authed, json } = require('./_lib.js');

const RANGES = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', 'ytd']);
const INTERVALS = new Set(['5m', '15m', '30m', '1d', '1wk']);
const cache = new Map(); // url -> {at, body}; 60 detik supaya refresh berulang tidak kena 429

// Grafik harga: s = simbol Yahoo (BBCA.JK, ^JKSE).
function chart(params, res) {
  const s = params.get('s') || '', r = params.get('range'), i = params.get('interval');
  if (!/^[\^A-Z0-9.=]{1,15}$/.test(s) || !RANGES.has(r) || !INTERVALS.has(i)) {
    res.writeHead(400).end('Parameter tidak valid');
    return;
  }
  return proxy(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=${r}&interval=${i}`, res);
}

// Cari Emiten BEI di Yahoo: hanya bursa JKT, dikembalikan sebagai [{ticker, name}].
function search(params, res) {
  const q = (params.get('q') || '').trim();
  if (!/^[\p{L}\p{N} .&-]{2,40}$/u.test(q)) {
    res.writeHead(400).end('Parameter tidak valid');
    return;
  }
  return proxy(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=20&newsCount=0&listsCount=0`, res, (body) =>
    JSON.stringify((JSON.parse(body).quotes || [])
      .filter((x) => x.exchange === 'JKT' && x.symbol?.endsWith('.JK'))
      .map((x) => ({ ticker: x.symbol.slice(0, -3), name: x.shortname || x.longname || x.symbol }))));
}

// no-store: data di balik PIN tidak disimpan CDN (bisa diberikan ke request tanpa token) maupun browser
// (sesi habis tidak terdeteksi selama jawaban lama masih dipakai). Cache 60 detik di server sudah menahan 429 Yahoo.
const OK_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

async function proxy(url, res, transform = (b) => b) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 60_000) {
    res.writeHead(200, OK_HEADERS).end(hit.body);
    return;
  }
  try {
    const up = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15_000) });
    const body = up.ok ? transform(await up.text()) : await up.text();
    if (up.ok) {
      if (cache.size > 500) cache.clear(); // tiap kata cari jadi satu kunci; jaga memori tetap kecil
      cache.set(url, { at: Date.now(), body });
    }
    res.writeHead(up.status, up.ok ? OK_HEADERS : { 'Content-Type': 'application/json' }).end(body);
  } catch {
    res.writeHead(502).end('Yahoo tidak bisa dihubungi');
  }
}

// Handler Vercel: (req, res) -> tolak tanpa sesi PIN, lalu jalankan fn dengan query string request.
const handler = (fn) => (req, res) => (authed(req) ? fn(new URL(req.url, 'http://localhost').searchParams, res) : json(res, 401, { error: 'Masukkan PIN' }));

module.exports = { chart, search, handler };
