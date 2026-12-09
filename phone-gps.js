import { execFile } from 'node:child_process';

// Lokasi HP Android lewat USB: `adb shell dumpsys location` memuat "last location" tiap provider,
// termasuk lokasi palsu dari aplikasi mock (GPS Mock / elsewhere). Tidak perlu aplikasi tambahan di HP.

const ET_RE = /^\+(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+)s)?(?:(\d+)ms)?$/;
const etMs = et => {
  const m = ET_RE.exec(et);
  if (!m) return NaN;
  const [d, h, min, s, ms] = m.slice(1).map(v => Number(v || 0));
  return (((d * 24 + h) * 60 + min) * 60 + s) * 1000 + ms;
};

// Input: output `cat /proc/uptime; dumpsys location`. Output: fix terbaru (et terbesar) atau null.
export function parseDumpsys(text) {
  const uptimeMs = Number(/^\s*([\d.]+)\s/.exec(text)?.[1]) * 1000;
  let best = null;
  for (const m of text.matchAll(/last location=Location\[(\w+) (-?[\d.]+),(-?[\d.]+) ([^\]]*)\]/g)) {
    const [, provider, lat, lng, rest] = m;
    const num = key => { const v = Number(new RegExp(`\\b${key}=(-?[\\d.]+)`).exec(rest)?.[1]); return Number.isFinite(v) ? v : null; };
    const et = etMs(/\bet=(\S+)/.exec(rest)?.[1] || '');
    if (best && !(et > best.et)) continue;
    best = { provider, lat: Number(lat), lng: Number(lng), accuracy: num('hAcc'), bearing: num('bear'), speed: num('vel'), et };
  }
  if (!best) return null;
  const { et, ...fix } = best;
  return { ...fix, ageMs: Number.isFinite(uptimeMs) && Number.isFinite(et) ? Math.max(0, Math.round(uptimeMs - et)) : null };
}

function adbShell(command, { env = process.env, exec = execFile } = {}) {
  const args = [...(env.ADB_SERIAL ? ['-s', env.ADB_SERIAL] : []), 'shell', command];
  return new Promise((resolve, reject) => {
    exec(env.ADB || 'adb', args, { timeout: 5000, maxBuffer: 32 << 20 }, (error, stdout, stderr) => {
      if (error) return reject(Object.assign(new Error(error.code === 'ENOENT' ? 'adb tidak ditemukan (set ADB=/path/ke/adb di .env)' : (String(stderr || stdout).trim() || error.message)), { status: 503 }));
      resolve(String(stdout));
    });
  });
}

export async function readPhoneLocation(opts) {
  const fix = parseDumpsys(await adbShell('cat /proc/uptime; dumpsys location', opts));
  if (!fix) throw Object.assign(new Error('HP belum punya lokasi (jalankan mock di HP)'), { status: 404 });
  return fix;
}

// Rute yang sedang dijalankan app elsewhere (GPS Mock), ditulis app ke penyimpanan eksternalnya saat rute dimulai.
const ROUTE_FILE = '/sdcard/Android/data/com.sriharan.gps_mock/files/active_route.json';
const pairs = v => Array.isArray(v) ? v.filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180).map(([a, b]) => [a, b]) : [];

// Diubah ke bentuk yang sama dengan /api/route agar nav-sim bisa langsung memakainya.
export function toWebRoute(data) {
  const geometry = pairs(data?.points);
  if (geometry.length < 2) throw Object.assign(new Error('Rute di HP tidak valid'), { status: 422 });
  const durationS = Number(data.durationSeconds) || 0;
  return {
    provider: 'elsewhere', geometry, steps: [], waypoints: pairs(data.waypoints),
    durationS, staticDurationS: durationS, distanceM: Number(data.distanceMeters) || 0,
    from: String(data.from || ''), to: String(data.to || ''), source: String(data.source || ''),
    startedAt: Number(data.startedAtMillis) || null,
  };
}

export async function readPhoneRoute(opts) {
  const text = await adbShell(`cat ${ROUTE_FILE} 2>/dev/null || echo __none__`, opts);
  if (text.trim() === '__none__') throw Object.assign(new Error('Belum ada rute di HP. Mulai rute di app GPS Mock (versi terbaru) dulu.'), { status: 404 });
  let data;
  try { data = JSON.parse(text); } catch { throw Object.assign(new Error('File rute di HP rusak'), { status: 422 }); }
  return toWebRoute(data);
}
