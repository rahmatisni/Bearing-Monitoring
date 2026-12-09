import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDumpsys, readPhoneLocation } from './phone-gps.js';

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
