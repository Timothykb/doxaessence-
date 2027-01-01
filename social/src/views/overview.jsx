import { useState, useMemo } from 'preact/hooks';
import { useApp, api, fmt, pct, signed, date, times } from '../lib.js';
import { Page, Panel, Empty, Tag, Choice, Field, PostRow, Action, Select, Form } from '../ui.jsx';
import { LineChart, Bars } from '../charts.jsx';
import { briefing } from '../../shared/insights.js';
import { period, periodTotals, change, followerSeries, comparePeriods, groupBy, ranked, explainPost, trendScore, median } from '../../shared/analytics.js';
import { listDays, hourOf, monthRange, addDays, daysBetween } from '../../shared/time.js';
import { Alert } from './create.jsx';

export const METRICS = { views: 'Views', reach: 'Reach', interactions: 'Interactions', likes: 'Likes', comments: 'Comments', shares: 'Shares', saves: 'Saves', follows: 'New followers', unfollows: 'Lost followers', profile_visits: 'Profile visits', link_taps: 'Website clicks' };
const PERIODS = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days'], [182, '6 months'], [365, '12 months']];
const Delta = ({ v, bad }) => v === null || v === undefined ? <small class="muted">no comparison yet</small> : Math.abs(v) < 0.005 ? <small class="muted">unchanged</small> : <small class={(v > 0) !== !!bad ? 'up' : 'down'}>{v > 0 ? '▲' : '▼'} {Math.abs(v * 100).toFixed(0)}%</small>;

function Setup() {
  const { d, rows } = useApp();
  const steps = [[d.connections.some(c => c.status === 'ok'), 'Connect Instagram', 'Brings in your posts, reach, followers and audience automatically.', 'settings'], [rows.length >= 5, 'Or import your posts now', 'Export them from Meta Business Suite, or type in a few by hand.', 'settings'], [d.ai.ready, 'Connect Claude', 'For ideas, hooks, trend research and written analysis.', 'settings'], [!!d.settings.brand, 'Let Claude describe your style', 'Possible from five posts. All ideas build on it.', 'lab']];
  if (steps[2][0] && (steps[0][0] || steps[1][0]) && steps[3][0]) return null;
  return <Panel title="Get started" note="Until your own posts are in, this dashboard shows no numbers, because it never makes them up."><ol class="steps">{steps.map(([ok, t, x, l]) => <li key={t} class={ok ? 'ok' : ''}><div><a href={`#/${l}`}><b>{t}</b></a><div class="muted">{x}</div></div></li>)}</ol></Panel>;
}

export function Kpis({ days }) {
  const { d, rows, today } = useApp(), r = period(days, today), now = periodTotals(d.daily, r.start, r.end), prev = periodTotals(d.daily, r.prevStart, r.prevEnd), posts = rows.filter(p => p.day >= r.start && p.day <= r.end), before = rows.filter(p => p.day >= r.prevStart && p.day <= r.prevEnd);
  const followers = d.snapshots.filter(s => s.followers !== null).at(-1), net = now.follows?.total != null && now.unfollows?.total != null ? now.follows.total - now.unfollows.total : null;
  const reels = l => median(l.filter(p => p.format === 'REEL').map(p => p.performance)), er = l => median(l.map(p => p.er)), rel = (a, b) => (a && b ? a / b - 1 : null);
  const K = ({ n, v, sub }) => <div class="kpi"><small class="muted">{n}</small><b>{v}</b>{sub}</div>;
  const metric = k => <K key={k} n={METRICS[k]} v={fmt(now[k]?.total)} sub={now[k]?.total == null ? <small class="muted">not available</small> : now[k].days < now[k].of ? <small class="muted">{now[k].days} of {now[k].of} days known</small> : <Delta v={change(now[k], prev[k])} bad={k === 'unfollows'} />} />;
  return <><div class="kpis five">
    <K n="Followers" v={fmt(followers?.followers)} sub={<small class="muted">{followers ? `on ${date(followers.day)}` : 'not available'}</small>} />
    <K n="Net follower growth" v={net === null ? '–' : signed(net)} sub={<small class="muted">{net === null ? 'not available' : 'gained minus lost'}</small>} />
    {Object.keys(METRICS).map(metric)}
    <K n="Engagement rate" v={pct(er(posts))} sub={<small class="muted">typical post, {posts.length} posts</small>} />
    <K n="Typical Reel" v={fmt(reels(posts))} sub={reels(posts) === null ? <small class="muted">no Reels in this period</small> : <Delta v={rel(reels(posts), reels(before))} />} />
  </div><p class="muted small">{date(r.start)} to {date(r.end)}, compared with the same number of days before. Account totals add up daily figures, so reach counts someone once per day, not once per period. Instagram has replaced impressions with views.{days === 1 ? ' Today is still counting, and Instagram can run up to 48 hours behind.' : ''}</p></>;
}

function Development({ days }) {
  const { d, today } = useApp(), [m, setM] = useState('views'), r = period(Math.max(days, 7), today), labels = listDays(r.start, r.end), prev = listDays(r.prevStart, r.prevEnd);
  const f = useMemo(() => followerSeries(d.snapshots, d.daily), [d]);
  const val = (k, day) => k === 'followers' ? f[day]?.value ?? null : k === 'er' ? (d.daily.interactions?.[day] !== undefined && d.daily.reach?.[day] ? d.daily.interactions[day] / d.daily.reach[day] : null) : d.daily[k]?.[day] ?? null;
  const size = labels.length > 120 ? 7 : 1, pack = list => { const out = []; for (let i = 0; i < list.length; i += size) { const v = list.slice(i, i + size).map(x => val(m, x)).filter(x => x !== null); out.push(!v.length ? null : ['followers'].includes(m) ? v.at(-1) : m === 'er' ? median(v) : v.reduce((a, b) => a + b, 0)); } return out; };
  const a = pack(labels), b = pack(prev), derived = m === 'followers' && labels.some(x => f[x]?.derived);
  const series = [{ name: 'This period', points: a }]; if (m !== 'followers' && b.some(x => x !== null)) series.push({ name: 'Period before', points: b.slice(0, a.length), muted: true });
  return <Panel title="Development" actions={<Choice label="Metric" value={m} onChange={setM} options={[['views', 'Views'], ['reach', 'Reach'], ['interactions', 'Interactions'], ['er', 'Engagement'], ['followers', 'Followers']]} />} note={size > 1 ? 'Per week' : 'Per day'}>
    {a.some(x => x !== null) ? <LineChart label={`${m} over time`} labels={labels.filter((_, i) => i % size === 0).map(x => date(x))} series={series} fromZero={m !== 'followers'} format={m === 'er' ? pct : fmt} /> : <Empty action={<a class="btn" href="#/settings">Open Settings</a>}>Daily account figures arrive through the Instagram connection. You can also enter them by hand in Settings.</Empty>}
    {derived && <p class="muted small">Days before your first update are worked back from daily follows and unfollows.</p>}</Panel>;
}

export function Overview() {
  const { d, rows, today } = useApp(), [days, setDays] = useState(30), h = hourOf(new Date(), d.settings.timezone);
  const brief = useMemo(() => briefing({ rows, daily: d.daily, snapshots: d.snapshots, trends: d.trends.filter(t => !t.archived), planner: d.planner, today }), [d, rows]);
  const next = brief.at(-1), rest = brief.slice(0, -1), r = period(days, today), top = rows.filter(p => p.day >= r.start && p.performance !== null).sort((a, b) => (b.multiple ?? 0) - (a.multiple ?? 0) || b.performance - a.performance).slice(0, 5), alerts = d.recommendations.filter(x => x.status === 'new').sort((a, b) => 'high medium low'.indexOf(a.priority) - 'high medium low'.indexOf(b.priority)), trends = d.trends.filter(t => !t.archived).map(t => ({ ...t, score: trendScore(t) })).sort((a, b) => b.score - a.score).slice(0, 3);
  return <Page title={`Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}, Timothy`} intro={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: d.settings.timezone })}>
    <Panel tone="soft"><div class="brief"><p class="lead"><small>Your next move</small>{next.a} <a href={`#/${next.link}`}>Start here</a></p>{rest.map(b => <a key={b.q} class="cover" href={`#/${b.link}`}><h3>{b.q}</h3><p>{b.a}</p></a>)}</div></Panel>
    <Setup />
    {(rows.length > 0 || Object.keys(d.daily).length > 0) && <>
      <div class="row"><Choice label="Period" value={days} onChange={setDays} options={PERIODS} /></div>
      <Kpis days={days} /><div class="wide"><div class="stack"><Development days={days} />
      <Panel title="Your strongest posts in this period" note="Compared with your own typical post in the same format">{top.length ? top.map(p => <PostRow key={p.id} p={p} extra={<small>{explainPost(p).headline}</small>} />) : <Empty>No posts with numbers in this period.</Empty>}</Panel></div>
      <div class="stack"><Panel title="Needs your attention" actions={alerts.length > 0 && <a class="btn quiet" href="#/manager">All {alerts.length}</a>}>{alerts.length ? alerts.slice(0, 3).map(a => <Alert key={a.id} a={a} short />) : <Empty>Nothing unusual. Small ups and downs are left out on purpose.</Empty>}</Panel>
      <Panel title="Trends that fit you" actions={<a class="btn quiet" href="#/trends">Trend Radar</a>}>{trends.length ? trends.map(t => <div class="item" key={t.id}><div class="row"><b class="grow">{t.name}</b><Tag tone="accent">{t.score ?? '–'}</Tag></div><small class="muted">{t.stage}, last seen {date(t.last_seen_on)}</small></div>) : <Empty>No trends collected yet.</Empty>}</Panel></div></div></>}
  </Page>;
}

const fmtRange = r => `${date(r.start)} to ${date(r.end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
function Compare() {
  const { d, rows, today } = useApp(), months = useMemo(() => { const out = [], first = [rows.at(-1)?.day, ...Object.keys(d.daily.views || {})].filter(Boolean).sort()[0] || today; for (let m = today.slice(0, 7); m >= first.slice(0, 7) && out.length < 36; m = addDays(`${m}-01`, -1).slice(0, 7)) out.push(m); return out.length > 1 ? out : [today.slice(0, 7), addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)]; }, [d]);
  const start = Number(today.slice(8)) < 8 && months.length > 2 ? 1 : 0; // the first week of a month says little
  const [a, setA] = useState(months[start + 1] || months[1]), [b, setB] = useState(months[start + 1] ? months[start] : months[0]), name = m => date(`${m}-01`, { month: 'long', year: 'numeric' }), ra = monthRange(a), rb = monthRange(b); if (rb.end > today) rb.end = today; if (ra.end > today) ra.end = today;
  const c = comparePeriods({ rows, daily: d.daily, snapshots: d.snapshots, a: ra, b: rb }), line = (q, x, y, f = fmt, rate) => <tr key={q}><td>{q}</td><td>{f(x)}</td><td>{f(y)}</td><td>{x && y !== null && y !== undefined ? <span class={y >= x ? 'up' : 'down'}>{y >= x ? '+' : '−'}{Math.abs((rate ?? y / x - 1) * 100).toFixed(0)}%</span> : '–'}</td></tr>;
  const perDay = k => change(c.totals.b[k], c.totals.a[k]), answer = (v, up, down, same) => v === null || v === undefined ? 'Not enough data in both months to say.' : Math.abs(v) < 0.05 ? same : `${v > 0 ? up : down} (${v > 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(0)}%).`, erc = c.posts.a.er && c.posts.b.er && c.posts.a.count >= 3 && c.posts.b.count >= 3 ? c.posts.b.er / c.posts.a.er - 1 : null;
  return <Panel title="Compare two months" actions={<div class="row"><Select aria-label="First month" value={a} onChange={setA} options={months.map(m => [m, name(m)])} /><span>with</span><Select aria-label="Second month" value={b} onChange={setB} options={months.map(m => [m, name(m)])} /></div>}>
    <div class="cols"><dl><div><dt>Did the account grow?</dt><dd>{c.net.b === null ? 'Follower counts for this month are not complete.' : `${signed(c.net.b)} followers in ${name(b)}${c.net.a === null ? '' : `, against ${signed(c.net.a)} in ${name(a)}`}.`}</dd></div><div><dt>Did engagement improve?</dt><dd>{answer(erc, 'Yes, a typical post got a better response', 'No, a typical post got a weaker response', 'It stayed about the same.')}</dd></div><div><dt>Did the content reach more people?</dt><dd>{answer(perDay('reach'), 'Yes, more per day', 'No, fewer per day', 'About the same.')}</dd></div><div><dt>Which content contributed most?</dt><dd>{c.contributors.length ? c.contributors.map(p => <div key={p.id}><a href={`#/post/${p.id}`}>{p.hook || date(p.day)}</a>, {fmt(p.performance)} {p.performanceBasis}</div>) : 'No posts with numbers in the second month.'}</dd></div><div><dt>What changed in what you posted?</dt><dd>{c.mix.length ? c.mix.slice(0, 4).map(m => `${m.name} ${m.a} → ${m.b}`).join(', ') : `The mix stayed the same (${c.posts.a.count} and ${c.posts.b.count} posts).`}</dd></div></dl>
    <div class="scroll"><table><thead><tr><th></th><th>{name(a)}</th><th>{name(b)}</th><th>Change</th></tr></thead><tbody>{line('Posts', c.posts.a.count, c.posts.b.count, fmt, c.posts.a.count ? (c.posts.b.count / daysBetween(rb.start, addDays(rb.end, 1))) / (c.posts.a.count / daysBetween(ra.start, addDays(ra.end, 1))) - 1 : undefined)}{line('Typical engagement', c.posts.a.er, c.posts.b.er, pct)}{Object.keys(METRICS).map(k => line(METRICS[k], c.totals.a[k]?.total, c.totals.b[k]?.total, fmt, perDay(k)))}</tbody></table><p class="muted small">{fmtRange(ra)} against {fmtRange(rb)}. Where possible the change is per day, so a month that is still running compares fairly.</p></div></div></Panel>;
}

export function Analytics() {
  const { d, rows, today } = useApp(), [days, setDays] = useState(30), [sort, setSort] = useState('published_at'), [q, setQ] = useState(''), r = period(days, today), inP = rows.filter(p => p.day >= r.start && p.day <= today), cols = [['performance', 'Views'], ['reach', 'Reach'], ['likes', 'Likes'], ['comments', 'Comments'], ['shares', 'Shares'], ['saves', 'Saves'], ['er', 'Engagement'], ['watchRatio', 'Watched'], ['profile_visits', 'Profile visits']];
  const list = inP.filter(p => !q || `${p.caption} ${p.hook} ${p.category}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => sort === 'published_at' ? b.published_at.localeCompare(a.published_at) : (b[sort] ?? -1) - (a[sort] ?? -1));
  const bars = k => ranked(groupBy(inP, k)).map(g => ({ name: g.name, value: g.value, note: `${g.n} posts, ${g.confidence}` })), follow = [d.daily.reach_followers, d.daily.reach_non_followers].map(s => periodTotals({ s: s || {} }, r.start, r.end).s.total);
  return <Page title="Instagram Analytics" intro="Every figure comes from Instagram, from your import or from what you typed in. A dash means it is not available." actions={<Choice label="Period" value={days} onChange={setDays} options={PERIODS} />}>
    <Kpis days={days} /><Development days={days} />
    <div class="cols"><Panel title="By format" note="Typical views per post">{bars('format').length ? <Bars items={bars('format')} /> : <Empty>Needs three posts of one format that are at least a week old.</Empty>}</Panel><Panel title="By category" note="Typical views per post">{bars('category').length ? <Bars items={bars('category')} /> : <Empty>Needs three posts in one category that are at least a week old.</Empty>}</Panel></div>
    {follow[0] !== null && follow[1] !== null && <Panel title="Followers and non-followers" note="Daily reach, added up"><Bars items={[{ name: 'Followers', value: follow[0], text: pct(follow[0] / (follow[0] + follow[1])) }, { name: 'Non-followers', value: follow[1], text: pct(follow[1] / (follow[0] + follow[1])) }]} /></Panel>}
    <Compare />
    <Panel title="All posts" actions={<><input type="search" aria-label="Search posts" placeholder="Search captions" value={q} onInput={e => setQ(e.target.value)} style={{ width: '190px' }} /><Select aria-label="Sort by" value={sort} onChange={setSort} options={[['published_at', 'Newest first'], ...cols.map(([k, t]) => [k, `Most ${t.toLowerCase()}`])]} /></>}>
      {list.length ? <div class="scroll"><table><thead><tr><th>Post</th>{cols.map(([k, t]) => <th key={k}>{t}</th>)}</tr></thead><tbody>{list.map(p => <tr key={p.id}><td style={{ minWidth: '210px' }}><a href={`#/post/${p.id}`}>{(p.hook || p.format).slice(0, 70)}</a><br /><small class="muted">{date(p.published_at)}</small></td>{cols.map(([k]) => <td key={k}>{['er', 'watchRatio'].includes(k) ? pct(p[k]) : fmt(p[k])}</td>)}</tr>)}</tbody></table></div> : <Empty action={<a class="btn" href="#/settings">Connect or import</a>}>No posts in this period.</Empty>}</Panel>
  </Page>;
}
