import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from './server.js';

test('HTTP routes, current JSON, bad JSON and disallowed paths', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'poi-test-'));
  const dataPath = path.join(dir, 'test.json');
  await writeFile(dataPath, '[{"bearing":"0"}]');
  const server = createServer({ dataPath });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const home = await fetch(base);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /src="app.js"/);
  const app = await fetch(base+'/app.js');
  assert.equal(app.status,200);
  assert.match(await app.text(), /api\/pois/);
  assert.deepEqual(await (await fetch(base+'/api/poi')).json(), [{bearing:'0'}]);
  await writeFile(dataPath, '[{"bearing":"90"}]');
  assert.deepEqual(await (await fetch(base+'/api/poi')).json(), [{bearing:'90'}]);
  assert.equal((await fetch(base+'/data/Untitled.json')).status, 404);
  assert.equal((await fetch(base+'/server.js')).status, 404);
  assert.equal((await fetch(base+'/api/poi', {method:'POST'})).status, 405);
  assert.equal(await (await fetch(base, {method:'HEAD'})).text(), '');
  await writeFile(dataPath, '{}');
  assert.equal((await fetch(base+'/api/poi')).status, 500);
  await writeFile(dataPath, 'broken');
  assert.equal((await fetch(base+'/api/poi')).status, 500);
});

test('bundled JSON returned intact', async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/poi`);
  const rows = await response.json();
  assert.equal(rows.length, 1691);
  assert.equal(rows[0].nama_gerbang, 'KUALANAMU');
  assert.equal(rows[0].bearing_original, '345');
  assert(Array.isArray(rows[0].bearing_simulations));
});

test('/api/route: validasi input dan nav-sim.js disajikan', async t => {
  const server = createServer({ env: {}, fetchImpl: async () => { throw new Error('tidak boleh dipanggil'); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const bad = await fetch(base + '/api/route?origin=-6.2,106.8');
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /wajib/);
  assert.deepEqual(await (await fetch(base + '/api/route-config')).json(), { provider: 'auto', google: false });
  assert.equal((await fetch(base + '/nav-sim.js')).status, 200);
});
