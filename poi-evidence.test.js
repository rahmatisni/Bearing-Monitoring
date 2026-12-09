import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import './public/poi-evidence.js';
import { evaluate } from './replay.mjs';

const { createDetector } = globalThis.poiEvidence;
const o = { lat: -6.3, lng: 106.9 };
// Titik dalam meter relatif ke o (x timur, y utara).
const at = (x, y) => ({ lat: o.lat + y / 111195, lng: o.lng + x / (111195 * Math.cos(o.lat * Math.PI / 180)) });
// Fix di garis lurus dari (x0,y0) ke (x1,y1) setiap `step` m, heading arah garis (+ noise opsional per fix).
function drive(x0, y0, x1, y1, step = 20, noise = () => 0) {
  const len = Math.hypot(x1 - x0, y1 - y0), h = (Math.atan2(x1 - x0, y1 - y0) * 180 / Math.PI + 360) % 360, out = [];
  for (let s = 0; s <= len; s += step) out.push({ ...at(x0 + (x1 - x0) * s / len, y0 + (y1 - y0) * s / len), heading: (h + noise(s) + 360) % 360 });
  return out;
}
function run(fixes, poi, opts = {}) {
  const det = createDetector({ radius: 2000, ...opts }), log = [];
  for (const f of fixes) for (const r of det.update(f, [poi])) log.push(r);
  return { alert: log.find(r => r.alert), log };
}

test('POI di jalur sendiri (searah, di depan): alert setelah bukti terkumpul', () => {
  const { alert } = run(drive(3000, 0, -500, 0), { id: 'a', ...at(0, 5), bearing: 270 });
  assert.ok(alert, 'harus alert');
  assert.equal(alert.reason, 'ok');
  assert.ok(alert.distance > 1700 && alert.distance < 1900, `alert setelah ±150 m bukti, jarak ${alert.distance}`);
});

test('POI di jalur seberang (bearing berlawanan): tidak alert', () => {
  const { alert, log } = run(drive(3000, 0, -500, 0), { id: 'b', ...at(0, -10), bearing: 90 });
  assert.equal(alert, undefined);
  assert.ok(log.some(r => r.reason === 'jalur-seberang'));
});

test('kasus Notion 184721: POI di jalan lain yang memotong, user di hilir lajur POI', () => {
  // User ke barat di y=0; POI 1.3 km di selatan garis laju, bearing utara (menuju garis laju user).
  const { alert, log } = run(drive(2000, 0, -2000, 0), { id: 'c', ...at(0, -1300), bearing: 353 });
  assert.equal(alert, undefined);
  assert.ok(log.filter(r => r.reason).every(r => r.reason === 'jalan-lain' || r.reason === 'menjauh'));
});

test('POI sudah di belakang: tidak alert', () => {
  const { alert } = run(drive(0, 0, -1500, 0), { id: 'd', ...at(200, 0), bearing: 270 });
  assert.equal(alert, undefined);
});

test('satu fix berisik tidak cukup memicu alert', () => {
  // Jalan ke barat; POI 250 m di samping garis laju. Pada s=1000 m satu fix heading-nya melenceng 14° tepat ke arah POI.
  const p = { id: 'e', ...at(-500, -250), bearing: 270 };
  const spike = s => (s === 1000 ? -14 : 0);
  assert.equal(run(drive(1500, 0, -1500, 0, 20, spike), p, { farAlphaDeg: -1, coneDeg: 0 }).alert, undefined);
});

test('batasan diketahui: kriteria jauh dan kerucut meloloskan jalan sejajar 250 m', () => {
  // Didokumentasikan, bukan diharapkan: keduanya memberi peringatan lebih awal, dengan risiko POI di jalan
  // sejajar. Diterima karena POI hanya ada di jalan tol.
  const fixes = drive(1500, 0, -1500, 0), p = { id: 'e2', ...at(-500, -250), bearing: 270 };
  assert.ok(run(fixes, p, { coneDeg: 0 }).alert, 'kriteria jauh saja: lolos');
  assert.ok(run(fixes, p, { farAlphaDeg: -1 }).alert, 'kerucut saja: lolos');
  assert.equal(run(fixes, p, { farAlphaDeg: -1, coneDeg: 0 }).alert, undefined, 'hanya koridor: ditolak');
});

// Jalan ke barat 2.4 km, belok kiri 90° sepanjang 900 m, lalu ke selatan; POI 700 m setelah belokan, bearing 180.
function bend() {
  const fixes = []; let x = 3000, y = 0, h = 270;
  const parts = [{ len: 2400, turn: 0 }, { len: 900, turn: -90 }, { len: 1500, turn: 0 }];
  for (const { len, turn } of parts) for (let i = 0, n = len / 20; i < n; i++) {
    fixes.push({ ...at(x, y), heading: (h + 360) % 360, s: fixes.length * 20 });
    h += turn / n; x += 20 * Math.sin(h * Math.PI / 180); y += 20 * Math.cos(h * Math.PI / 180);
  }
  const poiAt = (2400 + 900 + 700) / 20;
  return { fixes, poi: { id: 'bend', lat: fixes[poiAt].lat, lng: fixes[poiAt].lng, bearing: 180 }, poiS: poiAt * 20 };
}
const remaining = (b, opts) => { const det = createDetector({ radius: 2000, ...opts }); for (const f of b.fixes) if (det.update(f, [b.poi]).some(r => r.alert)) return b.poiS - f.s; return null; };

test('kerucut: POI setelah belokan terdeteksi lebih awal', () => {
  const b = bend(), off = remaining(b, { coneDeg: 0 }), plain = remaining(b, {}), conv = remaining(b, { coneMode: 'converge' });
  assert.ok(off != null && plain != null && conv != null);
  assert.ok(plain >= off + 200, `polos ${plain} m vs tanpa kerucut ${off} m`);
  assert.ok(conv >= off + 200, `konvergen ${conv} m vs tanpa kerucut ${off} m`);
  const det = createDetector({ radius: 2000 });
  assert.ok(b.fixes.flatMap(f => det.update(f, [b.poi])).some(r => r.via === 'kerucut'));
});

test('kerucut konvergen menolak jalan sejajar yang diloloskan kerucut polos', () => {
  const fixes = drive(2500, 0, -500, 0), p = { id: 'par', ...at(0, -400), bearing: 270 };
  assert.ok(run(fixes, p).alert, 'polos: lolos');
  assert.equal(run(fixes, p, { coneMode: 'converge' }).alert, undefined, 'konvergen: ditolak');
});

test('zona ragu: default disembunyikan, ambiguous:show menampilkan', () => {
  const fixes = drive(3000, 0, -500, 0), p = { id: 'f', ...at(0, 5), bearing: 180 }; // selisih 90°
  const hidden = run(fixes, p);
  assert.equal(hidden.alert, undefined);
  assert.ok(hidden.log.some(r => r.reason === 'ragu'));
  assert.equal(run(fixes, p, { ambiguous: 'show' }).alert?.reason, 'ragu');
});

test('POI tanpa bearing: cukup di lintasan + mendekat', () => {
  assert.ok(run(drive(3000, 0, -500, 0), { id: 'g', ...at(0, 5), bearing: null }).alert);
});

test('bearing simulasi ganda: bearing yang cocok dipakai', () => {
  const p = { id: 'h', ...at(0, 5), bearing: null, simulations: [{ bearing: 90 }, { bearing: 268 }] };
  assert.equal(run(drive(3000, 0, -500, 0), p).alert?.bearing, 268);
});

test('keluar radius mereset: masuk lagi bisa alert lagi', () => {
  const p = { id: 'i', ...at(0, 5), bearing: 270 }, det = createDetector({ radius: 500 });
  const pass = () => drive(1000, 0, -100, 0).flatMap(f => det.update(f, [p])).filter(r => r.alert).length;
  assert.equal(pass(), 1);
  det.update({ ...at(5000, 0), heading: 270 }, [p]);
  assert.equal(pass(), 1);
});

test('replay rute Notion (JORR–Jagorawi): tanpa alert salah, 184721 tidak pernah alert', () => {
  const fixture = JSON.parse(fs.readFileSync(new URL('./test-fixtures/jorr-jagorawi.json', import.meta.url), 'utf8'));
  for (const step of [20, 60]) {
    const r = evaluate(fixture, { step }).continuousEvidence;
    assert.equal(r.fp, 0, `step ${step}: ${JSON.stringify(r.errors)}`);
    // Satu-satunya yang bisa terlewat: rev:184735, bearing data JORR E A (15°) ±100° dari arah jalan sebenarnya.
    assert.ok(Object.keys(r.errors).every(k => k === 'terlewat rev:184735'), JSON.stringify(r.errors));
    for (const coneMode of ['plain', 'converge']) assert.equal(evaluate(fixture, { step, algos: { x: (f, p, radius) => {
      const det = createDetector({ radius, coneMode });
      for (const fx of f) if (det.update(fx, [p]).some(q => q.alert)) return 0;
      return null; } } }).x.fp, 0, `step ${step} ${coneMode}`);
  }
});
