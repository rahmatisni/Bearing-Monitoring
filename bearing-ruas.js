// Bearing per ruas & jalur — salinan tabel BEARING_RUAS di controller info lalin.
// Derajat dari utara, searah jarum jam. Satu nilai per jalur = rata-rata sirkular
// bearing titik blackspot JID pada ruas & jalur tersebut.
// (*) = tidak ada titik untuk jalur itu; diambil dari jalur sebaliknya ± 180°.
// (~) = tidak ada di data blackspot; estimasi dari arah garis antar-ujung ruas.
// JORR E / W2U belum dimasukkan (ruas lingkar, hanya 1 titik).
// Jika tabel di controller berubah, samakan juga file ini.
export const BEARING_RUAS = [
  [['Jakarta-Cikampek'], { A: 107, B: 288 }],
  [['Jakarta-Bogor-Ciawi'], { A: 176, B: 353 }],
  [['Padalarang-Cileunyi', 'Cipularang'], { A: 200, B: 0 }],
  [['Semarang-Batang', 'Batang-Semarang'], { A: 63 /* * */, B: 243 }],
  [['Semarang A/B/C'], { A: 180 /* * */, B: 0 }],
  [['Semarang-Solo'], { A: 120, B: 310 }],
  [['Solo-Ngawi'], { A: 82, B: 272 }],
  [['Ngawi-Kertosono-Kediri'], { A: 130, B: 307 }],
  [['Surabaya-Mojokerto', 'Mojokerto-Surabaya'], { A: 73, B: 253 /* * */ }],
  [['Surabaya-Gempol'], { A: 173, B: 352 }],
  [['Gempol-Pasuruan'], { A: 116, B: 296 }],
  [['Pandaan-Malang'], { A: 196, B: 16 /* * */ }],
  [['Belawan-Medan-Tanjung Morawa'], { A: 159 /* * */, B: 339 }],
  [['Kualanamu-Tebing Tinggi'], { A: 108, B: 292 }],
  [['Manado-Bitung'], { A: 117, B: 297 /* * */ }],
  [['Balikpapan-Samarinda'], { A: 11 /* * */, B: 191 }],
  [['Jakarta-Tangerang'], { A: 264, B: 84 /* * */ }],
  [['Palimanan-Kanci'], { A: 130 /* * */, B: 310 }],
  [['Gempol-Pandaan'], { A: 175, B: 355 }], // (~)
  [['JORR 2 (Serpong-Cinere)'], { A: 117, B: 297 }], // (~)
  [['JORR W2S (Pondok Ranji-Ulujami-Pondok Pinang)'], { A: 150, B: 330 }] // (~)
];

// Nama ruas di event_lalin.json tidak seragam ('Semarang - Batang', 'JORR 2 Serpong-Cinere'),
// jadi dicocokkan setelah huruf kecil & semua karakter non-alfanumerik dibuang.
export const normalizeRuas = name => String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

const BEARING_BY_RUAS = new Map(
  BEARING_RUAS.flatMap(([names, bearing]) => names.map(name => [normalizeRuas(name), bearing]))
);

/** Bearing sesuai nama ruas + jalur ('A' / 'B'); null jika tidak ada di tabel. */
export const bearingFor = (namaRuas, jalur) =>
  BEARING_BY_RUAS.get(normalizeRuas(namaRuas))?.[String(jalur ?? '').trim().toUpperCase()] ?? null;
