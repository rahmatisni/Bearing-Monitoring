// Login sederhana untuk seluruh aplikasi.
// Kredensial dibaca dari .env (LOGIN_USER, LOGIN_PASSWORD); tidak ada di kode dan tidak pernah dikirim ke browser.
// Sesi = cookie HttpOnly berisi "user.kedaluwarsa.hmac", ditandatangani SESSION_SECRET
// (bila kosong: rahasia acak per proses, jadi semua sesi habis saat server di-restart).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const COOKIE = 'peta_session';
const randomSecret = randomBytes(32).toString('hex');

export function authConfig(env = process.env) {
  const hours = Number(env.SESSION_HOURS ?? 12);
  return {
    user: String(env.LOGIN_USER ?? ''),
    password: String(env.LOGIN_PASSWORD ?? ''),
    secret: String(env.SESSION_SECRET || randomSecret),
    maxAgeSec: Math.round((Number.isFinite(hours) && hours > 0 ? hours : 12) * 3600)
  };
}

/** Login aktif hanya bila LOGIN_USER dan LOGIN_PASSWORD diisi. */
export const authEnabled = (env = process.env) => { const c = authConfig(env); return Boolean(c.user && c.password); };

// Bandingkan lewat hash agar panjang berbeda pun tetap waktu-konstan.
const digest = v => createHmac('sha256', 'cmp').update(String(v)).digest();
const sameText = (a, b) => timingSafeEqual(digest(a), digest(b));
const sign = (payload, secret) => createHmac('sha256', secret).update(payload).digest('base64url');

export function checkCredentials(user, password, env = process.env) {
  const c = authConfig(env);
  // Evaluasi keduanya (tanpa short-circuit) agar waktu respons tidak membocorkan mana yang salah.
  const okUser = sameText(user ?? '', c.user), okPass = sameText(password ?? '', c.password);
  return authEnabled(env) && okUser && okPass;
}

export function createSession(user, env = process.env, now = Date.now()) {
  const c = authConfig(env);
  const payload = `${Buffer.from(String(user)).toString('base64url')}.${Math.floor(now / 1000) + c.maxAgeSec}`;
  return `${payload}.${sign(payload, c.secret)}`;
}

/** Kembalikan nama user bila cookie sesi valid dan belum kedaluwarsa, selain itu null. */
export function verifySession(value, env = process.env, now = Date.now()) {
  const c = authConfig(env);
  const parts = String(value || '').split('.');
  if (parts.length !== 3) return null;
  const [userB64, exp, mac] = parts;
  if (!sameText(mac, sign(`${userB64}.${exp}`, c.secret))) return null;
  if (!/^\d+$/.test(exp) || Number(exp) * 1000 < now) return null;
  const user = Buffer.from(userB64, 'base64url').toString('utf8');
  // Sesi lama tidak berlaku lagi bila LOGIN_USER diganti.
  return sameText(user, c.user) ? user : null;
}

export function readCookie(header, name = COOKIE) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

export function sessionCookie(value, { maxAgeSec, secure }) {
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
}
export const clearCookie = secure => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;

// Batas percobaan login gagal per IP: 10 kali per 15 menit.
const failures = new Map();
const WINDOW_MS = 15 * 60 * 1000, MAX_FAILURES = 10;
export function loginBlocked(ip, now = Date.now()) {
  const f = failures.get(ip);
  if (f && now - f.first > WINDOW_MS) { failures.delete(ip); return false; }
  return Boolean(f && f.count >= MAX_FAILURES);
}
export function recordFailure(ip, now = Date.now()) {
  const f = failures.get(ip);
  if (!f || now - f.first > WINDOW_MS) failures.set(ip, { first: now, count: 1 });
  else f.count++;
  if (failures.size > 10000) failures.clear();
}
export const clearFailures = ip => failures.delete(ip);

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function loginPage({ error = '', user = '' } = {}) {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#002372"><meta name="robots" content="noindex"><title>Masuk · POI Jalan Tol</title>
<style>
:root{--navy:#002372;--ink:#19324e;--muted:#687b90;--line:#dce5ed}*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;font:14px system-ui,sans-serif;color:var(--ink);background:linear-gradient(180deg,var(--navy) 0 38%,#f6f8fb 38%)}
main{width:min(380px,calc(100% - 32px));background:#fff;border-radius:14px;box-shadow:0 10px 40px #00237233;overflow:hidden}
.top{background:var(--navy);color:#fff;padding:22px 26px;border-bottom:4px solid #ffcc33;display:flex;gap:12px;align-items:center}
.brand{width:40px;height:40px;display:grid;place-items:center;border:1px solid #ffffff50;border-radius:12px;color:#ffcc33;font-size:25px}
.top small{font-size:10px;letter-spacing:1.5px;color:#bfd0ed}.top h1{font-size:21px;margin:2px 0 0}
form{padding:22px 26px 26px}label{display:block;font-weight:650;font-size:12px;margin:14px 0 7px}
input,button{font:inherit;color:var(--ink);border:1px solid var(--line);border-radius:8px;background:#fff;padding:11px;width:100%}
input:focus,button:focus-visible{outline:2px solid #387edb;outline-offset:2px}
button{margin-top:22px;background:var(--navy);border-color:var(--navy);color:#fff;font-weight:650;cursor:pointer}button:hover{background:#174eb6}
.error{margin:0 0 4px;padding:10px 12px;background:#fff2eb;border:1px solid #f7baa8;color:#8d3529;border-radius:8px;font-size:12px}
.note{margin:16px 0 0;color:var(--muted);font-size:11px;text-align:center}
</style></head><body><main>
<div class="top"><div class="brand">↗</div><div><small>JMTO · PETA OPERASIONAL</small><h1>POI Jalan Tol</h1></div></div>
<form method="post" action="login" autocomplete="on">
${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
<label for="user">Username</label><input id="user" name="user" autocomplete="username" required autofocus value="${esc(user)}">
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required>
<button type="submit">Masuk</button>
<p class="note">Sesi berlaku hingga logout atau kedaluwarsa.</p>
</form></main></body></html>`;
}
