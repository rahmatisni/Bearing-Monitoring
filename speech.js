// Salinan buildSpeechMessage dari controller info lalin, dipakai jika data tidak membawa
// field `speech` (mis. event_lalin.json mentah). `{distance}` diganti oleh klien.
// Jika logika di controller berubah, samakan juga file ini.
export function buildSpeechMessage(item, category) {
  const keterangan = String(item.ket_jenis_kegiatan ?? item.ket_tipe_gangguan ?? '').trim();
  const detail = String(item.keterangan_detail ?? '').trim();

  let deskripsi = category?.toLowerCase() === 'rekayasa_lalin' ? detail || keterangan : keterangan;
  const deskripsiLower = deskripsi?.trim().toLowerCase();

  if (deskripsiLower === 'pekerjaan lainnya' || deskripsiLower === 'lain-lain') {
    deskripsi = category;
    if (deskripsi === 'gangguan_lalin') deskripsi = 'gangguan lalu lintas';
    else if (deskripsi === 'rekayasa_lalin') deskripsi = 'rekayasa lalu lintas';
    else if (deskripsi === 'pemeliharaan') deskripsi = 'pemeliharaan jalan tol';
  }

  const lajur = new Set(
    String(item.lajur ?? '').toLowerCase().split(',').map(value => value.trim()).filter(Boolean)
  );
  const hasBahu = lajur.has('bahu');
  const has1 = lajur.has('1');
  const has2 = lajur.has('2');
  const has3 = lajur.has('3');
  const has4 = lajur.has('4');

  let arahan = '';
  if (hasBahu && has1) arahan = 'Hindari lajur kiri dan bahu jalan.';
  else if (has1 && has2) arahan = 'Gunakan lajur kanan.';
  else if (has3 && has4) arahan = 'Gunakan lajur kiri.';
  else if (has3 || has4) arahan = 'Hindari lajur kanan.';
  else if (has1 || has2) arahan = 'Hindari lajur kiri.';
  else if (hasBahu) arahan = 'Hindari bahu jalan.';

  const pesan = deskripsi
    ? `Dalam {distance} menuju ${item.arah} terdapat ${deskripsi}.`
    : `Dalam {distance} menuju ${item.arah} terdapat gangguan lalu lintas.`;

  return [pesan, String(category ?? '').toLowerCase() !== 'rekayasa_lalin' ? arahan : '']
    .filter(Boolean)
    .join(' ')
    .replace(/\bs(?:\/|\.)?d\b/gi, 'sampai dengan')
    .replace(/\+/g, ' Plus ')
    .replace(/-/g, ' Hingga ')
    .replace(/(^|[^a-z])km(?=$|[^a-z])/gi, '$1kilo meter ')
    .replace(/(^|[^a-z])m(?=$|[^a-z])/gi, '$1meter ')
    .replace(/\\r\\n|\\n|\\r|\r\n|\n|\r/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?])/g, '$1')
    .trim();
}
