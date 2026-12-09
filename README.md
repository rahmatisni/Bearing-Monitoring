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
