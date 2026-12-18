// GET /api/scan -> hasil Scanner batch malam untuk seluruh BEI dengan Parameter Scanner bawaan:
// { date, rows: [{ ticker, name, avgPrice, volume, value, asingNet, hits }] }, atau { date: null, rows: [] } sebelum batch pertama.
const { redis, json } = require('./_lib.js');
const { handler } = require('./_yahoo.js');

module.exports = handler(async (params, res) => {
  try {
    const [v] = await redis(['GET', 'scan:latest']);
    json(res, 200, v ? JSON.parse(v) : { date: null, rows: [] });
  } catch (e) {
    json(res, 502, { error: e.message });
  }
});
