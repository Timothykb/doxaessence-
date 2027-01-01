import { useState, useRef, useEffect } from 'preact/hooks';
import { useApp, titleOf, fmt, times, date, FORMATS, safeUrl } from './lib.js';

export const Page = ({ title, intro, actions, children }) => <div class="page"><header class="pagehead"><div><h1>{title}</h1>{intro && <p class="muted">{intro}</p>}</div>{actions && <div class="actions">{actions}</div>}</header>{children}</div>;
export const Panel = ({ title, note, actions, children, tone, class: c = '' }) => <section class={`panel ${tone || ''} ${c}`}>{(title || actions) && <div class="panelhead"><div>{title && <h2>{title}</h2>}{note && <p class="muted small">{note}</p>}</div>{actions && <div class="actions">{actions}</div>}</div>}{children}</section>;
export const Empty = ({ children, action }) => <div class="empty"><p>{children}</p>{action}</div>;
export const Tag = ({ tone = '', children }) => <span class={`tag ${tone}`}>{children}</span>;
export const Confidence = ({ value }) => <Tag tone={value === 'solid' ? 'good' : value === 'early signal' ? 'warn' : ''}>{value}</Tag>;
export const Choice = ({ value, options, onChange, label }) => <div class="seg" role="group" aria-label={label}>{options.map(([k, t]) => <button type="button" key={k} aria-pressed={value === k} onClick={() => onChange(k)}>{t}</button>)}</div>;
export const Field = ({ label, hint, children }) => <label class="field"><span>{label}</span>{children}{hint && <small class="muted">{hint}</small>}</label>;
export const Select = ({ value, onChange, options, ...p }) => <select value={value ?? ''} onChange={e => onChange(e.target.value)} {...p}>{options.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>;

/** A button that waits for its work, so it cannot be pressed twice. */
export function Action({ run, children, done, kind = '', ai, confirm: ask, disabled, ...rest }) {
  const { act, d } = useApp(), [busy, setBusy] = useState(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const off = ai && !d.ai.ready;
  return <button type="button" class={`btn ${kind}`} disabled={busy || off || disabled} title={off ? 'Connect Claude in Settings to use this' : undefined} aria-busy={busy}
    onClick={async () => { if (ask && !window.confirm(ask)) return; setBusy(true); await act(run, done); if (alive.current) setBusy(false); }} {...rest}>{busy ? (ai ? 'Claude is working…' : 'One moment…') : children}</button>;
}
export const NeedsClaude = () => { const { d } = useApp(); return d.ai.ready ? null : <p class="notice">Claude is not connected yet. Everything based on your own figures works; writing and interpretation need an API key. <a href="#/settings">Connect it in Settings</a>.</p>; };

export function Form({ onSubmit, children, submit = 'Save', done = 'Saved', onDone, reset = true }) {
  const { act } = useApp(), [busy, setBusy] = useState(false);
  return <form class="form" onSubmit={async e => {
    e.preventDefault(); const f = e.currentTarget, v = Object.fromEntries(new FormData(f)); setBusy(true);
    const ok = await act(() => onSubmit(v), done); setBusy(false); if (ok) { if (reset) f.reset(); onDone?.(); }
  }}>{children}<div><button class="btn primary" disabled={busy}>{busy ? 'One moment…' : submit}</button></div></form>;
}
export function Dialog({ title, onClose, children }) {
  const ref = useRef();
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog ref={ref} onClose={onClose} onClick={e => e.target === ref.current && ref.current.close()}><div class="dialogbody"><div class="panelhead"><h2>{title}</h2><button type="button" class="btn quiet" onClick={() => ref.current.close()}>Close</button></div>{children}</div></dialog>;
}
export function Thumb({ p, size = '' }) {
  const [bad, setBad] = useState(false);
  return <span class={`thumb ${size}`} aria-hidden="true">{p.thumbnail_url && !bad ? <img src={`/api/img/${p.id}`} alt="" loading="lazy" onError={() => setBad(true)} /> : <i>{FORMATS[p.format]}</i>}</span>;
}
export const Multiple = ({ p }) => p.multiple === null || p.multiple === undefined ? <Tag>no baseline yet</Tag> : <Tag tone={p.multiple >= 1.3 ? 'good' : p.multiple <= 0.7 ? 'bad' : ''}>{times(p.multiple)} typical</Tag>;
export const PostRow = ({ p, extra }) => <a class="postrow" href={`#/post/${p.id}`}><Thumb p={p} /><span class="grow"><b>{titleOf(p)}</b><small class="muted">{FORMATS[p.format]}, {date(p.published_at)}{p.category ? `, ${p.category}` : ''}</small>{extra}</span><span class="right"><b>{fmt(p.performance)}</b><small class="muted">{p.performanceBasis || 'no numbers'}</small></span><Multiple p={p} /></a>;
export const External = ({ href, children }) => safeUrl(href) ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>;
export const Text = ({ children }) => String(children || '').split(/\n{2,}/).map((p, i) => <p key={i} class="pre">{p}</p>);
export const List = ({ items }) => <ul class="plain">{(items || []).map((x, i) => <li key={i}>{x}</li>)}</ul>;
/** Light formatting for chat answers: bold, lists and headings. No HTML is ever inserted. */
export function Rich({ children }) {
  const inline = t => t.split(/(\*\*[^*]+\*\*)/).map((x, i) => x.startsWith('**') && x.endsWith('**') && x.length > 4 ? <b key={i}>{x.slice(2, -2)}</b> : x), out = [];
  for (const line of String(children).split('\n')) {
    const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/), h = line.match(/^#{1,4}\s+(.*)/), last = out.at(-1);
    if (li) { if (last?.list) last.list.push(line.trim()); else out.push({ list: [line.trim()] }); } else if (h) out.push({ h: h[1] }); else if (line.trim()) out.push({ p: line });
  }
  return out.map((b, i) => b.list ? <ul key={i} class="plain">{b.list.map((x, j) => <li key={j}>{inline(x.replace(/^[-*•]\s+/, ''))}</li>)}</ul> : b.h ? <h3 key={i}>{inline(b.h)}</h3> : <p key={i}>{inline(b.p)}</p>);
}
