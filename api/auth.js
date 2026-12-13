// POST { pin } -> { token }. Maksimal 5 PIN salah per IP; kunci dibuka 15 menit setelah salah terakhir.
const { pinOk, makeToken, redis, json, readJson } = require('./_lib.js');

const MAX_FAIL = 5;
// Lokal tanpa Redis: batas percobaan dilewati. Di Vercel Redis wajib, jadi galatnya diteruskan.
const limiter = (...cmds) => redis(...cmds).catch((e) => {
  if (process.env.VERCEL) throw e;
  return cmds.map(() => null);
});

module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak didukung' });
  if (!process.env.ADMIN_PIN) return json(res, 503, { error: 'PIN admin belum dipasang di server (ADMIN_PIN)' });
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const key = `pinfail:${ip}`;
  try {
    const [fails] = await limiter(['GET', key]);
    if (Number(fails) >= MAX_FAIL) return json(res, 429, { error: 'Terlalu banyak PIN salah. Coba lagi 15 menit lagi.' });
    let body;
    try { body = await readJson(req); } catch { return json(res, 400, { error: 'Body tidak valid' }); }
    if (!pinOk(body?.pin)) {
      await limiter(['INCR', key], ['EXPIRE', key, 900]);
      return json(res, 401, { error: 'PIN salah' });
    }
    await limiter(['DEL', key]);
    return json(res, 200, { token: makeToken() });
  } catch (e) {
    return json(res, 502, { error: e.message });
  }
};
