// Stand-in for window.claude, following the documented behaviour: frozen snapshots, strict paths, late answers.
(() => {
  const subs = [], J = x => JSON.parse(JSON.stringify(x)), freeze = o => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o); } return o; }, err = code => Object.freeze({ code, message: code });
  const check = d => { if (!d || typeof d !== 'object' || Array.isArray(d)) throw err('invalid_argument'); const walk = v => { if (v === undefined || Number.isNaN(v)) throw err('invalid_argument'); if (v && typeof v === 'object') Object.values(v).forEach(walk); }; walk(d); if (JSON.stringify(d).length > 262144) throw err('invalid_argument'); };
  const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === 'object' && !Array.isArray(v) && o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) ? merge(o[k], v) : v; return o; };
  const good = (p, odd) => { const s = p.split('/'); if (!s.every(x => /^[\w\-.~:@+]+$/.test(x)) || (s.length % 2 === 1) !== odd) throw new TypeError(`bad path ${p}`); };
  const snap = (id, v) => Object.freeze({ id, exists: v !== undefined, data: () => v, metadata: { fromCache: false, hasPendingWrites: false } });
  const deliver = async s => { const all = await window.__db('all', s.c); s.next({ docs: Object.entries(all).map(([id, v]) => snap(id, freeze(v))), metadata: { fromCache: false }, docChanges: () => [] }); };
  const busy = new Set(), op = async (kind, path, data) => {
    if (window.__failWrites) throw err('resource_exhausted'); if (busy.has(path)) window.__db('note', `overlapping write on ${path}`); busy.add(path);
    try { if (kind !== 'del') check(data); const [c, id] = path.split('/'), old = (await window.__db('all', c))[id]; if (kind === 'update' && !old) throw err('invalid_argument'); await window.__db(kind === 'del' ? 'del' : 'set', c, id, kind === 'update' ? merge(old, J(data)) : data && J(data)); await Promise.all(subs.filter(s => s.c === c).map(deliver)); } finally { busy.delete(path); }
  };
  const db = { doc: p => { good(p, false); return { set: d => op('set', p, d), update: d => op('update', p, d), delete: () => op('del', p) }; }, collection: c => { good(c, true); return { onSnapshot(next) { const s = { c, next }; subs.push(s); if (!window.__offline) setTimeout(() => deliver(s), 40); return () => {}; } }; } };
  const fill = s => Array.isArray(s) ? [fill(s[0]), fill(s[0])] : s && typeof s === 'object' ? Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === 'source_url' ? 'https://example.com/a' : fill(v)])) : s === 0 ? 40 : s.includes('|') ? s.split('|')[0] : 'Testtekst van Claude';
  const note = (k, x) => window.__db('ask', k, x);
  const sample = async (input, o = {}) => {
    await note('text', { input, search: !!o.webSearch, cache: o.cache }); if (o.signal?.aborted) throw err('cancelled'); if (window.__ai) throw err(window.__ai);
    if (o.webSearch) { if (o.tools) throw err('invalid_request'); return { text: 'notes https://example.com/a', truncated: false, sources: [{ url: 'https://example.com/a', title: 'Bron' }] }; }
    o.onText?.({ text: 'Dit is een ' }); await new Promise((r, j) => { const t = setTimeout(r, /Stop/.test(input.at(-1).content) ? 3000 : 120); o.signal?.addEventListener('abort', () => { clearTimeout(t); j(err('cancelled')); }); });
    if (/idee toe/.test(input.at(-1).content)) await o.tools[0].execute({ title: 'Idee uit de chat', concept: 'c', hook: 'h', why: 'w', format: 'REEL' }, {});
    o.onText?.({ text: 'Dit is een **testantwoord**' }); return { text: 'Dit is een **testantwoord**', truncated: false };
  };
  sample.json = async (input, o = {}) => {
    await note('json', { input, images: o.images?.length || 0, cache: o.cache }); if (window.__ai) throw err(window.__ai);
    const shape = JSON.parse(input.slice(input.lastIndexOf('\n') + 1)), v = fill(shape);
    if (shape.ideas) v.ideas[0].category = 'Lifestyle'; if (shape.trends) v.trends[1] = { ...v.trends[1], name: 'Zonder bron', source_url: 'https://verzonnen.example' };
    if (shape.posts) v.posts = JSON.parse(input.match(/<posts>(.*)<\/posts>/s)[1]).map(p => ({ id: p.id, category: 'Lifestyle', topic: 'onderwerp', hook: '', hook_type: 'Statement' }));
    if (shape.kind) Object.assign(v, window.__shot || { kind: 'post', post: { ...v.post, caption: 'Blessed with another year', published: '2026-12-17', views: 4321, reach: 3000, shares: null } });
    return v;
  };
  sample.limits = async () => ({ maxPromptBytes: 262144, images: { maxCount: 5, maxInputBytes: 2e7, mediaTypes: ['image/jpeg', 'image/png'] }, tools: { maxCount: 8 }, webSearch: { maxSearches: 5 } });
  const caps = { db, sample, downloads: { save: async f => { await window.__db('file', f.filename, f.data); } } };
  window.claude = { use: async n => window.__none ? null : caps[n] ?? null, hot: { data: {}, snapshot(f) { window.__snap = f; }, ready(f) { setTimeout(async () => f(await window.__db('hot'))); } } };
})();
