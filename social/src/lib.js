import { createContext } from 'preact';
import { useContext, useState } from 'preact/hooks';
export const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export { api, chat } from './backend.js';
/** State that survives a change of page, and a new version of this dashboard. */
const kept = {};
export const keepAll = () => kept, restoreKept = x => Object.assign(kept, x);
export function useKept(key, initial) { const [v, set] = useState(key in kept ? kept[key] : initial); return [v, x => { kept[key] = typeof x === 'function' ? x(key in kept ? kept[key] : initial) : x; set(kept[key]); }]; }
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
export const go = p => { location.hash = p; };
