# Sectors untuk harga Emiten dan Broker seluruh BEI, dengan batch malam dan empat Scanner

Menggantikan bagian sumber data di ADR 0003 dan bagian Alert di ADR 0005. Pemilik berlangganan Sectors paket Insider (5.000 kredit per bulan) dan ingin semua data Emiten berasal dari sana, kecuali grafik IHSG yang tetap dari Yahoo karena Sectors tidak punya data intraday. Kuota itu tidak cukup untuk harga OHLC seluruh BEI (sekitar 950 kredit per hari), tetapi cukup untuk data Broker seluruh BEI: `broker-activity` per kode Broker memuat semua Emiten yang ditransaksikan Broker itu, jadi 88 Broker = 88 kredit per hari. Karena itu harga OHLC hanya diambil untuk 45 Emiten universe (dan Emiten lain saat drawer-nya dibuka), sedangkan Scanner Broker berjalan di seluruh BEI dengan volume dan Harga Rata-rata Transaksi yang dihitung dari data Broker.

Satu batch GitHub Actions per hari bursa, dipicu cron-job.org pukul 18.30 WIB (jadwal GitHub pukul 21.00 hanya cadangan karena sering terlambat berjam-jam), menunggu Sectors merilis data hari itu dengan cek tiap 30 menit sampai pukul 23.00. Setelah rilis, batch mengambil data hari itu ke Redis, menjalankan Scanner, dan mengirim Notifikasi. Halaman hanya membaca Redis, jadi membuka app tidak memakan kredit kecuali untuk harga Emiten di luar universe.

## Considered Options

- Harga Emiten tetap dari Yahoo (gratis, angkanya sama dengan Sectors): ditolak pemilik, Emiten harus dari Sectors.
- `/v2/close/` untuk harga seluruh BEI (32 kredit per hari): ditunda; Scanner Pasif memakai Harga Rata-rata Transaksi supaya tidak perlu kredit tambahan.

## Consequences

- Data Emiten adalah data akhir hari dan baru berubah setelah batch malam. Refresh 60 detik dihapus.
- Hanya Akumulasi Pasif, Distribusi Pasif, Beli Masif, dan Jual Masif yang aktif. Scanner lain, menu Scanner Mava, dan Probabilitas disembunyikan (kodenya tetap). Probabilitas butuh riwayat lebih dari 70 hari, sedangkan riwayat Broker hanya sekitar 35 hari bursa.
- Notifikasi hanya untuk Emiten yang lolos Akumulasi Pasif dan Beli Masif sekaligus, di dalam maupun di luar universe.
- Hasil Scanner di luar universe memakai Parameter Scanner bawaan; parameter buatan Pengguna hanya berlaku untuk Emiten yang termuat di browser.
- Perkiraan pemakaian: sekitar 2.900 kredit per bulan, ditambah sekitar 600 kredit pengambilan awal. Cek rilis data menambah 2 sampai 11 kredit per hari bursa.
- Pembaruan 2026-12-28: Scanner kelima, Akumulasi Belum Naik, aktif dari data Broker yang sama (tanpa kredit tambahan), dengan Notifikasi terpisah setelah Notifikasi Akumulasi Pasif + Beli Masif.
- Pembaruan 2026-12-23: kode Scanner Mava dihapus seluruhnya (halaman, aturan, Big Money, test). Ambil dari riwayat git bila dibutuhkan lagi.
