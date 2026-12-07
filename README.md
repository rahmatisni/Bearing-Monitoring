# Peta POI Jalan Tol — Node.js v2

## Event lalin + arah mata angin

`data/event-lalin.json` dibaca sebagai POI **Event lalin** dengan tiga ikon: **gangguan lalin** (oranye, mobil + tanda seru), **rekayasa lalin** (ungu, panah bercabang), dan **pemeliharaan** (cokelat-kuning, kerucut). Isi file boleh berupa response info lalin (`data_kejadian`) atau `event_lalin.json` mentah (`data`). Hanya event aktif (`id_status` 2) yang ditampilkan.

Di samping setiap ikon event ada tag arah mata angin dari kolom `bearing` (ruas × jalur): panah diputar sesuai bearing dan peta selalu menghadap utara, jadi arah panah sama dengan tampilan peta. Zoom < 11 menampilkan singkatan (U, TL, T, TG, S, BD, B, BL); mulai zoom 11 nama lengkap dan derajat. Jika JSON tidak memuat kolom `bearing` (misalnya `event_lalin.json` mentah), bearing diambil dari tabel ruas × jalur di `bearing-ruas.js` (salinan tabel di controller). Ruas yang tidak ada di tabel diberi tag `?`. Pilih **Event lalin saja** pada Sumber data untuk menyembunyikan POI lain (endpoint `/api/pois?dataset=event`). Ganti isi `data/event-lalin.json` lalu klik **Muat ulang** untuk data terbaru.

Peta dengan ikon berbeda untuk **gerbang (biru, palang tol)**, **rest area (hijau, cangkir)**, dan **blackspot (merah, segitiga peringatan)**. Ikon SVG dibuat di dalam aplikasi, tanpa file gambar eksternal atau font ikon.

## Menjalankan

Gunakan Node.js 20 atau lebih baru. Tidak memerlukan `npm install`.

```bash
cd peta-poi-node
npm start
```

Buka http://localhost:3000. Browser membutuhkan internet untuk Leaflet dan peta OpenStreetMap.

## Data terbaru

Aplikasi membaca tiga file secara terpisah:

| File | Jenis POI / ikon |
| --- | --- |
| `data/gerbang.json` | Gerbang / palang biru |
| `data/restarea.json` | Rest area / cangkir hijau |
| `data/blackspot.json` | Blackspot / peringatan merah |

**Catatan pada unggahan saat ini:** ketiga file berisi data identik. Setiap file memuat gabungan 159 rest area, 374 gerbang, dan 64 blackspot (597 baris). Aplikasi mendeteksi salinan identik, membacanya satu kali, dan mengenali kategori melalui struktur tiap baris. Hasilnya: **158 rest area, 371 gerbang, dan 64 blackspot** dapat dipetakan. Empat baris berkoordinat tidak valid dilewati. Terdapat 582 koordinat unik.

Aturan kategori:

- Kolom `nama_gerbang` / `id_gerbang` → gerbang; koordinat `latitude_asal`, `longitude_asal`.
- Kolom `km` dan `jalur` / `id_induk` → blackspot; koordinat `lat`, `lon`; nama diambil dari `km`.
- Kolom `id_realtime` dan `name` → rest area; koordinat `latitude`, `longitude`.
- Format generik yang tidak memiliki penanda tersebut mengikuti jenis dari nama file.

Nama file boleh tetap sama seperti unggahan; file gabungan tetap didukung. Jika nanti masing-masing file berisi jenis POI terpisah, aplikasi juga tetap membacanya. Penanda duplikat pada panel menjelaskan file yang tidak dihitung ulang.

Bentuk yang didukung untuk data baru:

```json
[
  {
    "id": 1,
    "name": "Nama POI",
    "latitude": "-6.2",
    "longitude": "107.0",
    "highway_id": 1,
    "route": "A",
    "bearing": 108
  }
]
```

Skema lama (`nama_gerbang`, `latitude_asal`, `longitude_asal`, `id_gerbang`, `id_ruas`) juga didukung. Isi JSON harus berupa array. Jika satu file gagal dibaca, kategori lain tetap dimuat dan peringatan ditampilkan.

Ganti isi file di folder `data`, kemudian klik **Muat ulang**. Tidak perlu restart server. File sumber dibaca ulang setiap request. Endpoint baru hanya mengirim kolom yang diperlukan peta; token dan kolom internal lainnya tidak dikirim ke browser.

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

**Tiga JSON terbaru** adalah mode default. Bearing dibaca dari kolom `bearing` pada masing-masing file, tanpa perhitungan rute baru. Panah ditampilkan pada koordinat POI dan bukan klaim posisi 500 m sebelum tiba.

Pilih **Gerbang · simulasi 500 m sebelumnya** untuk membuka dataset sebelumnya dari `data/Untitled.json`. Panah berada pada checkpoint simulasi 500 m, dan popup menyediakan tombol untuk menampilkan lintasan terakhir. Simulasi sebelumnya tidak otomatis dipindahkan ke POI baru hanya karena ID/nama mirip. Data multi-pendekatan tetap didukung.

Bila suatu file sudah memiliki `bearing_simulations`, posisi dan lintasan simulasi akan digunakan. Detail metode dan keterbatasan simulasi lama terdapat pada [docs/bearing-500m.md](docs/bearing-500m.md).

## Endpoint

- `/`: aplikasi.
- `/api/pois`: tiga kategori terbaru, statistik validasi, serta peringatan duplikat.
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
# Bearing-Monitoring
