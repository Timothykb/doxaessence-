// Test-only stand-in for Meta and Claude. Invented numbers live here and nowhere in the app.
import http from 'node:http';
const DAY = 864e5, now = Date.now(), THEMES = [['Ik was bijna gestopt met mijn geloof. God had een ander plan.', 2.4], ['Mijn outfit voor vandaag', 0.7], ['Waarom ik mijn eigen merk begon als ondernemer', 1.2], ['3 lessen over discipline die ik te laat leerde', 1]];
export const media = Array.from({ length: 60 }, (_, i) => ({ id: `m${i}`, caption: `${THEMES[i % 4][0]} Deel ${60 - i}.\n\nVertel het me. #timothy`, media_type: i % 5 === 4 ? 'CAROUSEL_ALBUM' : 'VIDEO', media_product_type: i % 5 === 4 ? 'FEED' : 'REELS', permalink: `https://www.instagram.com/p/m${i}/`, timestamp: new Date(now - (i * 2.6 + 1) * DAY).toISOString().replace('Z', '+0000'), like_count: 50, comments_count: 4, k: THEMES[i % 4][1] * (1 + ((i * 37) % 11) / 30) * (i === 2 ? 3 : 1) }));
export const seen = { graph: [], claude: [], limited: false, expired: false };
const ok = (res, b) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); }, bad = (res, code, message, status = 400) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { code, message } })); };
const fill = s => s.enum ? s.enum[0] : s.type === 'object' ? Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, k === 'source_url' ? 'https://example.com/trend' : k === 'new_bio' ? 'Testbio' : fill(v)])) : s.type === 'array' ? [fill(s.items), fill(s.items)] : s.type === 'integer' ? 80 : 'Testtekst van de nagebootste Claude.';

function graph(req, res, url) {
  const q = url.searchParams, path = url.pathname.replace(/^\/v[\d.]+/, ''), metric = (q.get('metric') || '').split(',');
  seen.graph.push(path + '?' + metric);
  if (!q.get('access_token')) return bad(res, 190, 'No token');
  if (seen.expired) return bad(res, 190, 'Error validating access token: Session has expired', 401);
  if (seen.limited) return bad(res, 4, 'Application request limit reached', 403);
  if (path === '/me/accounts') return ok(res, { data: [{ name: 'Page', access_token: 'page-token-0123456789', instagram_business_account: { id: '178', username: 'timothy.boona' } }] });
  if (path === '/me') return ok(res, { user_id: '178', username: q.get('access_token').startsWith('wrong') ? 'someone' : 'timothy.boona', account_type: 'MEDIA_CREATOR' });
  if (path === '/178' && q.get('fields').startsWith('business_discovery')) { const u = q.get('fields').match(/username\(([^)]+)/)[1]; return u === 'private.person' ? bad(res, 110, 'The user is not found') : ok(res, { business_discovery: { id: `c-${u}`, username: u, name: 'Creator', followers_count: 12000, follows_count: 5, media_count: 9, media: { data: media.slice(0, 10).map((m, i) => ({ ...m, id: `${u}${i}`, view_count: i === 1 ? 90000 : 9000 + i })) } } }); }
  if (path === '/178') return ok(res, { username: 'timothy.boona', name: 'Timothy Boons', biography: 'Testbiografie', followers_count: 2480, follows_count: 410, media_count: 60 });
  if (path === '/178/media') { const at = Number(q.get('after') || 0), n = Number(q.get('limit')); return ok(res, { data: media.slice(at, at + n).map(({ k, ...m }) => m), paging: at + n < media.length ? { cursors: { after: String(at + n) }, next: 'x' } : {} }); }
  const tv = (name, value) => ({ name, period: 'day', total_value: { value } });
  if (path === '/178/insights') {
    if (metric[0] === 'online_followers') return ok(res, { data: [{ name: 'online_followers', values: [{ value: Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, 100 + Math.round(90 * Math.sin((h - 4) / 24 * 6.28))])) }] }] });
    if (/demographics/.test(metric[0])) { const b = q.get('breakdown'), R = { age: [['18-24', 900], ['25-34', 1100], ['35-44', 300]], gender: [['F', 1100], ['M', 1200], ['U', 90]], country: [['NL', 1900], ['BE', 300]], city: [['Amsterdam', 700], ['Rotterdam', 400]] }[b]; return ok(res, { data: [{ name: metric[0], total_value: { breakdowns: [{ results: R.map(([k, value]) => ({ dimension_values: [k], value })) }] } }] }); }
    const since = Number(q.get('since')) * 1000, age = Math.round((now - since) / DAY), w = (1 + (age % 7) / 10) * (1.5 - age / 200);
    if (Number(q.get('until')) * 1000 - since > DAY * 1.1 || q.get('metric_type') !== 'total_value') return bad(res, 100, 'bad range');
    if (q.get('breakdown')) return ok(res, { data: [{ name: metric[0], total_value: { breakdowns: [{ results: metric[0] === 'follows_and_unfollows' ? [{ dimension_values: ['FOLLOWER'], value: Math.round(14 * w) }, { dimension_values: ['NON_FOLLOWER'], value: 4 }] : [{ dimension_values: ['FOLLOWER'], value: 200 }, { dimension_values: ['NON_FOLLOWER'], value: 500 }] }] } }] });
    // The names Meta documents for day totals with Instagram Login (checked against v27.0)
    const unknown = metric.find(m => !['accounts_engaged', 'comments', 'likes', 'profile_links_taps', 'profile_views', 'reach', 'replies', 'saves', 'shares', 'total_interactions', 'views', 'website_clicks'].includes(m));
    if (unknown) return bad(res, 100, `(#100) metric ${unknown} is not valid`);
    return ok(res, { data: metric.map(m => tv(m, Math.round({ views: 1300, reach: 700, total_interactions: 90, likes: 60 }[m] * w || 8 * w))) });
  }
  const m = media.find(x => path === `/${x.id}/insights`);
  if (m) {
    if (m.id === 'm59') return bad(res, 10, 'Media posted before business account conversion');
    if (metric.includes('reels_skip_rate')) return bad(res, 100, '(#100) metric[8] must be one of the following values: views, reach');
    if (metric.includes('ig_reels_avg_watch_time') && m.media_product_type !== 'REELS') return bad(res, 100, 'metric not supported');
    const v = Math.round(1400 * m.k), r = Math.round(v * 0.72), V = { views: v, reach: r, likes: Math.round(r * 0.06), comments: Math.round(r * 0.006 * m.k), shares: Math.round(r * 0.008 * m.k), saved: Math.round(r * 0.009), total_interactions: Math.round(r * (0.075 + 0.014 * m.k)), ig_reels_avg_watch_time: 9400, follows: 2, profile_visits: 14 };
    return ok(res, { data: metric.map(n => ({ name: n, values: [{ value: V[n] }] })) });
  }
  bad(res, 100, `Unknown path ${path}`, 404);
}
async function claude(req, res, body) {
  const b = JSON.parse(body); seen.claude.push({ b, h: req.headers });
  const wrong = (req.headers['x-api-key'] || req.headers.authorization) !== 'Bearer test-key' ? 'key' : b.temperature !== undefined ? 'temperature' : b.thinking?.type === 'disabled' ? 'thinking' : b.fallbacks !== 'default' ? 'fallbacks' : !String(req.headers['anthropic-beta']).includes('server-side-fallback') ? 'beta' : !b.stream ? 'stream' : null;
  if (wrong) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: wrong } })); }
  const last = b.messages.at(-1), text = typeof last.content === 'string' ? last.content : '', search = b.tools?.some(t => t.name === 'web_search'), tool = b.tools?.some(t => t.name === 'add_idea') && /idee|idea/i.test(text);
  let blocks;
  if (b.output_config?.format) { const r = fill(b.output_config.format.schema); if (r.posts) { const ids = JSON.parse(b.messages[0].content.match(/<posts>(.*)<\/posts>/s)[1]); r.posts = ids.map(p => ({ id: p.id, category: 'Storytelling', topic: 'Test', hook: 'Testhook?', hook_type: 'Question' })); } if (r.trends) { r.trends[1].name = 'Zonder bron'; r.trends[1].source_url = 'https://invented.example/'; } blocks = [{ type: 'text', text: JSON.stringify(r) }]; }
  else if (search) blocks = [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'x' } }, { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://example.com/trend', title: 'Trendbron', encrypted_content: 'x', page_age: null }] }, { type: 'text', text: 'Notities' }];
  else if (tool) blocks = [{ type: 'text', text: 'Ik zet hem erbij.' }, { type: 'tool_use', id: 't1', name: 'add_idea', input: { title: 'Idee uit de chat', concept: 'c', hook: 'h', why: 'w', format: 'REEL' } }];
  else blocks = [{ type: 'text', text: 'Dit is een **testantwoord**.\n\n- punt een\n- punt twee' }];
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const ev = (type, d) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
  ev('message_start', { message: { id: 'msg', type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } });
  blocks.forEach((x, index) => {
    const t = x.type === 'text', u = x.type === 'tool_use' || x.type === 'server_tool_use';
    ev('content_block_start', { index, content_block: t ? { type: 'text', text: '' } : u ? { ...x, input: {} } : x });
    if (t) for (const part of x.text.match(/[\s\S]{1,400}/g)) ev('content_block_delta', { index, delta: { type: 'text_delta', text: part } });
    if (u) ev('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(x.input) } });
    ev('content_block_stop', { index });
  });
  ev('message_delta', { delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 500 } }); ev('message_stop', {}); res.end();
}
export const start = port => new Promise(r => { const s = http.createServer(async (req, res) => { let body = ''; for await (const c of req) body += c; const url = new URL(req.url, 'http://x'); try { if (url.pathname.startsWith('/v1/messages')) await claude(req, res, body); else graph(req, res, url); } catch (e) { console.error('mock', e); res.writeHead(500); res.end('{}'); } }).listen(port, '127.0.0.1', () => r(s)); });
