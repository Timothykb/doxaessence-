import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../shared/analytics.js';
import { briefing, findAlerts, reportData } from '../shared/insights.js';
import { guessCategory, guessHookType, firstLine } from '../shared/classify.js';
import * as T from '../shared/time.js';
import { rowsFromCsv } from '../src/csv.js';
import { addNumbers } from '../src/store.js';
import { fit } from '../src/ai.js';
import { lastPeriod, postRow } from '../src/backend.js';

const now = new Date('2026-12-31T12:00:00Z');
const post = (i, o = {}) => ({ id: i, format: 'REEL', published_at: new Date(now - (i * 3 + 8) * 864e5).toISOString(), views: 1000, reach: 800, likes: 50, comments: 5, shares: 5, saves: 5, interactions: null, caption: '', category_id: 1, hook_type: 'Statement', ...o });
const cats = [{ id: 1, name: 'Fashion', keywords: 'outfit' }, { id: 2, name: 'Faith', keywords: 'geloof,god' }];

test('calendar days follow the timezone, including daylight saving', () => {
  assert.equal(T.dayOf('2026-07-01T22:30:00Z'), '2026-07-02');
  assert.equal(T.dayOf('2026-12-01T22:30:00Z'), '2026-12-01');
  assert.equal(new Date(T.dayStart('2026-07-02')).toISOString(), '2026-07-01T22:00:00.000Z');
  assert.equal(new Date(T.dayStart('2026-12-02')).toISOString(), '2026-12-01T23:00:00.000Z');
  assert.deepEqual(T.monthRange('2028-02'), { start: '2028-02-01', end: '2028-02-29' });
});
test('missing numbers stay missing', () => {
  const [p] = A.enrich([post(1, { views: null, reach: null, likes: null, comments: null, shares: null, saves: null })], { now });
  assert.equal(p.performance, null); assert.equal(p.er, null); assert.equal(p.interactions, null);
  assert.equal(A.explainPost(p).status, 'no-data');
  assert.equal(A.periodTotals({ views: {} }, '2026-12-01', '2026-12-02').views.total, null);
});
test('no multiple without a baseline, a correct one with it', () => {
  assert.equal(A.enrich([1, 2, 3].map(i => post(i)), { now })[0].multiple, null);
  const rows = A.enrich([post(0, { views: 3000, shares: 40, reach: 2000 }), ...[1, 2, 3, 4, 5, 6].map(i => post(i))], { now }), p = rows.find(x => x.id === 0);
  assert.equal(p.multiple, 3);
  assert.equal(A.explainPost(p).drivers[0].key, 'shareRate');
});
test('small groups are never ranked', () => {
  const rows = A.enrich([post(1, { category_id: 2, views: 9999 }), ...[2, 3, 4, 5].map(i => post(i))], { now, categories: cats }), g = A.groupBy(rows, 'category');
  assert.equal(g.find(x => x.name === 'Faith').confidence, 'too few posts');
  assert.deepEqual(A.ranked(g).map(x => x.name), ['Fashion']);
});
test('change needs comparable coverage', () => {
  assert.equal(A.change({ total: 10, days: 3, of: 30 }, { total: 10, days: 30, of: 30 }), null);
  assert.ok(Math.abs(A.change({ total: 60, days: 30, of: 30 }, { total: 40, days: 30, of: 30 }) - 0.5) < 1e-9);
});
test('follower history is worked back and marked', () => {
  const s = A.followerSeries([{ day: '2026-12-10', followers: 100 }], { follows: { '2026-12-10': 5, '2026-12-09': 3 }, unfollows: { '2026-12-10': 1, '2026-12-09': 0 } });
  assert.deepEqual(s['2026-12-09'], { value: 96, derived: true }); assert.equal(s['2026-12-08'].value, 93); assert.equal(s['2026-12-10'].derived, false);
});
test('experiments: no verdict on few posts, chance or tiny gaps', () => {
  const mk = (a, b) => { const rows = A.enrich([...a, ...b].map((v, i) => post(i, { views: v })), { now }); return A.judgeExperiment({ metric: 'performance', label_a: 'Q', label_b: 'S', items: rows.map(r => ({ content_id: r.id, variant: r.id < a.length ? 'a' : 'b' })) }, rows).verdict; };
  assert.equal(mk([1000, 1100, 900], [3000, 3100, 2900]), 'insufficient');
  assert.equal(mk([1000, 1100, 900, 1050, 980], [1010, 1120, 930, 1060, 990]), 'no-difference');
  assert.equal(mk([1000, 1100, 900, 1050, 980], [3000, 3100, 2900, 2800, 3300]), 'b');
});
test('alerts: quiet on noise, loud on a real drop and an outlier', () => {
  const base = { daily: {}, snapshots: [], trends: [], creators: [], audience: {}, connections: [], today: '2026-12-31', now };
  const steady = A.enrich(Array.from({ length: 24 }, (_, i) => ({ ...post(i, { likes: 48 + (i * 7) % 9 }), published_at: new Date(now - (i * 3 + 2) * 864e5).toISOString() })), { now });
  assert.deepEqual(findAlerts({ ...base, rows: steady }), []);
  const drop = A.enrich(Array.from({ length: 24 }, (_, i) => ({ ...post(i, { likes: i < 6 ? 15 + i : 50 + i % 5 }), published_at: new Date(now - (i * 3 + 2) * 864e5).toISOString() })), { now });
  assert.ok(findAlerts({ ...base, rows: drop }).some(a => a.dedupe_key === 'engagement-drop'));
  const hit = A.enrich(Array.from({ length: 24 }, (_, i) => ({ ...post(i, { views: i ? 1000 : 9000 }), published_at: new Date(now - (i * 3 + 2) * 864e5).toISOString() })), { now });
  assert.ok(findAlerts({ ...base, rows: hit }).some(a => a.dedupe_key === 'outlier-0'));
});
test('briefing and report work with no data at all', () => {
  const e = { rows: [], daily: {}, snapshots: [], trends: [], planner: [], today: '2026-12-31' };
  assert.equal(briefing(e).length, 1);
  const r = reportData({ ...e, kind: 'weekly', start: '2026-12-21', end: '2026-12-27', creators: [], alerts: [] });
  assert.equal(r.best, null); assert.equal(r.er.now, null); assert.equal(r.net.b, null);
});
test('labels in Dutch and English', () => {
  assert.equal(guessCategory('Mijn geloof in God is gegroeid', cats), 2); assert.equal(guessCategory('Godenzonen', cats), null);
  assert.equal(guessHookType('Waarom stoppen zoveel mensen?'), 'Question'); assert.equal(guessHookType('3 lessen uit 2026'), 'Number or list'); assert.equal(guessHookType('Ik was bijna gestopt'), 'Personal story');
  assert.equal(firstLine('\n\nIk was bijna gestopt. Toen belde hij.\nMeer'), 'Ik was bijna gestopt.');
});
test('Business Suite export, and a Dutch file with semicolons', () => {
  const a = rowsFromCsv('\uFEFF"Post ID","Description","Duration (sec)","Publish time","Permalink","Post type","Views","Reach","Likes"\r\n"1","Line one\nline ""two""","21","12/24/2026 09:05","https://www.instagram.com/reel/a/","IG reel","1,204","900","33"\r\n');
  assert.equal(a.rows.length, 1); assert.equal(a.rows[0].format, 'REEL'); assert.equal(a.rows[0].views, '1204'); assert.equal(a.rows[0].caption, 'Line one\nline "two"'); assert.ok(a.rows[0].published_at.startsWith('2026-12-24'));
  const b = rowsFromCsv('Datum;Bijschrift;Weergaven;Bereik\n24-12-2026;Hallo;1.204;900\n'); assert.equal(b.rows[0].views, '1204'); assert.ok(b.rows[0].published_at.startsWith('2026-12-24'));
  assert.throws(() => rowsFromCsv('a,b\n1,2'));
});
test('trend score ignores unknown parts and rewards low competition', () => {
  assert.equal(A.trendScore({}), null); assert.equal(A.trendScore({ relevance: 80 }), 80);
  assert.ok(A.trendScore({ relevance: 80, competition: 10 }) > A.trendScore({ relevance: 80, competition: 90 }));
});
test('hidden likes do not make a post look weak', () => {
  const [p] = A.enrich([post(1, { views: null, reach: null, likes: null, comments: 11, shares: null, saves: null })], { now });
  assert.equal(p.performance, null); assert.equal(A.publicStats([p], 1000, now).er, null);
});
test('history keeps known values, and unchanged numbers add nothing', () => {
  let h = addNumbers([], { likes: 10, comments: 2 }, 'public', '2026-12-01'); h = addNumbers(h, { views: 500 }, 'manual', '2026-12-05');
  assert.equal(h.length, 2); assert.equal(h[1].likes, 10); assert.equal(h[1].reach, null); assert.equal(addNumbers(h, { views: 500 }, 'manual', '2026-12-09'), h);
  assert.equal(addNumbers(h, { views: 600 }, 'manual', '2026-12-05').length, 2); assert.equal(addNumbers([], {}, 'import', '2026-12-05').length, 0);
});
test('answers from Claude are brought into shape', () => {
  const shape = { kind: 'post|other', list: [{ a: 'text', n: 0 }], t: 'text' };
  assert.deepEqual(fit({ kind: 'POST', list: [{ a: 3, n: '4' }, { n: 'x' }] }, shape), { kind: 'post', list: [{ a: '3', n: 4 }, { a: '', n: null }], t: '' });
  assert.deepEqual(fit(null, shape), { kind: 'other', list: [], t: '' });
});
test('periods for reports, and a warning when figures are old', () => {
  assert.deepEqual(lastPeriod('weekly', '2027-01-01'), { start: '2026-12-21', end: '2026-12-27' }); assert.deepEqual(lastPeriod('monthly', '2027-01-01'), { start: '2026-12-01', end: '2026-12-31' });
  const e = { rows: [], daily: {}, trends: [], creators: [], audience: {}, today: '2026-12-31', now };
  assert.equal(findAlerts({ ...e, figuresDay: '2026-12-28' }).length, 0); assert.equal(findAlerts({ ...e, figuresDay: '2026-12-01' })[0].priority, 'high');
});
test('bad input is refused', () => {
  assert.throws(() => postRow({ format: 'X', published_at: '2026-01-01' })); assert.throws(() => postRow({ format: 'REEL', published_at: '' })); assert.throws(() => postRow({ format: 'REEL', published_at: '2026-01-01', likes: '-1' })); assert.throws(() => postRow({ format: 'REEL', published_at: '2026-01-01', permalink: 'javascript:alert(1)' }));
  assert.equal(postRow({ format: 'REEL', published_at: '2026-01-01', likes: '' }).likes, null);
});
