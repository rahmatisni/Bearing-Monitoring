import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCredentials, createSession, verifySession, readCookie, authEnabled } from './auth.js';
import { createServer } from './server.js';

const env = { LOGIN_USER: 'adminitops', LOGIN_PASSWORD: 'Ju$tK33pIt', SESSION_SECRET: 'rahasia-tes' };

test('auth: kredensial dan sesi', () => {
  assert.equal(authEnabled({}), false);
  assert.equal(checkCredentials('adminitops', 'Ju$tK33pIt', env), true);
  assert.equal(checkCredentials('adminitops', 'salah', env), false);
  assert.equal(checkCredentials('admin', 'Ju$tK33pIt', env), false);
  assert.equal(checkCredentials('', '', {}), false);
  const s = createSession('adminitops', env, 0);
  assert.equal(verifySession(s, env, 1000), 'adminitops');
  assert.equal(verifySession(s, env, 13 * 3600 * 1000), null, 'kedaluwarsa');
  assert.equal(verifySession(s, { ...env, SESSION_SECRET: 'lain' }, 1000), null, 'secret lain');
  assert.equal(verifySession(s.replace(/\.\d+\./, '.99999999999.'), env, 1000), null, 'expiry diubah');
  assert.equal(verifySession(s, { ...env, LOGIN_USER: 'baru' }, 1000), null, 'user diganti');
  assert.equal(readCookie('a=1; peta_session=x%2Ey; b=2'), 'x.y');
});

test('server: halaman dan API wajib login', async t => {
  const server = createServer({ env });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (p, headers = {}) => fetch(base + p, { headers, redirect: 'manual' });
  const login = (user, password) => fetch(base + '/login', { method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ user, password }) });

  let r = await get('/');
  assert.equal(r.status, 303); assert.equal(r.headers.get('location'), 'login');
  r = await get('/api/pois');
  assert.equal(r.status, 401); assert.equal(r.headers.get('x-login-required'), '1');
  assert.equal((await get('/app.js')).status, 401);
  assert.equal((await fetch(base + '/api/gerbang/1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  assert.equal((await get('/health')).status, 200);
  r = await get('/login');
  assert.equal(r.status, 200); assert.match(await r.text(), /name="password"/);

  r = await login('adminitops', 'salah');
  assert.equal(r.status, 401); assert.equal(r.headers.get('set-cookie'), null);
  assert.match(await r.text(), /salah/);

  r = await login('adminitops', 'Ju$tK33pIt');
  assert.equal(r.status, 303); assert.equal(r.headers.get('location'), './');
  const setCookie = r.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/); assert.match(setCookie, /SameSite=Lax/);
  const cookie = setCookie.split(';')[0];
  r = await get('/', { cookie });
  assert.equal(r.status, 200); assert.match(await r.text(), /href="logout"/);
  assert.equal((await get('/app.js', { cookie })).status, 200);
  r = await get('/login', { cookie });
  assert.equal(r.status, 303);

  r = await get('/logout', { cookie });
  assert.equal(r.status, 303); assert.equal(r.headers.get('location'), 'login');
  assert.match(r.headers.get('set-cookie'), /Max-Age=0/);
});
