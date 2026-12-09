import test from 'node:test';
import assert from 'node:assert/strict';
import './public/poi-detect.js';

const { detect, evaluateBearing, haversineM } = globalThis.poiDetect;
const car = { lat: -6.3, lng: 106.9 };
// Titik relatif terhadap mobil dalam meter (x timur, y utara).
const at = (x, y) => ({ lat: car.lat + y / 111195, lng: car.lng + x / (111195 * Math.cos(car.lat * Math.PI / 180)) });
const poi = (x, y, bearing) => ({ ...at(x, y), bearing, simulations: [], simulationStatus: '' });
const opts = { radius: 500 };

test('haversine mendekati jarak meter lokal', () => {
  assert.ok(Math.abs(haversineM(car, at(300, 400)) - 500) < 1);
});

test('contoh: heading timur->barat, POI di selatan (y negatif)', () => {
  assert.equal(detect(car, 270, poi(-200, -100, 0), opts).ok, false, 'bearing utara dikecualikan');
  assert.equal(detect(car, 270, poi(-200, -100, 180), opts).ok, true, 'bearing selatan diikutkan');
});

test('kebalikannya: POI di utara (y positif)', () => {
  assert.equal(detect(car, 270, poi(-200, 100, 0), opts).ok, true, 'bearing utara diikutkan');
  assert.equal(detect(car, 270, poi(-200, 100, 180), opts).ok, false, 'bearing selatan dikecualikan');
});

test('kombinasi lain: heading utara, POI di timur', () => {
  assert.equal(detect(car, 0, poi(150, 200, 90), opts).ok, true, 'bearing timur, POI di timur garis heading');
  assert.equal(detect(car, 0, poi(150, 200, 270), opts).ok, false, 'bearing barat menuju garis heading');
});

test('toleransi heading 90 derajat', () => {
  assert.equal(detect(car, 0, poi(0, 200, 120), opts).reason, 'heading');
  assert.equal(detect(car, 0, poi(0, 200, 30), opts).ok, true);
});

test('sejajar: aturan garis potong dilewati', () => {
  assert.deepEqual([detect(car, 90, poi(200, 20, 92), opts).ok, detect(car, 90, poi(200, 20, 92), opts).reason], [true, 'sejajar']);
});

test('di luar radius dan tanpa bearing', () => {
  assert.equal(detect(car, 0, poi(0, 800, 0), opts).reason, 'radius');
  assert.equal(detect(car, 0, { ...at(0, 100), bearing: null, simulations: [] }, opts).reason, 'tanpa-bearing');
});

test('titik potong berada di garis heading', () => {
  const r = evaluateBearing(car, 270, poi(-200, -100, 180), 180);
  assert.ok(Math.abs(haversineM(r.cross, at(-200, 0))) < 1);
  assert.ok(Math.abs(r.along - 100) < 1);
});

test('POI dengan beberapa bearing simulasi: cukup satu yang lolos', () => {
  const p = { ...at(-200, -100), bearing: null, simulations: [{ bearing: 0 }, { bearing: 180 }] };
  assert.equal(detect(car, 270, p, opts).bearing, 180);
});
