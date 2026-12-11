import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRestAreaEdit, validateGerbangEdit, parseId, dbConfig, editEnabled } from './restarea-db.js';
import { createServer } from './server.js';

test('validateRestAreaEdit: normalisasi dan penolakan input', () => {
  assert.deepEqual(validateRestAreaEdit({ name: ' KM 19 A ', route: 'a', latitude: '-6.268793', longitude: 107.036679, bearing: 359.6 }),
    { name: 'KM 19 A', route: 'A', latitude: '-6.2687930', longitude: '107.0366790', bearing: 0 });
  assert.equal(validateRestAreaEdit({ name: 'x', route: 'B', latitude: 1, longitude: 2, bearing: '' }).bearing, null);
  assert.equal(validateRestAreaEdit({ name: 'x', route: 'B', latitude: 1, longitude: 2, bearing: 0 }).bearing, 0);
  for (const bad of [
    { name: '', route: 'A', latitude: 1, longitude: 2 },
    { name: 'x', route: 'C', latitude: 1, longitude: 2 },
    { name: 'x', route: 'A', latitude: 91, longitude: 2 },
    { name: 'x', route: 'A', latitude: 0, longitude: 0 },
    { name: 'x', route: 'A', latitude: 1, longitude: 2, bearing: 360 },
    { name: 'x', route: 'A', latitude: 1, longitude: 2, bearing: 'utara' },
    []
  ]) assert.throws(() => validateRestAreaEdit(bad), e => e.status === 400);
  assert.equal(parseId('12'), 12);
  assert.throws(() => parseId('1;DROP'), e => e.status === 400);
  assert.equal(dbConfig({ DB_RESTAREA_TABLE: 'x`; drop' }).table, 'rest_areas');
  assert.equal(editEnabled({}), false);
  assert.equal(editEnabled({ DB_HOST: 'h', DB_USER: 'u', DB_NAME: 'd' }), true);
});

test('POST /api/restarea/:id: konfigurasi, token, validasi, update', async t => {
  const calls = [];
  const env = { DB_HOST: 'h', DB_USER: 'u', DB_NAME: 'd', RESTAREA_EDIT_TOKEN: 'rahasia' };
  const server = createServer({ env, updateRestAreaImpl: async (id, values) => { calls.push([id, values]); if (id === 404) throw Object.assign(new Error('tidak ditemukan'), { status: 404 }); return { id, ...values }; } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const body = JSON.stringify({ name: 'KM 6 B', route: 'B', latitude: -6.2588, longitude: 106.9283, bearing: 270 });
  const post = (id, headers, b = body) => fetch(`${base}/api/restarea/${id}`, { method: 'POST', headers, body: b });
  assert.deepEqual(await (await fetch(base + '/api/restarea-edit')).json(), { enabled: true, tokenRequired: true });
  assert.equal((await post(1, { 'Content-Type': 'text/plain', 'X-Edit-Token': 'rahasia' })).status, 415);
  assert.equal((await post(1, { 'Content-Type': 'application/json' })).status, 401);
  assert.equal((await post(1, { 'Content-Type': 'application/json', 'X-Edit-Token': 'salah' })).status, 401);
  assert.equal((await post('abc', { 'Content-Type': 'application/json', 'X-Edit-Token': 'rahasia' })).status, 400);
  assert.equal((await post(1, { 'Content-Type': 'application/json', 'X-Edit-Token': 'rahasia' }, '{bad')).status, 400);
  assert.equal(calls.length, 0);
  const ok = await post(1, { 'Content-Type': 'application/json', 'X-Edit-Token': 'rahasia' });
  assert.equal(ok.status, 200);
  assert.deepEqual((await ok.json()).row, { id: 1, name: 'KM 6 B', route: 'B', latitude: '-6.2588000', longitude: '106.9283000', bearing: 270 });
  assert.equal((await post(404, { 'Content-Type': 'application/json', 'X-Edit-Token': 'rahasia' })).status, 404);
  assert.equal((await fetch(base + '/restarea-edit.js')).status, 200);

  const off = createServer({ env: {} });
  await new Promise(resolve => off.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => off.close(resolve)));
  const offBase = `http://127.0.0.1:${off.address().port}`;
  assert.equal((await fetch(offBase + '/api/restarea/1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).status, 503);
  assert.deepEqual(await (await fetch(offBase + '/api/restarea-edit')).json(), { enabled: false, tokenRequired: false });
});

test('validateGerbangEdit: kolom tbl_tarif_tol (varchar)', () => {
  assert.deepEqual(validateGerbangEdit({ asal: ' Setu ', latitude_asal: '-6.3122139', longitude_asal: 106.9103225, bearing: '275' }),
    { asal: 'Setu', latitude_asal: '-6.3122139', longitude_asal: '106.9103225', bearing: '275' });
  assert.equal(validateGerbangEdit({ asal: 'x', latitude_asal: 1, longitude_asal: 2, bearing: null }).bearing, null);
  for (const bad of [
    { asal: '', latitude_asal: 1, longitude_asal: 2 },
    { name: 'x', latitude: 1, longitude: 2 },
    { asal: 'x', latitude_asal: 1, longitude_asal: 200 },
    { asal: 'x', latitude_asal: 1, longitude_asal: 2, bearing: -1 }
  ]) assert.throws(() => validateGerbangEdit(bad), e => e.status === 400);
  assert.equal(dbConfig({}).gerbangTable, 'tbl_tarif_tol');
  assert.equal(dbConfig({ DB_GERBANG_TABLE: 'a b' }).gerbangTable, 'tbl_tarif_tol');
});

test('POST /api/gerbang/:id: token, validasi, update', async t => {
  const calls = [];
  const env = { DB_HOST: 'h', DB_USER: 'u', DB_NAME: 'd', RESTAREA_EDIT_TOKEN: 'rahasia' };
  const server = createServer({ env, updateGerbangImpl: async (id, values) => { calls.push([id, values]); return { id, ...values }; },
    updateRestAreaImpl: async () => { throw new Error('salah tabel'); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json', 'X-Edit-Token': 'rahasia' };
  const post = (id, h, b) => fetch(`${base}/api/gerbang/${id}`, { method: 'POST', headers: h, body: JSON.stringify(b) });
  const body = { asal: 'Setu', latitude_asal: -6.3122139, longitude_asal: 106.9103225, bearing: 270 };
  assert.equal((await post(158, { 'Content-Type': 'application/json' }, body)).status, 401);
  assert.equal((await post(158, headers, { name: 'Setu', latitude: 1, longitude: 2 })).status, 400);
  assert.equal(calls.length, 0);
  const ok = await post(158, headers, body);
  assert.equal(ok.status, 200);
  assert.deepEqual((await ok.json()).row, { id: 158, asal: 'Setu', latitude_asal: '-6.3122139', longitude_asal: '106.9103225', bearing: '270' });
});
