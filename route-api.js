// Rute untuk simulasi navigasi. Dipanggil server (/api/route), sehingga API key Google tidak pernah dikirim ke browser.
// Urutan provider (ROUTE_PROVIDER=auto, default):
//   1. Google Routes API (routes.googleapis.com) bila GOOGLE_MAPS_API_KEY diisi
//   2. Google Directions API (legacy) bila Routes API belum diaktifkan di project Google Cloud
//   3. OSRM publik (tanpa key, tanpa data lalu lintas). Titik berupa nama tempat dicari lewat Nominatim (OpenStreetMap).
// Hasil dinormalisasi ke: { provider, distanceM, durationS, staticDurationS, geometry: [[lat,lng],...], steps: [...] }.

export function routeConfig(env = process.env) {
  return {
    googleKey: String(env.GOOGLE_MAPS_API_KEY || '').trim(),
    provider: String(env.ROUTE_PROVIDER || 'auto').toLowerCase(),
    osrmBase: (env.OSRM_BASE || 'https://router.project-osrm.org').replace(/\/+$/, ''),
    nominatimBase: (env.NOMINATIM_BASE || 'https://nominatim.openstreetmap.org').replace(/\/+$/, ''),
    timeoutMs: Number(env.ROUTE_TIMEOUT_MS ?? 20000),
    ttlMs: Math.max(0, Number(env.ROUTE_CACHE_SECONDS ?? 600)) * 1000
  };
}

/** "lat,lng" -> {lat,lng}; selain itu null (dianggap nama tempat). */
export function parseLatLng(text) {
  const m = String(text ?? '').trim().match(/^(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** Decode encoded polyline Google (presisi 1e5). */
export function decodePolyline(str, precision = 5) {
  const factor = 10 ** precision, out = [];
  let index = 0, lat = 0, lng = 0;
  while (index < str.length) {
    for (const which of [0, 1]) {
      let result = 0, shift = 0, byte;
      do { byte = str.charCodeAt(index++) - 63; result |= (byte & 0x1f) << shift; shift += 5; } while (byte >= 0x20 && index < str.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += delta; else lng += delta;
    }
    out.push([lat / factor, lng / factor]);
  }
  return out;
}

const seconds = v => { const n = Number(String(v ?? '').replace(/s$/, '')); return Number.isFinite(n) ? n : null; };
const stripHtml = s => String(s ?? '').replace(/<div[^>]*>/g, '. ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** Gabungkan polyline tiap langkah menjadi satu geometri; `at` = indeks titik awal langkah di geometri. */
function assemble(rawSteps) {
  const geometry = [], steps = [];
  for (const s of rawSteps) {
    const pts = s.points.filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (!pts.length) continue;
    const last = geometry[geometry.length - 1];
    const startsAtLast = last && last[0] === pts[0][0] && last[1] === pts[0][1];
    const at = startsAtLast ? geometry.length - 1 : geometry.length;
    geometry.push(...(startsAtLast ? pts.slice(1) : pts));
    steps.push({ instruction: s.instruction, maneuver: s.maneuver || '', distanceM: s.distanceM ?? null, durationS: s.durationS ?? null, at });
  }
  return { geometry, steps };
}

/** Titik asal, waypoint dan tujuan dari batas tiap leg: [[lat,lng], ...] (panjang = jumlah leg + 1). */
function legPoints(legs, start, end) {
  if (!legs.length) return [];
  const out = [start(legs[0]), ...legs.map(end)];
  return out.every(p => Array.isArray(p) && p.every(Number.isFinite)) ? out : [];
}

function httpError(message, status) { const e = new Error(message); e.status = status; return e; }

async function getJson(fetchImpl, url, init, timeoutMs) {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  let json = null;
  try { json = await response.json(); } catch { /* body bukan JSON */ }
  if (!response.ok) throw httpError(json?.error?.message || json?.error_message || `HTTP ${response.status}`, response.status);
  return json;
}

const googleWaypoint = p => p.coords ? { location: { latLng: { latitude: p.coords.lat, longitude: p.coords.lng } } } : { address: p.text };

async function googleRoutes(origin, destination, c, fetchImpl, vias = []) {
  const json = await getJson(fetchImpl, 'https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': c.googleKey,
      'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.staticDuration,routes.warnings,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.polyline.encodedPolyline,routes.legs.steps.navigationInstruction,routes.legs.startLocation,routes.legs.endLocation'
    },
    body: JSON.stringify({ origin: googleWaypoint(origin), destination: googleWaypoint(destination), intermediates: vias.map(googleWaypoint), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE', languageCode: 'id', regionCode: 'id', units: 'METRIC' })
  }, c.timeoutMs);
  const route = json?.routes?.[0];
  if (!route) throw httpError('Google tidak menemukan rute antara titik-titik tersebut', 404);
  const ll = l => l?.latLng ? [l.latLng.latitude, l.latLng.longitude] : null;
  const raw = (route.legs || []).flatMap(l => l.steps || []).map(s => ({
    points: decodePolyline(s.polyline?.encodedPolyline || ''),
    instruction: s.navigationInstruction?.instructions || '', maneuver: s.navigationInstruction?.maneuver || '',
    distanceM: s.distanceMeters ?? 0, durationS: seconds(s.staticDuration)
  }));
  return { provider: 'google-routes', distanceM: route.distanceMeters, durationS: seconds(route.duration), staticDurationS: seconds(route.staticDuration), warnings: route.warnings || [], waypoints: legPoints(route.legs || [], l => ll(l.startLocation), l => ll(l.endLocation)), ...assemble(raw) };
}

async function googleDirections(origin, destination, c, fetchImpl, vias = []) {
  const q = p => p.coords ? `${p.coords.lat},${p.coords.lng}` : p.text;
  const url = 'https://maps.googleapis.com/maps/api/directions/json?' + new URLSearchParams({ origin: q(origin), destination: q(destination), mode: 'driving', language: 'id', region: 'id', departure_time: 'now', ...(vias.length ? { waypoints: vias.map(q).join('|') } : {}), key: c.googleKey });
  const json = await getJson(fetchImpl, url, {}, c.timeoutMs);
  if (json?.status !== 'OK') throw httpError(`Directions API: ${json?.status}${json?.error_message ? ' - ' + json.error_message : ''}`, json?.status === 'REQUEST_DENIED' ? 403 : 404);
  const route = json.routes[0], legs = route.legs || [];
  const raw = legs.flatMap(l => l.steps || []).map(s => ({
    points: decodePolyline(s.polyline?.points || ''), instruction: stripHtml(s.html_instructions), maneuver: s.maneuver || '',
    distanceM: s.distance?.value ?? 0, durationS: s.duration?.value ?? null
  }));
  const sum = f => legs.reduce((n, l) => n + (f(l) ?? 0), 0);
  const staticS = sum(l => l.duration?.value);
  // duration_in_traffic hanya ada bila tanpa waypoint; dengan waypoint dipakai duration biasa.
  return { provider: 'google-directions', distanceM: sum(l => l.distance?.value), durationS: sum(l => l.duration_in_traffic?.value ?? l.duration?.value), staticDurationS: staticS, warnings: route.warnings || [],
    waypoints: legPoints(legs, l => l.start_location && [l.start_location.lat, l.start_location.lng], l => l.end_location && [l.end_location.lat, l.end_location.lng]), ...assemble(raw) };
}

// Instruksi bahasa Indonesia untuk manuver OSRM.
const ARAH = { left: 'kiri', right: 'kanan', 'slight left': 'serong kiri', 'slight right': 'serong kanan', 'sharp left': 'tajam ke kiri', 'sharp right': 'tajam ke kanan', straight: 'lurus', uturn: 'putar balik' };
export function osrmInstruction(step) {
  const m = step.maneuver || {}, mod = ARAH[m.modifier] || '', ke = step.name ? ` ke ${step.name}` : '', di = step.name ? ` di ${step.name}` : '';
  switch (m.type) {
    case 'depart': return `Mulai perjalanan${di}`;
    case 'arrive': return 'Anda telah tiba di tujuan';
    case 'turn': case 'end of road': return m.modifier === 'straight' ? `Lurus terus${ke}` : m.modifier === 'uturn' ? `Putar balik${ke}` : `Belok ${mod}${ke}`;
    case 'continue': case 'new name': return m.modifier && m.modifier !== 'straight' ? `Tetap ${mod}${ke}` : `Lurus terus${ke}`;
    case 'merge': return `Bergabung${mod ? ' dari ' + mod : ''}${ke}`;
    case 'on ramp': return `Masuk jalur${mod ? ' ' + mod : ''}${ke}`;
    case 'off ramp': return `Keluar${mod ? ' di ' + mod : ''}${ke}`;
    case 'fork': return `Ambil jalur ${mod || 'lurus'}${ke}`;
    case 'roundabout': case 'rotary': return `Masuk bundaran, ambil exit ke-${m.exit ?? 1}${ke}`;
    default: return mod ? `Ke ${mod}${ke}` : `Lanjutkan${ke}`;
  }
}

async function geocodeNominatim(text, c, fetchImpl) {
  const url = `${c.nominatimBase}/search?` + new URLSearchParams({ q: text, format: 'json', limit: '1', countrycodes: 'id' });
  const rows = await getJson(fetchImpl, url, { headers: { 'User-Agent': 'peta-poi-node/2.0 (route simulation)', 'Accept-Language': 'id' } }, c.timeoutMs);
  const hit = Array.isArray(rows) ? rows[0] : null;
  if (!hit) throw httpError(`Lokasi "${text}" tidak ditemukan. Gunakan koordinat lat,lng atau pilih titik di peta.`, 404);
  return { lat: Number(hit.lat), lng: Number(hit.lon) };
}

async function osrm(origin, destination, c, fetchImpl, vias = []) {
  const pts = [];
  for (const p of [origin, ...vias, destination]) pts.push(p.coords || await geocodeNominatim(p.text, c, fetchImpl));
  const url = `${c.osrmBase}/route/v1/driving/${pts.map(p => `${p.lng},${p.lat}`).join(';')}?overview=false&steps=true&geometries=geojson`;
  const json = await getJson(fetchImpl, url, {}, c.timeoutMs);
  if (json?.code !== 'Ok' || !json.routes?.length) throw httpError(`OSRM: ${json?.message || json?.code || 'rute tidak ditemukan'}`, 404);
  const route = json.routes[0];
  // Langkah "arrive" di waypoint (bukan tujuan akhir) diberi teks sendiri.
  const raw = route.legs.flatMap((l, li) => l.steps.map(s => li < route.legs.length - 1 && s.maneuver?.type === 'arrive' ? { ...s, waypointArrive: li + 1 } : s)).map(s => ({
    points: (s.geometry?.coordinates || []).map(([lng, lat]) => [lat, lng]),
    instruction: s.waypointArrive ? `Melewati waypoint ${s.waypointArrive}` : osrmInstruction(s), maneuver: s.waypointArrive ? 'waypoint' : [s.maneuver?.type, s.maneuver?.modifier].filter(Boolean).join(' '),
    distanceM: s.distance, durationS: s.duration
  }));
  return { provider: 'osrm', distanceM: route.distance, durationS: route.duration, staticDurationS: route.duration, warnings: ['Rute OSRM tanpa data lalu lintas; durasi adalah estimasi jalan lancar.'],
    waypoints: (json.waypoints || []).map(w => [w.location[1], w.location[0]]), ...assemble(raw) };
}

const cache = new Map();
export const clearRouteCache = () => cache.clear();

export const MAX_WAYPOINTS = 10;

/** origin/destination/waypoints: teks "lat,lng" atau nama tempat. Waypoint dilewati berurutan (bukan dioptimasi). */
export async function computeRoute(originText, destinationText, { waypoints = [], fetchImpl = fetch, env = process.env } = {}) {
  const c = routeConfig(env);
  const point = t => { const text = String(t ?? '').trim(); return { text, coords: parseLatLng(text) }; };
  const origin = point(originText), destination = point(destinationText);
  const vias = (Array.isArray(waypoints) ? waypoints : [waypoints]).map(point).filter(p => p.text);
  if (!origin.text || !destination.text) throw httpError('Origin dan destination wajib diisi', 400);
  if (vias.length > MAX_WAYPOINTS) throw httpError(`Maksimal ${MAX_WAYPOINTS} waypoint`, 400);
  const key = JSON.stringify([c.provider, origin.text, ...vias.map(v => v.text), destination.text]), hit = cache.get(key);
  if (hit && Date.now() - hit.at < c.ttlMs) return { ...hit.value, cached: true };

  const chain = c.provider === 'osrm' ? ['osrm']
    : c.provider === 'google' ? ['google-routes', 'google-directions']
    : c.googleKey ? ['google-routes', 'google-directions', 'osrm'] : ['osrm'];
  if (chain[0].startsWith('google') && !c.googleKey) throw httpError('GOOGLE_MAPS_API_KEY belum diisi di .env', 500);
  const run = { 'google-routes': googleRoutes, 'google-directions': googleDirections, osrm };
  const notes = [];
  for (const [i, name] of chain.entries()) {
    try {
      const value = await run[name](origin, destination, c, fetchImpl, vias);
      if (value.geometry.length < 2) throw httpError('Geometri rute kosong', 502);
      value.warnings = [...notes, ...value.warnings];
      cache.set(key, { at: Date.now(), value });
      return value;
    } catch (error) {
      const reason = error?.name === 'TimeoutError' ? `timeout ${c.timeoutMs} ms` : error.message;
      console.warn(`[route] ${name} gagal: ${reason}`);
      // Rute memang tidak ada (404) -> jangan coba provider lain kecuali error dari Google karena izin/kuota.
      if (i === chain.length - 1 || (error.status === 404 && name === 'osrm')) throw httpError(`${name}: ${reason}`, error.status === 400 || error.status === 404 ? error.status : 502);
      notes.push(`${name} gagal (${reason}); memakai ${chain[i + 1]}.`);
    }
  }
}
