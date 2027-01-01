import { render } from 'preact';
import { useState, useEffect, useMemo, useRef, useCallback } from 'preact/hooks';
import '@fontsource-variable/bricolage-grotesque'; import '@fontsource-variable/instrument-sans';
import './styles.css';
import { Ctx, api, ago } from './lib.js';
import { enrich } from '../shared/analytics.js';
import { dayOf } from '../shared/time.js';
import { Overview, Analytics } from './views/overview.jsx';
import { Content, Post, Audience } from './views/content.jsx';
import { Trends, Ideas, Lab, Manager } from './views/create.jsx';
import { Calendar, Plan, Experiments } from './views/plan.jsx';
import { Creators, Reports } from './views/insight.jsx';
import { Settings } from './views/settings.jsx';

const NAV = [['overview', 'Overview', Overview], ['analytics', 'Instagram Analytics', Analytics], ['content', 'Content Intelligence', Content], ['trends', 'Trend Radar', Trends], ['ideas', 'Content Ideas', Ideas], ['calendar', 'Content Calendar', Calendar], ['lab', 'Hook & Caption Lab', Lab], ['audience', 'Audience Intelligence', Audience], ['creators', 'Competitor Intelligence', Creators], ['experiments', 'Experiments', Experiments], ['manager', 'AI Social Media Manager', Manager], ['reports', 'Reports', Reports], ['settings', 'Settings', Settings]];
const DETAIL = { post: [Post, 'content'], plan: [Plan, 'calendar'] };
const ICON = { overview: 'M3 3h7v7H3zM14 3h7v4h-7zM14 11h7v10h-7zM3 14h7v7H3z', analytics: 'M4 20V10M10 20V4M16 20v-7M21 20H2', content: 'M4 5h16M4 10h10M4 15h16M4 20h7', trends: 'M3 17l6-6 4 4 8-9M15 6h6v6', ideas: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V15h7v-1.100A6 6 0 0 0 12 3z', calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4', lab: 'M14 4l6 6L9 21H3v-6zM12 6l6 6', audience: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-7 7-7s7 3 7 7M16 3.500a4 4 0 0 1 0 7M18 14.500c2.500 1 4 3.500 4 6.500', creators: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', experiments: 'M9 3h6M10 3v6L4 20h16L14 9V3M7 15h10', manager: 'M4 5h16v11H9l-5 4z', reports: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7', settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z' };
const parse = () => { const [path, query] = location.hash.replace(/^#\/?/, '').split('?'), [page, id] = path.split('/'); return { page: page || 'overview', id, query: new URLSearchParams(query) }; };

function Login({ onDone }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  return <main class="login"><form onSubmit={async e => { e.preventDefault(); setBusy(true); setError(''); try { await api('POST', 'login', { password: new FormData(e.currentTarget).get('password') }); onDone(); } catch (x) { setError(x.message); setBusy(false); } }}>
    <img src="/icon.svg" width="44" height="44" alt="" /><h1>Good to see you, Timothy</h1><p class="muted">This dashboard is private.</p>
    <label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required autofocus /></label>{error && <p class="error" role="alert">{error}</p>}<button class="btn primary" disabled={busy}>{busy ? 'One moment…' : 'Sign in'}</button></form></main>;
}

export function freshness(d) {
  const last = d.syncs.find(s => s.status === 'ok'), head = d.syncs[0], conn = d.connections.some(c => c.status === 'ok');
  if (d.connections.some(c => c.status === 'error')) return { tone: 'bad', text: 'Instagram connection lost' };
  if (head?.status === 'failed') return { tone: 'bad', text: `Last update failed${last ? `, figures from ${ago(last.finished_at)}` : ''}` };
  if (d.syncing) return { tone: 'warn', text: head?.status === 'paused' ? 'Update paused by Instagram’s limit' : 'Update in progress' };
  if (last && conn) { const h = (Date.now() - new Date(last.finished_at)) / 36e5; return { tone: h < 8 ? 'good' : 'warn', text: `Updated ${ago(last.finished_at)}` }; }
  if (conn) return { tone: 'warn', text: 'Connected, no update yet' };
  return { tone: '', text: d.content.length ? 'Imported data only' : 'Instagram not connected' };
}

function App() {
  const [signedIn, setSignedIn] = useState(null), [d, setD] = useState(null), [route, setRoute] = useState(parse), [menu, setMenu] = useState(false), [toast, setToast] = useState(null), [fatal, setFatal] = useState(''), [syncing, setSyncing] = useState(''), timer = useRef(), main = useRef();
  const say = useCallback((text, bad) => { clearTimeout(timer.current); setToast({ text, bad }); timer.current = setTimeout(() => setToast(null), bad ? 9000 : 3500); }, []);
  const load = useCallback(async () => { try { setD(await api('GET', 'data')); setFatal(''); } catch (e) { if (e.status === 401) { setD(null); setSignedIn(false); } else setFatal(e.message); } }, []);
  useEffect(() => { api('GET', 'session').then(s => setSignedIn(s.signedIn)).catch(e => setFatal(e.message)); const f = () => { setRoute(parse()); setMenu(false); scrollTo(0, 0); main.current?.focus({ preventScroll: true }); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => { if (signedIn) load(); }, [signedIn]);
  useEffect(() => { const q = route.query; if (q.get('error')) say(q.get('error'), true); else if (q.get('connected')) say('Instagram is connected'); if (q.size) history.replaceState(null, '', `#/${route.page}`); }, [route]);
  const act = useCallback(async (fn, done) => { try { const r = await fn(); await load(); const m = typeof done === 'function' ? done(r) : done; if (m) say(m); return r ?? true; } catch (e) { if (e.status === 401) setSignedIn(false); say(e.message, true); return false; } }, []);
  const sync = useCallback(async () => {
    setSyncing('Starting');
    try { for (let n = 0; n < 60; n++) { const r = await api('POST', 'sync'); if (r.done) { await load(); say(r.paused ? 'Instagram’s hourly limit is reached. The rest follows automatically.' : 'Figures are up to date'); break; } setSyncing(r.busy ? 'Another update is running' : `Step ${r.step + 1} of ${r.steps}`); if (r.busy) await new Promise(f => setTimeout(f, 4000)); } }
    catch (e) { await load(); say(e.message, true); } finally { setSyncing(''); }
  }, []);
  const tz = d?.settings.timezone, rows = useMemo(() => (d ? enrich(d.content, { tz, categories: d.categories }) : []), [d]);
  if (signedIn === false) return <Login onDone={() => setSignedIn(true)} />;
  if (!d) return <main class="login"><div>{fatal ? <><h1>The dashboard did not load</h1><p class="error">{fatal}</p><button class="btn primary" onClick={() => location.reload()}>Try again</button></> : <p class="muted">Loading your figures…</p>}</div></main>;
  const [View, active] = DETAIL[route.page] || [NAV.find(n => n[0] === route.page)?.[2] || Overview, route.page], f = freshness(d), fresh = d.recommendations.filter(r => r.status === 'new').length;
  return <Ctx.Provider value={{ d, rows, today: dayOf(new Date(), tz), act, say, load, sync, syncing, route, signOut: async () => { await api('POST', 'logout'); setD(null); setSignedIn(false); } }}>
    <a class="skip" href="#main" onClick={e => { e.preventDefault(); main.current.focus(); }}>Skip to content</a>
    <div class="topbar"><button class="btn quiet" aria-expanded={menu} aria-controls="nav" onClick={() => setMenu(!menu)}>{menu ? 'Close' : 'Menu'}</button><b>@{d.own.username}</b></div>
    <nav id="nav" class={menu ? 'open' : ''} aria-label="Main">
      <div class="who"><img src="/icon.svg" width="34" height="34" alt="" /><span><b>{d.own.name || 'Timothy Boons'}</b><small>@{d.own.username}</small></span></div>
      <ul>{NAV.map(([k, t]) => <li key={k} class={['ideas', 'audience', 'settings'].includes(k) ? 'gap' : ''}><a href={`#/${k}`} aria-current={active === k ? 'page' : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICON[k]} /></svg>{t}{k === 'manager' && fresh > 0 && <em aria-label={`${fresh} new`}>{fresh}</em>}</a></li>)}</ul>
      <div class="status"><span class={`light ${f.tone}`} /><span>{syncing || f.text}</span>{d.connections.length > 0 && <button class="btn quiet" disabled={!!syncing} onClick={sync}>{syncing ? 'Updating…' : 'Update now'}</button>}</div>
    </nav>
    <main id="main" ref={main} tabIndex={-1}><View key={`${route.page}/${route.id || ''}`} id={route.id} /></main>
    <div aria-live="polite">{toast && <div class={`toast ${toast.bad ? 'bad' : ''}`}><span>{toast.text}</span><button onClick={() => setToast(null)} aria-label="Close message">×</button></div>}</div>
  </Ctx.Provider>;
}
render(<App />, document.getElementById('app'));
