# stocks2

Aplikasi pemantau dan scanner saham BEI untuk trading pribadi pemiliknya, dikunci PIN admin (ADR 0005), menggantikan proyek Saham (lonjakan volume) dan Stocks1 (aktivitas broker) dalam satu produk. Tidak untuk transaksi: pengguna tidak bisa membeli atau menjual saham di sini. Data pasar adalah data akhir hari, tersedia setelah bursa tutup.

## Language

**Pengguna**:
Pemilik aplikasi, satu-satunya orang yang memakainya. Masuk dengan PIN Admin. Watchlist dan Parameter Scanner-nya tersimpan di browser yang ia pakai.
_Avoid_: User, akun, admin (untuk orangnya)

**PIN Admin**:
Angka rahasia yang membuka aplikasi. Hanya diatur di server (env `ADMIN_PIN`); mengganti PIN mengeluarkan semua sesi.
_Avoid_: Password, kata sandi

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
Aturan bernama yang menyaring Emiten berdasarkan data pasar satu hari bursa. Aplikasi punya beberapa Scanner, dijalankan bersamaan, dan sebuah Emiten bisa lolos lebih dari satu. Hanya Emiten dengan nilai transaksi hari itu minimal Rp1 miliar yang diperiksa. Angka dalam definisi Scanner adalah Parameter Scanner bawaan.
_Avoid_: Sinyal, preset, screener, filter

**Parameter Scanner**:
Angka yang menentukan aturan sebuah Scanner, misalnya jumlah hari atau ambang RVOL. Setiap Scanner punya nilai bawaan, dan Pengguna boleh mengubahnya di browsernya; Alert dan Probabilitas di aplikasi mengikuti parameternya, Notifikasi memakai nilai bawaan.
_Avoid_: Setting, preset, kriteria

**Scanner Tersembunyi**:
Scanner yang dipilih seorang Pengguna untuk tidak tampil di aplikasinya. Tidak memengaruhi Notifikasi.
_Avoid_: Scanner nonaktif, Scanner mati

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
Pesan Telegram ke Grup Telegram yang mengabarkan Emiten BEI mana pun yang pada hari itu lolos Akumulasi Pasif dan Beli Masif sekaligus: harga, sektor, serta Broker yang meloloskan tiap Scanner itu dengan Harga Rata-rata Broker-nya, serta Bandar 1 dan Bandar 2. Dikirim setiap hari bursa pada malam hari setelah data Broker tersedia; satu Emiten dikirim sekali per hari.
_Avoid_: Alert, push, pemberitahuan

**Grup Telegram**:
Satu grup chat Telegram tujuan semua Notifikasi, diatur di server (env `TELEGRAM_CHAT_ID`). Bot harus menjadi anggota grup itu.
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
Scanner untuk Emiten yang mendapat net buy dari satu Broker, atau dari satu Kelompok Broker milik pengguna, di sedikitnya 7 dari 10 hari bursa terakhir, dengan RVOL rata-rata di bawah 1,5 dan pergerakan Harga Rata-rata Transaksi kurang dari 5% dalam periode itu.
_Avoid_: Akumulasi diam-diam, stealth buying

**Distribusi Pasif**:
Scanner untuk Emiten yang mendapat net sell dari satu Broker, atau dari satu Kelompok Broker milik pengguna, di sedikitnya 7 dari 10 hari bursa terakhir, dengan RVOL rata-rata di bawah 1,5 dan pergerakan Harga Rata-rata Transaksi kurang dari 5% dalam periode itu.
_Avoid_: Distribusi diam-diam, buang barang

**Beli Masif**:
Scanner untuk Emiten yang mendapat net buy dari satu Broker, atau dari satu Kelompok Broker milik pengguna, sebesar 20% atau lebih dari Volume Harian dalam satu hari bursa.
_Avoid_: Avg masif, borong

**Jual Masif**:
Scanner untuk Emiten yang mendapat net sell dari satu Broker, atau dari satu Kelompok Broker milik pengguna, sebesar 20% atau lebih dari Volume Harian dalam satu hari bursa.
_Avoid_: Guyur, buang masif

**Akumulasi Belum Naik**:
Scanner untuk Emiten yang sudah diakumulasi tetapi harganya belum lari. Lolos bila memenuhi sedikitnya satu dari tiga kategori, dan Emiten yang memenuhi lebih banyak kategori ditampilkan lebih dulu: (1) Asing, Net Asing positif 10 hari bursa berturut-turut; (2) Bandar 1, net buy Bandar 1 minimal 10% dari Volume Harian total selama semua hari bursa yang tersimpan; (3) Pasif, lolos Akumulasi Pasif. Harga Rata-rata Transaksi hari ini paling tinggi 5% di atas Harga Rata-rata Transaksi hari pertama periode kategori itu; harga di bawahnya tetap lolos. Dikabarkan dalam Notifikasi terpisah.
_Avoid_: Belum terbang, harga murah, undervalued

**Spring**:
Scanner pola Wyckoff: harga menembus support range 20 hari bursa, lalu close kembali di atasnya pada hari yang sama atau hari bursa berikutnya.
_Avoid_: False breakdown, shakeout

**Sign of Strength**:
Scanner pola Wyckoff: close menembus resistance range 20 hari bursa dengan RVOL 2 atau lebih.
_Avoid_: SOS, breakout

**Nilai Transaksi Besar**:
Scanner untuk Emiten yang nilai transaksinya dalam satu hari bursa Rp50 miliar atau lebih.
_Avoid_: High value, likuiditas tinggi

**MA-5 + Broker Konsisten**:
Scanner untuk Emiten yang close-nya di atas rata-rata close 5 hari bursa (MA-5) dan mendapat net buy dari satu Broker di setiap 5 hari bursa terakhir.
_Avoid_: Broker konsisten (tanpa MA-5), MA5 akumulasi

**Akumulasi Top 5 Broker**:
Scanner untuk Emiten yang selama 5 hari bursa terakhir net buy gabungan 5 Broker pembeli terbesar mencapai 1,5 kali atau lebih net sell gabungan 5 Broker penjual terbesar.
_Avoid_: Top 5 accumulation, bandar masuk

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

**Bandar 1**:
Broker dengan net buy terbanyak (lembar) di sebuah Emiten selama semua hari bursa yang tersimpan (sekitar 35). Kepemilikan sebelum periode itu tidak terlihat.
_Avoid_: Broker Dominan, bandar utama

**Bandar 2**:
Broker yang satu grup dengan Emiten itu sendiri, misalnya SQ (BCA Sekuritas) di BBCA. Hanya ada untuk Emiten yang grupnya diketahui punya Broker.
_Avoid_: Kelompok Broker, Broker terafiliasi

**Harga Rata-rata Broker**:
Nilai transaksi bersih seorang Broker di sebuah Emiten selama sejumlah hari bursa terakhir (bawaan 20, bisa diubah per Scanner) dibagi lembar bersihnya, yaitu (nilai beli − nilai jual) ÷ (lembar beli − lembar jual). Bisa jauh dari harga pasar ketika beli dan jual hampir seimbang.
_Avoid_: Avg broker, harga modal bandar

**Broker Summary**:
Rekap beli dan jual per Broker untuk satu Emiten dalam satu periode: 1 hari (1D), 5 hari (1W), 20 hari bursa (1M), atau rentang tanggal pilihan Pengguna.
_Avoid_: Brosum, data bandar

**Broker Dominan**:
Broker yang paling sering menjadi net buyer terbesar sebuah Emiten selama 30 hari bursa terakhir, dengan porsi lembarnya (beli + jual) dari semua Broker tercatat.
_Avoid_: Broker terafiliasi, bandar utama

**Harga Rata-rata Transaksi**:
Nilai transaksi semua Broker di sebuah Emiten dalam satu hari bursa dibagi lembarnya. Dekat dengan harga penutupan, tapi tidak sama.
_Avoid_: VWAP, close, harga penutupan

**Net Asing**:
Lot beli investor asing dikurangi lot jual investor asing di sebuah Emiten dalam satu hari bursa. Positif berarti net buy asing.
_Avoid_: Foreign flow, net foreign (dalam Rupiah)

### Volume

**Lot**:
100 lembar saham, satuan volume Broker di aplikasi.
_Avoid_: Lembar (untuk lot)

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
