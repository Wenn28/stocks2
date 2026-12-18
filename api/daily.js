// GET /api/daily?s=BBCA -> { name, bars: [{ t, o, h, l, c, v }] }, data harian akhir hari dari Sectors.
// 45 Emiten universe: 1 tahun dari Redis, ditulis batch malam (tanpa kredit).
// Emiten lain: 90 hari diambil saat diminta (1 kredit), disimpan 6 jam supaya membuka ulang tidak memakan kredit lagi.
const { redis, sectors, dailyBars, json, TICKER } = require('./_lib.js');
const { handler } = require('./_yahoo.js');

const LOCAL_TTL = 6 * 3600;

module.exports = handler(async (params, res) => {
  const s = params.get('s') || '';
  if (!TICKER.test(s)) return json(res, 400, { error: 'Parameter tidak valid' });
  try {
    const [stored, cached, name] = await redis(['GET', `daily:${s}`], ['GET', `daily90:${s}`], ['HGET', 'names', s]);
    let bars = stored || cached;
    if (bars) bars = JSON.parse(bars);
    else {
      bars = dailyBars(await sectors(`/v2/daily/${s}/`, { start: new Date(Date.now() - 89 * 86_400_000).toISOString().slice(0, 10) }));
      await redis(['SET', `daily90:${s}`, JSON.stringify(bars), 'EX', LOCAL_TTL]);
    }
    json(res, 200, { name: name || s, bars });
  } catch (e) {
    // 404 Sectors = kode tidak dikenal
    json(res, /HTTP 404/.test(e.message) ? 404 : 502, { error: /HTTP 404/.test(e.message) ? `${s} tidak ditemukan di Sectors` : e.message });
  }
});
