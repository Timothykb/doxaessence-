// The dashboard's memory: one document per item in the artifact's own database, mirrored here while the page is open.
import { DEFAULT_TZ, dayOf } from '../shared/time.js';
import { enrich } from '../shared/analytics.js';
import { guessCategory, firstLine, guessHookType } from '../shared/classify.js';

export const COLLECTIONS = ['accounts', 'posts', 'daily', 'categories', 'trends', 'planner', 'experiments', 'recs', 'reports', 'analyses', 'chat', 'settings'];
export const DEFAULTS = { timezone: DEFAULT_TZ, language: 'Dutch', brand: null, goal: '', palette: 'bordeaux' };
export const METRICS = ['views', 'reach', 'likes', 'comments', 'shares', 'saves', 'interactions', 'avg_watch_sec', 'skip_rate', 'follows', 'profile_visits'];
const EMPTY = Object.fromEntries(METRICS.map(m => [m, null])), PUBLIC = { connected: false, ready: false, late: false };
const S = Object.fromEntries(COLLECTIONS.map(c => [c, new Map()])), queue = new Map();
let db = null;
export const newId = () => 1e12 + Math.floor(Math.random() * 8e15);
export const nowIso = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const clean = o => JSON.parse(JSON.stringify(o, (k, v) => (v === undefined ? null : v)));
const wait = ms => new Promise(r => setTimeout(r, ms));

const MESSAGE = { quota_exceeded: 'The storage of this dashboard is full. Make a backup, then remove old items.', resource_exhausted: 'That was too much at once. Wait a minute and try again.', revoked: 'This page lost access to its data. Reload it.', not_granted: 'This page has no access to its data.', invalid_argument: 'This could not be saved. It may be too long, or you only have viewing rights.' };
const dbError = e => (e instanceof Error && !e.code ? e : new Error(MESSAGE[e?.code] || 'Saving did not work. Check your connection and try again.'));

/** Follows every collection. `onChange` runs after every delivery; `onStatus` tells what is going on. */
export async function open(claude, { onChange, onStatus }) {
  db = claude?.use ? await claude.use('db').catch(() => null) : null;
  if (!db) return onStatus({ ...PUBLIC, missing: true });
  const fresh = new Set(), any = new Set(); let timer = 0, done = false;
  const late = setTimeout(() => { if (!done) onStatus({ ...PUBLIC, connected: true, late: true, ready: any.size === COLLECTIONS.length }); }, 10000);
  for (const c of COLLECTIONS) db.collection(c).onSnapshot(snap => {
    S[c] = new Map(snap.docs.map(x => [Number(x.id), x.data()])); any.add(c);
    if (!snap.metadata.fromCache) fresh.add(c);
    if (!done && fresh.size === COLLECTIONS.length) { done = true; clearTimeout(late); onStatus({ connected: true, ready: true, late: false }); }
    clearTimeout(timer); timer = setTimeout(onChange, 30);
  }, e => { clearTimeout(late); onStatus({ ...PUBLIC, connected: true, error: dbError(e).message }); });
}

function write(path, fn) {
  const p = (queue.get(path) || Promise.resolve()).catch(() => {}).then(async () => {
    try { return await fn(db.doc(path)); } catch (e) { if (e?.code !== 'unavailable') throw e; await wait(500 + Math.random() * 1000); return fn(db.doc(path)); }
  });
  queue.set(path, p);
  return p.catch(e => { throw dbError(e); });
}
export const list = c => [...S[c]].map(([id, v]) => ({ ...v, id }));
export const get = (c, id) => { const v = S[c].get(Number(id)); return v ? { ...v, id: Number(id) } : null; };
export async function put(c, id, { id: _, ...data }) { data = clean(data); await write(`${c}/${id}`, r => r.set(data)); S[c].set(Number(id), data); return Number(id); }
export async function patch(c, id, { id: _, ...data }) {
  if (!S[c].has(Number(id))) throw new Error('This item no longer exists.');
  data = clean(data); await write(`${c}/${id}`, r => r.update(data)); S[c].set(Number(id), { ...S[c].get(Number(id)), ...data });
}
export async function remove(c, id) { await write(`${c}/${id}`, r => r.delete()); S[c].delete(Number(id)); }
/** Several different documents, a few at a time. */
export async function each(items, fn) { const rest = [...items]; await Promise.all(Array.from({ length: 4 }, async () => { while (rest.length) await fn(rest.shift()); })); }

export const own = () => list('accounts').find(a => a.is_own) || { id: 1, is_own: true, username: 'timothy.boona', name: null, history: [] };
export const settings = () => ({ ...DEFAULTS, ...S.settings.get(1) });
export const saveSettings = x => put('settings', 1, { ...settings(), ...x });
export const today = () => dayOf(new Date(), settings().timezone);

/** Adds a day's numbers to a history. What was not given keeps its last known value; unchanged numbers add nothing. */
export function addNumbers(history, numbers, source, day) {
  const last = history.at(-1) || EMPTY, given = Object.fromEntries(METRICS.filter(m => numbers[m] != null).map(m => [m, numbers[m]]));
  if (Object.entries(given).every(([m, v]) => last[m] === v)) return history;
  const row = { ...EMPTY, ...last, ...given, day, source };
  return [...history.filter(h => h.day !== day), row].sort((a, b) => a.day.localeCompare(b.day));
}
/** Saves a post, or updates the one we already have with the same link. */
export async function savePost(accountId, r, source) {
  const numbers = Object.fromEntries(METRICS.map(m => [m, r[m] ?? null])), info = Object.fromEntries(Object.entries(r).filter(([k]) => !METRICS.includes(k)));
  const old = list('posts').find(p => p.account_id === accountId && (p.external_id === r.external_id || (r.permalink && p.permalink === r.permalink)));
  const hook = r.hook || firstLine(r.caption), labels = { hook, hook_type: guessHookType(hook), category_id: r.category_id ?? guessCategory(r.caption, list('categories')), label_source: r.category_id ? 'manual' : 'rule' };
  if (!old) return put('posts', newId(), { topic: null, ...info, ...labels, account_id: accountId, source, history: addNumbers([], numbers, source, today()) });
  const given = Object.fromEntries(Object.entries({ caption: r.caption, duration_sec: r.duration_sec, permalink: r.permalink }).filter(([, v]) => v));
  await put('posts', old.id, { ...old, ...given, ...(old.label_source === 'rule' ? labels : {}), history: addNumbers(old.history || [], numbers, source, today()) });
  return old.id;
}
export async function saveFollowers(account, day, numbers, source) {
  const history = account.history || [], old = history.find(h => h.day === day) || { followers: null, following: null, media_count: null };
  await put('accounts', account.id, { ...account, history: [...history.filter(h => h.day !== day), { ...old, ...numbers, day, source }].sort((a, b) => a.day.localeCompare(b.day)) });
}
export async function saveDay(day, values) { const id = Number(day.slice(0, 7).replace('-', '')), days = S.daily.get(id)?.days || {}; await put('daily', id, { days: { ...days, [day]: { ...days[day], ...values } } }); }

/** Everything the screens show. */
export function view(ai) {
  const me = own(), accounts = list('accounts'), flat = list('posts').map(({ history = [], ...p }) => { const h = history.at(-1); return { ...p, ...EMPTY, ...h, source: p.source, metrics_source: h?.source || null, metrics_day: h?.day || null, duration_sec: p.duration_sec ?? null }; }).sort((a, b) => b.published_at.localeCompare(a.published_at));
  const daily = {}, byId = (a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id, latest = new Map();
  for (const { days } of list('daily')) for (const [day, v] of Object.entries(days)) for (const [m, n] of Object.entries(v)) if (n !== null) (daily[m] ||= {})[day] = n;
  for (const a of list('analyses').sort(byId).reverse()) latest.set(`${a.kind}/${a.subject}`, a);
  const content = flat.filter(p => p.account_id === me.id), snapshots = me.history || [];
  return {
    own: me, content, snapshots, daily, categories: list('categories').sort((a, b) => a.name.localeCompare(b.name)),
    audience: { day: me.audience?.day || null, followers: me.audience?.followers || {}, engaged: {}, online: [] },
    creators: accounts.filter(a => !a.is_own).sort((a, b) => a.username.localeCompare(b.username)).map(a => ({ ...a, posts: flat.filter(p => p.account_id === a.id), snapshots: a.history || [] })),
    trends: list('trends').sort((a, b) => b.last_seen_on.localeCompare(a.last_seen_on)), planner: list('planner').sort((a, b) => !a.planned_at - !b.planned_at || (a.planned_at || '').localeCompare(b.planned_at || '') || byId(a, b)),
    experiments: list('experiments').sort(byId), recommendations: list('recs').filter(r => r.status === 'new').sort(byId), reports: list('reports').sort((a, b) => b.period_end.localeCompare(a.period_end) || byId(a, b)),
    analyses: [...latest.values()], chat: list('chat').sort(byId).reverse().slice(-40), settings: settings(), ai,
    figuresDay: [...content.map(p => p.metrics_day), ...snapshots.map(s => s.day), ...Object.values(daily).flatMap(Object.keys)].filter(Boolean).sort().at(-1) || null,
  };
}
/** The same with calculations applied, for alerts, reports and Claude. */
export function input(ai) { const d = view(ai), now = new Date(), tz = d.settings.timezone; return { ...d, now, today: dayOf(now, tz), rows: enrich(d.content, { tz, now, categories: d.categories }) }; }
export const dump = () => Object.fromEntries(COLLECTIONS.map(c => [c, Object.fromEntries(S[c])]));
