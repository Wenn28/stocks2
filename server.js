// Server lokal: file statis + fungsi api/ (proxy Yahoo Finance butuh server karena CORS, PIN dicek di server).
// Online, peran ini diambil Vercel: public/ sebagai file statis + fungsi di api/ (lihat vercel.json).
// Jalankan: npm start (membaca .env bila ada; ADMIN_PIN wajib untuk masuk).
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { extname, join } = require('node:path');

const root = join(__dirname, 'public');
const PUBLIC = new Set(['index.html', 'app.js', 'data.js', 'styles.css']); // sama dengan isi public/
const API = new Set(['auth', 'broker', 'chart', 'daily', 'scan', 'search']); // sama dengan endpoint di api/
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const port = Number(process.env.PORT) || 8080;

createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const api = /^\/api\/(\w+)$/.exec(u.pathname)?.[1];
  if (API.has(api)) return require(`./api/${api}.js`)(req, res);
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
