# stocks2 menggantikan Saham dan Stocks1

Tiga proyek terpisah memantau BEI dari sudut berbeda: Saham (lonjakan volume), Stocks1 (aktivitas broker), dan stocks2 (dashboard watchlist dan scanner). Kami memutuskan stocks2 menjadi satu-satunya produk, karena pengguna mendapat satu tempat untuk semua Scanner dan satu Watchlist, dan biaya data berlisensi hanya dibayar sekali. Saham dan Stocks1 tidak dikembangkan lagi. Istilah dan aturan yang masih berlaku dipindahkan ke `GLOSSARY.md` stocks2.

## Consequences

- Kelompok Broker hanya dibawa versi Pribadi. Kelompok Resmi dan Kelompok Dugaan dari Stocks1 sengaja tidak dibawa.
- Definisi RVOL Saham dipakai dalam bentuk akhir hari, tanpa Profil Volume, selama data intraday belum ada.
