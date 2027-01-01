// Every calculation in the app. Pure functions: the browser, the scheduled job and the tests use the same code.
import { dayOf, hourOf, weekdayOf, addDays, daysBetween, listDays, WEEKDAY_NAMES, DEFAULT_TZ } from './time.js';

export const MIN_GROUP = 3;      // below this, a group is never ranked
export const SOLID_GROUP = 8;
export const MIN_BASELINE = 5;   // posts needed before "x times typical" means anything
export const MATURE_DAYS = 7;    // younger posts are still collecting views

const num = v => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
export const sum = a => a.reduce((x, y) => x + y, 0);
export function median(values) {
  const v = values.filter(x => x !== null && x !== undefined).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
export const ratio = (a, b) => (a === null || a === undefined || !b ? null : a / b);
export const confidence = n => (n < MIN_GROUP ? 'too few posts' : n < SOLID_GROUP ? 'early signal' : 'solid');

/** Interactions: Instagram's own total when present, otherwise the sum of the parts we have. */
export function interactionsOf(p) {
  if (num(p.interactions) !== null) return num(p.interactions);
  if (num(p.likes) === null) return null; // hidden likes: comments alone would look like a bad post
  const parts = [p.likes, p.comments, p.shares, p.saves].map(num).filter(x => x !== null);
  return parts.length ? sum(parts) : null;
}

export function lengthBucket(s) {
  if (!num(s)) return null;
  return s < 15 ? 'Under 15 s' : s < 30 ? '15–29 s' : s < 60 ? '30–59 s' : s < 90 ? '60–89 s' : '90 s and longer';
}
export const dayPart = h => `${String(Math.floor(h / 3) * 3).padStart(2, '0')}:00–${String((Math.floor(h / 3) * 3 + 3) % 24).padStart(2, '0')}:00`;

/** Adds rates and the multiple against Timothy's own typical post in the same format. */
export function enrich(content, { tz = DEFAULT_TZ, now = new Date(), categories = [] } = {}) {
  const names = new Map(categories.map(c => [c.id, c.name]));
  const rows = content.map(p => {
    const interactions = interactionsOf(p), reach = num(p.reach), views = num(p.views);
    const base = reach || views;
    return {
      ...p, interactions, day: dayOf(p.published_at, tz), hour: hourOf(p.published_at, tz), weekday: weekdayOf(p.published_at, tz),
      ageDays: (new Date(now) - new Date(p.published_at)) / 864e5,
      audienceSeen: base, rateBasis: reach ? 'reach' : views ? 'views' : null,
      er: ratio(interactions, base), shareRate: ratio(num(p.shares), base), saveRate: ratio(num(p.saves), base),
      commentRate: ratio(num(p.comments), base), likeRate: ratio(num(p.likes), base), followRate: ratio(num(p.follows), base),
      watchRatio: ratio(num(p.avg_watch_sec), num(p.duration_sec)),
      performance: views ?? reach ?? interactions,
      performanceBasis: views !== null ? 'views' : reach !== null ? 'reach' : interactions !== null ? 'interactions' : null,
      category: names.get(p.category_id) || null, lengthBucket: p.format === 'REEL' ? lengthBucket(p.duration_sec) : null,
    };
  });
  for (const p of rows) {
    const peers = rows.filter(q => q !== p && q.performance !== null && q.performanceBasis === p.performanceBasis && q.ageDays >= MATURE_DAYS);
    const same = peers.filter(q => q.format === p.format);
    const pool = same.length >= MIN_BASELINE ? same : peers.length >= MIN_BASELINE ? peers : null;
    p.typical = pool ? median(pool.map(q => q.performance)) : null;
    p.typicalBasis = pool ? (pool === same ? `your other ${formatName(p.format)}` : 'all your other posts') : null;
    p.multiple = ratio(p.performance, p.typical);
    p.baseline = pool && Object.fromEntries(['er', 'shareRate', 'saveRate', 'commentRate', 'likeRate', 'followRate', 'watchRatio', 'skip_rate'].map(k => [k, median(pool.map(q => q[k]))]));
  }
  return rows.sort((a, b) => b.published_at.localeCompare(a.published_at));
}
export const formatName = f => ({ REEL: 'Reels', VIDEO: 'videos', IMAGE: 'photos', CAROUSEL: 'carousels', STORY: 'Stories' }[f] || 'posts');

export const DIMENSIONS = {
  category: { label: 'Category', key: p => p.category },
  format: { label: 'Format', key: p => ({ REEL: 'Reel', VIDEO: 'Video', IMAGE: 'Photo', CAROUSEL: 'Carousel', STORY: 'Story' }[p.format] || p.format) },
  hook: { label: 'Hook type', key: p => p.hook_type },
  length: { label: 'Reel length', key: p => p.lengthBucket },
  weekday: { label: 'Posting day', key: p => WEEKDAY_NAMES[p.weekday] },
  time: { label: 'Posting time', key: p => dayPart(p.hour) },
  topic: { label: 'Topic', key: p => p.topic },
};

/** Groups mature posts on one characteristic. `lift` compares each group with the median of all the other posts. */
export function groupBy(rows, dimension, metric = 'performance') {
  const key = DIMENSIONS[dimension].key;
  const pool = rows.filter(p => p.ageDays >= MATURE_DAYS && key(p) && p[metric] !== null);
  const groups = new Map();
  for (const p of pool) groups.set(key(p), [...(groups.get(key(p)) || []), p]);
  return [...groups].map(([name, posts]) => {
    const rest = pool.filter(p => key(p) !== name);
    const value = median(posts.map(p => p[metric]));
    return {
      name, n: posts.length, value, lift: rest.length >= MIN_GROUP ? ratio(value, median(rest.map(p => p[metric]))) : null,
      confidence: confidence(posts.length), posts,
      er: median(posts.map(p => p.er)), shareRate: median(posts.map(p => p.shareRate)), saveRate: median(posts.map(p => p.saveRate)), commentRate: median(posts.map(p => p.commentRate)),
      lastDay: posts.map(p => p.day).sort().at(-1),
    };
  }).sort((a, b) => (b.n >= MIN_GROUP) - (a.n >= MIN_GROUP) || b.value - a.value);
}
export const ranked = groups => groups.filter(g => g.n >= MIN_GROUP);

const pct = v => `${(v * 100).toFixed(v < 0.0995 ? 1 : 0)}%`;
const times = v => `${v.toFixed(1)}×`;

/** Why a post did what it did: only statements that the numbers support. */
export function explainPost(p) {
  if (p.performance === null) return { status: 'no-data', headline: 'No performance data yet', drivers: [], repeat: [], change: [] };
  const drivers = [];
  if (p.baseline) for (const [k, label, good, bad] of [
    ['shareRate', 'Shares', 'People passed it on, which puts it in front of non-followers.', 'Few people passed it on, which limits reach beyond your followers.'],
    ['saveRate', 'Saves', 'People wanted to come back to it.', 'Little reason to keep it for later.'],
    ['commentRate', 'Comments', 'It gave people something to respond to.', 'It was watched more than it was discussed.'],
    ['likeRate', 'Likes', 'Easy agreement: it resonated quickly.', 'Fewer people than usual acted on it.'],
    ['followRate', 'New follows', 'It turned viewers into followers.', 'Viewers did not become followers.'],
    ['watchRatio', 'Watched part', 'People stayed longer than they usually do.', 'People left earlier than they usually do.'],
  ]) {
    const r = ratio(p[k], p.baseline[k]);
    if (r !== null && (r >= 1.3 || r <= 0.7)) drivers.push({ key: k, label, value: pct(p[k]), typical: pct(p.baseline[k]), ratio: r, up: r > 1, text: r > 1 ? good : bad });
  }
  if (p.baseline && p.skip_rate !== null && p.skip_rate !== undefined && p.baseline.skip_rate) {
    const r = p.skip_rate / p.baseline.skip_rate;
    if (r <= 0.8 || r >= 1.25) drivers.push({ key: 'skip_rate', label: 'Skipped in first seconds', value: `${p.skip_rate.toFixed(0)}%`, typical: `${p.baseline.skip_rate.toFixed(0)}%`, ratio: r, up: r < 1, text: r < 1 ? 'The opening held attention better than usual.' : 'The opening lost more people than usual.' });
  }
  drivers.sort((a, b) => Math.abs(Math.log(b.ratio || 0.01)) - Math.abs(Math.log(a.ratio || 0.01)));
  const ups = drivers.filter(d => d.up), downs = drivers.filter(d => !d.up), m = p.multiple;
  const young = p.ageDays < MATURE_DAYS;
  let headline;
  if (m === null) headline = `Not enough posts to compare yet (${MIN_BASELINE} needed)`;
  else if (m >= 1.3) headline = ups.length ? `Above typical, with stronger ${ups.slice(0, 2).map(d => d.label.toLowerCase()).join(' and ')}` : 'Above typical reach, with normal engagement';
  else if (m <= 0.7) headline = ups.length ? `Small audience, but stronger ${ups[0].label.toLowerCase()} from those who saw it` : downs.length ? `Below typical, with weaker ${downs[0].label.toLowerCase()}` : 'Below typical reach, with normal engagement';
  else headline = ups.length ? `Typical reach, stronger ${ups[0].label.toLowerCase()}` : downs.length ? `Typical reach, weaker ${downs[0].label.toLowerCase()}` : 'In line with what you usually get';
  const repeat = [], change = [];
  if (m !== null && m >= 1.3) {
    if (p.category) repeat.push(`Make another ${p.category.toLowerCase()} post`);
    if (p.hook_type && p.hook_type !== 'No text hook') repeat.push(`Open with a ${p.hook_type.toLowerCase()} hook again`);
  }
  if (ups.some(d => d.key === 'shareRate')) repeat.push('Keep the message something people want to send to a friend');
  if (ups.some(d => d.key === 'commentRate')) repeat.push('Keep the prompt that started the conversation');
  if (m !== null && m <= 0.7 && ups.length) change.push('Reuse the message with a new opening: the content worked for those who saw it');
  if (downs.some(d => d.key === 'commentRate')) change.push('End on one specific question');
  if (downs.some(d => d.key === 'watchRatio' || d.key === 'skip_rate')) change.push('Start with the point, and cut the build-up');
  if (downs.some(d => d.key === 'shareRate')) change.push('Give it one line a viewer would want to pass on');
  return { status: young ? 'early' : 'ready', headline, multiple: m, drivers, repeat, change, young };
}

/** Daily totals in a period, with how many days actually have data. */
export function periodTotals(daily, start, end) {
  const days = listDays(start, end), out = {};
  for (const [metric, series] of Object.entries(daily)) {
    const hit = days.filter(d => series[d] !== undefined);
    out[metric] = { total: hit.length ? sum(hit.map(d => series[d])) : null, days: hit.length, of: days.length };
  }
  return out;
}

/** Change only when both periods are comparably covered. */
export function change(now, before) {
  if (!now || !before || now.total === null || before.total === null || !before.total) return null;
  if (now.days / now.of < 0.8 || before.days / before.of < 0.8) return null;
  return now.total / now.days / (before.total / before.days) - 1;
}

/**
 * Follower counts per day. Real counts come from snapshots; days before the first snapshot are
 * worked back from daily follows minus unfollows and are marked as derived.
 */
export function followerSeries(snapshots, daily) {
  const out = {};
  for (const s of snapshots) if (s.followers !== null) out[s.day] = { value: s.followers, derived: false };
  const first = Object.keys(out).sort()[0];
  if (!first) return out;
  const g = daily.follows || {}, l = daily.unfollows || {};
  let value = out[first].value;
  for (let d = first; g[d] !== undefined && l[d] !== undefined; d = addDays(d, -1)) {
    value -= g[d] - l[d];
    out[addDays(d, -1)] = { value, derived: true };
  }
  return out;
}

export function period(length, today) {
  const end = length === 1 ? today : addDays(today, -1); // today is incomplete, so longer periods end yesterday
  const start = addDays(end, 1 - length);
  return { start, end, prevStart: addDays(start, -length), prevEnd: addDays(start, -1) };
}

export function comparePeriods({ rows, daily, snapshots, a, b }) {
  const ta = periodTotals(daily, a.start, a.end), tb = periodTotals(daily, b.start, b.end);
  const inside = (p, r) => p.day >= r.start && p.day <= r.end;
  const side = r => {
    const posts = rows.filter(p => inside(p, r));
    return { posts, count: posts.length, er: median(posts.map(p => p.er)), views: median(posts.map(p => p.performance)) };
  };
  const pa = side(a), pb = side(b), mix = {};
  for (const [k, s] of [['a', pa], ['b', pb]]) for (const p of s.posts) if (p.category) (mix[p.category] ||= { a: 0, b: 0 })[k]++;
  const series = followerSeries(snapshots, daily);
  const net = r => { const s = series[addDays(r.start, -1)] ?? series[r.start], e = series[r.end]; return s && e ? e.value - s.value : null; };
  return {
    totals: { a: ta, b: tb }, posts: { a: pa, b: pb }, net: { a: net(a), b: net(b) },
    contributors: [...pb.posts].filter(p => p.performance !== null).sort((x, y) => y.performance - x.performance).slice(0, 3),
    mix: Object.entries(mix).map(([name, v]) => ({ name, ...v, diff: v.b - v.a })).filter(x => x.diff).sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff)),
  };
}

export function spearman(pairs) {
  const p = pairs.filter(([a, b]) => a !== null && a !== undefined && b !== null && b !== undefined), n = p.length;
  if (n < 10) return null;
  const rank = vals => { const s = vals.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), r = []; for (let i = 0; i < n;) { let j = i; while (j < n && s[j][0] === s[i][0]) j++; for (let k = i; k < j; k++) r[s[k][1]] = (i + j - 1) / 2; i = j; } return r; };
  const x = rank(p.map(q => q[0])), y = rank(p.map(q => q[1])), m = (n - 1) / 2;
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < n; i++) { xy += (x[i] - m) * (y[i] - m); xx += (x[i] - m) ** 2; yy += (y[i] - m) ** 2; }
  if (!xx || !yy) return null;
  const r = xy / Math.sqrt(xx * yy);
  return { r, n, clear: Math.abs(r) * Math.sqrt(n - 1) > 1.96 };
}
export function correlations(rows) {
  const m = rows.filter(p => p.ageDays >= MATURE_DAYS && p.performance !== null);
  return [
    ['Reel length', m.filter(p => p.format === 'REEL').map(p => [p.duration_sec, p.performance])],
    ['Caption length', m.map(p => [(p.caption || '').length, p.performance])],
    ['Number of hashtags', m.map(p => [(p.caption?.match(/#[\p{L}\d_]+/gu) || []).length, p.performance])],
    ['Share rate', m.map(p => [p.shareRate, p.performance])],
    ['Comment rate', m.map(p => [p.commentRate, p.performance])],
  ].map(([name, pairs]) => ({ name, result: spearman(pairs) })).filter(x => x.result);
}

/** Two-sided permutation test on the difference in medians of logs. Seeded, so the same data gives the same answer. */
export function permutationTest(a, b, rounds = 4000) {
  const la = a.map(v => Math.log(v + 1e-6)), lb = b.map(v => Math.log(v + 1e-6));
  const mean = v => sum(v) / v.length, observed = Math.abs(mean(la) - mean(lb)), all = [...la, ...lb];
  let seed = 7, hits = 0;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let r = 0; r < rounds; r++) {
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    if (Math.abs(mean(all.slice(0, la.length)) - mean(all.slice(la.length))) >= observed - 1e-12) hits++;
  }
  return (hits + 1) / (rounds + 1);
}

export const EXPERIMENT_METRICS = { performance: 'Views', er: 'Engagement rate', shareRate: 'Share rate', saveRate: 'Save rate', commentRate: 'Comment rate', watchRatio: 'Part watched' };
export const EXPERIMENT_MIN = 4;
export function judgeExperiment(exp, rows) {
  const byId = new Map(rows.map(p => [p.id, p]));
  const side = v => (exp.items || []).filter(i => i.variant === v).map(i => byId.get(i.content_id)).filter(Boolean);
  const all = { a: side('a'), b: side('b') };
  const ready = v => all[v].filter(p => p.ageDays >= MATURE_DAYS && p[exp.metric] !== null);
  const a = ready('a'), b = ready('b'), waiting = all.a.length + all.b.length - a.length - b.length;
  const ma = median(a.map(p => p[exp.metric])), mb = median(b.map(p => p[exp.metric]));
  const base = { a: { n: a.length, value: ma }, b: { n: b.length, value: mb }, waiting };
  if (a.length < EXPERIMENT_MIN || b.length < EXPERIMENT_MIN)
    return { ...base, verdict: 'insufficient', text: `Too early to call. Each version needs ${EXPERIMENT_MIN} posts that are at least ${MATURE_DAYS} days old; now ${a.length} and ${b.length}.` };
  const p = permutationTest(a.map(x => x[exp.metric]), b.map(x => x[exp.metric])), diff = ma ? mb / ma - 1 : 0;
  if (p > 0.05 || Math.abs(diff) < 0.15)
    return { ...base, p, diff, verdict: 'no-difference', text: `No clear winner. The gap could be chance (p = ${p.toFixed(2)}).` };
  const win = diff > 0 ? 'b' : 'a';
  return { ...base, p, diff, verdict: win, text: `“${exp[`label_${win}`]}” did better: a typical post scored ${(Math.max(ma, mb) / Math.min(ma, mb)).toFixed(1)}× the other version (p = ${p.toFixed(2)}).` };
}

/** Public numbers only, so both sides are calculated the same way. */
export function publicStats(posts, followers, now = new Date()) {
  const recent = posts.filter(p => (new Date(now) - new Date(p.published_at)) / 864e5 <= 90);
  const pub = recent.filter(p => num(p.likes) !== null).map(p => num(p.likes) + (num(p.comments) ?? 0)), formats = {};
  for (const p of recent) formats[p.format] = (formats[p.format] || 0) + 1;
  const oldest = recent.map(p => p.published_at).sort()[0];
  const weeks = oldest ? Math.max(1, (new Date(now) - new Date(oldest)) / 6048e5) : null;
  const views = median(recent.map(p => num(p.views)));
  return {
    posts: recent.length, perWeek: weeks ? recent.length / weeks : null, views, interactions: median(pub),
    er: followers && pub.length ? median(pub) / followers : null, formats,
    top: [...recent].sort((a, b) => (num(b.views) ?? 0) - (num(a.views) ?? 0) || (num(b.likes) ?? 0) - (num(a.likes) ?? 0)).slice(0, 3),
  };
}

const TREND_WEIGHTS = { relevance: 0.35, growth: 0.2, interest: 0.15, longevity: 0.15, popularity: 0.1, competition: 0.05 };
export function trendScore(t) {
  let total = 0, weight = 0;
  for (const [k, w] of Object.entries(TREND_WEIGHTS)) if (num(t[k]) !== null) { total += w * (k === 'competition' ? 100 - t[k] : t[k]); weight += w; }
  return weight ? Math.round(total / weight) : null;
}

/** Transparent profile score: each check is visible, and unknown checks do not count. */
export function profileScore(account, rows, now = new Date()) {
  const known = !!account?.checked_at, bio = account?.bio || '', recent = rows.filter(p => (new Date(now) - new Date(p.published_at)) / 864e5 <= 30);
  const cats = {}; rows.slice(0, 30).forEach(p => { if (p.category) cats[p.category] = (cats[p.category] || 0) + 1; });
  const labelled = sum(Object.values(cats)), top3 = sum(Object.values(cats).sort((a, b) => b - a).slice(0, 3));
  const best = median(rows.slice(0, 20).map(p => p.er));
  const checks = [
    { name: 'Profile picture', points: 10, got: known ? (account.picture ? 10 : 0) : null, tip: 'Use a clear photo of your face.' },
    { name: 'Name people can search for', points: 15, got: known ? (/[|·\-–]/.test(account.name || '') || (account.name || '').split(/\s+/).length > 2 ? 15 : account.name ? 8 : 0) : null, tip: 'The name field is searchable. Add what you do after your name.' },
    { name: 'Biography says who it is for', points: 20, got: known ? (bio.length >= 60 ? 20 : bio.length >= 20 ? 10 : 0) : null, tip: 'Use the 150 characters: who you are, what people get, and one thing that is only true for you.' },
    { name: 'Link in profile', points: 10, got: known ? (account.website ? 10 : 0) : null, tip: 'Give interested visitors one place to go.' },
    { name: 'Posting rhythm, last 30 days', points: 15, got: rows.length ? Math.min(15, Math.round(recent.length / 8 * 15)) : null, tip: 'Two posts a week is enough to keep learning.' },
    { name: 'Recognisable themes', points: 15, got: labelled >= 8 ? Math.round(Math.min(1, top3 / labelled / 0.75) * 15) : null, tip: 'Let three themes carry most of your posts.' },
    { name: 'Response from people reached', points: 15, got: best !== null && rows.length >= MIN_BASELINE ? Math.round(Math.min(1, best / 0.06) * 15) : null, tip: 'Full points at 6% of reach. This is a rule of thumb, not an Instagram benchmark.' },
  ];
  const measured = checks.filter(c => c.got !== null), max = sum(measured.map(c => c.points));
  return { score: max >= 40 ? Math.round(sum(measured.map(c => c.got)) / max * 100) : null, measured: measured.length, of: checks.length, checks };
}

export function postingGap(rows) {
  const d = [...new Set(rows.map(p => p.day))].sort().slice(-20);
  return d.length >= 4 ? median(d.slice(1).map((x, i) => daysBetween(d[i], x))) : null;
}
export { pct, times };
