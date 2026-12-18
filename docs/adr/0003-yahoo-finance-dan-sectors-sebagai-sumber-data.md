# Yahoo Finance dan Sectors sebagai sumber data

Sumber data Emiten dan Broker digantikan oleh ADR 0006 (Sectors). Yahoo tetap untuk grafik IHSG.

Menggantikan bagian sumber data di ADR 0002. Pemilik memutuskan memakai Yahoo Finance dan Sectors (sectors.app) sebagai API data pasar, bukan data berlisensi IDX. Grafik IHSG tetap digambar sendiri dari data Yahoo, bukan widget TradingView.

## Consequences

- Ketentuan Yahoo Finance melarang redistribusi datanya. Risiko ini diterima pemilik selama produk memakainya.
- Refresh otomatis tiap 60 detik tetap ada, karena Yahoo memberi harga tertunda selama sesi, bukan hanya akhir hari.
- Data asing dan broker masih data contoh sampai sumbernya dipasang dari Sectors.
