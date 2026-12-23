// Notifikasi Telegram SMC bullish untuk seluruh Emiten BEI yang tersimpan dari Sectors (broker:symbols).
// Harga dan riwayat 1 tahun dari Yahoo (gratis, telat sekitar 10 menit), jadi tidak memakan kredit Sectors.
//   npm run smc -- siang   tiap 15 menit jam bursa: harga di dalam atau maksimal 2% di atas Bullish Order Block
//   npm run smc -- malam   setelah bursa tutup: semua sinyal SMC bullish hari itu (OB, CHoCH, BOS, FVG)
// Kirim bila TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID terisi, selain itu pesan hanya dicetak.
const { smcContext, computeSmc, discountPos, paramsOf, SMC_STRUCT, SMC_SCANNERS } = require('../public/data.js');
const { redis, tg } = require('../api/_lib.js');

const NEAR_PCT = 2; // "dekat" = close maksimal 2% di atas batas atas zona
const MIN_NILAI = 1e9; // sama dengan filter Scanner: nilai transaksi minimal Rp1 miliar
const TYPES = [ // urutan dan judul bagian Notifikasi malam
  ['smc_ob', '🧲 Retrace ke Bullish OB'],
  ['smc_choch', '🔄 CHoCH Bullish (tren berbalik naik)'],
  ['smc_bos', '📈 BOS Bullish (tren naik berlanjut)'],
  ['smc_fvg', '🕳️ FVG Bullish (harga masuk celah)'],
];

const dayWib = (t) => new Date(t + 7 * 3_600_000).toISOString().slice(0, 10);
const num = (n) => Math.round(n).toLocaleString('id-ID');
const pct = (n) => `${n >= 0 ? '+' : ''}${n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Bar harian 1 tahun dari Yahoo, termasuk bar hari ini yang masih berjalan saat jam bursa.
async function yahooBars(ticker) {
  for (let k = 1; ; k++) {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${ticker}.JK?range=1y&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15_000) });
    if (r.status === 404) return null; // tidak ada di Yahoo
    if (r.ok) {
      const res = (await r.json()).chart?.result?.[0];
      if (!res?.timestamp) return null;
      const q = res.indicators.quote[0];
      return res.timestamp.map((t, i) => ({ t: t * 1000, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] ?? 0 })).filter((b) => b.c != null && b.o != null);
    }
    if (k >= 4) throw new Error(`Yahoo HTTP ${r.status}`);
    await sleep(5000 * k); // 429: Yahoo membatasi sementara
  }
}

// Bullish OB yang masih hidup dan terbentuk sebelum hari ini, dengan close hari ini di dalamnya
// atau maksimal NEAR_PCT di atasnya, dan close di zona Discount (sama dengan Scanner OB). Zona terdekat di bawah harga dipilih. null bila tidak ada.
function nearOb(bars) {
  const last = bars.length - 1, c = bars[last].c, x = smcContext(bars, paramsOf(SMC_STRUCT).len);
  if (discountPos(x, c) > paramsOf(SMC_SCANNERS.find((s) => s.id === 'smc_ob')).diskon) return null;
  const ob = x.obs
    .filter((o) => o.at < last && c >= o.btm && c <= o.top * (1 + NEAR_PCT / 100))
    .sort((a, b) => b.top - a.top)[0];
  return ob ? { ...ob, inside: c <= ob.top, gap: ((c - ob.top) / ob.top) * 100 } : null;
}

// Pesan dipecah per 4096 karakter (batas Telegram) tanpa memotong satu Emiten.
function chunks(head, parts) {
  const msgs = [];
  let cur = head;
  for (const p of parts) {
    if (cur.length + p.length > 4096) { msgs.push(cur); cur = `${head.split('\n')[0]} (lanjutan)`; }
    cur += p;
  }
  return [...msgs, cur];
}

const stockLine = (r) => `\n#${r.ticker} · Rp${num(r.close)} (${pct(r.chg)})`;

function buildSiang(rows, label) {
  const inside = rows.filter((r) => r.ob.inside), near = rows.filter((r) => !r.ob.inside);
  const zone = (r) => `\n   Zona OB Rp${num(r.ob.btm)} sampai Rp${num(r.ob.top)}`;
  const parts = [
    ...(inside.length ? [`\n\n📍 Di dalam zona (${inside.length})`] : []),
    ...inside.map((r) => `${stockLine(r)}${zone(r)}`),
    ...(near.length ? [`\n\n👀 Dekat zona, maks ${NEAR_PCT}% di atas (${near.length})`] : []),
    ...near.map((r) => `${stockLine(r)}${zone(r)} · jarak ${r.ob.gap.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`),
    `\n\nTotal: ${rows.length} Emiten`,
  ];
  return chunks(`🔔 SMC Siang: Dekat Bullish OB\n${label}`, parts);
}

function buildMalam(rows, label) {
  const parts = TYPES.flatMap(([id, title]) => {
    const hit = rows.flatMap((r) => r.smc.filter((h) => h.id === id).map((h) => `${stockLine(r)}\n   ${h.txt}`));
    return hit.length ? [`\n\n${title} (${hit.length})`, ...hit] : [];
  });
  return chunks(`🌙 SMC Malam: Bullish Hari Ini\n${label}`, [...parts, `\n\nTotal: ${rows.length} Emiten`]);
}

async function run(mode, { log = console.log, now = Date.now() } = {}) {
  if (!['siang', 'malam'].includes(mode)) throw new Error('Mode harus siang atau malam');
  // Malam sebelum 16.00 WIB (jadwal cadangan GitHub yang terlambat) dihitung untuk hari bursa kemarin.
  const today = dayWib(mode === 'malam' ? now - 16 * 3_600_000 : now);
  const [symsRaw] = await redis(['GET', 'broker:symbols']);
  const symbols = JSON.parse(symsRaw || '[]');
  if (!symbols.length) throw new Error('Daftar Emiten belum ada: batch malam belum pernah jalan');

  // Satu Emiten sekali per hari per mode; malam cukup sekali per hari.
  if (mode === 'malam' && (await redis(['EXISTS', `smc:malam:${today}`]))[0]) {
    log(`${today}: Notifikasi SMC malam sudah terkirim.`);
    return { skipped: true, rows: 0, messages: 0, failed: 0 };
  }

  const rows = [], queue = [...symbols];
  let failed = 0;
  await Promise.all([1, 2, 3].map(async () => {
    while (queue.length) {
      const ticker = queue.shift();
      try {
        const bars = (await yahooBars(ticker))?.filter((b) => dayWib(b.t) <= today);
        const last = bars?.length - 1;
        if (!bars || last < 30 || dayWib(bars[last].t) !== today) continue; // libur, suspensi, atau belum ada transaksi
        const prev = bars[last - 1], base = { ticker, close: bars[last].c, chg: ((bars[last].c - prev.c) / prev.c) * 100 };
        if (mode === 'siang') {
          // nilai kemarin: nilai hari ini belum lengkap saat jam bursa
          const ob = prev.c * prev.v >= MIN_NILAI && nearOb(bars);
          if (ob) rows.push({ ...base, ob });
        } else {
          // CHoCH/BOS hanya yang terjadi hari ini (Scanner web menghitung 3 hari terakhir)
          const smc = computeSmc(bars).flatMap((h) => (!['smc_choch', 'smc_bos'].includes(h.id) ? [h] : h.key === 0 ? [{ ...h, txt: h.txt.split(' • ')[1] }] : []));
          if (smc.length) rows.push({ ...base, smc });
        }
      } catch {
        failed++;
      }
    }
  }));
  if (failed > symbols.length / 2) throw new Error(`Yahoo gagal untuk ${failed} dari ${symbols.length} Emiten`);
  rows.sort((a, b) => a.ticker.localeCompare(b.ticker));

  let fresh = rows;
  const send = !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
  if (send && mode === 'siang' && rows.length) {
    const res = await redis(...rows.map((r) => ['SET', `smc:siang:${today}:${r.ticker}`, '1', 'NX', 'EX', 172800]));
    fresh = rows.filter((_, k) => res[k] === 'OK');
  }
  const result = { rows: rows.length, fresh: fresh.length, failed, messages: 0 };
  if (!fresh.length) {
    log(`${today} ${mode}: tidak ada Emiten baru (${failed} gagal dari ${symbols.length}).`);
    if (mode === 'malam' && send) await redis(['SET', `smc:malam:${today}`, '1', 'EX', 172800]);
    return result;
  }

  const fmt = (o) => new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', ...o }).format(now);
  const label = mode === 'siang'
    ? `${fmt({ weekday: 'long', day: 'numeric', month: 'short' })}, ${fmt({ hour: '2-digit', minute: '2-digit' })} WIB · harga telat ±10 menit`
    : new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }).format(Date.parse(`${today}T02:00:00Z`));
  const msgs = mode === 'siang' ? buildSiang(fresh, label) : buildMalam(fresh, label);
  if (!send) {
    log('TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID belum diisi: pesan hanya dicetak.');
    msgs.forEach((m) => log(`\n${m}`));
    return result;
  }
  for (const text of msgs) {
    const r = await tg('sendMessage', { chat_id: process.env.TELEGRAM_CHAT_ID, text, link_preview_options: { is_disabled: true } });
    if (!r.ok) {
      if (mode === 'siang') await redis(['DEL', ...fresh.map((x) => `smc:siang:${today}:${x.ticker}`)]); // dicoba lagi run berikutnya
      throw new Error(`Telegram: ${r.description || 'gagal mengirim'}`);
    }
  }
  if (mode === 'malam') await redis(['SET', `smc:malam:${today}`, '1', 'EX', 172800]);
  return { ...result, messages: msgs.length };
}

if (require.main === module) {
  run(process.argv[2])
    .then((r) => console.log(JSON.stringify(r)))
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
}

module.exports = { run, nearOb, buildSiang, buildMalam };
