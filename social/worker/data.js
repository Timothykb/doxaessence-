import { all, one, getSetting } from './util.js';
import { DEFAULT_TZ, dayOf } from '../shared/time.js';
import { enrich } from '../shared/analytics.js';

export const DEFAULTS = { timezone: DEFAULT_TZ, language: 'Dutch', ai_budget: 20, auto_trends: true, brand: null, goal: '' };
const LATEST = `SELECT c.*, m.day AS metrics_day, m.views, m.reach, m.likes, m.comments, m.shares, m.saves, m.interactions, m.avg_watch_sec, m.skip_rate, m.follows, m.profile_visits
  FROM content c LEFT JOIN content_metrics m ON m.content_id = c.id AND m.day = (SELECT MAX(day) FROM content_metrics WHERE content_id = c.id)`;
const parse = (r, ...keys) => { for (const k of keys) r[k] = r[k] ? JSON.parse(r[k]) : null; return r; };

/** Everything the app shows, in one read. */
export async function loadData(env) {
  const db = env.DB, q = (sql, ...a) => db.prepare(sql).bind(...a);
  const res = await db.batch([
    q('SELECT * FROM accounts ORDER BY is_own DESC, username'), q(`${LATEST} ORDER BY c.published_at DESC`),
    q('SELECT * FROM account_snapshots ORDER BY day'), q('SELECT d.day, d.metric, d.value, d.source FROM account_daily d JOIN accounts a ON a.id = d.account_id AND a.is_own = 1'),
    q('SELECT * FROM categories ORDER BY name'), q('SELECT * FROM audience WHERE day = (SELECT MAX(day) FROM audience)'),
    q('SELECT * FROM trends ORDER BY last_seen_on DESC'), q('SELECT * FROM planner ORDER BY planned_at IS NULL, planned_at, id DESC'),
    q('SELECT * FROM experiments ORDER BY id DESC'), q('SELECT * FROM experiment_items'),
    q("SELECT * FROM recommendations WHERE status IN ('new','done') ORDER BY id DESC LIMIT 60"), q('SELECT * FROM reports ORDER BY period_end DESC, id DESC LIMIT 60'),
    q('SELECT provider, username, expires_at, refreshed_at, status, error FROM connections'), q('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 10'),
    q('SELECT key, value FROM settings'), q("SELECT COALESCE(SUM(cost_usd),0) AS cost, COUNT(*) AS calls FROM ai_usage WHERE at >= strftime('%Y-%m-01','now')"),
    q('SELECT * FROM analyses WHERE id IN (SELECT MAX(id) FROM analyses GROUP BY kind, subject)'), q('SELECT role, content, created_at FROM chat ORDER BY id DESC LIMIT 40'),
  ]);
  const [accounts, content, snapshots, daily, categories, audience, trends, planner, experiments, items, recommendations, reports, connections, syncs, settings, usage, analyses, chat] = res.map(r => r.results);
  const saved = Object.fromEntries(settings.map(s => [s.key, JSON.parse(s.value)])), own = accounts.find(a => a.is_own), series = {}, aud = {};
  for (const d of daily) (series[d.metric] ||= {})[d.day] = d.value;
  for (const a of audience) ((aud[a.kind] ||= {})[a.dimension] ||= []).push({ key: a.key, value: a.value });
  return {
    own, categories, daily: series, dailySource: [...new Set(daily.map(d => d.source))], content: content.filter(c => c.account_id === own.id), snapshots: snapshots.filter(s => s.account_id === own.id),
    audience: { day: audience[0]?.day || null, followers: aud.followers || {}, engaged: aud.engaged || {}, online: aud.online?.hour || [] },
    creators: accounts.filter(a => !a.is_own).map(a => ({ ...a, posts: content.filter(c => c.account_id === a.id), snapshots: snapshots.filter(s => s.account_id === a.id) })),
    trends, planner, experiments: experiments.map(e => ({ ...e, items: items.filter(i => i.experiment_id === e.id) })), recommendations,
    reports: reports.map(r => parse(r, 'data', 'narrative')), connections, syncs: syncs.map(s => parse(s, 'notes')), syncing: !!saved.sync_job,
    settings: { ...DEFAULTS, ...Object.fromEntries(Object.keys(DEFAULTS).filter(k => k in saved).map(k => [k, saved[k]])) },
    ai: { ready: !!env.ANTHROPIC_API_KEY, model: env.CLAUDE_MODEL, cost: usage[0].cost, calls: usage[0].calls, trendsAt: saved.trends_at || null }, oauth: !!(env.IG_APP_ID && env.IG_APP_SECRET),
    analyses: analyses.map(a => parse(a, 'result')), chat: chat.reverse(),
  };
}
/** The same data with calculations applied, for the scheduled job and for Claude. */
export async function loadInsightInput(env) {
  const d = await loadData(env), tz = d.settings.timezone, now = new Date();
  return { ...d, rows: enrich(d.content, { tz, now, categories: d.categories }), today: dayOf(now, tz), now, sync: d.syncs.find(s => s.status !== 'running') };
}
export const tzOf = db => getSetting(db, 'timezone', DEFAULT_TZ);
export { all, one };
