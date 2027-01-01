import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
export const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export async function api(method, path, body) {
  const res = await fetch(`/api/${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }).catch(() => { throw new Error('No connection to the server. Check your internet and try again.'); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || `The server answered with an error (${res.status}).`); e.status = res.status; throw e; }
  return data;
}
export const fmt = v => (v === null || v === undefined ? '–' : Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e4 ? `${(v / 1e3).toFixed(1)}K` : Math.round(v).toLocaleString('en-GB'));
export const pct = v => (v === null || v === undefined ? '–' : `${(v * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`);
export const times = v => (v === null || v === undefined ? '–' : `${v.toFixed(1)}×`);
export const signed = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v))}`;
export const date = (d, o = { day: 'numeric', month: 'short' }) => (d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-GB', o) : '–');
export const when = d => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');
export function ago(d) { const m = (Date.now() - new Date(d)) / 6e4; return m < 2 ? 'just now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; }
export const titleOf = p => p.hook || p.topic || `${({ REEL: 'Reel', CAROUSEL: 'Carousel', IMAGE: 'Photo', VIDEO: 'Video', STORY: 'Story' })[p.format] || 'Post'} of ${date(p.published_at)}`;
export const FORMATS = { REEL: 'Reel', CAROUSEL: 'Carousel', IMAGE: 'Photo', VIDEO: 'Video', STORY: 'Story' };
export const STAGES = { idea: 'Idea', research: 'Research', script: 'Script', recording: 'Recording', editing: 'Editing', ready: 'Ready to publish', published: 'Published', review: 'Performance review' };
export const safeUrl = u => (/^https?:\/\//.test(u || '') ? u : undefined);
export const go = p => { location.hash = `#/${p}`; };
