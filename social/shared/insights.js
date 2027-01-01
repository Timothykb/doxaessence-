// Turns calculations into statements: the morning briefing, alerts and report data.
import { groupBy, ranked, periodTotals, change, period, median, permutationTest, explainPost, comparePeriods, postingGap, trendScore, followerSeries, MATURE_DAYS, pct, times, MIN_BASELINE } from './analytics.js';
import { addDays, daysBetween, dayOf } from './time.js';

const n0 = v => Math.round(v).toLocaleString('en-GB');
const signed = v => `${v >= 0 ? 'up' : 'down'} ${Math.abs(v * 100).toFixed(0)}%`;
const title = p => p.hook || p.topic || `${p.format.toLowerCase()} of ${p.day}`;

/** Answers the morning questions. Each answer says what it is based on, or what is missing. */
export function briefing({ rows, daily, snapshots, trends, planner, today, days = 30 }) {
  const r = period(days, today), now = periodTotals(daily, r.start, r.end), prev = periodTotals(daily, r.prevStart, r.prevEnd);
  const out = [], cats = ranked(groupBy(rows, 'category')), hooks = ranked(groupBy(rows, 'hook')), formats = ranked(groupBy(rows, 'format'));
  const views = now.views, dv = change(now.views, prev.views), di = change(now.interactions, prev.interactions);
  if (views?.total != null) {
    let t = `${n0(views.total)} views in the last ${days} days`;
    t += dv !== null ? `, ${signed(dv)} on the ${days} days before.` : '. There is not enough history yet to compare.';
    if (di !== null && dv !== null && Math.sign(di) !== Math.sign(dv) && Math.abs(di - dv) > 0.1) t += ` Interactions are ${signed(di)}, so ${di > dv ? 'fewer people saw you but they responded more' : 'more people saw you but fewer of them responded'}.`;
    out.push({ q: 'How is the account doing?', a: t, link: 'analytics' });
  } else if (rows.length) {
    const recent = rows.filter(p => p.day >= r.start);
    out.push({ q: 'How is the account doing?', a: `${recent.length} posts in the last ${days} days. Account totals appear once Instagram is connected.`, link: 'settings' });
  }
  const g = [...cats, ...hooks, ...formats].filter(x => x.lift !== null);
  const up = [...g].sort((a, b) => b.lift - a.lift)[0], down = [...g].sort((a, b) => a.lift - b.lift)[0];
  if (up && up.lift >= 1.2) out.push({ q: 'What is working?', a: `${up.name}: a typical post gets ${times(up.lift)} what your other posts get (${up.n} posts, ${up.confidence}).`, link: 'content' });
  if (down && down !== up && down.lift <= 0.8) out.push({ q: 'What is not working?', a: `${down.name}: a typical post gets ${times(down.lift)} what your other posts get (${down.n} posts, ${down.confidence}).`, link: 'content' });
  const star = rows.filter(p => p.multiple !== null && p.day >= addDays(today, -60)).sort((a, b) => b.multiple - a.multiple)[0];
  if (star && star.multiple >= 1.3) {
    const e = explainPost(star);
    out.push({ q: 'What are people responding to?', a: `“${title(star)}” reached ${times(star.multiple)} your typical ${star.performanceBasis}.${e.drivers[0]?.up ? ` ${e.drivers[0].label} were ${times(e.drivers[0].ratio)} your usual rate. ${e.drivers[0].text}` : ''}`, link: `post/${star.id}` });
  }
  const trend = (trends || []).filter(t => ['Emerging', 'Growing'].includes(t.stage) && daysBetween(t.last_seen_on, today) <= 10).map(t => ({ ...t, score: trendScore(t) })).sort((a, b) => b.score - a.score)[0];
  if (trend) out.push({ q: 'What is emerging?', a: `${trend.name} (${trend.stage.toLowerCase()}, score ${trend.score}). ${trend.how_to_use || ''}`.trim(), link: 'trends' });
  out.push({ q: 'What should I post next?', ...nextMove({ rows, planner, cats, hooks, today }) });
  return out;
}

export function nextMove({ rows, planner, cats, hooks, today }) {
  const open = (planner || []).filter(i => !['published', 'review'].includes(i.stage));
  const due = open.filter(i => i.planned_at && i.planned_at.slice(0, 10) === today)[0];
  if (due) return { a: `“${due.title}” is planned for today and is in ${due.stage}.`, link: `plan/${due.id}` };
  const ready = open.find(i => i.stage === 'ready');
  if (ready) return { a: `“${ready.title}” is ready to publish.`, link: `plan/${ready.id}` };
  const best = cats.filter(c => c.lift >= 1.2).sort((a, b) => b.lift - a.lift)[0], hook = hooks.filter(h => h.lift >= 1.1 && h.name !== 'No text hook').sort((a, b) => b.lift - a.lift)[0];
  if (best) return { a: `A ${best.name.toLowerCase()} post${hook ? ` that opens with a ${hook.name.toLowerCase()} hook` : ''}. It is your strongest theme and the last one was ${daysBetween(best.lastDay, today)} days ago.`, link: 'ideas' };
  if (open.length) return { a: `Nothing is scheduled today. ${open.length === 1 ? 'One idea is' : `${open.length} ideas are`} waiting in the pipeline.`, link: 'calendar' };
  return { a: rows.length < MIN_BASELINE ? 'With five or more posts in the system, this becomes a recommendation based on your own results.' : 'No theme stands out yet. Use the next posts to test two different themes on purpose.', link: 'ideas' };
}

/** Alerts. Thresholds are deliberately high, so a normal wobble stays quiet. */
export function findAlerts({ rows, daily, snapshots, trends, creators, audience, sync, connections, today, now = new Date() }) {
  const out = [], add = (key, priority, impact, t, why, evidence, action, link) => out.push({ dedupe_key: key, priority, impact, title: t, why, evidence, action, link });
  const mature = rows.filter(p => p.ageDays >= 2 && p.er !== null);
  const recent = mature.slice(0, 6), before = mature.slice(6, 26);
  if (recent.length === 6 && before.length >= 8) {
    const a = median(recent.map(p => p.er)), b = median(before.map(p => p.er)), p = permutationTest(recent.map(x => x.er), before.map(x => x.er), 2000);
    if (b && a / b < 0.75 && p < 0.1) add('engagement-drop', 'high', 'High', 'Engagement has dropped on your last six posts', 'Instagram shows a post to more people when the first viewers respond.', `Typical engagement rate ${pct(a)} on the last 6 posts, ${pct(b)} on the ${before.length} before.`, 'Compare the last six with your strongest theme and make the next post from that theme.', 'content');
    if (b && a / b > 1.35 && p < 0.1) add('engagement-rise', 'medium', 'Medium', 'People are responding more than before', 'Something in your recent posts is landing better.', `Typical engagement rate ${pct(a)} on the last 6 posts, ${pct(b)} on the ${before.length} before.`, 'Look at what the six have in common and repeat it while it works.', 'content');
  }
  for (const p of rows.filter(x => x.ageDays <= 14 && x.multiple >= 2.5).slice(0, 2)) {
    const e = explainPost(p);
    add(`outlier-${p.id}`, 'high', 'High', `“${title(p).slice(0, 70)}” is doing unusually well`, 'A follow-up works best while people still remember the first one.', `${n0(p.performance)} ${p.performanceBasis} against a typical ${n0(p.typical)} (${times(p.multiple)}).${e.drivers[0]?.up ? ` ${e.drivers[0].label}: ${e.drivers[0].value}, usually ${e.drivers[0].typical}.` : ''}`, 'Make a part two this week, and reply to the comments.', `post/${p.id}`);
  }
  const gap = postingGap(rows), last = rows[0]?.day;
  if (last) {
    const quiet = daysBetween(last, today), limit = Math.max(5, (gap || 3) * 2);
    if (quiet >= limit) add(`quiet-${last}`, quiet >= limit * 2 ? 'high' : 'medium', 'Medium', `No new post for ${quiet} days`, 'Without new posts there is nothing to learn from, and reach falls back.', `Last post on ${last}.${gap ? ` You usually post every ${gap} days.` : ''}`, 'Take the idea that is furthest along in your pipeline and finish that one.', 'calendar');
  }
  const cut = addDays(today, -45);
  for (const c of ranked(groupBy(rows, 'category')).filter(x => x.lift !== null)) {
    const fresh = c.posts.filter(p => p.day >= cut), old = c.posts.filter(p => p.day < cut);
    if (fresh.length >= 3 && old.length >= 3) {
      const r = median(fresh.map(p => p.performance)) / median(old.map(p => p.performance));
      if (r >= 1.5) add(`category-up-${c.name}`, 'medium', 'High', `${c.name} is growing`, 'Interest in this theme is rising with your audience.', `A typical post now gets ${times(r)} what it got before ${cut} (${fresh.length} recent posts, ${old.length} earlier).`, `Plan two more ${c.name.toLowerCase()} posts in the next two weeks.`, 'ideas');
    }
    const idle = daysBetween(c.lastDay, today);
    if (c.lift >= 1.4 && idle >= 21) add(`revisit-${c.name}`, 'medium', 'Medium', `Your ${c.name.toLowerCase()} posts are worth bringing back`, 'This theme did better than the rest and then stopped.', `${times(c.lift)} your other posts over ${c.n} posts (${c.confidence}). Last one ${idle} days ago.`, 'Recreate the best one with a new opening.', `post/${[...c.posts].sort((a, b) => b.performance - a.performance)[0].id}`);
  }
  const g = daily.follows || {}, l = daily.unfollows || {}, net = Object.fromEntries(Object.keys(g).filter(d => l[d] !== undefined).map(d => [d, g[d] - l[d]]));
  const w = period(14, today), tn = periodTotals({ net }, w.start, w.end).net, tp = periodTotals({ net }, w.prevStart, w.prevEnd).net;
  if (tn?.days >= 12 && tp?.days >= 12 && tp.total >= 20 && tn.total < tp.total * 0.6) add('followers-slow', 'medium', 'Medium', 'Follower growth has slowed', 'New followers usually come from posts that are shared outside your own circle.', `${n0(tn.total)} net new followers in 14 days, ${n0(tp.total)} in the 14 days before.`, 'Make the next post one that someone would send to a friend.', 'analytics');
  for (const t of (trends || []).filter(x => !x.archived && ['Emerging', 'Growing'].includes(x.stage) && x.relevance >= 75 && daysBetween(x.discovered_on, today) <= 7).slice(0, 2)) add(`trend-${t.id}`, 'medium', 'Medium', `Trend that fits you: ${t.name}`, t.why || 'It fits your themes and is not crowded yet.', `${t.stage}, relevance ${t.relevance} of 100, found on ${t.discovered_on}${t.source_title ? ` via ${t.source_title}` : ''}.`, t.content_idea || t.how_to_use || 'Decide this week whether you have something of your own to add.', 'trends');
  for (const c of creators || []) {
    const m = median(c.posts.map(p => p.views ?? p.likes)), hit = c.posts.find(p => (new Date(now) - new Date(p.published_at)) / 864e5 <= 14 && m && (p.views ?? p.likes) >= 3 * m);
    if (c.posts.length >= 8 && hit) add(`creator-${hit.id}`, 'low', 'Low', `@${c.username} has a post far above their normal`, 'A jump like this often points to a format or subject with momentum.', `${n0(hit.views ?? hit.likes)} ${hit.views != null ? 'views' : 'likes'} against their typical ${n0(m)}: “${(hit.hook || '').slice(0, 80)}”.`, 'Look at the structure, and ask what your own version would say.', 'creators');
  }
  const online = audience?.online || [];
  if (online.length >= 12 && rows.length >= 8) {
    const peak = [...online].sort((a, b) => b.value - a.value).slice(0, 4).map(x => Number(x.key)), at = rows.slice(0, 12).filter(p => peak.some(h => Math.abs(h - p.hour) <= 1)).length;
    if (at <= 3) add('posting-time', 'low', 'Low', 'You often post when fewer followers are online', 'Early responses come from followers who see it straight away.', `Most followers are online around ${peak.sort((a, b) => a - b).map(h => `${h}:00`).join(', ')}. ${at} of your last ${Math.min(12, rows.length)} posts went out near those hours.`, 'Test one of those hours for four posts as an experiment.', 'experiments');
  }
  for (const c of connections || []) {
    if (c.status === 'error') add(`connection-${c.provider}`, 'high', 'High', `The ${c.provider === 'instagram' ? 'Instagram' : 'Facebook'} connection stopped working`, 'New numbers are not coming in.', c.error || 'The token was rejected.', 'Reconnect it in Settings.', 'settings');
    else if (c.expires_at && (new Date(c.expires_at) - new Date(now)) / 864e5 < 7) add(`expiring-${c.provider}`, 'high', 'High', `The ${c.provider === 'instagram' ? 'Instagram' : 'Facebook'} connection expires soon`, 'After that, new numbers stop coming in.', `Expires on ${dayOf(c.expires_at)}.`, 'Reconnect it in Settings.', 'settings');
  }
  if (sync?.status === 'failed') add(`sync-${dayOf(sync.started_at)}`, 'high', 'Medium', 'The last update from Instagram failed', 'The dashboard shows older numbers until an update succeeds.', sync.error || 'Unknown error', 'Press Update now. If it fails again, reconnect in Settings.', 'settings');
  const order = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => order[a.priority] - order[b.priority]);
}

/** Report figures. The written part is added by Claude when it is connected; these stand on their own. */
export function reportData({ kind, start, end, rows, daily, snapshots, trends, creators, alerts }) {
  const len = daysBetween(start, end) + 1, prev = { start: addDays(start, -len), end: addDays(start, -1) };
  const c = comparePeriods({ rows, daily, snapshots, a: prev, b: { start, end } });
  const brief = p => ({ id: p.id, title: title(p), day: p.day, format: p.format, category: p.category, performance: p.performance, basis: p.performanceBasis, multiple: p.multiple, er: p.er, early: p.ageDays < MATURE_DAYS, why: explainPost(p).headline });
  const posts = c.posts.b.posts.filter(p => p.performance !== null).sort((a, b) => b.performance - a.performance);
  const byCat = {}; for (const p of posts) if (p.category) (byCat[p.category] ||= []).push(p.performance);
  const metrics = {};
  for (const m of new Set([...Object.keys(c.totals.a), ...Object.keys(c.totals.b)])) metrics[m] = { now: c.totals.b[m], before: c.totals.a[m], change: change(c.totals.b[m], c.totals.a[m]) };
  const NAMES = { views: 'Views', reach: 'Reach', interactions: 'Interactions', shares: 'Shares', saves: 'Saves', comments: 'Comments', likes: 'Likes', follows: 'New followers' };
  const moved = Object.entries(metrics).filter(([k, v]) => NAMES[k] && v.change !== null && Math.abs(v.change) >= 0.1).map(([k, v]) => ({ name: NAMES[k], change: v.change })).sort((a, b) => b.change - a.change);
  const up = moved[0]?.change > 0 ? moved[0] : null, down = moved.at(-1)?.change < 0 ? moved.at(-1) : null;
  return {
    kind, start, end, previous: prev, metrics, net: c.net, postCount: { now: c.posts.b.count, before: c.posts.a.count }, er: { now: c.posts.b.er, before: c.posts.a.er },
    best: posts[0] ? brief(posts[0]) : null, worst: posts.length > 1 ? brief(posts.at(-1)) : null, top: posts.slice(0, 5).map(brief),
    strongest: Object.entries(byCat).map(([name, v]) => ({ name, n: v.length, value: median(v) })).sort((a, b) => b.value - a.value)[0] || null,
    improvement: up, problem: down, mix: c.mix,
    trends: (trends || []).filter(t => !t.archived && t.last_seen_on >= addDays(start, -7)).map(t => ({ name: t.name, stage: t.stage, score: trendScore(t) })).sort((a, b) => b.score - a.score).slice(0, 3),
    creators: (creators || []).map(x => ({ username: x.username, posts: x.posts.filter(p => p.published_at.slice(0, 10) >= start && p.published_at.slice(0, 10) <= end).length })),
    actions: (alerts || []).slice(0, 3).map(a => ({ title: a.title, action: a.action })),
  };
}
export { followerSeries };
