import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {loadPois} from './poi-data.js';
import { loadEnvFile } from './env.js';
import { computeRoute, routeConfig } from './route-api.js';
import { readPhoneLocation, readPhoneRoute } from './phone-gps.js';
import { clearApiCache } from './travoy-api.js';
import { dbConfig, editEnabled, parseId, updateGerbang, updateRestArea, validateGerbangEdit, validateRestAreaEdit } from './restarea-db.js';
import { timingSafeEqual } from 'node:crypto';
import { authConfig, authEnabled, checkCredentials, clearCookie, clearFailures, createSession, loginBlocked, loginPage, readCookie, recordFailure, sessionCookie, verifySession } from './auth.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const defaultData = path.join(root, 'data', 'Untitled.json');

// Exported so integration tests can use a temporary data file and random port.
const sameText = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
async function readBody(req, limit) {
  let size = 0; const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Body terlalu besar'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function readJsonBody(req, limit = 16 * 1024) {
  const body = await readBody(req, limit);
  try { return JSON.parse(body.toString('utf8')); }
  catch { throw Object.assign(new Error('Body bukan JSON valid'), { status: 400 }); }
}

export function createServer({ dataPath = defaultData, dataDirectory = path.join(root, 'data'), fetchImpl, env, updateRestAreaImpl = updateRestArea, updateGerbangImpl = updateGerbang } = {}) {
  const editTargets = {
    restarea: { label: 'rest area', validate: validateRestAreaEdit, update: updateRestAreaImpl },
    gerbang: { label: 'gerbang', validate: validateGerbangEdit, update: updateGerbangImpl }
  };
  return http.createServer(async (req, res) => {
    const send = (status, type, body) => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const json = (status, body) => send(status, 'application/json; charset=utf-8', JSON.stringify(body));
    const redirect = (location, cookie) => {
      const headers = { Location: location, 'Cache-Control': 'no-store' };
      if (cookie) headers['Set-Cookie'] = cookie;
      res.writeHead(303, headers); res.end();
    };
    // ---------------- Login ----------------
    // Semua halaman & API wajib login bila LOGIN_USER/LOGIN_PASSWORD diisi; kecuali /health dan /login.
    // Redirect memakai path relatif agar tetap benar bila aplikasi dipasang di sub-path reverse proxy.
    const e0 = env || process.env;
    const reqPath = req.url.split('?')[0];
    if (authEnabled(e0) && reqPath !== '/health') {
      const secure = req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket.encrypted);
      const sessionUser = verifySession(readCookie(req.headers.cookie), e0);
      if (reqPath === '/login') {
        if (req.method === 'POST') {
          const ip = req.socket.remoteAddress || '';
          if (loginBlocked(ip)) return send(429, 'text/html; charset=utf-8', loginPage({ error: 'Terlalu banyak percobaan gagal. Coba lagi 15 menit lagi.' }));
          let form;
          try { form = new URLSearchParams((await readBody(req, 4 * 1024)).toString('utf8')); }
          catch (error) { return send(error.status || 400, 'text/html; charset=utf-8', loginPage({ error: 'Permintaan tidak valid.' })); }
          const user = form.get('user') || '', password = form.get('password') || '';
          if (!checkCredentials(user, password, e0)) {
            recordFailure(ip);
            console.warn(`[login] gagal dari ${ip} (user: ${JSON.stringify(user.slice(0, 64))})`);
            return send(401, 'text/html; charset=utf-8', loginPage({ error: 'Username atau password salah.', user }));
          }
          clearFailures(ip);
          console.log(`[login] ${user} masuk dari ${ip}`);
          return redirect('./', sessionCookie(createSession(user, e0), { maxAgeSec: authConfig(e0).maxAgeSec, secure }));
        }
        if (!['GET', 'HEAD'].includes(req.method)) return json(405, { error: 'Method not allowed' });
        if (sessionUser) return redirect('./');
        return send(200, 'text/html; charset=utf-8', loginPage());
      }
      if (reqPath === '/logout') return redirect('login', clearCookie(secure));
      if (!sessionUser) {
        // Halaman -> ke form login; API/aset -> 401 JSON (header X-Login-Required dipakai app.js untuk pindah ke login).
        if (req.method === 'GET' && (reqPath === '/' || reqPath === '/index.html')) return redirect('login');
        res.setHeader('X-Login-Required', '1');
        return json(401, { error: 'Sesi login habis. Silakan login ulang.', login: true });
      }
    } else if (reqPath === '/login' || reqPath === '/logout') {
      return redirect('./'); // login tidak dikonfigurasi
    }
    // Edit dari peta: rest area -> rest_areas, gerbang -> tbl_tarif_tol. Token & syarat JSON sama untuk keduanya.
    const editMatch = req.url.split('?')[0].match(/^\/api\/(restarea|gerbang)\/([^/]+)$/);
    if (editMatch && req.method === 'POST') {
      const kind = editMatch[1], target = editTargets[kind];
      try {
        const e = env || process.env;
        if (!editEnabled(e)) return json(503, { error: `Edit ${target.label} belum dikonfigurasi di server (DB_HOST, DB_USER, DB_NAME).` });
        // Wajib JSON: browser tidak bisa mengirim JSON lintas situs tanpa preflight CORS, jadi form/CSRF biasa ditolak.
        if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return json(415, { error: 'Content-Type harus application/json' });
        const token = dbConfig(e).editToken;
        if (token && !sameText(req.headers['x-edit-token'] || '', token)) return json(401, { error: 'Token edit salah atau belum diisi.' });
        const id = parseId(decodeURIComponent(editMatch[2]));
        const values = target.validate(await readJsonBody(req));
        const row = await target.update(id, values, { env: e });
        clearApiCache(kind);
        console.log(`[${kind}] id ${id} diperbarui: ${JSON.stringify(values)}`);
        return json(200, { ok: true, row });
      } catch (error) {
        if (!error.status) console.error(`[${kind}] gagal update:`, error.message);
        return json(error.status || 500, { error: error.status ? error.message : `Gagal menyimpan ke database: ${error.code || error.message}` });
      }
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.setHeader('Allow', 'GET, HEAD');
      return send(405, 'application/json; charset=utf-8', JSON.stringify({ error: 'Method not allowed' }));
    }
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname;
      if (pathname === '/api/pois') {
        const dataset = url.searchParams.get('dataset');
        const payload = await loadPois(dataDirectory, {legacy:dataset==='legacy',eventsOnly:dataset==='event',events:true,legacyPath:dataPath,refresh:url.searchParams.get('refresh')==='1',fetchImpl,env});
        return send(payload.validSources ? 200 : 503, 'application/json; charset=utf-8', JSON.stringify(payload));
      }
      if (pathname === '/api/route') {
        // Rute untuk simulasi navigasi; API key Google tetap di server.
        try {
          const route = await computeRoute(url.searchParams.get('origin'), url.searchParams.get('destination'), { waypoints: url.searchParams.getAll('waypoint'), fetchImpl, env });
          return send(200, 'application/json; charset=utf-8', JSON.stringify(route));
        } catch (error) {
          return send(error.status || 502, 'application/json; charset=utf-8', JSON.stringify({ error: error.message }));
        }
      }
      if (pathname === '/api/phone' || pathname === '/api/phone/route') {
        try {
          const read = pathname === '/api/phone' ? readPhoneLocation : readPhoneRoute;
          return send(200, 'application/json; charset=utf-8', JSON.stringify(await read({ env: env || process.env })));
        } catch (error) {
          return send(error.status || 502, 'application/json; charset=utf-8', JSON.stringify({ error: error.message }));
        }
      }
      if (pathname === '/api/restarea-edit') {
        const e = env || process.env;
        console.log(`[restarea] editEnabled=${editEnabled(e)}, tokenRequired=${Boolean(dbConfig(e).editToken)}`);
        return json(200, { enabled: editEnabled(e), tokenRequired: Boolean(dbConfig(e).editToken) });
      }
      if (pathname === '/api/route-config') {
        const c = routeConfig(env);
        return send(200, 'application/json; charset=utf-8', JSON.stringify({ provider: c.provider, google: Boolean(c.googleKey) }));
      }
      if (pathname === '/app.js' || pathname === '/app.css' || pathname === '/nav-sim.js' || pathname === '/poi-detect.js' || pathname === '/poi-evidence.js' || pathname === '/mock-poi.js' || pathname === '/ui-mobile.js' || pathname === '/restarea-edit.js') {
        const type=pathname.endsWith('.js')?'text/javascript':'text/css';
        return send(200, type+'; charset=utf-8', await readFile(path.join(root,'public',pathname.slice(1))));
      }
      if (pathname === '/api/poi') {
        // Read on each request: updating JSON does not require restarting Node.
        const data = JSON.parse(await readFile(dataPath, 'utf8'));
        if (!Array.isArray(data)) throw new Error('Data POI harus berupa array JSON');
        return send(200, 'application/json; charset=utf-8', JSON.stringify(data));
      }
      if (pathname === '/' || pathname === '/index.html') {
        return send(200, 'text/html; charset=utf-8', await readFile(path.join(root, 'public', 'index.html')));
      }
      if (pathname === '/health') return send(200, 'application/json; charset=utf-8', '{"status":"ok"}');
      return send(404, 'application/json; charset=utf-8', '{"error":"Not found"}');
    } catch (error) {
      console.error('Request failed:', error.message);
      return send(500, 'application/json; charset=utf-8', JSON.stringify({ error: 'Gagal membaca data. Periksa data/Untitled.json dan log server.' }));
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Baca .env (TRAVOY_TOKEN, TRAVOY_ID_USER, ...). Variabel yang sudah di-set di environment tidak ditimpa.
  try { loadEnvFile(path.join(root, '.env')); } catch (error) { console.warn('.env tidak dibaca:', error.message); }
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT harus antara 1 dan 65535');
  const server = createServer();
  server.on('error', error => { console.error('Server gagal berjalan:', error.message); process.exitCode = 1; });
  if (!authEnabled()) console.warn('[login] LOGIN_USER/LOGIN_PASSWORD kosong: aplikasi terbuka tanpa login.');
  server.listen(port, host, () => console.log(`Peta POI berjalan di http://${host}:${port}`));
}
