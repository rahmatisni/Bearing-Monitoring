// Ambil data terbaru dari API Travoy. Token & id_user dibaca dari environment (.env),
// tidak pernah dikirim ke browser.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export function apiConfig(env = process.env) {
  return {
    base: (env.TRAVOY_API_BASE || 'https://travoy.jasamarga.co.id:3000').replace(/\/+$/, ''),
    // Kode sudah menambahkan "Bearer " sendiri; buang jika ikut ditempel di .env.
    token: String(env.TRAVOY_TOKEN || '').trim().replace(/^Bearer\s+/i, ''),
    idUser: env.TRAVOY_ID_USER || '',
    // /gerbangnear mengembalikan semua gerbang, diurutkan dari titik ini; titiknya tidak membatasi hasil.
    gerbangLat: env.TRAVOY_GERBANG_LAT || '-6.296480401344873',
    gerbangLon: env.TRAVOY_GERBANG_LON || '106.95660917887113',
    ttlMs: Math.max(0, Number(env.CACHE_TTL_SECONDS ?? 60)) * 1000,
    timeoutMs: Number(env.API_TIMEOUT_MS ?? 15000),
    // TRAVOY_OFFLINE=1: baca samples/*.json, berguna saat server API tidak bisa dijangkau.
    offline: ['1', 'true'].includes(String(env.TRAVOY_OFFLINE ?? '').toLowerCase())
  };
}

export const API_SOURCES = {
  gerbang: { label: 'API /gerbangnear', path: '/gerbangnear', sample: 'gerbangnear.json', body: c => ({ lat: c.gerbangLat, lon: c.gerbangLon }) },
  event: { label: 'API /info_lalin_region', path: '/info_lalin_region', sample: 'info_lalin_region.json', body: c => ({ id_user: c.idUser }) },
  restarea: { label: 'API /restarea', path: '/restarea', sample: 'restarea.json', body: c => ({ token: c.token }) },
  blackspot: { label: 'API /blackspot', path: '/blackspot', sample: 'blackspot.json', body: c => ({ token: c.token }) }
};

/** Ambil array baris dari response: array langsung, atau di data / results / rows / message (juga satu tingkat di dalamnya). */
export function extractRows(json) {
  if (json?.status === false || json?.status === 0) throw new Error(`API mengembalikan status gagal${json.message ? ': ' + json.message : ''}`);
  if (Array.isArray(json)) return json;
  // /restarea live mengirim barisnya di `message`, bukan `data`.
  for (const key of ['data', 'results', 'result', 'rows', 'values', 'message']) {
    const value = json?.[key];
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') {
      const nested = Object.values(value).find(Array.isArray);
      if (nested) return nested;
    }
  }
  throw new Error('Response tidak berisi array data');
}

const cache = new Map();

// Log tiap tahap hit API ke console. Matikan dengan TRAVOY_LOG=0. Token tidak pernah dicetak.
const log = (env, key, msg) => {
  if (['0', 'false'].includes(String(env.TRAVOY_LOG ?? '').toLowerCase())) return;
  console.log(`[travoy ${new Date().toISOString()}] [${key}] ${msg}`);
};
export const clearApiCache = key => (key ? cache.delete(key) : cache.clear());

/**
 * Ambil satu sumber API lalu `parse` hasilnya. Hanya hasil yang lolos parse yang di-cache.
 * Jika API gagal tetapi ada cache lama, cache lama dipakai (stale) agar peta tetap tampil.
 */
export async function loadApiSource(key, parse, { refresh = false, fetchImpl = fetch, env = process.env } = {}) {
  const c = apiConfig(env), source = API_SOURCES[key], hit = cache.get(key);
  if (c.offline) {
    log(env, key, `mode offline: baca samples/${source.sample}`);
    const json = JSON.parse(await readFile(path.join(root, 'samples', source.sample), 'utf8'));
    return { ...parse(json), file: `samples/${source.sample}`, updatedAt: null, mode: 'sampel' };
  }
  if (!refresh && hit && Date.now() - hit.at < c.ttlMs) {
    log(env, key, `pakai cache (umur ${Math.round((Date.now() - hit.at) / 1000)} dtk, TTL ${c.ttlMs / 1000} dtk)`);
    return { ...hit.value, updatedAt: new Date(hit.at).toISOString(), mode: 'cache' };
  }
  const url = c.base + source.path;
  try {
    if (!c.token) throw new Error('TRAVOY_TOKEN belum diisi di .env');
    if (key === 'event' && !c.idUser) throw new Error('TRAVOY_ID_USER belum diisi di .env');
    log(env, key, `request POST ${url}${refresh ? ' (refresh)' : ''} params: ${Object.keys(source.body(c)).join(', ')}`);
    const started = Date.now();
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Bearer ${c.token}` },
      body: new URLSearchParams(source.body(c)),
      signal: AbortSignal.timeout(c.timeoutMs)
    });
    log(env, key, `response HTTP ${response.status} dalam ${Date.now() - started} ms`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = await response.json();
    log(env, key, 'response JSON diterima, parsing...');
    const value = { ...parse(json), file: source.label };
    log(env, key, `parse OK: ${value.total ?? '?'} baris, ${value.valid ?? '?'} valid, ${value.invalid ?? 0} invalid; disimpan ke cache`);
    const at = Date.now();
    cache.set(key, { at, value });
    return { ...value, updatedAt: new Date(at).toISOString(), mode: 'api' };
  } catch (error) {
    // fetch() Node hanya bilang 'fetch failed'; penyebab aslinya (DNS, SSL, ECONNREFUSED) ada di error.cause.
    const cause = error?.cause?.code || error?.cause?.message;
    const reason = error?.name === 'TimeoutError' ? `timeout ${c.timeoutMs} ms` : cause ? `${error.message} (${cause})` : error.message;
    log(env, key, `GAGAL ${url}: ${reason}${hit ? ' -> pakai cache lama (stale)' : ''}`);
    if (hit) return { ...hit.value, updatedAt: new Date(hit.at).toISOString(), mode: 'stale', error: reason };
    const failure = new Error(reason);
    failure.label = source.label;
    throw failure;
  }
}
