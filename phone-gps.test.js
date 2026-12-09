import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDumpsys, readPhoneLocation, readPhoneRoute, toWebRoute } from './phone-gps.js';

const sample = `100.50 200.00
  gps provider:
      last location=Location[gps -6.300000,106.950000 hAcc=5.0 et=+1m30s0ms alt=1.0 vel=22.2 bear=87.5 sAcc=1.0]
  fused provider:
      last location=Location[fused -6.296510,106.956208 hAcc=3.0 et=+1m40s250ms alt=55.6 vAcc=1.0 vel=0.0 sAcc=1.5]
      last location=null
`;

test('parseDumpsys memilih fix terbaru dan menghitung umur', () => {
  assert.deepEqual(parseDumpsys(sample), { provider: 'fused', lat: -6.29651, lng: 106.956208, accuracy: 3, bearing: null, speed: 0, ageMs: 250 });
  assert.equal(parseDumpsys('1.0 2.0\n last location=null'), null);
  const gps = parseDumpsys(sample.replace('+1m30s0ms', '+1d2h'));
  assert.equal(gps.provider, 'gps');
  assert.equal(gps.bearing, 87.5);
  assert.equal(gps.speed, 22.2);
});

test('readPhoneLocation: adb tidak ada -> 503', async () => {
  const exec = (cmd, args, opts, cb) => cb(Object.assign(new Error('x'), { code: 'ENOENT' }), '', '');
  await assert.rejects(readPhoneLocation({ env: {}, exec }), e => e.status === 503 && /adb tidak ditemukan/.test(e.message));
  const ok = (cmd, args, opts, cb) => { assert.deepEqual(args.slice(0, 2), ['-s', 'X']); cb(null, sample, ''); };
  assert.equal((await readPhoneLocation({ env: { ADB_SERIAL: 'X' }, exec: ok })).provider, 'fused');
});

test('toWebRoute / readPhoneRoute: rute dari app elsewhere', async () => {
  const r = toWebRoute({ from: 'GPX start', to: 'GPX end', source: 'gpxGoogle', startedAtMillis: 5, durationSeconds: 600, distanceMeters: 1200,
    waypoints: [[-6.3, 106.9], [-6.31, 106.95]], points: [[-6.3, 106.9], ['x', 1], [-6.305, 106.92], [-6.31, 106.95]] });
  assert.deepEqual(r.geometry, [[-6.3, 106.9], [-6.305, 106.92], [-6.31, 106.95]]);
  assert.deepEqual(r.steps, []);
  assert.equal(r.durationS, 600);
  assert.equal(r.waypoints.length, 2);
  assert.throws(() => toWebRoute({ points: [[1, 2]] }), e => e.status === 422);
  const none = (cmd, args, opts, cb) => cb(null, '__none__\n', '');
  await assert.rejects(readPhoneRoute({ env: {}, exec: none }), e => e.status === 404);
  const bad = (cmd, args, opts, cb) => cb(null, '{oops', '');
  await assert.rejects(readPhoneRoute({ env: {}, exec: bad }), e => e.status === 422);
});
