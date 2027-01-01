// Work that happens without anyone asking: alerts, reports, trend scans.
import { all, one, run, getSetting, HttpError } from './util.js';
import { loadInsightInput, DEFAULTS } from './data.js';
import { findAlerts, reportData } from '../shared/insights.js';
import { addDays, dayWeekday, hourOf, monthRange, daysBetween } from '../shared/time.js';
import { syncStep } from './sync.js';
import { reportNarrative, scanTrends } from './ai.js';

const COOLDOWN_DAYS = 14;
export async function refreshAlerts(env, input) {
  const d = input || await loadInsightInput(env), alerts = findAlerts({ ...d, audience: d.audience });
  const since = new Date(Date.now() - COOLDOWN_DAYS * 864e5).toISOString();
  const known = new Set((await all(env.DB, 'SELECT dedupe_key FROM recommendations WHERE created_at > ?', since)).map(r => r.dedupe_key)), fresh = alerts.filter(a => !known.has(a.dedupe_key));
  const live = JSON.stringify(alerts.map(a => a.dedupe_key));
  // An alert whose cause is gone closes itself.
  await run(env.DB, "UPDATE recommendations SET status = 'expired' WHERE status = 'new' AND dedupe_key NOT IN (SELECT value FROM json_each(?))", live);
  if (fresh.length) await run(env.DB, `INSERT INTO recommendations (dedupe_key, title, why, evidence, action, priority, impact, link) SELECT ${['dedupe_key', 'title', 'why', 'evidence', 'action', 'priority', 'impact', 'link'].map(k => `json_extract(value,'$.${k}')`).join(', ')} FROM json_each(?)`, JSON.stringify(fresh));
  return { new: fresh.length, active: alerts.length };
}

export function lastPeriod(kind, today) {
  if (kind === 'weekly') { const end = addDays(today, -dayWeekday(today) - 1); return { start: addDays(end, -6), end }; }
  return monthRange(addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7));
}
export async function makeReport(env, kind, range, { needAi = false } = {}) {
  if (!['weekly', 'monthly'].includes(kind)) throw new HttpError(400, 'Unknown report type.');
  const d = await loadInsightInput(env), r = range || lastPeriod(kind, d.today);
  if (!d.rows.some(p => p.day <= r.end) && !Object.keys(d.daily).length) throw new HttpError(409, 'There is no data for this period yet.');
  const data = reportData({ ...d, kind, ...r, alerts: findAlerts(d) });
  let narrative = null, note = null;
  if (d.ai.ready) try { narrative = await reportNarrative(env, data); } catch (e) { if (needAi) throw e; note = e.message; }
  const row = await one(env.DB, 'INSERT INTO reports (kind, period_start, period_end, data, narrative) VALUES (?,?,?,?,?) ON CONFLICT (kind, period_start) DO UPDATE SET period_end = excluded.period_end, data = excluded.data, narrative = COALESCE(excluded.narrative, narrative), created_at = excluded.created_at RETURNING id', kind, r.start, r.end, JSON.stringify(data), narrative && JSON.stringify(narrative));
  return { id: row.id, note };
}

export async function scheduled(env) {
  const safe = async (name, fn) => { try { await fn(); } catch (e) { console.error(name, e.message); } };
  if (await one(env.DB, 'SELECT 1 AS x FROM connections LIMIT 1')) await safe('sync', () => syncStep(env, 'schedule'));
  const d = await loadInsightInput(env);
  await safe('alerts', () => refreshAlerts(env, d));
  if (hourOf(new Date(), d.settings.timezone) < 6 || d.syncing) return;
  for (const kind of ['weekly', 'monthly']) {
    const r = lastPeriod(kind, d.today);
    if (!d.reports.some(x => x.kind === kind && x.period_start === r.start) && (d.rows.some(p => p.day >= r.start && p.day <= r.end) || d.daily.views?.[r.end] !== undefined)) await safe('report', () => makeReport(env, kind, r));
  }
  const last = await getSetting(env.DB, 'trends_at'), tried = await getSetting(env.DB, 'trends_tried');
  if (d.ai.ready && (await getSetting(env.DB, 'auto_trends', DEFAULTS.auto_trends)) && d.rows.length && (!last || daysBetween(last.slice(0, 10), d.today) >= 3) && tried !== d.today) {
    await run(env.DB, "INSERT OR REPLACE INTO settings VALUES ('trends_tried', ?)", JSON.stringify(d.today)); // one attempt a day
    await safe('trends', () => scanTrends(env));
  }
}
