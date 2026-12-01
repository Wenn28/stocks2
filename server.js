// Server lokal: file statis + proxy Yahoo Finance (browser tidak bisa fetch Yahoo langsung karena CORS).
// Online, peran ini diambil Vercel: public/ sebagai file statis + fungsi di api/ (lihat vercel.json).
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { extname, join } = require('node:path');
const { chart, search } = require('./api/_yahoo.js');

const root = join(__dirname, 'public');
const PUBLIC = new Set(['index.html', 'app.js', 'data.js', 'styles.css']); // sama dengan isi public/
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const port = Number(process.env.PORT) || 8080;

createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/api/chart') return chart(u.searchParams, res);
  if (u.pathname === '/api/search') return search(u.searchParams, res);
  // butuh Redis di .env (node --env-file=.env server.js); webhook Telegram hanya bisa di Vercel
  if (u.pathname === '/api/sync') return require('./api/sync.js')(req, res);
  const name = u.pathname === '/' ? 'index.html' : u.pathname.slice(1);
  // hanya file halaman yang dilayani; docs, selftest, package.json, .git tetap privat
  if (!PUBLIC.has(name)) {
    res.writeHead(404).end('Tidak ditemukan');
    return;
  }
  const file = join(root, name);
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end('Tidak ditemukan');
  }
}).listen(port, () => console.log(`http://localhost:${port}`));
