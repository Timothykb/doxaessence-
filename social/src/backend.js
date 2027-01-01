// What happens when a button is pressed: checks the input, saves it, and asks Claude when needed.
import * as db from './store.js';
import * as claude from './ai.js';
import { guessHookType } from '../shared/classify.js';
import { trendScore } from '../shared/analytics.js';
import { findAlerts, reportData } from '../shared/insights.js';
import { addDays, dayWeekday, monthRange } from '../shared/time.js';

const FORMATS = ['REEL', 'CAROUSEL', 'IMAGE', 'VIDEO', 'STORY'], STAGES = ['idea', 'research', 'script', 'recording', 'editing', 'ready', 'published', 'review'], TREND = ['Emerging', 'Growing', 'Trending', 'Saturated', 'Declining'];
const FIELDS = {
  planner: ['title', 'stage', 'platform', 'format', 'planned_at', 'category_id', 'concept', 'audience', 'why', 'hook', 'script', 'shots', 'caption', 'hashtags', 'cta', 'difficulty', 'notes', 'review', 'origin', 'content_id'],
  categories: ['name', 'keywords', 'archived'], experiments: ['name', 'variable', 'hypothesis', 'metric', 'label_a', 'label_b', 'status', 'conclusion', 'closed_at'], trends: ['archived'], recommendations: ['status'], reports: [],
};
const START = { planner: { stage: 'idea', platform: 'instagram', format: 'REEL', planned_at: null, category_id: null, content_id: null, origin: 'manual' }, categories: { keywords: '', archived: false }, experiments: { status: 'running', items: [], hypothesis: null, conclusion: null } };
const REQUIRED = { planner: ['title'], categories: ['name'], experiments: ['name', 'variable', 'metric', 'label_a', 'label_b'] };
const COLLECTION = { recommendations: 'recs' }, SCORES = ['popularity', 'growth', 'relevance', 'interest', 'competition', 'longevity'];
const fail = m => { throw new Error(m); };
const clean = v => (v === undefined || v === '' ? null : typeof v === 'string' ? v.slice(0, 20000) : v);
const number = v => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : fail(`“${v}” is not a valid number.`); };
const day = v => (/^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : fail('Use a date like 2026-12-31.'));
const https = u => (!u ? null : /^https:\/\/\S+$/.test(String(u).trim()) ? String(u).trim() : fail('The link must start with https://'));
const username = v => { const u = String(v || '').trim().replace(/^@|^https:\/\/(www\.)?instagram\.com\/|[/?].*$/g, '').toLowerCase(); return /^[a-z0-9._]{1,30}$/.test(u) ? u : fail('That is not a valid Instagram username.'); };
const numbers = b => Object.fromEntries(db.METRICS.map(m => [m, number(b[m])]));

export function postRow(b) {
  if (!FORMATS.includes(b.format)) fail(`Unknown format “${b.format}”.`);
  const at = new Date(b.published_at); if (!b.published_at || Number.isNaN(+at)) fail(`“${b.published_at || ''}” is not a valid date.`);
  const published_at = at.toISOString(), permalink = https(b.permalink), caption = String(b.caption || '').slice(0, 5000);
  return { external_id: permalink ? `link:${permalink}` : `own:${published_at}:${caption.slice(0, 40)}`, published_at, format: b.format, caption, hook: clean(b.hook), topic: clean(b.topic), permalink, duration_sec: number(b.duration_sec), category_id: b.category_id ? Number(b.category_id) : null, ...numbers(b) };
}
async function crud(method, name, id, b) {
  const c = COLLECTION[name] || name;
  if (method === 'DELETE') {
    await db.remove(c, id);
    if (name === 'categories') { await db.each(db.list('posts').filter(p => p.category_id === id), p => db.patch('posts', p.id, { category_id: null })); await db.each(db.list('planner').filter(p => p.category_id === id), p => db.patch('planner', p.id, { category_id: null })); }
    return { ok: true };
  }
  const v = Object.fromEntries(FIELDS[name].filter(k => k in b).map(k => [k, clean(b[k])]));
  for (const k of ['category_id', 'content_id']) if (v[k]) v[k] = Number(v[k]);
  if (name === 'planner' && ((v.stage && !STAGES.includes(v.stage)) || (v.format && !FORMATS.includes(v.format)))) fail('Unknown stage or format.');
  for (const k of REQUIRED[name] || []) if (method === 'POST' ? !v[k] : k in v && !v[k]) fail(`Fill in: ${k.replace('_', ' ')}.`);
  if (name === 'categories' && v.name && db.list('categories').some(x => x.id !== id && x.name.toLowerCase() === v.name.toLowerCase())) fail('That name already exists.');
  if (method === 'POST') return { id: await db.put(c, db.newId(), { ...START[name], ...v, created_at: db.nowIso() }) };
  if (!Object.keys(v).length) fail('Nothing to change.');
  await db.patch(c, id, name === 'planner' ? { ...v, updated_at: db.nowIso() } : v); return { ok: true };
}

const data = () => db.input(claude.ai);
/** New alerts are added, and one whose cause is gone closes itself. */
export async function refreshAlerts() {
  const alerts = findAlerts(data()), old = db.list('recs'), since = new Date(Date.now() - 14 * 864e5).toISOString(), live = new Set(alerts.map(a => a.dedupe_key));
  const known = new Set(old.filter(r => r.created_at > since).map(r => r.dedupe_key)), fresh = alerts.filter(a => !known.has(a.dedupe_key));
  await db.each(old.filter(r => r.status === 'new' && !live.has(r.dedupe_key)), r => db.patch('recs', r.id, { status: 'expired' }));
  await db.each(old.filter(r => r.status !== 'new' && r.created_at < new Date(Date.now() - 90 * 864e5).toISOString()), r => db.remove('recs', r.id));
  await db.each(fresh, a => db.put('recs', db.newId(), { ...a, status: 'new', created_at: db.nowIso() }));
  return { new: fresh.length, active: alerts.length };
}
export function lastPeriod(kind, today) {
  if (kind === 'weekly') { const end = addDays(today, -dayWeekday(today) - 1); return { start: addDays(end, -6), end }; }
  return monthRange(addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7));
}
async function makeReport(kind, written) {
  if (!['weekly', 'monthly'].includes(kind)) fail('Unknown report type.');
  const d = data(), r = lastPeriod(kind, d.today), id = Number(`${kind === 'weekly' ? 1 : 2}${r.start.replaceAll('-', '')}`), old = db.get('reports', id); // the same period always lands on the same report
  if (!d.rows.some(p => p.day <= r.end) && !Object.keys(d.daily).length) fail('There is no data for this period yet.');
  const figures = JSON.parse(JSON.stringify(reportData({ ...d, kind, ...r, alerts: findAlerts(d) }))); let narrative = old?.narrative || null, note = null;
  if (written) if (!claude.ai.ready) note = 'Claude is not available in this view.'; else try { narrative = await claude.report(d, figures); } catch (e) { note = e.message; }
  await db.put('reports', id, { kind, period_start: r.start, period_end: r.end, data: figures, narrative, created_at: db.nowIso() });
  return { id, note };
}
/** Once per visit: there is no server, so opening the page is the moment to catch up. */
export async function catchUp() {
  const d = data();
  for (const kind of ['weekly', 'monthly']) { const r = lastPeriod(kind, d.today); if (!d.reports.some(x => x.kind === kind && x.period_start === r.start) && d.rows.some(p => p.day >= r.start && p.day <= r.end)) await makeReport(kind, false); }
  await refreshAlerts();
}
async function saveAnalysis(kind, subject, result) {
  const old = db.list('analyses').find(a => a.kind === kind && a.subject === String(subject));
  await db.put('analyses', old?.id || db.newId(), { kind, subject: String(subject), result, created_at: db.nowIso() }); return result;
}
async function saveTrend(t, today) {
  const old = db.list('trends').find(x => x.name.toLowerCase() === t.name.toLowerCase()), row = Object.fromEntries(['name', 'platform', 'kind', 'description', 'example', 'source_url', 'source_title', 'stage', ...SCORES, 'why', 'how_to_use', 'content_idea', 'origin'].map(k => [k, t[k] ?? null]));
  const history = [...(old?.history || []).filter(h => h.day !== today), { day: today, stage: t.stage, score: trendScore(t) }];
  return db.put('trends', old?.id || db.newId(), { ...row, discovered_on: old?.discovered_on || today, last_seen_on: today, archived: false, history });
}
const AI = {
  ideas: (d, x) => claude.ideas(d, x), lab: (d, x) => claude.lab(d, x),
  post: async (d, x) => saveAnalysis('post', x.id, await claude.post(d, x.id)), profile: async (d, x) => saveAnalysis('profile', 'own', await claude.profile(d, x.images)),
  creators: async d => saveAnalysis('creators', 'all', await claude.creators(d)), audience: async d => saveAnalysis('audience', 'own', await claude.audience(d)),
  brand: async d => { const r = await claude.brand(d); await db.saveSettings({ brand: r }); return r; },
  classify: async d => { const rows = await claude.classify(d); await db.each(rows, r => db.patch('posts', r.id, r)); return { updated: rows.length, left: d.rows.filter(p => p.label_source === 'rule').length - rows.length }; },
  trends: async (d, x) => { const { keep, dropped } = await claude.trends(d, x.say), score = v => (v === null ? null : Math.max(0, Math.min(100, Math.round(v)))); for (const t of keep) await saveTrend({ ...t, ...Object.fromEntries(SCORES.map(k => [k, score(t[k])])), origin: 'web search' }, d.today); await db.saveSettings({ trends_at: db.nowIso() }); return { found: keep.length, dropped }; },
  screenshot: (d, x) => claude.screenshot(x.images, d.today),
};

export async function api(method, path, b = {}) {
  const [a, second, c] = path.split('/'), id = Number(second), is = (m, p) => m === method && p === path, today = db.today();
  if (a === 'ai' && AI[second]) return { result: await AI[second](data(), b) };
  if (is('PUT', 'settings')) {
    if ('username' in b) { const u = username(b.username), me = db.own(); if (db.list('accounts').some(x => x.id !== me.id && x.username === u)) fail('You already track that account as a creator.'); if (u !== me.username) await db.put('accounts', me.id, { ...me, username: u }); }
    if ('timezone' in b) try { new Intl.DateTimeFormat('en', { timeZone: b.timezone }); } catch { fail('Unknown timezone.'); }
    const set = Object.fromEntries(Object.keys(db.DEFAULTS).filter(k => k in b).map(k => [k, b[k]])); if (Object.keys(set).length) await db.saveSettings(set); return { ok: true };
  }
  if (is('PUT', 'profile')) { const me = db.own(), n = Object.fromEntries(['followers', 'following', 'media_count'].map(k => [k, number(b[k])]).filter(([, v]) => v !== null)); await db.put('accounts', me.id, { ...me, name: clean(b.name), bio: clean(b.bio), website: clean(b.website), picture: b.picture !== 'no', checked_at: db.nowIso() }); if (Object.keys(n).length) await db.saveFollowers(db.own(), today, n, 'manual'); return { ok: true }; }
  if (is('PUT', 'audience')) { const dim = l => (l || []).filter(x => x.key && x.percent > 0).map(x => ({ key: x.key, value: x.percent })), f = Object.fromEntries(['age', 'gender', 'country', 'city'].map(k => [k, dim(b[k])]).filter(([, l]) => l.length)); if (!Object.keys(f).length) fail('There are no figures to save.'); const me = db.own(); await db.put('accounts', me.id, { ...me, audience: { day: today, followers: { ...me.audience?.followers, ...f } } }); return { ok: true }; }
  if (is('POST', 'content')) return { id: await db.savePost(db.own().id, postRow(b), 'manual') };
  if (is('POST', 'import')) {
    const rows = [], errors = [], cats = new Map(db.list('categories').map(k => [k.name.toLowerCase(), k.id])), me = db.own();
    b.rows.forEach((r, n) => { try { rows.push(postRow({ ...r, category_id: cats.get(String(r.category || '').toLowerCase()) })); } catch (e) { errors.push(`Row ${n + 1}: ${e.message}`); } });
    for (const r of rows) await db.savePost(me.id, r, 'import'); return { saved: rows.length, errors };
  }
  if (a === 'content' && id) {
    const p = db.get('posts', id) || fail('This post does not exist.');
    if (method === 'GET') return p.history || [];
    if (method === 'DELETE') { await db.remove('posts', id); await db.each(db.list('planner').filter(x => x.content_id === id), x => db.patch('planner', x.id, { content_id: null })); await db.each(db.list('analyses').filter(x => x.kind === 'post' && x.subject === String(id)), x => db.remove('analyses', x.id)); await db.each(db.list('experiments').filter(e => e.items?.some(i => i.content_id === id)), e => db.patch('experiments', e.id, { items: e.items.filter(i => i.content_id !== id) })); return { ok: true }; }
    if (c === 'metrics') { await db.patch('posts', id, { history: db.addNumbers(p.history || [], numbers(b), 'manual', today), ...(number(b.duration_sec) ? { duration_sec: number(b.duration_sec) } : {}) }); return { ok: true }; }
    await db.patch('posts', id, { category_id: b.category_id ? Number(b.category_id) : null, topic: clean(b.topic), hook: clean(b.hook), hook_type: b.hook_type || guessHookType(b.hook), duration_sec: number(b.duration_sec), label_source: 'manual' }); return { ok: true };
  }
  if (is('POST', 'daily')) {
    const on = day(b.day), v = Object.fromEntries(Object.entries(b.metrics || {}).filter(([k, x]) => ['views', 'reach', 'interactions', 'follows', 'unfollows'].includes(k) && x !== '' && x !== null).map(([k, x]) => [k, number(x)])), f = number(b.followers);
    if (f === null && !Object.keys(v).length) fail('Fill in at least one number.');
    if (f !== null) await db.saveFollowers(db.own(), on, { followers: f }, 'manual'); if (Object.keys(v).length) await db.saveDay(on, v); return { ok: true };
  }
  if (is('POST', 'creators')) { const u = username(b.username); if (db.own().username === u || db.list('accounts').some(x => x.username === u)) fail(`@${u} is already in the list.`); return { id: await db.put('accounts', db.newId(), { username: u, is_own: false, notes: null, history: [], created_at: db.nowIso() }) }; }
  if (a === 'creators' && id) {
    const cr = db.get('accounts', id); if (!cr || cr.is_own) fail('This creator does not exist.');
    if (method === 'DELETE') { await db.each(db.list('posts').filter(p => p.account_id === id), p => db.remove('posts', p.id)); await db.remove('accounts', id); return { ok: true }; }
    if (c === 'posts') return { id: await db.savePost(id, postRow(b), 'manual') };
    if (c === 'followers') { await db.saveFollowers(cr, today, { followers: number(b.followers) }, 'manual'); return { ok: true }; }
  }
  if (is('POST', 'trends')) { if (!b.name?.trim() || !TREND.includes(b.stage)) fail('A trend needs a name and a stage.'); return { id: await saveTrend({ ...b, name: b.name.trim(), source_url: https(b.source_url), ...Object.fromEntries(SCORES.map(k => [k, b[k] === undefined || b[k] === '' ? null : Math.min(100, number(b[k]))])), origin: 'added by you' }, today) }; }
  if (a === 'experiments' && c === 'items') { const e = db.get('experiments', id) || fail('This experiment does not exist.'), rest = (e.items || []).filter(i => i.content_id !== b.content_id); await db.patch('experiments', id, { items: b.variant ? [...rest, { content_id: b.content_id, variant: b.variant === 'a' ? 'a' : 'b' }] : rest }); return { ok: true }; }
  if (is('POST', 'alerts')) return refreshAlerts();
  if (is('POST', 'reports')) return makeReport(b.kind, true);
  if (is('DELETE', 'chat')) { await db.each(db.list('chat'), m => db.remove('chat', m.id)); return { ok: true }; }
  if (is('GET', 'export')) return { app: 'timothy-social', version: 2, exported_at: db.nowIso(), data: db.dump() };
  if (is('POST', 'restore')) {
    const ok = v => v && typeof v === 'object' && !Array.isArray(v);
    if (b.app !== 'timothy-social' || b.version !== 2 || !ok(b.data) || !Object.values(b.data.accounts || {}).some(x => x?.is_own) || db.COLLECTIONS.some(k => !ok(b.data[k] || {}) || Object.entries(b.data[k] || {}).some(([i, v]) => !/^\d{1,16}$/.test(i) || !ok(v)))) fail('This is not a backup from this dashboard.');
    for (const k of db.COLLECTIONS) await db.each(Object.entries(b.data[k] || {}), ([i, v]) => db.put(k, i, v)); // first everything from the backup, only then clear what it does not hold
    for (const k of db.COLLECTIONS) await db.each(db.list(k).filter(x => !(x.id in (b.data[k] || {}))), x => db.remove(k, x.id));
    return { ok: true };
  }
  if (a in FIELDS && (method === 'POST' ? !second : id && !c)) return crud(method, a, id, b);
  return fail('This is not possible.');
}
export async function chat(message, { onText, onIdea, signal }) {
  message = String(message || '').trim().slice(0, 4000); if (!message) fail('Type a question first.');
  const d = data(), asked = new Date();
  const answer = await claude.chat(d, d.chat.slice(-20), message, { onText, signal, addIdea: async x => { const { id } = await api('POST', 'planner', { ...x, origin: 'claude' }); onIdea({ id, title: x.title }); } });
  await db.put('chat', db.newId(), { role: 'user', content: message, created_at: asked.toISOString() }); await db.put('chat', db.newId(), { role: 'assistant', content: answer, created_at: new Date().toISOString() });
  const old = db.list('chat').sort((x, y) => x.created_at.localeCompare(y.created_at)).slice(0, -200); if (old.length) await db.each(old, m => db.remove('chat', m.id));
}
