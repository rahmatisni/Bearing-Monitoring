// Replay rute + POI berlabel untuk membandingkan algoritma deteksi.
// Pakai: node replay.mjs [fixture.json] [--step=60] [--noise=5] [--pos-noise=5] [--runs=30] [--radius=2000]
// step = jarak antar fix (m; 60 m ≈ polling 3 detik pada 72 km/jam). noise = σ heading (°), pos-noise = σ posisi (m).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import './public/poi-detect.js';
import './public/poi-evidence.js';

const { detect } = globalThis.poiDetect;
const { createDetector, haversineM, bearingTo, angleDiff } = globalThis.poiEvidence;

/** Fix tiap `step` m di sepanjang rute; heading = arah segmen + noise. rng menentukan noise. */
export function fixesAlong(route, { step = 60, noise = 0, posNoise = 0, rng = Math.random } = {}) {
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  const pts = [route[0]];
  for (const p of route.slice(1)) if (haversineM(pts.at(-1), p) >= step) pts.push(p);
  return pts.slice(0, -1).map((p, i) => ({
    lat: p.lat + gauss() * posNoise / 111195,
    lng: p.lng + gauss() * posNoise / (111195 * Math.cos(p.lat * Math.PI / 180)),
    heading: (bearingTo(p, pts[i + 1]) + gauss() * noise + 360) % 360,
    truePos: p,
  }));
}

/** Algoritma: (fixes, poi, radius) -> jarak (m, dari posisi asli) saat alert pertama, atau null. */
export const algorithms = {
  // travoy_lib sekarang: gate dicek sekali saat masuk radius (arah ≤ 90°, jarak mengecil, POI di depan ≤ 90°).
  travoy(fixes, p, radius) {
    let inside = false;
    for (let i = 0; i < fixes.length; i++) {
      const f = fixes[i], d = haversineM(f, p);
      if (d > radius) { inside = false; continue; }
      if (inside) continue;
      inside = true;
      if (angleDiff(f.heading, p.bearing) > 90) continue;
      if (i > 0 && d >= haversineM(fixes[i - 1], p)) continue;
      if (angleDiff(f.heading, bearingTo(f, p)) > 90) continue;
      return haversineM(f.truePos, p);
    }
    return null;
  },
  // Lab (nav-sim): garis potong, fix pertama yang lolos.
  garisPotong(fixes, p, radius) {
    for (const f of fixes) if (detect(f, f.heading, { ...p, simulations: [] }, { radius }).ok) return haversineM(f.truePos, p);
    return null;
  },
  // Usulan: Continuous Evidence.
  continuousEvidence(fixes, p, radius, opts = {}) {
    const det = createDetector({ radius, ...opts });
    for (const f of fixes) {
      const hit = det.update(f, [p]).find(r => r.alert);
      if (hit) return haversineM(f.truePos, p);
    }
    return null;
  },
};

function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/** Nilai setiap algoritma pada fixture. Hasil: {nama: {tp, fn, fp, tn, leads:[m], errors:{kasus: jumlah}}}. */
export function evaluate(fixture, { step = 60, noise = 0, posNoise = 0, runs = 1, radius = 2000, algos = algorithms } = {}) {
  const route = fixture.route.map(([lat, lng]) => ({ lat, lng }));
  const res = Object.fromEntries(Object.keys(algos).map(k => [k, { tp: 0, fn: 0, fp: 0, tn: 0, leads: [], errors: {} }]));
  for (let run = 0; run < runs; run++) {
    const rng = mulberry32(1234 + run * 7919);
    for (const dir of ['fwd', 'rev']) {
      const fixes = fixesAlong(dir === 'fwd' ? route : [...route].reverse(), { step, noise, posNoise, rng });
      for (const p of fixture.pois) {
        const truth = fixture.truth[dir][p.id];
        if (truth == null || !fixes.some(f => haversineM(f.truePos, p) <= radius)) continue;
        for (const [name, fn] of Object.entries(algos)) {
          const lead = fn(fixes, p, radius), r = res[name], tag = `${dir}:${p.id}`;
          if (truth) lead != null ? (r.tp++, r.leads.push(lead)) : (r.fn++, r.errors['terlewat ' + tag] = (r.errors['terlewat ' + tag] || 0) + 1);
          else lead != null ? (r.fp++, r.errors['salah ' + tag] = (r.errors['salah ' + tag] || 0) + 1) : r.tn++;
        }
      }
    }
  }
  return res;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => a.slice(2).split('=')).map(([k, v]) => [k, Number(v)]));
  const file = process.argv.slice(2).find(a => !a.startsWith('--')) ?? new URL('./test-fixtures/jorr-jagorawi.json', import.meta.url);
  const fixture = JSON.parse(fs.readFileSync(file, 'utf8'));
  const opts = { step: args.step ?? 60, noise: args.noise ?? 0, posNoise: args['pos-noise'] ?? 0, runs: args.runs ?? (args.noise || args['pos-noise'] ? 30 : 1), radius: args.radius ?? 2000 };
  console.log(`step ${opts.step} m · noise heading σ${opts.noise}° · posisi σ${opts.posNoise} m · ${opts.runs} ulangan · radius ${opts.radius} m`);
  for (const [name, r] of Object.entries(evaluate(fixture, opts))) {
    const l = r.leads.sort((a, b) => a - b), pct = (a, b) => b ? `${Math.round(100 * a / b)}%` : '-';
    console.log(`${name.padEnd(18)} recall ${pct(r.tp, r.tp + r.fn).padStart(4)} · alert salah ${pct(r.fp, r.fp + r.tn).padStart(4)} · jarak alert p10/median ${Math.round(l[Math.floor(l.length * 0.1)] ?? NaN)}/${Math.round(l[l.length >> 1] ?? NaN)} m`);
    if (Object.keys(r.errors).length) console.log('                   ', JSON.stringify(r.errors));
  }
}
