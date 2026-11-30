// Server lokal: file statis + proxy /api/chart ke Yahoo Finance (browser tidak bisa fetch Yahoo langsung karena CORS).
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { extname, join, resolve, sep } = require('node:path');

const root = __dirname;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const port = Number(process.env.PORT) || 8080;
const RANGES = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', 'ytd']);
const INTERVALS = new Set(['5m', '15m', '30m', '1d', '1wk']);
const cache = new Map(); // url -> {at, body}; 60 detik supaya refresh berulang tidak kena 429

async function chart(params, res) {
  const s = params.get('s') || '', r = params.get('range'), i = params.get('interval');
  if (!/^[\^A-Z0-9.=]{1,15}$/.test(s) || !RANGES.has(r) || !INTERVALS.has(i)) {
    res.writeHead(400).end('Parameter tidak valid');
    return;
  }
  return proxy(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=${r}&interval=${i}`, res);
}

// Cari Emiten BEI di Yahoo: hanya bursa JKT, dikembalikan sebagai [{ticker, name}].
async function search(params, res) {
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

async function proxy(url, res, transform = (b) => b) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 60_000) {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(hit.body);
    return;
  }
  try {
    const up = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15_000) });
    const body = up.ok ? transform(await up.text()) : await up.text();
    if (up.ok) {
      if (cache.size > 500) cache.clear(); // tiap kata cari jadi satu kunci; jaga memori tetap kecil
      cache.set(url, { at: Date.now(), body });
    }
    res.writeHead(up.status, { 'Content-Type': 'application/json' }).end(body);
  } catch {
    res.writeHead(502).end('Yahoo tidak bisa dihubungi');
  }
}

createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/api/chart') return chart(u.searchParams, res);
  if (u.pathname === '/api/search') return search(u.searchParams, res);
  let path;
  try { path = decodeURIComponent(u.pathname); } catch { res.writeHead(400).end('Path tidak valid'); return; }
  const file = resolve(join(root, path === '/' ? 'index.html' : path));
  // tolak di luar root, server.js, dan file/folder bertitik (.git, .env)
  if (!file.startsWith(root + sep) || file.endsWith('server.js') || file.slice(root.length).split(sep).some((p) => p.startsWith('.'))) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end('Tidak ditemukan');
  }
}).listen(port, () => console.log(`http://localhost:${port}`));
