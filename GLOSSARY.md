# stocks2

Aplikasi pemantau dan scanner saham BEI untuk orang lain (investor ritel), gratis, menggantikan proyek Saham (lonjakan volume) dan Stocks1 (aktivitas broker) dalam satu produk. Tidak untuk transaksi: pengguna tidak bisa membeli atau menjual saham di sini. Data pasar adalah data akhir hari, tersedia setelah bursa tutup.

## Language

**Pengguna**:
Orang yang masuk ke aplikasi dengan akun Telegram-nya. Tanpa masuk, orang hanya bisa melihat; Watchlist, Parameter Scanner, Kelompok Broker, dan Notifikasi miliknya sama di semua perangkat yang ia pakai.
_Avoid_: User, akun, browser

**Emiten**:
Perusahaan yang sahamnya tercatat di BEI. "Saham" hanya dipakai untuk efeknya, misalnya lot saham.
_Avoid_: Saham (untuk perusahaan), ticker, stock

**IHSG**:
Indeks Harga Saham Gabungan, indeks yang mencakup semua saham tercatat di BEI. Gambaran arah pasar secara keseluruhan.
_Avoid_: JCI, indeks komposit, market

**Market Breadth**:
Jumlah Emiten yang naik, stagnan, dan turun pada satu hari bursa.
_Avoid_: Breadth, sebaran pasar

### Watchlist

**Watchlist**:
Daftar Emiten pilihan seorang pengguna untuk dipantau.
_Avoid_: Daftar pantau, favorit

**Grup Watchlist**:
Kelompok buatan pengguna di dalam Watchlist. Setiap Emiten di Watchlist berada di tepat satu Grup, dan pengguna bisa memindahkannya.
_Avoid_: Tag, kategori, folder

### Scanner

**Scanner**:
Aturan bernama yang menyaring Emiten berdasarkan data pasar satu hari bursa. Aplikasi punya beberapa Scanner, dijalankan bersamaan, dan sebuah Emiten bisa lolos lebih dari satu. Angka dalam definisi Scanner adalah Parameter Scanner bawaan.
_Avoid_: Sinyal, preset, screener, filter

**Parameter Scanner**:
Angka yang menentukan aturan sebuah Scanner, misalnya jumlah hari atau ambang RVOL. Setiap Scanner punya nilai bawaan, dan setiap pengguna boleh mengubahnya untuk dirinya sendiri; Alert, Notifikasi, dan Probabilitas pengguna itu mengikuti parameternya.
_Avoid_: Setting, preset, kriteria

**Scanner Tersembunyi**:
Scanner yang dipilih seorang Pengguna untuk tidak tampil di aplikasinya. Tidak memengaruhi Notifikasi.
_Avoid_: Scanner nonaktif, Scanner mati

**Scanner Senyap**:
Scanner yang dipilih seorang Pengguna untuk tidak dikirim lewat Notifikasi. Tidak memengaruhi tampilan di aplikasi.
_Avoid_: Mute, Scanner nonaktif

**Alert**:
Catatan di aplikasi bahwa sebuah Emiten lolos sebuah Scanner pada hari bursa tertentu.
_Avoid_: Notifikasi, sinyal, peringatan

**Probabilitas Naik**:
Persentase kejadian historis, setelah Emiten lolos sebuah Scanner, yang harganya menyentuh +5% dari close hari Alert dalam 10 hari bursa sebelum menyentuh −5%. Statistik historis, bukan rekomendasi beli.
_Avoid_: Sinyal beli, buy, peluang menang, win rate

**Probabilitas Turun**:
Persentase kejadian historis, setelah Emiten lolos sebuah Scanner, yang harganya menyentuh −5% dari close hari Alert dalam 10 hari bursa sebelum menyentuh +5%. Statistik historis, bukan rekomendasi jual.
_Avoid_: Sinyal jual, sell

**Notifikasi**:
Pesan Telegram, ke chat pribadi seorang Pengguna atau ke Grup Telegram yang ia hubungkan, yang mengabarkan satu Alert untuk Emiten di Watchlist-nya beserta Probabilitasnya. Dikirim setiap hari bursa selama Emiten itu masih lolos, hanya untuk Scanner yang memakai data asli dan bukan Scanner Senyap, dan tetap dikirim walau Pengguna sedang keluar dari aplikasi.
_Avoid_: Alert, push, pemberitahuan

**Grup Telegram**:
Grup chat Telegram yang dihubungkan seorang Pengguna, yang menjadi admin grup itu saat menghubungkan, untuk ikut menerima Notifikasi dari Watchlist-nya. Satu Grup Telegram hanya terhubung ke satu Pengguna.
_Avoid_: Grup (tanpa keterangan), channel, room

**Akumulasi Asing**:
Scanner untuk Emiten yang mendapat net buy investor asing 3 hari bursa berturut-turut.
_Avoid_: Foreign flow, foreign inflow, arus asing

**Akumulasi Broker**:
Scanner untuk Emiten yang mendapat net buy dari satu Broker, atau dari satu Kelompok Broker milik pengguna, 3 hari bursa berturut-turut.
_Avoid_: Akumulasi bandar, bandarmologi

**Distribusi Asing**:
Scanner untuk Emiten yang mendapat net sell investor asing 3 hari bursa berturut-turut.
_Avoid_: Foreign outflow, asing keluar

**Distribusi Broker**:
Scanner untuk Emiten yang mendapat net sell dari satu Broker, atau dari satu Kelompok Broker milik pengguna, 3 hari bursa berturut-turut.
_Avoid_: Buang barang, distribusi bandar

**Akumulasi Pasif**:
Scanner untuk Emiten yang mendapat net buy dari satu Broker, atau dari satu Kelompok Broker milik pengguna, di sedikitnya 7 dari 10 hari bursa terakhir, dengan RVOL rata-rata di bawah 1,5 dan pergerakan harga kurang dari 5% dalam periode itu.
_Avoid_: Akumulasi diam-diam, stealth buying

**Distribusi Pasif**:
Scanner untuk Emiten yang mendapat net sell dari satu Broker, atau dari satu Kelompok Broker milik pengguna, di sedikitnya 7 dari 10 hari bursa terakhir, dengan RVOL rata-rata di bawah 1,5 dan pergerakan harga kurang dari 5% dalam periode itu.
_Avoid_: Distribusi diam-diam, buang barang

**Beli Masif**:
Scanner untuk Emiten yang mendapat net buy dari satu Broker, atau dari satu Kelompok Broker milik pengguna, sebesar 20% atau lebih dari Volume Harian dalam satu hari bursa.
_Avoid_: Avg masif, borong

**Jual Masif**:
Scanner untuk Emiten yang mendapat net sell dari satu Broker, atau dari satu Kelompok Broker milik pengguna, sebesar 20% atau lebih dari Volume Harian dalam satu hari bursa.
_Avoid_: Guyur, buang masif

**Spring**:
Scanner pola Wyckoff: harga menembus support range 20 hari bursa, lalu close kembali di atasnya pada hari yang sama atau hari bursa berikutnya.
_Avoid_: False breakdown, shakeout

**Sign of Strength**:
Scanner pola Wyckoff: close menembus resistance range 20 hari bursa dengan RVOL 2 atau lebih.
_Avoid_: SOS, breakout

**Wyckoff Akumulasi**:
Scanner pola Wyckoff: selama sedikitnya 20 hari bursa harga tertinggi paling banyak 20% di atas harga terendah, dan rata-rata volume hari naik lebih besar daripada rata-rata volume hari turun. Tidak menilai siapa pembelinya.
_Avoid_: Fase akumulasi, akumulasi (tanpa awalan)

### Broker

**Broker**:
Anggota bursa yang tercatat dengan kode dua huruf (misalnya YP, CC) di setiap transaksi BEI.
_Avoid_: Sekuritas, bandar

**Kelompok Broker**:
Beberapa Broker yang disusun seorang pengguna karena ia anggap bertindak untuk pihak yang sama. Hanya terlihat oleh pengguna itu.
_Avoid_: Afiliasi, grup bandar, institusi

**Harga Rata-rata Broker**:
Nilai transaksi bersih seorang Broker di sebuah Emiten selama sejumlah hari bursa terakhir (bawaan 20, bisa diubah per Scanner) dibagi lembar bersihnya, yaitu (nilai beli − nilai jual) ÷ (lembar beli − lembar jual). Bisa jauh dari harga pasar ketika beli dan jual hampir seimbang.
_Avoid_: Avg broker, harga modal bandar

**Broker Summary**:
Rekap beli dan jual per Broker untuk satu Emiten dalam satu hari bursa.
_Avoid_: Brosum, data bandar

### Volume

**Volume Harian**:
Total lembar saham sebuah Emiten yang diperdagangkan dalam satu hari bursa.
_Avoid_: Transaksi, turnover

**Baseline 20 Hari**:
Rata-rata terpangkas (10% tertinggi dan 10% terendah dibuang) Volume Harian selama 20 hari bursa sebelum hari yang dinilai.
_Avoid_: Rata-rata, SMA 20

**RVOL**:
Volume Harian dibagi Baseline 20 Hari.
_Avoid_: Vol Ratio, rasio volume, relative volume

**Lonjakan Volume**:
Kondisi saat RVOL sebuah Emiten mencapai 3,5 atau lebih dan nilai transaksinya pada hari itu melewati Ambang Likuiditas.
_Avoid_: Anomali, ledakan, volume spike

**Ambang Likuiditas**:
Nilai transaksi harian minimal (Rp5 miliar) agar Lonjakan Volume dihitung.
_Avoid_: Filter, batas minimum
