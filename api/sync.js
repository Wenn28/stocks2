// Akun Telegram per browser, dikenali lewat header X-Sync-Key (UUID buatan browser).
// GET status, POST simpan + buat kode /start, PUT simpan, DELETE hapus akun.
const { randomBytes } = require('node:crypto');
const { KEY_RE, hashKey, cleanAccount, redis, getUser, tg, json, readJson } = require('./_lib.js');

module.exports = async (req, res) => {
  const key = req.headers['x-sync-key'] || '';
  if (!KEY_RE.test(key)) return json(res, 400, { error: 'Kunci tidak valid' });
  const h = hashKey(key);
  try {
    if (req.method === 'GET') {
      const u = await getUser(h);
      return u ? json(res, 200, { linked: !!u.chat }) : json(res, 404, { linked: false });
    }

    if (req.method === 'DELETE') {
      const u = await getUser(h);
      const cmds = [['DEL', `user:${h}`], ['SREM', 'users', h]];
      if (u?.chat) cmds.push(['DEL', `chat:${u.chat}`]);
      await redis(...cmds);
      if (u?.chat) await tg('sendMessage', { chat_id: u.chat, text: 'Telegram diputus dari SahamPulse. Notifikasi tidak dikirim lagi.' }).catch(() => {});
      return json(res, 200, { linked: false });
    }

    if (req.method !== 'PUT' && req.method !== 'POST') return json(res, 405, { error: 'Metode tidak didukung' });
    let body;
    try { body = await readJson(req); } catch { return json(res, 400, { error: 'Body tidak valid' }); }
    const u = await getUser(h);
    const acc = { ...cleanAccount(body), chat: u?.chat ?? null };

    if (req.method === 'PUT') {
      if (!u) return json(res, 404, { linked: false }); // akun kedaluwarsa atau dihapus
      await redis(['SET', `user:${h}`, JSON.stringify(acc), 'KEEPTTL']);
      return json(res, 200, { linked: !!acc.chat });
    }

    // Akun yang belum menekan Start di Telegram hilang sendiri setelah 1 hari.
    const code = randomBytes(12).toString('base64url');
    await redis(
      acc.chat ? ['SET', `user:${h}`, JSON.stringify(acc)] : ['SET', `user:${h}`, JSON.stringify(acc), 'EX', 86400],
      ['SET', `code:${code}`, h, 'EX', 600],
    );
    return json(res, 200, { code, linked: !!acc.chat });
  } catch (e) {
    return json(res, 502, { error: e.message });
  }
};
