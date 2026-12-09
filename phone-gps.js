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

export function readPhoneLocation({ env = process.env, exec = execFile } = {}) {
  const args = [...(env.ADB_SERIAL ? ['-s', env.ADB_SERIAL] : []), 'shell', 'cat /proc/uptime; dumpsys location'];
  return new Promise((resolve, reject) => {
    exec(env.ADB || 'adb', args, { timeout: 5000, maxBuffer: 8 << 20 }, (error, stdout, stderr) => {
      if (error) return reject(Object.assign(new Error(error.code === 'ENOENT' ? 'adb tidak ditemukan (set ADB=/path/ke/adb di .env)' : (String(stderr).trim() || error.message)), { status: 503 }));
      const fix = parseDumpsys(String(stdout));
      if (!fix) return reject(Object.assign(new Error('HP belum punya lokasi (jalankan mock di HP)'), { status: 404 }));
      resolve(fix);
    });
  });
}
