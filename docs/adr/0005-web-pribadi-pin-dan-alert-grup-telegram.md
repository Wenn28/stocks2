# Web pribadi dengan PIN, Alert ke satu Grup Telegram lewat GitHub Actions

Bagian Alert digantikan oleh ADR 0006 (batch malam, Notifikasi Akumulasi Pasif dan Beli Masif seluruh BEI).

Menggantikan ADR 0004. SahamPulse sekarang alat trading pribadi pemiliknya, bukan produk untuk umum. Halaman dikunci satu PIN admin (`ADMIN_PIN` di env server): `/api/auth` memeriksa PIN dan memberi token sesi 7 hari, dan semua endpoint data menolak request tanpa token itu. Alert dikirim satu bot ke satu Grup Telegram (`TELEGRAM_CHAT_ID`) oleh skrip batch `scripts/sync.js` yang dijalankan GitHub Actions setelah bursa tutup, bukan oleh Vercel Cron, supaya jeda antar-request tidak kena batas waktu fungsi Vercel.

Data harga tetap dari Yahoo Finance (ADR 0003). Endpoint idx.co.id dijaga tantangan anti-bot Cloudflare; menembusnya dengan penyamaran TLS atau proxy tidak dilakukan.

## Consequences

- Login Telegram per Pengguna, sinkron Watchlist antar-perangkat, dan Notifikasi per Watchlist dihapus. Watchlist dan Parameter Scanner kembali hanya tersimpan di browser.
- File halaman (`public/`) tetap bisa diunduh tanpa PIN; yang dikunci adalah datanya. Jawaban data memakai `Cache-Control: no-store` supaya CDN dan browser tidak menyimpannya.
- PIN tidak punya nilai bawaan di kode. Tanpa `ADMIN_PIN`, semua akses ditolak. Mengganti PIN membatalkan semua sesi.
- Maksimal 5 PIN salah per IP, lalu terkunci 15 menit (Redis Upstash).
- Alert memakai Parameter Scanner bawaan untuk 45 Emiten universe, karena parameter pengguna hanya ada di browser. Satu Emiten + Scanner dikirim sekali per hari.
- Scanner berbasis data contoh (asing, Broker) tidak ikut Alert. Top net buy Broker di pesan diberi label data contoh sampai sumber Broker asli ada.
