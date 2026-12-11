import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {loadPois} from './poi-data.js';
import { loadEnvFile } from './env.js';
import { computeRoute, routeConfig } from './route-api.js';
import { readPhoneLocation, readPhoneRoute } from './phone-gps.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const defaultData = path.join(root, 'data', 'Untitled.json');

// Exported so integration tests can use a temporary data file and random port.
export function createServer({ dataPath = defaultData, dataDirectory = path.join(root, 'data'), fetchImpl, env } = {}) {
  return http.createServer(async (req, res) => {
    const send = (status, type, body) => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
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
      if (pathname === '/api/route-config') {
        const c = routeConfig(env);
        return send(200, 'application/json; charset=utf-8', JSON.stringify({ provider: c.provider, google: Boolean(c.googleKey) }));
      }
      if (pathname === '/app.js' || pathname === '/app.css' || pathname === '/nav-sim.js' || pathname === '/poi-detect.js' || pathname === '/poi-evidence.js' || pathname === '/mock-poi.js' || pathname === '/ui-mobile.js') {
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
  server.listen(port, host, () => console.log(`Peta POI berjalan di http://${host}:${port}`));
}
