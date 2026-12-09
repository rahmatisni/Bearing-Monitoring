# Peta POI Jalan Tol — Node.js v2

## Sumber data (renewal dari API)

| Kategori | Sumber |
| --- | --- |
| Event lalin | `POST {TRAVOY_API_BASE}/info_lalin_region` (form `id_user`) |
| Rest area | `POST {TRAVOY_API_BASE}/restarea` (form `token`) |
| Blackspot | `POST {TRAVOY_API_BASE}/blackspot` (form `token`) |
| Gerbang | `data/gerbang.json` (belum ada API) |

Semua request API memakai header `Authorization: Bearer {TRAVOY_TOKEN}`. Token dan id_user dibaca dari `.env` (lihat `.env.example`), tidak pernah dikirim ke browser, dan `.env` tidak disajikan oleh server.

- Hasil API disimpan di memori server selama `CACHE_TTL_SECONDS` (default 60 detik). Tombol **Muat ulang** selalu mengambil ulang dari API (`/api/pois?refresh=1`).
- Jika satu API gagal, kategori lain tetap tampil. Jika sebelumnya sudah pernah berhasil, data terakhir dipakai dan ditandai "data lama".
- Response rest area / blackspot boleh berupa array langsung atau objek dengan array di `data` / `results` / `rows`. Response dengan `status: false` dianggap gagal.
- `TRAVOY_OFFLINE=1` membaca `samples/*.json` tanpa memanggil API, untuk uji lokal. Sampel event (`info_lalin_region.json`) adalah response asli; sampel rest area dan blackspot disusun dari data lama, sebaiknya diganti dengan response asli:

```bash
set -a; . ./.env; set +a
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

## Menjalankan

Gunakan Node.js 20 atau lebih baru. Tidak memerlukan `npm install`.

```bash
cd peta-poi-node
cp .env.example .env   # lalu isi TRAVOY_TOKEN dan TRAVOY_ID_USER
npm start
```

Buka http://localhost:3000. Browser membutuhkan internet untuk Leaflet dan peta OpenStreetMap.

## Format gerbang

`data/gerbang.json` berisi baris gerbang (`nama_gerbang`, `id_gerbang`, `latitude_asal`, `longitude_asal`, `id_ruas`, `bearing`). Hanya baris berstruktur gerbang yang dipakai. Ganti isi file lalu klik **Muat ulang**; tidak perlu restart. Endpoint hanya mengirim kolom yang diperlukan peta; token dan kolom internal lain tidak dikirim ke browser.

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
