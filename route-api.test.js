import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRoute, decodePolyline, parseLatLng, osrmInstruction, clearRouteCache } from './route-api.js';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

test('decodePolyline dan parseLatLng', () => {
  assert.deepEqual(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
  assert.deepEqual(parseLatLng('-6.2, 106.8'), { lat: -6.2, lng: 106.8 });
  assert.equal(parseLatLng('Cikampek'), null);
  assert.equal(parseLatLng('100,10'), null);
});

test('OSRM tanpa key: geocode nama tempat, gabung langkah, instruksi bahasa Indonesia', async () => {
  clearRouteCache();
  const calls = [];
  const fetchImpl = async url => {
    calls.push(String(url));
    if (String(url).includes('/search?')) return json([{ lat: '-6.3', lon: '107.0' }]);
    return json({ code: 'Ok', routes: [{ distance: 2000, duration: 120, legs: [{ steps: [
      { distance: 1000, duration: 60, name: 'Tol Jakarta-Cikampek', maneuver: { type: 'depart' }, geometry: { coordinates: [[106.9, -6.2], [106.95, -6.25]] } },
      { distance: 1000, duration: 60, name: '', maneuver: { type: 'turn', modifier: 'left' }, geometry: { coordinates: [[106.95, -6.25], [107.0, -6.3]] } },
      { distance: 0, duration: 0, name: '', maneuver: { type: 'arrive' }, geometry: { coordinates: [[107.0, -6.3], [107.0, -6.3]] } }
    ] }] }] });
  };
  const r = await computeRoute('-6.2,106.9', 'Cikarang', { fetchImpl, env: {} });
  assert.equal(r.provider, 'osrm');
  assert.match(calls[0], /nominatim.*q=Cikarang/);
  assert.match(calls[1], /106\.9,-6\.2;107,-6\.3/);
  assert.deepEqual(r.geometry, [[-6.2, 106.9], [-6.25, 106.95], [-6.3, 107], [-6.3, 107]]);
  assert.deepEqual(r.steps.map(s => [s.at, s.instruction]), [[0, 'Mulai perjalanan di Tol Jakarta-Cikampek'], [1, 'Belok kiri'], [2, 'Anda telah tiba di tujuan']]);
  // Cache: request yang sama tidak memanggil API lagi.
  const again = await computeRoute('-6.2,106.9', 'Cikarang', { fetchImpl, env: {} });
  assert.equal(again.cached, true);
  assert.equal(calls.length, 2);
  assert.equal(osrmInstruction({ name: 'Jl. A', maneuver: { type: 'off ramp', modifier: 'right' } }), 'Keluar di kanan ke Jl. A');
});

test('Google Routes API dipakai bila key ada; key tidak bocor ke hasil', async () => {
  clearRouteCache();
  let sent;
  const fetchImpl = async (url, init) => {
    sent = { url: String(url), init };
    return json({ routes: [{ distanceMeters: 5000, duration: '600s', staticDuration: '400s', legs: [{ steps: [
      { distanceMeters: 5000, staticDuration: '400s', polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' }, navigationInstruction: { instructions: 'Ke arah timur', maneuver: 'DEPART' } }
    ] }] }] });
  };
  const r = await computeRoute('-6.2,106.9', 'Bandung', { fetchImpl, env: { GOOGLE_MAPS_API_KEY: 'SECRET' } });
  assert.equal(r.provider, 'google-routes');
  assert.equal(sent.init.headers['X-Goog-Api-Key'], 'SECRET');
  const body = JSON.parse(sent.init.body);
  assert.deepEqual(body.origin, { location: { latLng: { latitude: -6.2, longitude: 106.9 } } });
  assert.deepEqual(body.destination, { address: 'Bandung' });
  assert.equal(r.durationS, 600);
  assert.equal(r.staticDurationS, 400);
  assert.equal(r.steps[0].instruction, 'Ke arah timur');
  assert.doesNotMatch(JSON.stringify(r), /SECRET/);
});

test('Routes API ditolak -> fallback Directions API, lalu error jelas bila semua gagal', async () => {
  clearRouteCache();
  const fetchImpl = async url => String(url).includes('routes.googleapis')
    ? json({ error: { message: 'Routes API has not been used in project' } }, 403)
    : json({ status: 'OK', routes: [{ legs: [{ distance: { value: 100 }, duration: { value: 10 }, duration_in_traffic: { value: 20 }, steps: [
        { html_instructions: 'Belok <b>kanan</b>', distance: { value: 100 }, duration: { value: 10 }, polyline: { points: '_p~iF~ps|U_ulLnnqC' } }] }] }] });
  const r = await computeRoute('a', 'b', { fetchImpl, env: { GOOGLE_MAPS_API_KEY: 'k', ROUTE_PROVIDER: 'google' } });
  assert.equal(r.provider, 'google-directions');
  assert.equal(r.steps[0].instruction, 'Belok kanan');
  assert.equal(r.durationS, 20);
  assert.match(r.warnings[0], /google-routes gagal/);

  clearRouteCache();
  const failing = async () => json({ error: { message: 'denied' } }, 403);
  await assert.rejects(computeRoute('a', 'b', { fetchImpl: failing, env: { GOOGLE_MAPS_API_KEY: 'k', ROUTE_PROVIDER: 'google' } }), /google-directions/);
  await assert.rejects(computeRoute('', 'b', { fetchImpl: failing, env: {} }), e => e.status === 400);
});
