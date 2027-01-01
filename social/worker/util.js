export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
export const nowIso = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
export const all = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
export const one = (db, sql, ...args) => db.prepare(sql).bind(...args).first();
export const run = (db, sql, ...args) => db.prepare(sql).bind(...args).run();
export async function getSetting(db, key, fallback = null) { const r = await one(db, 'SELECT value FROM settings WHERE key = ?', key); return r ? JSON.parse(r.value) : fallback; }
export const setSetting = (db, key, value) => run(db, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));

const enc = new TextEncoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
function secret(env) {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) throw new HttpError(503, 'SESSION_SECRET is missing or shorter than 32 characters. Set it as a Worker secret.');
  return env.SESSION_SECRET;
}
export async function sign(env, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(`sign:${secret(env)}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
export async function sameText(a, b) {
  const [x, y] = await Promise.all([a, b].map(async s => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(s))))));
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}
async function aes(env) { return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(`encrypt:${secret(env)}`)), 'AES-GCM', false, ['encrypt', 'decrypt']); }
export async function encrypt(env, text) { const iv = crypto.getRandomValues(new Uint8Array(12)); return `${b64(iv)}.${b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(env), enc.encode(text)))}`; }
export async function decrypt(env, value) {
  const [iv, data] = value.split('.');
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aes(env), unb64(data))); }
  catch { throw new HttpError(409, 'The stored token cannot be read, probably because SESSION_SECRET changed. Reconnect in Settings.'); }
}
