import { HttpError, json, sign, sameText, all, run } from './util.js';
const COOKIE = 'social_session', DAYS = 30;
const secure = url => (url.protocol === 'https:' ? '; Secure' : '');
export const readCookie = (request, name) => request.headers.get('Cookie')?.split(';').map(s => s.trim()).find(s => s.startsWith(`${name}=`))?.slice(name.length + 1);

export async function hasSession(request, env) {
  const [exp, mac] = (readCookie(request, COOKIE) || '').split('.');
  // The password is part of the signature, so changing it signs every device out.
  return !!mac && Number(exp) > Date.now() && sameText(mac, await sign(env, `session:${exp}:${env.DASHBOARD_PASSWORD}`));
}
export function checkOrigin(request, url) {
  if (!['GET', 'HEAD'].includes(request.method) && request.headers.get('Origin') !== url.origin) throw new HttpError(403, 'Request from another site refused.');
}
export async function login(request, env, url) {
  if (!env.DASHBOARD_PASSWORD || env.DASHBOARD_PASSWORD.length < 10) throw new HttpError(503, 'DASHBOARD_PASSWORD is missing or shorter than 10 characters. Set it as a Worker secret.');
  const ip = request.headers.get('CF-Connecting-IP') || 'local', since = Date.now() - 9e5;
  await run(env.DB, 'DELETE FROM login_attempts WHERE at < ?', since);
  if ((await all(env.DB, 'SELECT at FROM login_attempts WHERE ip = ?', ip)).length >= 8) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
  const { password } = await request.json().catch(() => ({}));
  if (!await sameText(password ?? '', env.DASHBOARD_PASSWORD)) {
    await run(env.DB, 'INSERT INTO login_attempts (ip, at) VALUES (?, ?)', ip, Date.now());
    throw new HttpError(401, 'That password is not correct.');
  }
  await run(env.DB, 'DELETE FROM login_attempts WHERE ip = ?', ip);
  const exp = Date.now() + DAYS * 864e5;
  return json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=${exp}.${await sign(env, `session:${exp}:${env.DASHBOARD_PASSWORD}`)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}${secure(url)}` });
}
export const logout = url => json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure(url)}` });
