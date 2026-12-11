// Edit rest area dari peta: UPDATE langsung ke tabel rest_areas (MySQL).
// Kredensial dibaca dari .env (DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME) dan tidak pernah dikirim ke browser.
// Kolom yang boleh diubah hanya: name, route (A/B), latitude, longitude, bearing.
// Edit gerbang tol: UPDATE tabel tbl_tarif_tol per id, kolom asal, latitude_asal, longitude_asal, bearing.

export function dbConfig(env = process.env) {
  const table = env.DB_RESTAREA_TABLE || 'rest_areas';
  const gerbangTable = env.DB_GERBANG_TABLE || 'tbl_tarif_tol';
  return {
    host: env.DB_HOST || '',
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER || '',
    password: env.DB_PASSWORD ?? '',
    database: env.DB_NAME || '',
    // Nama tabel tidak bisa dikirim sebagai parameter query, jadi dibatasi ke karakter aman.
    table: /^[A-Za-z0-9_]+$/.test(table) ? table : 'rest_areas',
    gerbangTable: /^[A-Za-z0-9_]+$/.test(gerbangTable) ? gerbangTable : 'tbl_tarif_tol',
    // Bila diisi, request edit wajib membawa header X-Edit-Token yang sama.
    editToken: String(env.RESTAREA_EDIT_TOKEN || '').trim()
  };
}

export const editEnabled = (env = process.env) => {
  const c = dbConfig(env);
  return Boolean(c.host && c.user && c.database);
};

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const num = v => (v === null || v === undefined || typeof v === 'boolean' || String(v).trim() === '' ? NaN : Number(v));

function checkObject(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('Body harus objek JSON');
}
function checkName(value, label) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw fail(`${label} wajib diisi`);
  if (name.length > 255) throw fail(`${label} maksimal 255 karakter`);
  return name;
}
/** Lat/long + bearing. Lat/long 7 desimal (~1 cm), sama dengan presisi data yang ada. */
function checkPointBearing(latValue, lngValue, bearingValue) {
  const lat = num(latValue), lng = num(lngValue);
  if (!Number.isFinite(lat) || Math.abs(lat) > 90) throw fail('Latitude tidak valid');
  if (!Number.isFinite(lng) || Math.abs(lng) > 180) throw fail('Longitude tidak valid');
  if (lat === 0 && lng === 0) throw fail('Koordinat 0,0 tidak valid');
  let bearing = null;
  if (!(bearingValue === null || bearingValue === undefined || String(bearingValue).trim() === '')) {
    const b = num(bearingValue);
    if (!Number.isFinite(b) || b < 0 || b >= 360) throw fail('Bearing harus 0–359 atau kosong');
    bearing = Math.round(b) % 360;
  }
  return { latitude: lat.toFixed(7), longitude: lng.toFixed(7), bearing };
}

/** Validasi input dari browser. Mengembalikan nilai siap simpan atau melempar error 400. */
export function validateRestAreaEdit(input) {
  checkObject(input);
  const name = checkName(input.name, 'Nama');
  const route = typeof input.route === 'string' ? input.route.trim().toUpperCase() : '';
  if (!['A', 'B'].includes(route)) throw fail('Route harus A atau B');
  return { name, route, ...checkPointBearing(input.latitude, input.longitude, input.bearing) };
}

/** Validasi edit gerbang: {asal, latitude_asal, longitude_asal, bearing}. Kolom di tbl_tarif_tol bertipe varchar, jadi bearing disimpan sebagai teks. */
export function validateGerbangEdit(input) {
  checkObject(input);
  const asal = checkName(input.asal, 'Asal (nama gerbang)');
  const p = checkPointBearing(input.latitude_asal, input.longitude_asal, input.bearing);
  return { asal, latitude_asal: p.latitude, longitude_asal: p.longitude, bearing: p.bearing === null ? null : String(p.bearing) };
}

export function parseId(text) {
  if (!/^\d{1,10}$/.test(String(text))) throw fail('ID tidak valid');
  return Number(text);
}

let pool = null, poolKey = '';
async function getPool(env) {
  const c = dbConfig(env), key = JSON.stringify([c.host, c.port, c.user, c.password, c.database]);
  if (pool && poolKey === key) return pool;
  if (pool) await pool.end().catch(() => {});
  // Import saat dipakai saja: server tetap jalan tanpa mysql2 bila fitur edit tidak dikonfigurasi.
  const mysql = await import('mysql2/promise');
  pool = mysql.createPool({ host: c.host, port: c.port, user: c.user, password: c.password, database: c.database, connectionLimit: 2, connectTimeout: 10000 });
  poolKey = key;
  return pool;
}

const COLUMNS = 'id, name, route, latitude, longitude, bearing';

/** UPDATE satu baris rest_areas lalu kembalikan baris terbaru dari DB. */
export async function updateRestArea(id, values, { env = process.env } = {}) {
  if (!editEnabled(env)) throw fail('Edit rest area belum dikonfigurasi (DB_HOST, DB_USER, DB_NAME di .env)', 503);
  const c = dbConfig(env), db = await getPool(env);
  const [result] = await db.execute(
    `UPDATE \`${c.table}\` SET name = ?, route = ?, latitude = ?, longitude = ?, bearing = ? WHERE id = ?`,
    [values.name, values.route, values.latitude, values.longitude, values.bearing, id]
  );
  if (!result.affectedRows) throw fail(`Rest area id ${id} tidak ditemukan`, 404);
  const [rows] = await db.execute(`SELECT ${COLUMNS} FROM \`${c.table}\` WHERE id = ?`, [id]);
  return rows[0];
}

const GERBANG_COLUMNS = 'id, asal, latitude_asal, longitude_asal, bearing';

/** UPDATE satu baris tbl_tarif_tol (per id; baris tarif lain dengan asal yang sama tidak ikut diubah) lalu kembalikan baris terbaru. */
export async function updateGerbang(id, values, { env = process.env } = {}) {
  if (!editEnabled(env)) throw fail('Edit gerbang belum dikonfigurasi (DB_HOST, DB_USER, DB_NAME di .env)', 503);
  const c = dbConfig(env), db = await getPool(env);
  const [result] = await db.execute(
    `UPDATE \`${c.gerbangTable}\` SET asal = ?, latitude_asal = ?, longitude_asal = ?, bearing = ? WHERE id = ?`,
    [values.asal, values.latitude_asal, values.longitude_asal, values.bearing, id]
  );
  if (!result.affectedRows) throw fail(`Gerbang id ${id} tidak ditemukan di ${c.gerbangTable}`, 404);
  const [rows] = await db.execute(`SELECT ${GERBANG_COLUMNS} FROM \`${c.gerbangTable}\` WHERE id = ?`, [id]);
  return rows[0];
}

export async function closeRestAreaDb() {
  if (pool) await pool.end().catch(() => {});
  pool = null;
  poolKey = '';
}
