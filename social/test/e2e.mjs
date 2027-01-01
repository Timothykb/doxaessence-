// Runs the real Worker with a real local database against the stand-in servers, then opens it in a browser.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start, seen } from './mock.mjs';

const PORT = 8799, MOCK = 8798, base = `http://127.0.0.1:${PORT}`, dir = mkdtempSync(join(tmpdir(), 'social-')), shots = process.env.SHOTS, PW = 'correct-horse-battery';
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_API_TOKEN: '' }, W = ['exec', 'wrangler'];
const mock = await start(MOCK);
execFileSync('pnpm', [...W, 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', dir], { env, stdio: 'pipe' });
const vars = { DASHBOARD_PASSWORD: PW, SESSION_SECRET: 'x'.repeat(40), ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${MOCK}`, GRAPH_IG_BASE: `http://127.0.0.1:${MOCK}`, GRAPH_FB_BASE: `http://127.0.0.1:${MOCK}` };
const srv = spawn('pnpm', [...W, 'dev', '--port', PORT, '--ip', '127.0.0.1', '--persist-to', dir, ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { env, detached: true });
let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
const stop = () => { try { process.kill(-srv.pid); } catch {} mock.close(); rmSync(dir, { recursive: true, force: true }); };
let cookie = '', n = 0;
const call = async (method, path, body, o = {}) => { const r = await fetch(`${base}/api/${path}`, { method, headers: { Cookie: cookie, Origin: base, 'Content-Type': 'application/json', ...o.headers }, body: body && JSON.stringify(body), redirect: 'manual' }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j, h: r.headers }; };
const ok = async (...a) => { const r = await call(...a); assert.equal(r.s, 200, `${a[0]} ${a[1]}: ${JSON.stringify(r.j)}`); return r.j; };
const t = async (name, fn) => { await fn(); n++; console.log('ok -', name); };
try {
  for (let i = 0; ; i++) { try { await fetch(`${base}/api/session`); break; } catch { if (i > 80) throw new Error('server did not start'); await new Promise(r => setTimeout(r, 500)); } }
  await t('everything is closed without a session', async () => { for (const p of ['data', 'export', 'img/1']) assert.equal((await call('GET', p)).s, 401); assert.equal((await call('POST', 'sync')).s, 401); });
  await t('login: wrong password, other origin, right password', async () => {
    assert.equal((await call('POST', 'login', { password: 'no' })).s, 401); assert.equal((await call('POST', 'login', { password: PW }, { headers: { Origin: 'https://evil.example' } })).s, 403);
    const r = await call('POST', 'login', { password: PW }); assert.equal(r.s, 200); cookie = r.h.get('set-cookie').split(';')[0];
    const good = cookie; cookie = cookie.slice(0, -3) + 'abc'; assert.equal((await call('GET', 'data')).s, 401); cookie = good;
  });
  await t('starts empty, with no invented figures', async () => { const d = await ok('GET', 'data'); assert.equal(d.content.length, 0); assert.deepEqual(d.daily, {}); assert.equal(d.snapshots.length, 0); assert.equal((await call('POST', 'sync')).s, 409); });
  const rows = [{ published_at: '2026-10-01T10:00', format: 'REEL', caption: 'Alleen in import', views: '100', likes: '7' }, { published_at: '2026-12-20T10:00', format: 'REEL', caption: 'Dubbel', permalink: 'https://www.instagram.com/p/m0/', views: '10' }, { published_at: 'x', format: 'REEL' }];
  await t('import, with bad rows reported and repeats ignored', async () => { const r = await ok('POST', 'import', { rows }); assert.equal(r.saved, 2); assert.equal(r.errors.length, 1); await ok('POST', 'import', { rows }); assert.equal((await ok('GET', 'data')).content.length, 2); });
  await t('token of another account is refused', async () => { const r = await call('POST', 'connect/token', { provider: 'instagram', token: 'wrong-token-0123456789' }); assert.equal(r.s, 400); assert.match(r.j.error, /@someone/); });
  const syncAll = async () => { let r, i = 0; do { const before = seen.graph.length; r = await ok('POST', 'sync'); assert.ok(seen.graph.length - before <= 40, 'call budget'); } while (!r.done && ++i < 40); return i + 1; };
  await t('full update in bounded steps', async () => {
    await ok('POST', 'connect/token', { provider: 'instagram', token: 'good-token-0123456789' }); await ok('POST', 'connect/token', { provider: 'facebook', token: 'good-token-0123456789' });
    await ok('POST', 'creators', { username: '@Good.Creator' }); await ok('POST', 'creators', { username: 'private.person' });
    const steps = await syncAll(); assert.ok(steps > 3); const d = await ok('GET', 'data');
    assert.equal(d.content.length, 61, 'imported post m0 merged with the API post'); assert.equal(d.syncs[0].status, 'ok'); assert.match(d.syncs[0].notes.join(), /reels_skip_rate/);
    assert.ok(Object.keys(d.daily.views).length >= 90); assert.ok(d.daily.follows && d.daily.reach_non_followers); assert.equal(d.snapshots.at(-1).followers, 2480);
    const p = d.content.find(c => c.external_id === 'm1'); assert.equal(p.avg_watch_sec, 9.4); assert.ok(p.saves > 0); assert.ok(d.content.find(c => c.external_id === 'm59').metrics_error);
    assert.ok(d.audience.followers.age.length && d.audience.online.length === 24); assert.equal(d.creators[0].posts.length, 10); assert.ok(d.creators[1].sync_error); assert.ok(!JSON.stringify(d).includes('token-0123'), 'no token leaves the server');
  });
  await t('a second update adds no duplicate history', async () => { const a = (await ok('GET', 'export')).tables; await syncAll(); const b = (await ok('GET', 'export')).tables; assert.equal(a.content.length, b.content.length); assert.equal(a.content_metrics.length, b.content_metrics.length); assert.ok(!JSON.stringify(b).includes('token_enc')); });
  await t('hourly limit pauses, expired token is reported', async () => {
    seen.limited = true; assert.equal((await ok('POST', 'sync')).paused, true); seen.limited = false; await syncAll();
    seen.expired = true; assert.equal((await call('POST', 'sync')).s, 502); seen.expired = false; assert.equal((await ok('GET', 'data')).connections.find(c => c.provider === 'instagram').status, 'error');
    await ok('POST', 'alerts'); assert.ok((await ok('GET', 'data')).recommendations.some(r => r.dedupe_key === 'connection-instagram')); await syncAll(); assert.ok(!(await ok('GET', 'data')).recommendations.some(r => r.dedupe_key === 'connection-instagram' && r.status === 'new'), 'closes itself');
  });
  await t('manual labels survive an update', async () => { const p = (await ok('GET', 'data')).content.find(c => c.external_id === 'm3'); await ok('PATCH', `content/${p.id}`, { hook: 'Mijn eigen hook', category_id: 1 }); await syncAll(); const q = (await ok('GET', 'data')).content.find(c => c.id === p.id); assert.equal(q.hook, 'Mijn eigen hook'); assert.equal(q.category_id, 1); });
  await t('every Claude feature', async () => {
    assert.ok((await ok('POST', 'ai/classify')).result.updated > 0);
    for (const [k, b] of [['brand'], ['ideas', { count: 2 }], ['lab', { mode: 'hooks', input: 'x' }], ['profile'], ['creators'], ['audience'], ['post', { id: (await ok('GET', 'data')).content[5].id }]]) assert.ok((await ok('POST', `ai/${k}`, b || {})).result, k);
    const tr = (await ok('POST', 'ai/trends', {})).result; assert.deepEqual(tr, { found: 1, dropped: 1 });
    const d = await ok('GET', 'data'); assert.ok(d.ai.cost > 0); assert.equal(d.trends.length, 1); assert.ok(seen.claude.every(c => !JSON.stringify(c.b).includes('token-0123')));
  });
  await t('chat streams, and saves an idea through the tool', async () => { const r = await call('POST', 'ai/chat', { message: 'Voeg een idee toe' }); assert.match(r.j, /"idea"/); assert.match(r.j, /"done":true/); const d = await ok('GET', 'data'); assert.ok(d.planner.some(p => p.title === 'Idee uit de chat')); assert.equal(d.chat.length, 2); });
  await t('spending limit stops Claude', async () => { await ok('PUT', 'settings', { ai_budget: 0 }); assert.equal((await call('POST', 'ai/ideas', {})).s, 402); await ok('PUT', 'settings', { ai_budget: 20 }); });
  await t('planner, experiments, input checks', async () => {
    const d = await ok('GET', 'data'), { id } = await ok('POST', 'planner', { title: 'Plan', planned_at: new Date().toISOString().slice(0, 10) }); await ok('PATCH', `planner/${id}`, { stage: 'published', content_id: d.content[0].id });
    assert.equal((await call('PATCH', `planner/${id}`, { stage: 'nope' })).s, 400); assert.equal((await call('POST', 'planner', {})).s, 400); assert.equal((await call('PATCH', 'accounts/1', { username: 'x' })).s, 404); assert.equal((await call('POST', 'categories', { name: 'Fashion' })).s, 409); assert.equal((await call('DELETE', `content/${d.content[0].id}`)).s, 409);
    const e = await ok('POST', 'experiments', { name: 'Hooktest', variable: 'Hook', metric: 'performance', label_a: 'Vraag', label_b: 'Stelling' }); for (const [i, p] of d.content.slice(6, 16).entries()) await ok('PUT', `experiments/${e.id}/items`, { content_id: p.id, variant: i % 2 ? 'a' : 'b' });
  });
  await t('schedule makes reports by itself, once', async () => { for (let i = 0; i < 2; i++) assert.equal((await fetch(`${base}/cdn-cgi/handler/scheduled?cron=17+*+*+*+*`)).status, 200); await new Promise(r => setTimeout(r, 2500)); const d = await ok('GET', 'data'), hour = new Date().getHours(); if (hour >= 6) assert.equal(d.reports.length, 2); await ok('POST', 'reports', { kind: 'weekly' }); await ok('POST', 'reports', { kind: 'monthly' }); assert.equal((await ok('GET', 'data')).reports.length, 2); });
  await t('backup restores exactly, and a broken one changes nothing', async () => { const a = await ok('GET', 'export'); assert.equal((await call('POST', 'restore', { app: 'x' })).s, 400); await ok('DELETE', `planner/${a.tables.planner[0].id}`); await ok('POST', 'restore', a); const b = await ok('GET', 'export'); assert.deepEqual(b.tables, a.tables); });

  const { chromium } = createRequire(import.meta.url)('playwright'), br = await chromium.launch(), errors = [];
  const ctx = await br.newContext({ viewport: { width: 1380, height: 900 } }), page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/401|404/.test(m.text())) errors.push(m.text()); });
  if (shots) mkdirSync(shots, { recursive: true });
  const snap = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }); };
  await t('browser: sign in and open every page in both modes and on a phone', async () => {
    await page.goto(base); await page.fill('input[name=password]', PW); await page.click('button'); await page.waitForSelector('nav');
    const id = (await ok('GET', 'data')).content[2].id, pl = (await ok('GET', 'data')).planner[0].id, all = ['overview', 'analytics', 'content', `post/${id}`, 'trends', 'ideas', 'calendar', `plan/${pl}`, 'lab', 'audience', 'creators', 'experiments', 'manager', 'reports', 'settings'];
    for (const [mode, w] of [['light', 1380], ['dark', 1380], ['light', 390]]) { await page.setViewportSize({ width: w, height: 900 }); await page.evaluate(m => { localStorage.mode = m; document.documentElement.dataset.mode = m; }, mode); for (const p of all) { await page.evaluate(x => { location.hash = `#/${x}`; }, p); await page.waitForTimeout(140); assert.ok(await page.locator('h1').count(), p); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${p} overflows at ${w}`); await snap(`${mode}-${w}-${p.split('/')[0]}`); } }
  });
  await t('browser: plan, ask, write, import, switch palette, sign out', async () => {
    await page.setViewportSize({ width: 1380, height: 900 }); const to = async p => { await page.evaluate(x => { location.hash = `#/${x}`; }, p); await page.waitForTimeout(150); };
    await to('calendar'); await page.click('text=New item'); await page.fill('dialog input[name=title]', 'Via de browser'); await page.click('dialog .btn.primary'); await page.waitForSelector('.cal >> text=Via de browser');
    await page.locator('.board .card', { hasText: 'Via de browser' }).dragTo(page.locator('.lane').nth(2)); await page.waitForSelector('.lane:nth-child(3) >> text=Via de browser');
    await to('manager'); await page.fill('.ask textarea', 'Hoe gaat het?'); await page.press('.ask textarea', 'Enter'); await page.waitForSelector('.msg b >> text=testantwoord');
    await to('lab'); await page.locator('form').first().locator('textarea').fill('Een idee'); await page.click('text=Write variations'); await page.waitForSelector('article');
    await to('settings'); await page.setInputFiles('input[type=file][accept*=csv]', { name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Caption,Views\n2026-09-09,Uit csv,55\n') }); await page.waitForSelector('text=1 posts saved'); await page.click('text=Ocean'); assert.equal(await page.getAttribute('html', 'data-palette'), 'ocean');
    await page.click('text=Sign out'); await page.waitForSelector('input[name=password]');
  });
  assert.deepEqual(errors, []); await br.close();
  await t('eight wrong passwords lock the login', async () => { let s; for (let i = 0; i < 9; i++) s = (await call('POST', 'login', { password: `no${i}` })).s; assert.equal(s, 429); });
  console.log(`\n${n} checks passed`); stop(); process.exit(0);
} catch (e) { await new Promise(r => setTimeout(r, 800)); console.error(`\nFAILED after ${n}:`, e, '\n', log.split('\n').filter(l => !l.includes('[wrangler:info]') && !l.includes('undici')).slice(-25).join('\n')); stop(); process.exit(1); }
