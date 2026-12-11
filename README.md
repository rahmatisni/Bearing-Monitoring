# Peta POI Jalan Tol — Node.js v2

## Sumber data (renewal dari API)

| Kategori | Sumber |
| --- | --- |
| Event lalin | `POST {TRAVOY_API_BASE}/info_lalin_region` (form `id_user`) |
| Rest area | `POST {TRAVOY_API_BASE}/restarea` (form `token`) |
| Blackspot | `POST {TRAVOY_API_BASE}/blackspot` (form `token`) |
| Gerbang | `POST {TRAVOY_API_BASE}/gerbangnear` (form `lat`, `lon`) |

Semua request API memakai header `Authorization: Bearer {TRAVOY_TOKEN}`. Token dan id_user dibaca dari `.env` (lihat `.env.example`), tidak pernah dikirim ke browser, dan `.env` tidak disajikan oleh server.

- Hasil API disimpan di memori server selama `CACHE_TTL_SECONDS` (default 60 detik). Tombol **Muat ulang** selalu mengambil ulang dari API (`/api/pois?refresh=1`).
- Jika satu API gagal, kategori lain tetap tampil. Jika sebelumnya sudah pernah berhasil, data terakhir dipakai dan ditandai "data lama".
- `/gerbangnear` mengembalikan semua gerbang, diurutkan dari titik `lat`/`lon`; titik ini tidak membatasi hasil. Default titik dari contoh curl, bisa diganti lewat `TRAVOY_GERBANG_LAT` / `TRAVOY_GERBANG_LON`. Tanpa `lat`/`lon` API mengembalikan 0 baris.
- Response gerbang / rest area / blackspot boleh berupa array langsung atau objek dengan array di `data` / `results` / `rows` / `message`. Response dengan `status: false` dianggap gagal.
- `TRAVOY_OFFLINE=1` membaca `samples/*.json` tanpa memanggil API, untuk uji lokal. Sampel event (`info_lalin_region.json`) adalah response asli; sampel rest area dan blackspot disusun dari data lama, sebaiknya diganti dengan response asli:

```bash
set -a; . ./.env; set +a
curl -s -X POST "$TRAVOY_API_BASE/gerbangnear" -H "Authorization: Bearer $TRAVOY_TOKEN" --data-urlencode "lat=-6.296480401344873" --data-urlencode "lon=106.95660917887113" > samples/gerbangnear.json
curl -s -X POST "$TRAVOY_API_BASE/restarea" -H "Authorization: Bearer $TRAVOY_TOKEN" --data-urlencode "token=$TRAVOY_TOKEN" > samples/restarea.json
curl -s -X POST "$TRAVOY_API_BASE/blackspot" -H "Authorization: Bearer $TRAVOY_TOKEN" --data-urlencode "token=$TRAVOY_TOKEN" > samples/blackspot.json
curl -s -X POST "$TRAVOY_API_BASE/info_lalin_region" -H "Authorization: Bearer $TRAVOY_TOKEN" --data-urlencode "id_user=$TRAVOY_ID_USER" > samples/info_lalin_region.json
```

## Event lalin + arah mata angin

Response `/info_lalin_region` ditampilkan sebagai POI **Event lalin** dengan tiga ikon: **gangguan lalin** (oranye, mobil + tanda seru), **rekayasa lalin** (ungu, panah bercabang), dan **pemeliharaan** (cokelat-kuning, kerucut). Format yang diterima: response info lalin (`data_kejadian`) atau `event_lalin.json` mentah (`data`). Hanya event aktif (`id_status` 2) yang ditampilkan.

Di samping setiap ikon event ada tag arah mata angin dari kolom `bearing` (ruas × jalur): panah diputar sesuai bearing dan peta selalu menghadap utara, jadi arah panah sama dengan tampilan peta. Zoom < 11 menampilkan singkatan (U, TL, T, TG, S, BD, B, BL); mulai zoom 11 nama lengkap dan derajat. Jika JSON tidak memuat kolom `bearing` (misalnya `event_lalin.json` mentah), bearing diambil dari tabel ruas × jalur di `bearing-ruas.js` (salinan tabel di controller). Ruas yang tidak ada di tabel diberi tag `?`. Pilih **Event lalin saja** pada Sumber data untuk menyembunyikan POI lain (endpoint `/api/pois?dataset=event`).

Peta dengan ikon berbeda untuk **gerbang (biru, palang tol)**, **rest area (hijau, cangkir)**, dan **blackspot (merah, segitiga peringatan)**. Ikon SVG dibuat di dalam aplikasi, tanpa file gambar eksternal atau font ikon.

## Text to speech di popup event

Popup event menampilkan teks **speech** dan tombol **Putar suara** (Web Speech API browser, `id-ID`). `{distance}` diganti jarak pilihan di popup (200 m, 500 m, 1 km, 2 km; default 500 meter). Teks diambil dari field `speech` response API; jika data tidak membawanya (mis. `event_lalin.json` mentah), teks dibuat dengan `speech.js`, salinan `buildSpeechMessage` di controller (hasilnya identik dengan output API). Klik lagi untuk berhenti; suara juga berhenti saat popup ditutup. Kualitas suara bergantung pada suara bahasa Indonesia yang terpasang di browser/OS (Chrome dan Edge biasanya punya).

## Lokasi saya (live)

Centang **Tampilkan lokasi saya** di panel kiri atau klik tombol ◎ di kanan bawah peta. Titik biru diperbarui setiap kali posisi berubah (`navigator.geolocation.watchPosition`, akurasi tinggi), dengan lingkaran akurasi dan kerucut arah hadap (heading GPS, atau dihitung dari perpindahan > 8 m).

- **Peta mengikuti saat bergerak**: peta digeser mengikuti titik. Menggeser peta manual mematikannya; klik ◎ untuk mengikuti lagi.
- Status di panel: akurasi, kecepatan, arah mata angin, jam pembaruan.
- Selama lokasi aktif, popup event menampilkan jarak dari lokasi Anda (garis lurus), dan TTS memakai jarak itu sebagai `{distance}`.
- Pilihan aktif/tidak disimpan di browser, jadi pelacakan menyala lagi saat halaman dibuka ulang.
- **Wajib HTTPS**: browser hanya memberi lokasi di halaman HTTPS (atau localhost). Lewat `http://` biasa akan muncul pesan untuk membuka versi `https://`.

## Simulasi navigasi

Buka **Simulasi navigasi** di panel kiri.

1. **Asal / Tujuan**: ketik nama gerbang atau rest area dari data (ada saran otomatis), nama tempat (mis. "Bandara Soekarno-Hatta"), atau koordinat `lat,lng`. Tombol 📍 memilih titik dengan klik di peta, ◎ memakai lokasi saya, ⇅ menukar asal dan tujuan.
2. **Hitung rute**: rute digambar biru, A = asal, B = tujuan.
3. **Mode simulasi**:
   - *Kecepatan tetap*: isi km/jam.
   - *Total waktu tempuh*: isi menit; kecepatan = jarak ÷ waktu. Default diisi dari estimasi rute.
   - *Ikuti estimasi rute*: kecepatan per ruas dari durasi tiap langkah rute; dengan Google ikut memperhitungkan lalu lintas saat ini.
4. **Percepatan** (1× = waktu nyata, sampai 120×) dan jam **Berangkat** untuk perkiraan jam tiba.
5. **Mulai / Jeda / Stop**; geser slider untuk melompat ke posisi lain di rute.

Selama simulasi, panel di atas peta menampilkan instruksi belokan berikutnya, POI terdekat di depan, kecepatan, sisa jarak dan jam tiba. Posisi kendaraan juga dipakai sebagai "lokasi" pada popup event (jarak dan TTS).

**POI di sepanjang rute**: POI dalam radius 150 m dari rute. POI yang punya bearing (event jalur A/B) hanya dihitung bila searah dengan rute (selisih ≤ 60°), jadi kejadian di jalur seberang tidak ikut. Klik item untuk melompat ke sebelum POI itu.

**Peringatan suara**: saat jarak ke POI ≤ *Jarak peringatan*, teks `speech` event dibacakan dengan `{distance}` diisi jarak sebenarnya; blackspot, rest area dan gerbang memakai kalimat bawaan. Instruksi belokan dibacakan 300 m sebelumnya.

### Penyedia rute

Rute dihitung server (`/api/route?origin=...&destination=...`), jadi API key tidak pernah dikirim ke browser. Hasil di-cache `ROUTE_CACHE_SECONDS` (default 600) untuk menghemat kuota.

| `.env` | Keterangan |
| --- | --- |
| `GOOGLE_MAPS_API_KEY` | Bila diisi: Google **Routes API** (lalu lintas real-time, instruksi bahasa Indonesia). Jika Routes API belum diaktifkan di project Google Cloud, otomatis mencoba **Directions API**. |
| `ROUTE_PROVIDER` | `auto` (default: Google bila ada key, jika gagal OSRM), `google`, atau `osrm`. |
| `OSRM_BASE` | Default `https://router.project-osrm.org` (server demo publik, tanpa lalu lintas, ada batas pemakaian). |

Tanpa key, nama tempat dicari lewat Nominatim (OpenStreetMap); koordinat dan nama gerbang dari data tidak perlu dicari. Di Google Cloud Console, aktifkan **Routes API** (atau Directions API) untuk key tersebut, dan batasi key ke API itu saja.

### Algoritma deteksi: garis potong vs Continuous Evidence

Pilihan **Algoritma deteksi** di panel simulasi:

- **Garis potong (sekarang)**: `public/poi-detect.js`. Radius + selisih heading vs bearing ≤ toleransi + POI di depan titik potong; fix pertama yang lolos memicu peringatan.
- **Continuous Evidence (usulan)**: `public/poi-evidence.js`, dijelaskan di bawah.

Selama simulasi, marker POI yang titik peringatannya sudah dilewati kendaraan berubah warna menjadi **hitam bercincin kuning** ("Terdeteksi (simulasi)" di legenda). Geser slider ke belakang mengembalikan warnanya. Marker yang memuat beberapa POI di koordinat sama ikut berubah bila salah satunya terdeteksi.

#### Konsep Continuous Evidence

> POI baru ditampilkan bila, **beberapa saat berturut-turut**, POI terlihat **di depan jalan yang sedang dilalui**, jaraknya **makin dekat**, dan **arah jalurnya cocok** dengan arah kendaraan.

Algoritma tidak memutuskan dari satu momen; ia mengumpulkan bukti dulu. Tiga prinsipnya:

1. **Andalkan data yang akurat.** Koordinat POI dan heading kendaraan (dihaluskan) akurat; bearing POI kasar (satu nilai per ruas × jalur, lihat `bearing-ruas.js`). Pertanyaan utama "apakah POI di jalan saya?" dijawab **tanpa** bearing POI; bearing hanya dipakai untuk menebak jalur A/B, itu pun dirata-rata.
2. **Satu momen tidak cukup.** Satu fix GPS yang meleset tidak boleh memicu peringatan.
3. **Akui ragu.** Bila bearing per ruas tidak bisa membedakan jalur, hasilnya "zona ragu", bukan tebakan.

**Empat pemeriksaan pada setiap fix**, selama kendaraan di dalam radius POI:

1. **Di lintasan?** `α` = selisih heading (rata-rata 120 m terakhir) dengan arah ke POI; `miss = D · sin α` = jarak POI dari garis laju kendaraan. Lolos lewat salah satu:
   - **koridor**: `miss ≤ 100 m`;
   - **jauh**: `D > 1 km` dan `α ≤ 8°`;
   - **kerucut**: `α ≤ 30°`. Dua garis ±30° dari heading membentuk kerucut; POI di dalamnya dianggap di depan. Saat kendaraan mulai menikung, POI setelah belokan sudah masuk kerucut sebelum masuk koridor, jadi bukti mulai terkumpul lebih awal.

   ```
                            POI ●   ← miss kecil: di lintasan
      kendaraan ●━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━►  garis laju

                            POI ●   ← miss besar: jalan lain (mis. 1,3 km di samping)
   ```
2. **Mendekat?** Jarak ke POI lebih kecil daripada saat kendaraan 100 m sebelumnya.
3. **Bukti cukup?** Pemeriksaan 1 dan 2 terpenuhi berturut-turut sepanjang ≥ 150 m perjalanan. Sekali gagal, bukti mulai dari nol.

   ```
   fix:     1    2    3    4    5    6    7    8    9   10
   1+2:     ✓    ✓    ✗    ✓    ✓    ✓    ✓    ✓    ✓    ✓
   bukti:  20m  40m   0   20m  40m  60m  80m 100m 120m 150m → cukup
   ```
4. **Jalur saya?** Rata-rata selisih heading vs bearing POI selama POI di lintasan:

   | Rata-rata selisih | Keputusan |
   | --- | --- |
   | ≤ 75° | jalur sendiri → **peringatan** |
   | ≥ 105° | jalur seberang → **tolak** |
   | 75°–105° | **zona ragu**: disembunyikan (default) atau ditampilkan, pilihan "Zona ragu" |

   POI dengan beberapa bearing simulasi memakai bearing dengan rata-rata terkecil. POI tanpa bearing cukup lolos pemeriksaan 1–3.

**Kerucut: polos vs konvergen.** Kerucut polos juga menangkap POI di jalan sejajar (±30° ⇒ POI hingga ±900 m di samping garis laju saat D ≈ 2 km). Karena POI hanya ada di jalan tol, ini diterima dan mode polos jadi default. Mode **konvergen** (`coneMode: 'converge'`) hanya menghitung POI di kerucut bila `miss` mengecil ≥ 10 m dibanding 100 m perjalanan sebelumnya: di belokan heading berputar ke POI sehingga miss mengecil, di jalan sejajar miss tetap. Konvergen menolak jalan sejajar, tetapi peringatan di jalan lurus dengan GPS berisik jadi lebih lambat.

| Varian | Belokan 90°: sisa jarak ke POI saat peringatan | Jalan sejajar yang lolos | Replay σ 0: p10 / median | Replay σ 10: p10 / median |
| --- | --- | --- | --- | --- |
| Tanpa kerucut (`coneDeg: 0`) | 560 m | ≤ 250 m | 538 / 1619 m | 372 / 1080 m |
| Kerucut ±30° polos (default) | 800 m | ≤ 900 m | 1143 / 1709 m | 1344 / 1705 m |
| Kerucut ±30° konvergen | 800 m | ≤ 250 m | 1080 / 1680 m | 736 / 1388 m |

Skenario belokan: lurus 2,4 km, belok 90° sepanjang 900 m, POI 700 m setelah belokan. Semua varian 0% peringatan salah pada replay. Kerucut tidak bisa membantu selama kendaraan masih lurus sebelum belokan; arah belokan belum diketahui. Jangan perlebar kerucut tanpa menguji kasus simpang seperti 184721.

**Siklus hidup satu POI:**

```
   di luar radius
        │ masuk radius
        ▼
 MENGUMPULKAN BUKTI ◄──────── 1 atau 2 gagal: bukti mulai dari 0
        │ bukti ≥ 150 m
        ▼
 cek jalur (4) ───── seberang / ragu ──► tidak ada peringatan, terus diamati
        │ cocok
        ▼
 PERINGATAN (sekali per lintasan radius)
        │ keluar radius
        ▼
 status direset, masuk lagi bisa memberi peringatan lagi
```

**Contoh dari replay** (`test-fixtures/jorr-jagorawi.json`):

| POI | Yang terjadi | Hasil |
| --- | --- | --- |
| 44279, JORR E jalur B, dilewati | α ≈ 1–2°, mendekat, bukti 150 m, selisih bearing rata-rata ±48° | Peringatan di ±1,8 km |
| 184721, Jagorawi B di selatan simpang | POI selalu 1,2–1,5 km di samping garis laju; pemeriksaan 1 tidak pernah lolos | Tidak ada peringatan |
| 184735, JORR E jalur A (seberang) | Di lintasan (jalur A/B berimpit), tetapi selisih bearing rata-rata ±100° | Zona ragu, disembunyikan |

**Asal tiap bagian:** evaluasi terus selama di radius dari simulasi garis potong; cek mendekat, satu peringatan per lintasan, dan reset saat keluar radius dari travoy_lib; cek arah vs bearing dari travoy_lib, diubah menjadi rata-rata; "di lintasan" berdasarkan garis laju sendiri, bukti berturut-turut, heading dihaluskan, dan zona ragu adalah tambahan baru.

**Hasil replay** (fix tiap 60 m, rute maju + balik, noise heading/posisi σ 0 / 5 / 10, 30 ulangan):

| Algoritma | Recall | Peringatan salah | Jarak peringatan (median) |
| --- | --- | --- | --- |
| travoy_lib sekarang (sekali saat masuk radius) | 100% | 17% / 17% / 17% | ±1,9 km |
| Garis potong | 100% | 17% / 22% / 27% | ±1,5–1,9 km |
| Continuous Evidence tanpa kerucut | 87–88% | 0% / 0% / 0% | ±1,1–1,6 km |
| Continuous Evidence + kerucut ±30° (default) | 93–100%* | 0% / 0% / 0% | ±1,7 km |

\* Naiknya recall karena rev:184735 kadang ikut lolos: sampel tambahan di tikungan menggeser rata-rata selisih bearing. Ini efek samping, bukan perbaikan.

**Harga yang dibayar:** peringatan lebih lambat, terutama di tikungan (menunggu POI benar-benar di depan); POI yang bearing datanya berlawanan dengan arah jalan sebenarnya terlewat (rev:184735); kriteria jauh dan kerucut dapat meloloskan POI di jalan sejajar (lihat di atas); semua ambang (100 m, 8°, 30°, 150 m, 75°/105°) baru diuji pada satu rute.

**Parameter** (`createDetector(opts)`, default di `poiEvidence.DEFAULTS`):

| Opsi | Default | Arti |
| --- | --- | --- |
| `radius` | 2000 m | Radius pengamatan |
| `headingWindowM` | 120 m | Panjang perjalanan untuk merata-rata heading |
| `missMaxM` | 100 m | Batas jarak POI dari garis laju |
| `farM`, `farAlphaDeg` | 1000 m, 8° | Kriteria jauh; `farAlphaDeg: -1` mematikannya |
| `coneDeg` | 30° | Setengah sudut kerucut; `0` mematikannya |
| `coneMode`, `convergeM` | `'plain'`, 10 m | `'plain'` atau `'converge'` (miss harus mengecil ≥ `convergeM`) |
| `approachBaseM` | 100 m | Pembanding jarak untuk cek mendekat |
| `evidenceM` | 150 m | Panjang bukti berturut-turut |
| `laneOkDeg`, `laneRejectDeg` | 75°, 105° | Batas jalur sendiri / seberang |
| `ambiguous` | `'hide'` | Zona ragu: `'hide'` atau `'show'` |

**Noise heading / posisi (σ)** menambah galat acak deterministik per sampel (20 m) ke kedua algoritma, untuk meniru GPS. Dengan "Tampilkan garis…" aktif, mode bukti menggambar kerucut (dua garis ungu putus-putus) dan garis kendaraan → POI: hijau peringatan, kuning mengumpulkan bukti, oranye zona ragu, merah ditolak; tooltip menampilkan lewat koridor / jauh / kerucut, D, α, miss, bukti, dan selisih bearing rata-rata. "Sudut kerucut" dan "Mode kerucut" mengatur kerucut.

**Replay berlabel** membandingkan ketiga algoritma pada rute + POI berlabel:

```bash
node replay.mjs                              # tanpa noise, fix tiap 60 m
node replay.mjs --noise=10 --pos-noise=10    # 30 ulangan dengan noise
node replay.mjs fixture-lain.json --step=20 --radius=2000
```

Format fixture: `route` = `[[lat,lng],…]`, `pois` = `{id, lat, lng, bearing, …}`, `truth.fwd|rev[id]` = `true` (harus peringatan), `false` (tidak boleh), `null` (tidak dinilai). `rev` = rute dibalik.

## Menjalankan

Gunakan Node.js 20 atau lebih baru. Tidak memerlukan `npm install`.

```bash
cd peta-poi-node
cp .env.example .env   # lalu isi TRAVOY_TOKEN dan TRAVOY_ID_USER
npm start
```

Buka http://localhost:3000. Browser membutuhkan internet untuk Leaflet dan peta OpenStreetMap.

## Format gerbang

Gerbang diambil dari `/gerbangnear`. Kolom yang dipakai: `id`, `asal` (nama gerbang), `lat`/`lon` (atau `latitude_asal`/`longitude_asal`) dan `bearing`. Baris tanpa koordinat dilewati. Response API tidak memuat ruas, jadi gerbang tidak ikut filter ruas. `data/gerbang.json` tidak dipakai lagi. Endpoint hanya mengirim kolom yang diperlukan peta; token dan kolom internal lain tidak dikirim ke browser.

## Peta dan filter

- Aktif/nonaktifkan kategori melalui checkbox, tersedia untuk seluruh jenis POI.
- Cari berdasarkan nama, ID, atau ruas; filter ruas, arah/jalur, serta ketersediaan bearing.
- Angka **POI terpilih** menghitung item per jenis; **Lokasi unik** menghitung koordinat berbeda.
- Beberapa POI pada koordinat sama digabung menjadi kelompok ikon berjajar; klik untuk membaca detail masing-masing. Koordinat asli tidak digeser.
- Daftar sidebar menampilkan 100 hasil pertama; semua hasil tetap ada pada peta.
- Klik daftar untuk memperbesar lokasi dan membuka popup.
- Panah muncul mulai zoom 12 untuk menjaga keterbacaan, dan bisa dimatikan dengan checkbox.
- Semua bearing yang ditampilkan dibulatkan menjadi bilangan bulat 0–359. Nilai 0 valid; nilai kosong tidak diubah menjadi 0.

## Sumber bearing dan mode sebelumnya

**Event lalin + POI jalan tol** adalah mode default. Bearing dibaca dari kolom `bearing` pada data, tanpa perhitungan rute baru. Panah ditampilkan pada koordinat POI dan bukan klaim posisi 500 m sebelum tiba.

Pilih **Gerbang · simulasi 500 m sebelumnya** untuk membuka dataset sebelumnya dari `data/Untitled.json`. Panah berada pada checkpoint simulasi 500 m, dan popup menyediakan tombol untuk menampilkan lintasan terakhir. Simulasi sebelumnya tidak otomatis dipindahkan ke POI baru hanya karena ID/nama mirip. Data multi-pendekatan tetap didukung.

Bila suatu file sudah memiliki `bearing_simulations`, posisi dan lintasan simulasi akan digunakan. Detail metode dan keterbatasan simulasi lama terdapat pada [docs/bearing-500m.md](docs/bearing-500m.md).

## Login

Bila `LOGIN_USER` dan `LOGIN_PASSWORD` diisi di `.env`, semua halaman dan API wajib login lewat `/login` (kecuali `/health`). Tombol **Keluar** di header membuka `/logout`. Tanpa kedua variabel itu aplikasi terbuka tanpa login (server mencetak peringatan saat start).

| `.env` | Keterangan |
| --- | --- |
| `LOGIN_USER`, `LOGIN_PASSWORD` | Kredensial login. Password yang mengandung `$` sebaiknya diberi kutip tunggal. |
| `SESSION_SECRET` | Kunci tanda tangan cookie sesi. Bila kosong dibuat acak saat start, jadi semua sesi habis setiap server di-restart. |
| `SESSION_HOURS` | Lama sesi, default 12 jam. |

Sesi disimpan di cookie `HttpOnly; SameSite=Lax` (ditambah `Secure` bila request lewat HTTPS / `X-Forwarded-Proto: https`). Login gagal dibatasi 10 kali per 15 menit per IP.

## Edit rest area dari peta

Klik ikon rest area → **✎ Edit rest area**. Panel **Edit rest area** di kiri mengubah kolom tabel `rest_areas` (MySQL) secara langsung: `name`, `route` (A/B), `latitude`, `longitude`, `bearing`.

- **Lat/long**: klik **📍 Pilih titik di peta** lalu klik peta, atau geser pin hijau. Posisi lama ditandai lingkaran abu-abu.
- **Bearing**: ketik/geser slider, atau **🧭 Ikuti arah kursor**: bearing = arah dari titik lat,long ke kursor; klik peta untuk mengunci, `Esc` membatalkan. Kosongkan (✕) untuk menyimpan `NULL`.
- **Simpan ke DB** menampilkan konfirmasi berisi perubahan, lalu `UPDATE rest_areas SET name, route, latitude, longitude, bearing WHERE id = ?`. Kolom lain (termasuk `updated_at`) tidak diubah.

| `.env` | Keterangan |
| --- | --- |
| `DB_HOST`, `DB_PORT` (3306), `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Koneksi MySQL. Tanpa `DB_HOST`/`DB_USER`/`DB_NAME` fitur edit nonaktif. |
| `DB_RESTAREA_TABLE` | Default `rest_areas`. |
| `DB_GERBANG_TABLE` | Default `tbl_tarif_tol`. |
| `RESTAREA_EDIT_TOKEN` | Disarankan bila server bisa diakses orang lain: request edit wajib membawa token ini (browser meminta sekali, lalu disimpan di localStorage). |

### Edit gerbang tol

Sama seperti rest area: klik ikon gerbang (sumber API `/gerbangnear`) → **✎ Edit gerbang**. Yang diubah adalah kolom tabel `tbl_tarif_tol`: `asal` (nama gerbang), `latitude_asal`, `longitude_asal`, `bearing`, dengan `UPDATE tbl_tarif_tol SET asal, latitude_asal, longitude_asal, bearing WHERE id = ?`. Hanya baris dengan `id` tersebut yang diubah; baris tarif lain yang `asal`-nya sama (asal → tujuan) tidak ikut berubah. Gerbang dari `Untitled.json` tidak bisa diedit karena tidak punya `id` tabel.

Endpoint: `GET /api/restarea-edit` (status fitur, berlaku untuk keduanya), `POST /api/restarea/:id` (JSON `{name, route, latitude, longitude, bearing}`), `POST /api/gerbang/:id` (JSON `{asal, latitude_asal, longitude_asal, bearing}`). Token `RESTAREA_EDIT_TOKEN` berlaku untuk keduanya. Perlu `npm install` (dependency `mysql2`).

## Endpoint

- `/`: aplikasi.
- `/api/pois`: event lalin, gerbang, rest area, blackspot, statistik sumber dan peringatan. Tambah `&refresh=1` untuk melewati cache API.
- `/api/pois?dataset=event`: event lalin saja.
- `/api/route?origin=..&destination=..`: rute untuk simulasi navigasi (teks `lat,lng` atau nama tempat).
- `/api/pois?dataset=legacy`: data gerbang simulasi sebelumnya dalam format normalisasi yang sama.
- `/api/poi`: endpoint kompatibilitas yang mengembalikan dataset gerbang lama sebagaimana versi sebelumnya.
- `/health`: status proses server.

## Konfigurasi dan pengujian

```bash
npm test
```

Default server `127.0.0.1:3000`. Untuk akses LAN pada macOS/Linux:

```bash
HOST=0.0.0.0 PORT=3000 npm start
```

PowerShell:

```powershell
$env:HOST="0.0.0.0"
$env:PORT="3000"
npm start
```
