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
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=${r}&interval=${i}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 60_000) {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(hit.body);
    return;
  }
  try {
    const up = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15_000) });
    const body = await up.text();
    if (up.ok) cache.set(url, { at: Date.now(), body });
    res.writeHead(up.status, { 'Content-Type': 'application/json' }).end(body);
  } catch {
    res.writeHead(502).end('Yahoo tidak bisa dihubungi');
  }
}

createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/api/chart') return chart(u.searchParams, res);
  const path = decodeURIComponent(u.pathname);
  const file = resolve(join(root, path === '/' ? 'index.html' : path));
  if (!file.startsWith(root + sep) || file.endsWith('server.js')) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end('Tidak ditemukan');
  }
}).listen(port, () => console.log(`http://localhost:${port}`));
