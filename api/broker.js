// GET /api/broker?s=BBCA -> { days: [{ date, f, b: { KODE: [netLot, netNilai, lotBeli+Jual, nilaiBeli+Jual] } }] }
// f = net lot asing hari itu. Sumber: Broker Summary Sectors, maks 14 hari per request (1 kredit).
// Rentang dipecah ke potongan 14 hari yang tetap, supaya potongan lama disimpan lama di cache
// dan tiap hari hanya potongan terbaru yang diambil ulang.
const { sectors, redis, json } = require('./_lib.js');
const { handler } = require('./_yahoo.js');

const DAY = 86_400_000, SPAN = 14, CHUNKS = 7; // 98 hari kalender, cukup untuk 60 hari bursa (Broker dominan)
const EPOCH = Date.UTC(2026, 0, 5); // titik nol potongan; nilainya bebas asal tidak pernah diubah
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const memo = new Map(); // key -> {v, exp}; lapis pertama sebelum Redis

// Cache dua lapis: memori proses lalu Redis. Redis gagal atau belum dipasang (lokal): tetap jalan, hanya boros kredit.
async function cached(key, ttl, fn) {
  const hit = memo.get(key);
  if (hit && hit.exp > Date.now()) return hit.v;
  let v = await redis(['GET', key]).then(([x]) => x && JSON.parse(x)).catch(() => null);
  if (!v) {
    v = await fn();
    await redis(['SET', key, JSON.stringify(v), 'EX', ttl]).catch(() => {});
  }
  if (memo.size > 500) memo.clear();
  memo.set(key, { v, exp: Date.now() + Math.min(ttl, 3600) * 1000 });
  return v;
}

// Satu hari Sectors -> bentuk ringkas. blot/slot/nlot dalam lot; f_* null = Broker itu tanpa transaksi asing.
// Hari terbaru bisa belum punya pecahan asing sama sekali (dirilis belakangan): f = null, bukan 0.
const slim = ({ date, summary }) => ({
  date,
  f: summary.some((x) => x.f_blot != null || x.f_slot != null) ? summary.reduce((n, x) => n + (x.f_blot ?? 0) - (x.f_slot ?? 0), 0) : null,
  b: Object.fromEntries(summary.map((x) => [x.broker_code, [x.nlot, x.nval, x.blot + x.slot, x.bval + x.sval]])),
});

function chunk(ticker, k, today) {
  const start = iso(EPOCH + k * SPAN * DAY), end = iso(EPOCH + (k * SPAN + SPAN - 1) * DAY);
  const done = end < today; // potongan yang sudah lewat tidak berubah lagi
  // shortcut: potongan dianggap final sehari setelah tanggal akhirnya; bila Sectors telat lebih dari itu, hari terakhirnya hilang 120 hari
  return cached(`sectors:broker:${ticker}:${start}`, done ? 120 * 86400 : 3600, async () =>
    (await sectors(`/v2/broker-summary/${ticker}/`, { start, end: done ? end : today })).data.map(slim));
}

module.exports = handler(async (params, res) => {
  const s = params.get('s') || '';
  if (!/^[A-Z0-9]{2,8}$/.test(s)) return json(res, 400, { error: 'Parameter tidak valid' });
  const today = iso(Date.now() + 7 * 3_600_000); // tanggal WIB
  const last = Math.floor((Date.parse(today) - EPOCH) / (SPAN * DAY));
  try {
    const parts = await Promise.all(Array.from({ length: CHUNKS }, (_, i) => chunk(s, last - CHUNKS + 1 + i, today)));
    json(res, 200, { days: parts.flat() });
  } catch (e) {
    json(res, 502, { error: e.message });
  }
});
