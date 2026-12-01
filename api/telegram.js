// Webhook bot Telegram. GET sekali setelah deploy untuk mendaftarkan webhook ke Telegram.
const { parseCommand, redis, unlinkUser, tg, webhookSecret, json, readJson } = require('./_lib.js');

const HELP = 'Bot ini mengirim Notifikasi Alert untuk Watchlist SahamPulse. Untuk menghubungkan, buka halaman Watchlist di SahamPulse lalu klik Hubungkan Telegram. Kirim /stop untuk berhenti.';

async function handle(chat, { cmd, arg }) {
  const say = (text) => tg('sendMessage', { chat_id: chat, text });

  if (cmd === 'start' && arg) {
    const [h] = await redis(['GETDEL', `code:${arg}`]);
    if (!h) return say('Link sudah kedaluwarsa atau sudah dipakai. Klik Hubungkan Telegram lagi di halaman Watchlist SahamPulse.');
    const [raw, old] = await redis(['GET', `user:${h}`], ['GET', `chat:${chat}`]);
    if (!raw) return say('Akun tidak ditemukan. Klik Hubungkan Telegram lagi di halaman Watchlist SahamPulse.');
    if (old && old !== h) await unlinkUser(old); // satu chat hanya untuk satu Watchlist
    const u = JSON.parse(raw);
    const cmds = [];
    if (u.chat && u.chat !== chat) cmds.push(['DEL', `chat:${u.chat}`]);
    // SET tanpa EX menghapus masa kedaluwarsa akun yang belum terhubung
    cmds.push(['SET', `user:${h}`, JSON.stringify({ ...u, chat })], ['SET', `chat:${chat}`, h], ['SADD', 'users', h]);
    await redis(...cmds);
    return say(`Terhubung. Notifikasi Alert untuk ${u.tickers.length} Emiten di Watchlist Anda dikirim tiap hari bursa sekitar pukul 17.00 WIB. Kirim /stop untuk berhenti.`);
  }

  if (cmd === 'stop') {
    const [h] = await redis(['GET', `chat:${chat}`]);
    if (h) await unlinkUser(h);
    return say(h ? 'Notifikasi dihentikan. Hubungkan lagi lewat halaman Watchlist SahamPulse.' : 'Chat ini belum terhubung ke SahamPulse.');
  }

  return say(HELP);
}

// Daftarkan webhook + daftar perintah. Aman dipanggil berulang: URL dan rahasianya selalu sama.
async function setup(res) {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (!host) return json(res, 500, { error: 'Hanya berjalan di Vercel' });
  const hook = await tg('setWebhook', { url: `https://${host}/api/telegram`, secret_token: webhookSecret(), allowed_updates: ['message'] });
  await tg('setMyCommands', { commands: [{ command: 'stop', description: 'Hentikan Notifikasi' }] });
  return json(res, hook.ok ? 200 : 502, { ok: hook.ok, webhook: `https://${host}/api/telegram`, description: hook.description });
}

module.exports = async (req, res) => {
  try {
    if (req.method === 'GET') return await setup(res);
    if (req.headers['x-telegram-bot-api-secret-token'] !== webhookSecret()) return json(res, 401, { error: 'Tidak diizinkan' });
    const msg = (await readJson(req)).message;
    if (msg?.chat?.type === 'private') await handle(msg.chat.id, parseCommand(msg.text));
  } catch (e) {
    console.error('telegram:', e.message);
  }
  if (!res.headersSent) json(res, 200, { ok: true }); // selalu 200 supaya Telegram tidak mengirim ulang pesan yang sama
};
