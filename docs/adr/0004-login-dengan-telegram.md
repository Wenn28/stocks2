# Login hanya dengan Telegram

Digantikan oleh ADR 0005 (web pribadi dengan PIN, Alert ke satu Grup Telegram).

Pengguna masuk ke SahamPulse dengan akun Telegram-nya, bukan dengan Google, email, atau password. Akun Telegram sekaligus menjadi tujuan Notifikasi, jadi Pengguna tidak perlu menghubungkan chat dalam langkah terpisah, dan aplikasi tidak perlu menyimpan password atau email. Watchlist, Parameter Scanner, dan Notifikasi ikut ke semua perangkat yang dipakai Pengguna itu.

## Consequences

- Orang tanpa akun Telegram hanya bisa melihat (IHSG, Scanner, pencarian). Mereka tidak bisa menyimpan Watchlist atau mengatur Parameter Scanner.
- Menambah cara login lain nanti berarti menyatukan akun yang sudah terikat ke Telegram.
- Watchlist dan Parameter Scanner yang sudah tersimpan di browser dipindahkan ke akun saat Pengguna login pertama kali, hanya bila akun itu masih kosong.
