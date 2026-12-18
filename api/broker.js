// GET /api/broker?s=BBCA -> { days: [{ date, f, b: { KODE: [netLot, netNilai, lotBeli+Jual, nilaiBeli+Jual] } }] }
// Sekitar 35 hari bursa terakhir, ditulis batch malam (scripts/sync.js) dari Sectors. Tidak memakan kredit.
const { redis, json, TICKER } = require('./_lib.js');
const { handler } = require('./_yahoo.js');

module.exports = handler(async (params, res) => {
  const s = params.get('s') || '';
  if (!TICKER.test(s)) return json(res, 400, { error: 'Parameter tidak valid' });
  try {
    const [v] = await redis(['GET', `broker:sym:${s}`]);
    json(res, 200, { days: v ? JSON.parse(v) : [] });
  } catch (e) {
    json(res, 502, { error: e.message });
  }
});
