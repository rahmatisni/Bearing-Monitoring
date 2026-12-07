# Peta POI & Bearing 500 Meter — Node.js

## Jalankan

Node.js 20+; tidak ada dependency npm tambahan.

```bash
cd peta-poi-node
npm start
```

Buka http://localhost:3000. Browser membutuhkan internet untuk Leaflet dan tile OpenStreetMap. Perhitungan bearing sudah disimpan, sehingga membuka peta tidak memanggil routing API.

## Arti koordinat dan bearing

`latitude_asal` dan `longitude_asal` pada sumber diperlakukan sebagai **koordinat destinasi**, walaupun nama kolomnya menggunakan kata asal. `id_asal_gerbang` dan `nama_asal_gerbang` tidak digunakan dalam perhitungan atau pemilihan arah.

Asal perjalanan disimulasikan dengan 8 titik berjarak sekitar 3 km dari destinasi pada arah 0°, 45°, 90°, 135°, 180°, 225°, 270°, dan 315°. OSRM memetakan titik tersebut ke jaringan jalan dan menghasilkan lintasan berkendara. Dari lintasan menuju destinasi, dihitung titik **500 meter sebelum tiba sepanjang rute**, kemudian bearing segmen jalan yang dilalui pada titik itu, menuju destinasi. Bukan bearing garis lurus dari titik awal ke destinasi dan bukan bearing pada titik destinasi.

Setiap destinasi dapat memiliki beberapa pendekatan. Delapan titik awal adalah sampel simulasi, bukan jaminan seluruh akses jalan ditemukan. Rute tidak dipaksa khusus jalan tol dan bukan rekomendasi perjalanan aktual. Model jaringan jalan dapat berbeda dari akses lapangan.

## Ketelitian titik tiba

Routing menggeser koordinat ke jaringan jalan yang tersedia (snapping). Hasil diterima jika selisih titik tiba terhadap koordinat sumber tidak lebih dari 50 m. Posisi checkpoint adalah 500 m sebelum **titik tiba hasil snapping**, bukan klaim presisi 500 m terhadap koordinat mentah yang berada di luar jaringan jalan. `destination_snap_m` disimpan agar selisihnya dapat diperiksa.

Titik awal yang bergeser lebih dari 1.500 m, rute kurang dari 500 m, dan destinasi yang bergeser lebih dari 50 m tidak dipakai. Panjang rute diukur dari jarak geodesik bola bumi antarvertex geometri penuh. `osrm_route_distance_m` juga disimpan sebagai pembanding.

## Struktur JSON

Seluruh baris dan kolom asli dipertahankan, kecuali nilai `bearing` yang diperbarui dengan aturan berikut:

- `bearing_original`: nilai bearing sebelum koreksi.
- `bearing`: string angka jika tepat satu pendekatan valid; `null` jika beberapa pendekatan atau belum terhitung. Jangan gunakan `Number(null)` sebagai arah 0°.
- `bearing_status`: `calculated`, `multiple_approaches`, `no_valid_approach`, `routing_error`, atau `invalid_coordinates`.
- `bearing_candidates`: daftar angka arah yang tersedia.
- `bearing_simulations`: seluruh pendekatan valid, termasuk bearing, posisi 500 m, asal simulasi, selisih snapping, dan geometri 500 m terakhir.
- `bearing_reference`, `bearing_source`, `bearing_calculated_at`: konteks perhitungan.

Pendekatan digabung jika posisi checkpoint berjarak maksimal 15 m dan selisih bearing maksimal 5°. `origin_compass_deg` menyimpan arah titik awal yang mendukung pendekatan tersebut. Asal pertama disimpan sebagai contoh; titik awal lain dapat dibentuk kembali dari radius 3 km dan arah kompas tersebut.

Data beberapa baris yang memiliki koordinat destinasi sama menerima simulasi yang sama. Ini disengaja karena kolom asal gerbang tidak digunakan.

## Peta

- Titik biru tua: destinasi.
- Panah biru: posisi serta arah pada 500 m sebelum titik tiba.
- Titik abu-abu: belum ada pendekatan valid.
- Klik destinasi: lihat semua pendekatan dan lintasan 500 m terakhir.
- Klik panah: lihat satu pendekatan.
- Filter ruas, status aktif, hasil simulasi, dan pencarian destinasi tersedia.

## Berkas

- `data/Untitled.json`: data yang telah diperbaiki.
- `data/Untitled.original.json`: data sumber sebelum perbaikan.
- `data/bearing-audit.json`: hasil per koordinat unik, termasuk simulasi yang ditolak beserta alasannya.
- `data/bearing-summary.json`: ringkasan jumlah hasil dan parameter simulasi.
- `server.js`: server HTTP dengan modul bawaan Node.js.
- `public/index.html`: peta.

`GET /api/poi` membaca ulang data setiap request. Setelah mengganti JSON, klik **Muat ulang data server**; tidak perlu restart. Unggah JSON di panel hanya mengganti data pada browser, tidak menulis file server. Hanya JSON dengan `bearing_simulations` yang menampilkan panah terhitung pada versi ini; bearing lama tidak dianggap sudah diverifikasi.

## Endpoint dan konfigurasi

`/`: peta; `/api/poi`: data; `/health`: status proses server.

Default bind ke `127.0.0.1:3000`. Untuk akses LAN pada macOS/Linux:

```bash
HOST=0.0.0.0 PORT=3000 npm start
```

PowerShell:

```powershell
$env:HOST="0.0.0.0"
$env:PORT="3000"
npm start
```

## Pengujian

```bash
npm test
```

Sumber rute: OSRM public / OpenStreetMap. Dokumentasi: https://project-osrm.org/docs/v5.24.0/api/
Permintaan memakai `route/v1/driving`, `steps=true`, `geometries=geojson`, `continue_straight=false`. Titik awal–destinasi digabung dalam permintaan multi-waypoint; hanya leg yang menuju destinasi diambil. Ini merupakan rute simulasi valid pada model tersebut, bukan pencarian menyeluruh semua kemungkinan pendekatan.
