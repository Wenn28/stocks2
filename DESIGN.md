# Arah desain SahamPulse

Alat kerja analis: tenang, padat data, nyaman dibaca lama. Pengguna datang untuk membaca angka dan memutuskan Emiten mana yang diperiksa lebih lanjut, bukan untuk dihibur.

Dial: ENERGY 2 / RHYTHM 2 / MOTION 2

## Keputusan dan alasannya

- **Tema gelap tetap.** Layar dipakai lama untuk membaca grafik dan tabel. Latar gelap menurunkan silau dan membuat warna naik/turun lebih menonjol.
- **Palet.** Netral (latar, garis, teks), hijau untuk naik, merah untuk turun, biru sebagai satu-satunya aksen untuk kontrol dan fokus. Amber hanya untuk status "Data contoh" dan "Data Broker tidak lengkap". Tidak ada warna lain.
- **Avatar Emiten netral.** Warna acak per Emiten tidak membawa arti dan bersaing dengan hijau/merah.
- **Font sistem** (`system-ui`). Halaman tidak menunggu server font, dan angka tetap rata lewat `tabular-nums`.
- **Huruf kapital** hanya di kepala kolom tabel, supaya kepala kolom terbaca beda dari isi sel. Label lain memakai huruf biasa.
- **Hidup lewat data.** Angka Market Breadth besar, grafik mini 10 hari, batang RVOL, dan history harga. Tidak ada hiasan tanpa data.
- **Gerakan** berupa transisi hover dan fokus, plus satu kedip pendek pada harga yang berubah supaya perubahan terlihat. Tidak ada animasi berulang. Titik hijau hanya menandai status data, tanpa denyut atau glow.
- **Kontras.** Semua teks minimal 4,5:1 terhadap latarnya (WCAG AA). Teks redup `--text-3` adalah batas bawahnya.

## Brand

Nama "SahamPulse" sebagai teks. Tidak memakai "IDX" atau nama BEI di brand.
