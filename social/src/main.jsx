import { render } from 'preact';
import { useState, useEffect, useMemo, useRef, useCallback } from 'preact/hooks';
import '@fontsource-variable/bricolage-grotesque'; import '@fontsource-variable/instrument-sans';
import './styles.css';
import { Ctx, api, date, keepAll, restoreKept } from './lib.js';
import * as store from './store.js';
import { ai, connect } from './ai.js';
import { catchUp } from './backend.js';
import { Dialog } from './ui.jsx';
import icon from './icon.svg';
import { enrich } from '../shared/analytics.js';
import { dayOf, daysBetween } from '../shared/time.js';
import { Overview, Analytics } from './views/overview.jsx';
import { Content, Post, Audience } from './views/content.jsx';
import { Trends, Ideas, Lab, Manager } from './views/create.jsx';
import { Calendar, Plan, Experiments } from './views/plan.jsx';
import { Creators, Reports } from './views/insight.jsx';
import { Settings } from './views/settings.jsx';

const NAV = [['overview', 'Overview', Overview], ['analytics', 'Instagram Analytics', Analytics], ['content', 'Content Intelligence', Content], ['trends', 'Trend Radar', Trends], ['ideas', 'Content Ideas', Ideas], ['calendar', 'Content Calendar', Calendar], ['lab', 'Hook & Caption Lab', Lab], ['audience', 'Audience Intelligence', Audience], ['creators', 'Competitor Intelligence', Creators], ['experiments', 'Experiments', Experiments], ['manager', 'AI Social Media Manager', Manager], ['reports', 'Reports', Reports], ['setup', 'Settings', Settings]];
const DETAIL = { post: [Post, 'content'], plan: [Plan, 'calendar'] };
const ICON = { overview: 'M3 3h7v7H3zM14 3h7v4h-7zM14 11h7v10h-7zM3 14h7v7H3z', analytics: 'M4 20V10M10 20V4M16 20v-7M21 20H2', content: 'M4 5h16M4 10h10M4 15h16M4 20h7', trends: 'M3 17l6-6 4 4 8-9M15 6h6v6', ideas: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V15h7v-1.100A6 6 0 0 0 12 3z', calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4', lab: 'M14 4l6 6L9 21H3v-6zM12 6l6 6', audience: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-7 7-7s7 3 7 7M16 3.500a4 4 0 0 1 0 7M18 14.500c2.500 1 4 3.500 4 6.500', creators: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', experiments: 'M9 3h6M10 3v6L4 20h16L14 9V3M7 15h10', manager: 'M4 5h16v11H9l-5 4z', reports: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7', setup: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z' };
const parse = () => { const [page, id] = location.hash.replace(/^#/, '').split('-'); return { page: page || 'overview', id }; };

/** How old the figures are. Nothing here is live, so the date is always shown. */
function freshness(d, today) {
  if (!d.figuresDay) return { tone: '', text: 'No figures yet' };
  const n = daysBetween(d.figuresDay, today);
  return { tone: n < 8 ? 'good' : 'warn', text: `Figures up to ${date(d.figuresDay)}` };
}

function App() {
  const [status, setStatus] = useState({}), [d, setD] = useState(null), [route, setRoute] = useState(parse), [menu, setMenu] = useState(false), [toast, setToast] = useState(null), [ask, setAsk] = useState(null), timer = useRef(), main = useRef(), caught = useRef(false);
  const say = useCallback((text, bad) => { clearTimeout(timer.current); setToast({ text, bad }); timer.current = setTimeout(() => setToast(null), bad ? 9000 : 4500); }, []);
  const load = useCallback(() => setD(store.view({ ...ai })), []);
  const confirm = useCallback(text => new Promise(answer => setAsk({ text, answer })), []);
  useEffect(() => {
    store.open(window.claude, { onChange: load, onStatus: setStatus }); connect(window.claude).then(load);
    const f = () => { setRoute(parse()); setMenu(false); scrollTo(0, 0); main.current?.focus({ preventScroll: true }); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f);
  }, []);
  const open = status.ready && d;
  useEffect(() => { if (status.ready && !status.late && !caught.current) { caught.current = true; load(); catchUp().then(load, e => console.warn(e.message)); } }, [status]);
  useEffect(() => { const p = open && d.settings.palette; if (p) { document.documentElement.dataset.palette = p; try { localStorage.setItem('palette', p); } catch { /* no storage here */ } } }, [open && d.settings.palette]);
  const act = useCallback(async (fn, done) => { try { const r = await fn(); load(); const m = typeof done === 'function' ? done(r) : done; if (m) say(m); return r ?? true; } catch (e) { load(); say(e.message, true); return false; } }, []);
  const tz = d?.settings.timezone, rows = useMemo(() => (d ? enrich(d.content, { tz, categories: d.categories }) : []), [d]);
  if (!open) return <main class="login"><div>{status.missing ? <><h1>Open this dashboard in Claude</h1><p>Your figures are stored with this page in your Claude account. Sign in to claude.ai and open it there.</p></> : status.error ? <><h1>The dashboard did not load</h1><p class="error">{status.error}</p></> : status.late ? <><h1>Your figures cannot be reached yet</h1><p>Check your connection. The dashboard opens by itself as soon as they arrive.</p></> : <p class="muted" role="status">Loading your figures…</p>}</div></main>;
  const today = dayOf(new Date(), tz), [View, active] = DETAIL[route.page] || [NAV.find(n => n[0] === route.page)?.[2] || Overview, NAV.some(n => n[0] === route.page) ? route.page : 'overview'], f = freshness(d, today), fresh = d.recommendations.length;
  const reply = v => { ask?.answer(v); setAsk(null); };
  return <Ctx.Provider value={{ d, rows, today, act, say, load, confirm, route }}>
    <a class="skip" href="#main" onClick={e => { e.preventDefault(); main.current.focus(); }}>Skip to content</a>
    <div class="topbar"><button class="btn quiet" aria-expanded={menu} aria-controls="nav" onClick={() => setMenu(!menu)}>{menu ? 'Close' : 'Menu'}</button><b>@{d.own.username}</b></div>
    <nav id="nav" class={menu ? 'open' : ''} aria-label="Main">
      <div class="who"><img src={icon} width="34" height="34" alt="" /><span><b>{d.own.name || 'Timothy'}</b><small>@{d.own.username}</small></span></div>
      <ul>{NAV.map(([k, t]) => <li key={k} class={['ideas', 'audience', 'setup'].includes(k) ? 'gap' : ''}><a href={`#${k}`} aria-current={active === k ? 'page' : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICON[k]} /></svg>{t}{k === 'manager' && fresh > 0 && <em aria-label={`${fresh} new`}>{fresh}</em>}</a></li>)}</ul>
      <div class="status"><span class={`light ${f.tone}`} /><span>{f.text}</span><a class="btn quiet" href="#setup">Add new figures</a></div>
    </nav>
    <main id="main" ref={main} tabIndex={-1}>{(status.late || status.error) && <p class="notice" style={{ maxWidth: '1180px', margin: '0 auto 18px' }}>{status.error || 'The latest version of your data has not arrived yet. What you see may be out of date.'}</p>}<View key={`${route.page}/${route.id || ''}`} id={route.id} /></main>
    <div aria-live="polite">{toast && <div class={`toast ${toast.bad ? 'bad' : ''}`}><span>{toast.text}</span><button onClick={() => setToast(null)} aria-label="Close message">×</button></div>}</div>
    {ask && <Dialog title="Are you sure?" onClose={() => reply(false)}><div class="askbox"><p>{ask.text}</p><div class="row"><button class="btn primary" onClick={() => reply(true)}>Yes, continue</button><button class="btn" onClick={() => reply(false)}>Cancel</button></div></div></Dialog>}
  </Ctx.Provider>;
}
const hot = window.claude?.hot, start = x => { restoreKept(x?.kept || {}); render(<App />, document.getElementById('app')); };
hot?.snapshot?.(() => ({ kept: JSON.parse(JSON.stringify(keepAll())) }));
if (hot?.ready) hot.ready(start); else start(hot?.data);
