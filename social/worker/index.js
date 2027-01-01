import { HttpError, json, all, one, run, setSetting, sign, sameText, nowIso } from './util.js';
import { hasSession, checkOrigin, login, logout, readCookie } from './auth.js';
import { connectWithToken, authorizeUrl, finishOAuth, connection } from './instagram.js';
import { syncStep, upsertContent, saveDaily, saveSnapshot, saveMetrics, syncCreator } from './sync.js';
import { loadData, tzOf, DEFAULTS } from './data.js';
import * as ai from './ai.js';
import { refreshAlerts, makeReport, scheduled } from './jobs.js';
import { dayOf } from '../shared/time.js';
import { guessHookType } from '../shared/classify.js';

const FORMATS = ['REEL', 'VIDEO', 'CAROUSEL', 'IMAGE', 'STORY'], STAGES = ['idea', 'research', 'script', 'recording', 'editing', 'ready', 'published', 'review'];
// Tables the interface may edit directly, and the columns it may write.
const TABLES = {
  planner: ['title', 'stage', 'platform', 'format', 'planned_at', 'category_id', 'concept', 'audience', 'why', 'hook', 'script', 'shots', 'caption', 'hashtags', 'cta', 'difficulty', 'notes', 'review', 'origin', 'content_id'],
  categories: ['name', 'keywords', 'archived'],
  trends: ['stage', 'archived', 'how_to_use', 'content_idea'],
  experiments: ['name', 'variable', 'hypothesis', 'metric', 'label_a', 'label_b', 'status', 'conclusion', 'closed_at'],
  recommendations: ['status'],
  reports: [],
};
const REQUIRED = { planner: ['title'], categories: ['name'], experiments: ['name', 'variable', 'metric', 'label_a', 'label_b'] };
const EXPORT = ['accounts', 'account_snapshots', 'account_daily', 'categories', 'content', 'content_metrics', 'audience', 'trends', 'trend_history', 'planner', 'experiments', 'experiment_items', 'recommendations', 'reports', 'analyses', 'chat'];
const USERNAME = /^[a-z0-9._]{1,30}$/;

const clean = v => (v === undefined || v === '' ? null : typeof v === 'boolean' ? Number(v) : typeof v === 'object' && v !== null ? JSON.stringify(v) : typeof v === 'string' ? v.slice(0, 20000) : v);
const body = async r => { const b = await r.json().catch(() => null); if (!b || typeof b !== 'object') throw new HttpError(400, 'The request could not be read.'); return b; };
const number = v => { if (v === null || v === undefined || v === '') return null; const n = Number(v); if (!Number.isFinite(n) || n < 0) throw new HttpError(400, `“${v}” is not a valid number.`); return n; };
const isoDate = v => { const d = new Date(v); if (!v || Number.isNaN(+d)) throw new HttpError(400, `“${v}” is not a valid date.`); return d.toISOString(); };
const dayText = v => { if (!/^\d{4}-\d\d-\d\d$/.test(v) || Number.isNaN(Date.parse(v))) throw new HttpError(400, 'Use a date like 2026-12-31.'); return v; };
const METRICS = ['views', 'reach', 'likes', 'comments', 'shares', 'saves', 'avg_watch_sec', 'follows'];

async function crud(env, method, table, id, request) {
  const cols = TABLES[table], db = env.DB;
  if (method === 'DELETE') { await run(db, `DELETE FROM ${table} WHERE id = ?`, id); return json({ ok: true }); }
  const b = await body(request), keys = cols.filter(c => c in b), values = keys.map(k => clean(b[k]));
  if (table === 'planner' && ((b.stage && !STAGES.includes(b.stage)) || (b.format && !FORMATS.includes(b.format)))) throw new HttpError(400, 'Unknown stage or format.');
  for (const k of REQUIRED[table] || []) if (method === 'POST' ? !b[k] : k in b && !b[k]) throw new HttpError(400, `Fill in: ${k.replace('_', ' ')}.`);
  try {
    if (method === 'POST') {
      if (!REQUIRED[table]) throw new HttpError(405, 'Not possible.');
      return json({ id: (await one(db, `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')}) RETURNING id`, ...values)).id });
    }
    if (!keys.length) throw new HttpError(400, 'Nothing to change.');
    const r = await run(db, `UPDATE ${table} SET ${keys.map(k => `${k} = ?`).join(', ')}${table === 'planner' ? `, updated_at = '${nowIso()}'` : ''} WHERE id = ?`, ...values, id);
    if (!r.meta.changes) throw new HttpError(404, 'This item no longer exists.');
    return json({ ok: true });
  } catch (e) { if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'That name already exists.'); throw e; }
}

function contentRow(b) {
  if (!FORMATS.includes(b.format)) throw new HttpError(400, `Unknown format “${b.format}”.`);
  const url = b.permalink ? String(b.permalink).trim() : null;
  if (url && !/^https:\/\//.test(url)) throw new HttpError(400, 'The link must start with https://');
  const published_at = isoDate(b.published_at);
  return { external_id: b.external_id ? String(b.external_id) : url ? `link:${url}` : `own:${published_at}:${(b.caption || '').slice(0, 40)}`, published_at, format: b.format, caption: String(b.caption || '').slice(0, 5000), hook: b.hook || null, topic: b.topic || null, permalink: url, duration_sec: number(b.duration_sec), category_id: b.category_id ? Number(b.category_id) : null, ...Object.fromEntries(METRICS.map(m => [m, number(b[m])])) };
}

async function route(request, env, ctx, url) {
  const method = request.method, db = env.DB, [, , a, b, c] = url.pathname.split('/'), is = (m, p) => method === m && url.pathname === `/api/${p}`;
  checkOrigin(request, url);
  if (is('POST', 'login')) return login(request, env, url);
  if (is('POST', 'logout')) return logout(url);
  const ok = await hasSession(request, env);
  if (is('GET', 'session')) return json({ signedIn: ok });
  if (!ok) throw new HttpError(401, 'Sign in first.');

  if (is('GET', 'data')) return json(await loadData(env));
  if (is('POST', 'sync')) { const r = await syncStep(env, 'manual'); if (r.done && !r.paused) await refreshAlerts(env); return json(r); }

  if (is('POST', 'connect/token')) { const x = await body(request); if (!['instagram', 'facebook'].includes(x.provider)) throw new HttpError(400, 'Unknown provider.'); return json(await connectWithToken(env, x.provider, x.token)); }
  if (is('GET', 'connect/instagram/start')) { const state = crypto.randomUUID(); return new Response(null, { status: 302, headers: { Location: authorizeUrl(env, url.origin, state), 'Set-Cookie': `oauth_state=${state}.${await sign(env, `oauth:${state}`)}; Path=/api/connect; HttpOnly; Secure; SameSite=Lax; Max-Age=600` } }); }
  if (is('GET', 'connect/instagram/callback')) {
    const back = m => new Response(null, { status: 302, headers: { Location: `/#/settings${m ? `?error=${encodeURIComponent(m)}` : '?connected=1'}`, 'Set-Cookie': 'oauth_state=; Path=/api/connect; Max-Age=0' } });
    const [state, mac] = (readCookie(request, 'oauth_state') || '').split('.');
    if (!mac || state !== url.searchParams.get('state') || !await sameText(mac, await sign(env, `oauth:${state}`))) return back('The login could not be verified. Try again.');
    if (!url.searchParams.get('code')) return back(url.searchParams.get('error_description') || 'Instagram login was cancelled.');
    try { await finishOAuth(env, url.origin, url.searchParams.get('code')); return back(); } catch (e) { return back(e.message); }
  }
  if (method === 'DELETE' && a === 'connect' && ['instagram', 'facebook'].includes(b)) { await run(db, 'DELETE FROM connections WHERE provider = ?', b); await run(db, "DELETE FROM settings WHERE key = 'sync_job'"); return json({ ok: true }); }

  if (is('PUT', 'settings')) {
    const x = await body(request);
    if ('username' in x) {
      const u = String(x.username).trim().replace(/^@/, '').toLowerCase(); if (!USERNAME.test(u)) throw new HttpError(400, 'That is not a valid Instagram username.');
      const own = await one(db, 'SELECT id, username FROM accounts WHERE is_own = 1');
      if (u !== own.username) { if (await one(db, 'SELECT 1 AS x FROM accounts WHERE username = ?', u)) throw new HttpError(409, 'You already track that account as a creator.'); await run(db, 'UPDATE accounts SET username = ? WHERE id = ?', u, own.id); await run(db, 'DELETE FROM connections'); }
    }
    if ('timezone' in x) try { new Intl.DateTimeFormat('en', { timeZone: x.timezone }); } catch { throw new HttpError(400, 'Unknown timezone.'); }
    if ('ai_budget' in x) x.ai_budget = number(x.ai_budget) ?? 0;
    for (const k of Object.keys(DEFAULTS)) if (k in x) await setSetting(db, k, x[k]);
    return json({ ok: true });
  }

  const own = () => one(db, 'SELECT * FROM accounts WHERE is_own = 1');
  if (is('POST', 'content')) { const r = contentRow(await body(request)); await upsertContent(db, (await own()).id, [r], 'manual', dayOf(new Date(), await tzOf(db))); return json({ id: (await one(db, 'SELECT id FROM content WHERE external_id = ?', r.external_id)).id }); }
  if (is('POST', 'import')) {
    const x = await body(request); if (!Array.isArray(x.rows) || x.rows.length > 500) throw new HttpError(400, 'Send at most 500 rows at a time.');
    const rows = [], errors = [], me = await own(), cats = new Map((await all(db, 'SELECT id, name FROM categories')).map(k => [k.name.toLowerCase(), k.id]));
    x.rows.forEach((r, n) => { try { rows.push(contentRow({ ...r, category_id: cats.get(String(r.category || '').toLowerCase()) })); } catch (e) { errors.push(`Row ${n + 1}: ${e.message}`); } });
    // A post that Instagram already delivered keeps its identity.
    const known = new Map((await all(db, 'SELECT external_id, permalink FROM content WHERE account_id = ? AND permalink IS NOT NULL', me.id)).map(k => [k.permalink, k.external_id]));
    for (const r of rows) if (known.has(r.permalink)) r.external_id = known.get(r.permalink);
    await upsertContent(db, me.id, rows, 'import', dayOf(new Date(), await tzOf(db)));
    return json({ saved: rows.length, errors });
  }
  if (a === 'content' && /^\d+$/.test(b || '')) {
    const post = await one(db, 'SELECT * FROM content WHERE id = ?', b); if (!post) throw new HttpError(404, 'This post does not exist.');
    if (method === 'GET' && c === 'history') return json(await all(db, 'SELECT * FROM content_metrics WHERE content_id = ? ORDER BY day', b));
    if (method === 'DELETE') { if (post.source === 'api') throw new HttpError(409, 'Posts from Instagram cannot be removed here; they would return at the next update.'); await run(db, 'DELETE FROM content WHERE id = ?', b); return json({ ok: true }); }
    const x = await body(request);
    if (method === 'POST' && c === 'metrics') { await saveMetrics(db, post.account_id, [{ external_id: post.external_id, ...Object.fromEntries(METRICS.map(m => [m, number(x[m])])) }], 'manual', dayOf(new Date(), await tzOf(db))); return json({ ok: true }); }
    if (method === 'PATCH') {
      const set = { category_id: x.category_id ? Number(x.category_id) : null, topic: clean(x.topic), hook: clean(x.hook), hook_type: x.hook_type || guessHookType(x.hook), duration_sec: number(x.duration_sec) };
      const keys = Object.keys(set).filter(k => k in x || (k === 'hook_type' && 'hook' in x));
      if (!keys.length) throw new HttpError(400, 'Nothing to change.');
      await run(db, `UPDATE content SET ${keys.map(k => `${k} = ?`).join(', ')}, label_source = 'manual' WHERE id = ?`, ...keys.map(k => set[k]), b); return json({ ok: true });
    }
  }
  if (is('POST', 'daily')) {
    const x = await body(request), day = dayText(x.day), me = await own(), vals = Object.entries(x.metrics || {}).filter(([k, v]) => ['views', 'reach', 'interactions', 'follows', 'unfollows'].includes(k) && v !== '' && v !== null).map(([metric, v]) => ({ day, metric, value: number(v) }));
    if (x.followers) await saveSnapshot(db, me.id, day, number(x.followers), null, null, 'manual');
    if (vals.length) await saveDaily(db, me.id, vals, 'manual');
    if (!x.followers && !vals.length) throw new HttpError(400, 'Fill in at least one number.');
    return json({ ok: true });
  }

  if (is('POST', 'creators')) {
    const u = String((await body(request)).username || '').trim().replace(/^@|^https:\/\/(www\.)?instagram\.com\/|\/.*$/g, '').toLowerCase();
    if (!USERNAME.test(u)) throw new HttpError(400, 'That is not a valid Instagram username.');
    if (await one(db, 'SELECT 1 AS x FROM accounts WHERE username = ?', u)) throw new HttpError(409, `@${u} is already in the list.`);
    const row = await one(db, 'INSERT INTO accounts (username) VALUES (?) RETURNING *', u), fb = await connection(env, 'facebook', { left: 2 });
    if (fb) try { await syncCreator(db, fb, row, dayOf(new Date(), await tzOf(db))); } catch (e) { await run(db, 'UPDATE accounts SET sync_error = ? WHERE id = ?', e.message, row.id); }
    return json({ id: row.id, automatic: !!fb });
  }
  if (a === 'creators' && /^\d+$/.test(b || '')) {
    const cr = await one(db, 'SELECT * FROM accounts WHERE id = ? AND is_own = 0', b); if (!cr) throw new HttpError(404, 'This creator does not exist.');
    if (method === 'DELETE') { await run(db, 'DELETE FROM accounts WHERE id = ?', b); return json({ ok: true }); }
    const x = await body(request), today = dayOf(new Date(), await tzOf(db));
    if (method === 'PATCH') { await run(db, 'UPDATE accounts SET notes = ? WHERE id = ?', clean(x.notes), b); return json({ ok: true }); }
    if (method === 'POST' && c === 'posts') { await upsertContent(db, cr.id, [contentRow(x)], 'manual', today); return json({ ok: true }); }
    if (method === 'POST' && c === 'followers') { await saveSnapshot(db, cr.id, today, number(x.followers), null, null, 'manual'); return json({ ok: true }); }
  }
  if (is('POST', 'trends')) {
    const x = await body(request); if (!x.name || !['Emerging', 'Growing', 'Trending', 'Saturated', 'Declining'].includes(x.stage)) throw new HttpError(400, 'A trend needs a name and a stage.');
    if (x.source_url && !/^https?:\/\//.test(x.source_url)) throw new HttpError(400, 'The source must be a web address.');
    const scores = Object.fromEntries(['popularity', 'growth', 'relevance', 'interest', 'competition', 'longevity'].map(k => [k, x[k] === undefined || x[k] === '' ? null : Math.min(100, number(x[k]))]));
    return json({ id: await ai.saveTrend(db, { ...x, ...scores, origin: 'added by you' }, dayOf(new Date(), await tzOf(db))) });
  }
  if (a === 'trends' && c === 'history' && method === 'GET') return json(await all(db, 'SELECT * FROM trend_history WHERE trend_id = ? ORDER BY day', b));
  if (a === 'experiments' && /^\d+$/.test(b || '') && c === 'items' && method === 'PUT') {
    const x = await body(request);
    if (!x.variant) await run(db, 'DELETE FROM experiment_items WHERE experiment_id = ? AND content_id = ?', b, x.content_id);
    else if (['a', 'b'].includes(x.variant)) await run(db, 'INSERT OR REPLACE INTO experiment_items VALUES (?,?,?)', b, x.content_id, x.variant);
    else throw new HttpError(400, 'Unknown version.');
    return json({ ok: true });
  }
  if (is('POST', 'alerts')) return json(await refreshAlerts(env));
  if (is('POST', 'reports')) { const x = await body(request); return json(await makeReport(env, x.kind, x.start && x.end ? { start: dayText(x.start), end: dayText(x.end) } : null, { needAi: !!x.narrative })); }

  if (a === 'ai' && method === 'POST') {
    const x = await request.json().catch(() => ({}));
    if (b === 'chat') { const { readable, work } = await ai.chat(env, x.message); ctx.waitUntil(work); return new Response(readable, { headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } }); }
    const actions = { ideas: () => ai.ideas(env, x), lab: () => ai.lab(env, x), post: () => ai.analysePost(env, x.id), profile: () => ai.profileAudit(env), brand: () => ai.brandProfile(env), classify: () => ai.classify(env), trends: () => ai.scanTrends(env), creators: () => ai.creatorGaps(env), audience: () => ai.audienceReading(env) };
    if (actions[b]) return json({ result: await actions[b]() });
  }
  if (is('DELETE', 'chat')) { await run(db, 'DELETE FROM chat'); return json({ ok: true }); }

  if (is('GET', 'export')) {
    const out = { app: 'timothy-social', version: 1, exported_at: nowIso(), tables: {} };
    const res = await db.batch(EXPORT.map(t => db.prepare(`SELECT * FROM ${t}`))); EXPORT.forEach((t, n) => { out.tables[t] = res[n].results; });
    out.tables.settings = (await all(db, 'SELECT * FROM settings')).filter(r => r.key in DEFAULTS); // no tokens, no sessions
    return json(out, 200, { 'Content-Disposition': `attachment; filename="timothy-social-${nowIso().slice(0, 10)}.json"` });
  }
  if (is('POST', 'restore')) {
    const x = await body(request); if (x.app !== 'timothy-social' || !x.tables?.accounts?.some(r => r.is_own)) throw new HttpError(400, 'This is not a backup from this dashboard.');
    const st = [...EXPORT].reverse().map(t => db.prepare(`DELETE FROM ${t}`));
    for (const t of [...EXPORT, 'settings']) {
      const cols = (await all(db, `SELECT name FROM pragma_table_info('${t}')`)).map(r => r.name), rows = x.tables[t] || [];
      for (let n = 0; n < rows.length; n += 300) st.push(db.prepare(`INSERT OR REPLACE INTO ${t} (${cols.join(',')}) SELECT ${cols.map(k => `json_extract(value,'$.${k}')`).join(',')} FROM json_each(?)`).bind(JSON.stringify(rows.slice(n, n + 300))));
    }
    await db.batch(st); // one transaction: all or nothing
    return json({ ok: true });
  }
  if (method === 'GET' && a === 'img') {
    const r = b === 'profile' ? await one(db, 'SELECT picture_url AS u FROM accounts WHERE id = ?', c) : await one(db, 'SELECT thumbnail_url AS u FROM content WHERE id = ?', b), f = r?.u && await ai.fetchImage(r.u);
    return f ? new Response(f.body, { headers: { 'Content-Type': f.type, 'Cache-Control': 'private, max-age=86400' } }) : new Response(null, { status: 404 });
  }
  if (a in TABLES && ((method === 'POST' && !b) || (['PATCH', 'DELETE'].includes(method) && /^\d+$/.test(b || '') && !c))) return crud(env, method, a, b, request);
  throw new HttpError(404, 'Not found.');
}

const SECURITY = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'X-Robots-Tag': 'noindex, nofollow' };
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url); let res;
    try { res = await route(request, env, ctx, url); }
    catch (e) { if (!(e instanceof HttpError)) console.error(e.stack || e); res = json({ error: e instanceof HttpError ? e.message : 'Something went wrong on the server. Try again.' }, e.status >= 400 && e instanceof HttpError ? e.status : 500); }
    res = new Response(res.body, res); for (const [k, v] of Object.entries(SECURITY)) res.headers.set(k, v);
    return res;
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(scheduled(env)); },
};
