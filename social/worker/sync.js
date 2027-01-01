// A full update runs in stages. Each call does a bounded amount of work and continues where the last one stopped.
import { MetaError, BudgetSpent, connection, ownConnection, refreshToken, mapMedia, mediaInsights, dayInsights, audienceInsights, onlineFollowers, discover } from './instagram.js';
import { all, one, run, getSetting, setSetting, nowIso, HttpError } from './util.js';
import { dayOf, addDays, dayStart, DEFAULT_TZ } from '../shared/time.js';
import { guessCategory, firstLine, guessHookType } from '../shared/classify.js';

const BACKFILL_DAYS = 90, FRESH_HOURS = 6;
const STAGES = ['profile', 'media', 'daily', 'insights', 'audience', 'creators'];

export async function upsertContent(db, accountId, items, source, day) {
  if (!items.length) return;
  const cats = await all(db, 'SELECT * FROM categories');
  const rows = items.map(m => { const hook = m.hook || firstLine(m.caption); return { ...m, hook, hook_type: guessHookType(hook), category_id: m.category_id ?? guessCategory(m.caption, cats), label_source: m.category_id ? 'manual' : 'rule' }; });
  const data = JSON.stringify(rows), v = k => `json_extract(value,'$.${k}')`;
  await db.batch([
    // An imported post that the API now returns is the same post: adopt it instead of doubling it.
    db.prepare(`UPDATE content SET external_id = (SELECT ${v('external_id')} FROM json_each(?1) WHERE ${v('permalink')} = content.permalink), source = ?2
      WHERE account_id = ?3 AND source IN ('import','manual') AND ?2 = 'api' AND permalink IN (SELECT ${v('permalink')} FROM json_each(?1))
      AND NOT EXISTS (SELECT 1 FROM content c2 JOIN json_each(?1) j ON c2.external_id = json_extract(j.value,'$.external_id') WHERE c2.account_id = ?3 AND json_extract(j.value,'$.permalink') = content.permalink)`).bind(data, source, accountId),
    db.prepare(`INSERT INTO content (account_id, external_id, published_at, format, caption, hook, hook_type, topic, permalink, thumbnail_url, duration_sec, category_id, label_source, source)
      SELECT ?2, ${v('external_id')}, ${v('published_at')}, ${v('format')}, COALESCE(${v('caption')},''), ${v('hook')}, ${v('hook_type')}, ${v('topic')}, ${v('permalink')}, ${v('thumbnail_url')}, ${v('duration_sec')}, ${v('category_id')}, ${v('label_source')}, ?3 FROM json_each(?1) WHERE true
      ON CONFLICT (account_id, external_id) DO UPDATE SET caption = excluded.caption, permalink = COALESCE(excluded.permalink, permalink), thumbnail_url = COALESCE(excluded.thumbnail_url, thumbnail_url), duration_sec = COALESCE(excluded.duration_sec, duration_sec),
        hook = CASE WHEN label_source = 'rule' THEN excluded.hook ELSE hook END, hook_type = CASE WHEN label_source = 'rule' THEN excluded.hook_type ELSE hook_type END, category_id = CASE WHEN label_source = 'rule' THEN excluded.category_id ELSE category_id END`).bind(data, accountId, source),
  ]);
  const withNumbers = rows.filter(r => ['views', 'reach', 'likes', 'comments', 'shares', 'saves', 'interactions', 'avg_watch_sec', 'follows'].some(k => r[k] != null));
  if (withNumbers.length) await saveMetrics(db, accountId, withNumbers, source, day);
}
const M = ['views', 'reach', 'likes', 'comments', 'shares', 'saves', 'interactions', 'avg_watch_sec', 'skip_rate', 'follows', 'profile_visits'];
/** Adds today's row, filling fields we did not receive from the newest earlier row. Unchanged numbers add nothing. */
export async function saveMetrics(db, accountId, rows, source, day) {
  const last = `SELECT m.* FROM content_metrics m WHERE m.content_id = c.id ORDER BY m.day DESC LIMIT 1`;
  const pick = m => `COALESCE(json_extract(j.value,'$.${m}'), (SELECT ${m} FROM content_metrics m WHERE m.content_id = c.id ORDER BY m.day DESC LIMIT 1))`;
  await run(db, `INSERT INTO content_metrics (content_id, day, ${M.join(', ')}, source)
    SELECT c.id, ?2, ${M.map(pick).join(', ')}, ?3 FROM json_each(?1) j JOIN content c ON c.account_id = ?4 AND c.external_id = json_extract(j.value,'$.external_id')
    WHERE NOT EXISTS (SELECT 1 FROM (${last}) l WHERE ${M.map(m => `(json_extract(j.value,'$.${m}') IS NULL OR json_extract(j.value,'$.${m}') IS l.${m})`).join(' AND ')})
    ON CONFLICT (content_id, day) DO UPDATE SET ${M.map(m => `${m} = excluded.${m}`).join(', ')}, source = excluded.source`, JSON.stringify(rows), day, source, accountId);
}
export const saveDaily = (db, accountId, rows, source) => run(db, `INSERT INTO account_daily (account_id, day, metric, value, source, synced_at)
  SELECT ?2, json_extract(value,'$.day'), json_extract(value,'$.metric'), json_extract(value,'$.value'), ?3, ?4 FROM json_each(?1) WHERE true
  ON CONFLICT (account_id, metric, day) DO UPDATE SET value = excluded.value, source = excluded.source, synced_at = excluded.synced_at`, JSON.stringify(rows), accountId, source, nowIso());
export const saveSnapshot = (db, id, day, f, g, m, source) => run(db, 'INSERT INTO account_snapshots VALUES (?,?,?,?,?,?) ON CONFLICT (account_id, day) DO UPDATE SET followers = COALESCE(excluded.followers, followers), following = COALESCE(excluded.following, following), media_count = COALESCE(excluded.media_count, media_count), source = excluded.source', id, day, f ?? null, g ?? null, m ?? null, source);

const stages = {
  async profile({ env, db, c, own, today }) {
    await refreshToken(env, c);
    const p = await c.api.get(c.external_id, { fields: 'username,name,biography,website,profile_picture_url,followers_count,follows_count,media_count' });
    await run(db, 'UPDATE accounts SET external_id = ?, name = ?, bio = ?, website = ?, picture_url = ?, synced_at = ?, sync_error = NULL WHERE id = ?', c.external_id, p.name || null, p.biography || null, p.website || null, p.profile_picture_url || null, nowIso(), own.id);
    await saveSnapshot(db, own.id, today, p.followers_count, p.follows_count, p.media_count, 'api');
    return true;
  },
  async media({ db, c, own, today, state }) {
    const complete = await getSetting(db, 'media_backfilled', false);
    for (;;) {
      if (c.api.budget.left < 1) return false;
      const r = await c.api.get(`${c.external_id}/media`, { fields: 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count', limit: 50, after: state.after });
      await upsertContent(db, own.id, (r.data || []).map(mapMedia), 'api', today);
      state.after = r.paging?.next ? r.paging.cursors?.after : null;
      if (complete || !state.after) { state.after = null; await setSetting(db, 'media_backfilled', true); return true; }
    }
  },
  async daily({ db, c, own, today, tz, retired, state, notes }) {
    const have = new Set((await all(db, "SELECT day FROM account_daily WHERE account_id = ? AND metric = 'views' AND source = 'api'", own.id)).map(r => r.day));
    state.days ||= Array.from({ length: BACKFILL_DAYS }, (_, i) => addDays(today, -i)).filter((d, i) => i <= 2 || !have.has(d));
    while (state.days.length) {
      if (c.api.budget.left < 3) return false;
      const d = state.days[0], rows = [];
      try { const r = await dayInsights(c.api, c.external_id, Math.floor(dayStart(d, tz) / 1000), Math.floor(dayStart(addDays(d, 1), tz) / 1000), retired); for (const [metric, value] of Object.entries(r)) rows.push({ day: d, metric, value }); }
      catch (e) { if (!(e instanceof MetaError) || e.code !== 100) throw e; notes.push(`Daily figures before ${addDays(d, 1)} are not available: ${e.message}`); state.days = []; return true; }
      if (rows.length) await saveDaily(db, own.id, rows, 'api');
      state.days.shift();
    }
    return true;
  },
  async insights({ db, c, own, today, retired }) {
    // Recent posts on every update, older ones once a week.
    const due = await all(db, `SELECT id, external_id, format FROM content WHERE account_id = ?1 AND source = 'api' AND (metrics_synced_at IS NULL OR metrics_synced_at < CASE WHEN published_at > ?2 THEN ?3 ELSE ?4 END) ORDER BY metrics_synced_at IS NOT NULL, published_at DESC LIMIT 200`,
      own.id, new Date(Date.now() - 30 * 864e5).toISOString(), new Date(Date.now() - 2 * 36e5).toISOString(), new Date(Date.now() - 6.5 * 864e5).toISOString());
    const done = []; let finished = true, stop = null;
    for (const m of due) {
      if (c.api.budget.left < 1) { finished = false; break; }
      try { done.push({ id: m.id, external_id: m.external_id, error: null, ...await mediaInsights(c.api, m, retired) }); }
      catch (e) {
        if (e instanceof BudgetSpent) { finished = false; break; }
        if (!(e instanceof MetaError) || e.auth || e.limited || !e.code) { stop = e; break; }
        done.push({ id: m.id, external_id: m.external_id, error: e.message }); // e.g. published before the account became professional
      }
    }
    if (done.length) {
      const good = done.filter(d => !d.error); if (good.length) await saveMetrics(db, own.id, good, 'api', today);
      await run(db, "UPDATE content SET metrics_synced_at = ?2, metrics_error = (SELECT json_extract(value,'$.error') FROM json_each(?1) WHERE json_extract(value,'$.id') = content.id) WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(?1))", JSON.stringify(done), nowIso());
    }
    if (stop) throw stop;
    return finished;
  },
  async audience({ db, c, own, today, tz, notes }) {
    const last = await one(db, 'SELECT MAX(day) AS day FROM audience WHERE account_id = ?', own.id);
    if (last.day && last.day > addDays(today, -7)) return true;
    if (c.api.budget.left < 9) return false;
    const rows = [], soft = async fn => { try { await fn(); } catch (e) { if (!(e instanceof MetaError) || e.auth || e.limited) throw e; if (!notes.some(n => n.startsWith('Audience'))) notes.push(`Audience data is not available: ${e.message}`); } };
    for (const [kind, metric] of [['followers', 'follower_demographics'], ['engaged', 'engaged_audience_demographics']]) for (const dim of ['age', 'gender', 'country', 'city'])
      await soft(async () => { for (const r of await audienceInsights(c.api, c.external_id, metric, dim)) rows.push({ kind, dimension: dim, ...r }); });
    await soft(async () => {
      const days = await onlineFollowers(c.api, c.external_id, Math.floor(dayStart(addDays(today, -8), tz) / 1000), Math.floor(dayStart(addDays(today, -1), tz) / 1000)), by = {};
      // Meta reports these hours in Pacific time; convert each to the local hour.
      for (const d of days) for (const [h, v] of Object.entries(d.value)) { const local = (Number(h) + offset('America/Los_Angeles', tz)) % 24; (by[local] ||= []).push(v); }
      for (const [h, v] of Object.entries(by)) rows.push({ kind: 'online', dimension: 'hour', key: h, value: v.reduce((a, b) => a + b, 0) / v.length });
    });
    if (rows.length) await run(db, `INSERT OR REPLACE INTO audience SELECT ?2, ?3, json_extract(value,'$.kind'), json_extract(value,'$.dimension'), json_extract(value,'$.key'), json_extract(value,'$.value') FROM json_each(?1)`, JSON.stringify(rows), own.id, today);
    return true;
  },
  async creators({ env, db, c, today, state }) {
    const list = await all(db, "SELECT * FROM accounts WHERE is_own = 0 AND platform = 'instagram'");
    if (!list.length) return true;
    const fb = await connection(env, 'facebook', c.api.budget);
    if (!fb) return true;
    state.creators ||= list.map(x => x.id);
    while (state.creators.length) {
      if (c.api.budget.left < 1) return false;
      const a = list.find(x => x.id === state.creators[0]);
      if (a) await syncCreator(db, fb, a, today);
      state.creators.shift();
    }
    return true;
  },
};
const offset = (from, to) => { const h = tz => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', day: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, Number(x.value)])); return p.hour; }; return (h(to) - h(from) + 24) % 24; };

export async function syncCreator(db, fb, a, today) {
  try {
    const d = await discover(fb.api, fb.external_id, a.username);
    await run(db, 'UPDATE accounts SET external_id = ?, name = ?, bio = ?, website = ?, picture_url = ?, synced_at = ?, sync_error = NULL WHERE id = ?', d.id, d.name || null, d.biography || null, d.website || null, d.profile_picture_url || null, nowIso(), a.id);
    await saveSnapshot(db, a.id, today, d.followers_count, d.follows_count, d.media_count, 'api');
    await upsertContent(db, a.id, (d.media?.data || []).map(mapMedia), 'api', today);
  } catch (e) {
    if (!(e instanceof MetaError) || e.auth || e.limited) throw e;
    await run(db, 'UPDATE accounts SET sync_error = ? WHERE id = ?', `Instagram gives no public data for this account (${e.message})`, a.id);
  }
}

/** Returns { done, stage }. Call again while done is false. */
export async function syncStep(env, trigger) {
  const db = env.DB;
  const lease = Date.now() + 120000;
  await run(db, "INSERT OR IGNORE INTO settings (key, value) VALUES ('sync_lease', '0')");
  if (!(await run(db, "UPDATE settings SET value = ? WHERE key = 'sync_lease' AND CAST(value AS INTEGER) < ?", String(lease), Date.now())).meta.changes) return { done: false, busy: true };
  const budget = { left: 40 }; let job = null;
  try {
    const c = await ownConnection(env, budget);
    if (!c) throw new HttpError(409, 'Instagram is not connected yet. Connect it in Settings.');
    job = await getSetting(db, 'sync_job');
    if (!job) {
      if (trigger === 'schedule') {
        const last = await one(db, "SELECT started_at FROM sync_runs WHERE status = 'ok' ORDER BY id DESC LIMIT 1");
        if (last && Date.now() - Date.parse(last.started_at) < FRESH_HOURS * 36e5) return { done: true, skipped: true };
      }
      job = { stage: 0, state: {}, notes: [], retired: [], run: (await run(db, "INSERT INTO sync_runs (started_at, status, trigger, stage) VALUES (?, 'running', ?, 'profile')", nowIso(), trigger)).meta.last_row_id };
    }
    const tz = await getSetting(db, 'timezone', DEFAULT_TZ), retired = new Set(job.retired);
    const ctx = { env, db, c, tz, today: dayOf(new Date(), tz), own: await one(db, 'SELECT * FROM accounts WHERE is_own = 1'), retired, notes: job.notes, state: job.state };
    try { while (job.stage < STAGES.length && await stages[STAGES[job.stage]](ctx)) { job.stage++; job.state = ctx.state = {}; } }
    catch (e) { if (!(e instanceof BudgetSpent)) throw e; }
    job.retired = [...retired];
    const done = job.stage >= STAGES.length, notes = [...job.notes, ...(retired.size ? [`Instagram no longer provides: ${job.retired.join(', ')}`] : [])];
    await run(db, 'UPDATE sync_runs SET status = ?, stage = ?, calls = calls + ?, notes = ?, finished_at = ? WHERE id = ?', done ? 'ok' : 'running', STAGES[job.stage] || 'complete', 40 - budget.left, JSON.stringify(notes), done ? nowIso() : null, job.run);
    if (done) { await run(db, "DELETE FROM settings WHERE key = 'sync_job'"); await run(db, "UPDATE connections SET status = 'ok', error = NULL"); }
    else await setSetting(db, 'sync_job', job);
    return { done, stage: STAGES[job.stage] || 'complete', step: job.stage, steps: STAGES.length };
  } catch (e) {
    if (job) {
      if (e instanceof MetaError && e.limited) { await setSetting(db, 'sync_job', job); await run(db, "UPDATE sync_runs SET status = 'paused', calls = calls + ?, error = ? WHERE id = ?", 40 - budget.left, 'Instagram’s hourly limit is reached. The update continues within the hour.', job.run); return { done: true, paused: true }; }
      await run(db, "DELETE FROM settings WHERE key = 'sync_job'");
      await run(db, "UPDATE sync_runs SET status = 'failed', finished_at = ?, calls = calls + ?, error = ? WHERE id = ?", nowIso(), 40 - budget.left, e.message, job.run);
      if (e instanceof MetaError && e.auth) await run(db, "UPDATE connections SET status = 'error', error = ?", e.message);
    }
    if (e instanceof MetaError) throw new HttpError(502, `Instagram: ${e.message}`);
    throw e;
  } finally { await run(db, "UPDATE settings SET value = '0' WHERE key = 'sync_lease'"); }
}
