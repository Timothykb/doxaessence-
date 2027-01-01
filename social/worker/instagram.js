// The only file that knows Meta's API. Another platform gets its own file with the same outputs.
import { HttpError, one, run, encrypt, decrypt, nowIso } from './util.js';

export const SCOPES = ['instagram_business_basic', 'instagram_business_manage_insights'];

export class MetaError extends Error {
  constructor(status, e = {}) { super(e.error_user_msg || e.message || `Meta returned ${status}`); this.code = e.code; this.status = status; }
  get auth() { return this.code === 190 || this.code === 102; }
  get limited() { return [4, 17, 32, 613, 80002].includes(this.code) || this.status === 429; }
}

/** Not a failure: this run has used its calls and the next one continues. */
export class BudgetSpent extends Error {}

/** Counts calls, so one run stays inside the Workers limit on outgoing requests. */
export class Meta {
  constructor(env, provider, token, budget = { left: 40 }) { Object.assign(this, { env, provider, token, budget }); }
  get root() { return this.provider === 'instagram' ? this.env.GRAPH_IG_BASE || 'https://graph.instagram.com' : this.env.GRAPH_FB_BASE || 'https://graph.facebook.com'; }
  async get(path, params = {}, { versioned = true } = {}) {
    if (this.budget.left <= 0) throw new BudgetSpent('call budget spent');
    this.budget.left--;
    const url = new URL(`${this.root}${versioned ? `/${this.env.META_API_VERSION || 'v27.0'}` : ''}/${path}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, v);
    url.searchParams.set('access_token', this.token);
    let res;
    try { res = await fetch(url, { signal: AbortSignal.timeout(20000) }); }
    catch { throw new MetaError(0, { message: 'Instagram did not answer in time.' }); } // never echo the URL: it holds the token
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) throw new MetaError(res.status, body.error);
    return body;
  }
}

export async function connection(env, provider, budget) {
  const c = await one(env.DB, 'SELECT * FROM connections WHERE provider = ?', provider);
  return c && { ...c, api: new Meta(env, provider, await decrypt(env, c.token_enc), budget) };
}
async function store(env, provider, { id, username, token, expires }) {
  await run(env.DB, `INSERT INTO connections (provider, external_id, username, token_enc, expires_at, refreshed_at, status, error) VALUES (?,?,?,?,?,?,'ok',NULL)
    ON CONFLICT (provider) DO UPDATE SET external_id=excluded.external_id, username=excluded.username, token_enc=excluded.token_enc, expires_at=excluded.expires_at, refreshed_at=excluded.refreshed_at, status='ok', error=NULL`,
    provider, String(id), username, await encrypt(env, token), expires, nowIso());
  return { provider, username };
}
const inSeconds = s => (s ? new Date(Date.now() + s * 1000).toISOString() : null);

export async function connectWithToken(env, provider, token) {
  token = String(token || '').trim();
  if (token.length < 20 || /\s/.test(token)) throw new HttpError(400, 'That does not look like an access token.');
  try { return provider === 'instagram' ? await connectInstagram(env, token) : await connectFacebook(env, token); }
  catch (e) { if (e instanceof MetaError) throw new HttpError(400, `Meta refused the token: ${e.message}`); throw e; }
}
async function connectInstagram(env, token, expires) {
  const api = new Meta(env, 'instagram', token);
  const me = await api.get('me', { fields: 'user_id,username,account_type' });
  const own = await one(env.DB, 'SELECT * FROM accounts WHERE is_own = 1');
  if (me.username !== own.username) throw new HttpError(400, `This token belongs to @${me.username}, not to @${own.username}. Change the account name in Settings first if that is what you want.`);
  // A pasted dashboard token is long-lived (60 days). Its real end date becomes known at the first refresh.
  return store(env, 'instagram', { id: me.user_id, username: me.username, token, expires: expires || inSeconds(60 * 86400) });
}
async function connectFacebook(env, token) {
  let api = new Meta(env, 'facebook', token), expires = null;
  if (env.FB_APP_ID && env.FB_APP_SECRET) {
    const long = await api.get('oauth/access_token', { grant_type: 'fb_exchange_token', client_id: env.FB_APP_ID, client_secret: env.FB_APP_SECRET, fb_exchange_token: token });
    api = new Meta(env, 'facebook', long.access_token);
  }
  const pages = await api.get('me/accounts', { fields: 'name,access_token,instagram_business_account{id,username}' });
  const page = pages.data?.find(p => p.instagram_business_account);
  if (!page) throw new HttpError(400, 'No Facebook Page with a linked Instagram professional account was found for this token.');
  if (!(env.FB_APP_ID && env.FB_APP_SECRET)) expires = inSeconds(3600); // without an exchange we must assume a short-lived token
  return store(env, 'facebook', { id: page.instagram_business_account.id, username: page.instagram_business_account.username, token: page.access_token, expires });
}

export function authorizeUrl(env, origin, state) {
  if (!env.IG_APP_ID || !env.IG_APP_SECRET) throw new HttpError(400, 'IG_APP_ID and IG_APP_SECRET are not set. Paste a token instead, or add both secrets.');
  const u = new URL('https://www.instagram.com/oauth/authorize');
  u.search = new URLSearchParams({ client_id: env.IG_APP_ID, redirect_uri: `${origin}/api/connect/instagram/callback`, response_type: 'code', scope: SCOPES.join(','), state });
  return u.toString();
}
export async function finishOAuth(env, origin, code) {
  const res = await fetch(`${env.IG_OAUTH_BASE || 'https://api.instagram.com'}/oauth/access_token`, { method: 'POST', body: new URLSearchParams({ client_id: env.IG_APP_ID, client_secret: env.IG_APP_SECRET, grant_type: 'authorization_code', redirect_uri: `${origin}/api/connect/instagram/callback`, code: code.replace(/#_$/, '') }) });
  const body = await res.json().catch(() => ({})), short = body.data?.[0]?.access_token || body.access_token;
  if (!short) throw new HttpError(400, `Instagram did not return a token: ${body.error_message || res.status}`);
  const long = await new Meta(env, 'instagram', short).get('access_token', { grant_type: 'ig_exchange_token', client_secret: env.IG_APP_SECRET }, { versioned: false });
  return connectInstagram(env, long.access_token, inSeconds(long.expires_in));
}
/** Long-lived tokens last 60 days and can be renewed once they are a day old. */
export async function refreshToken(env, c) {
  if (c.provider !== 'instagram' || Date.now() - Date.parse(c.refreshed_at) < 7 * 864e5) return;
  const r = await c.api.get('refresh_access_token', { grant_type: 'ig_refresh_token' }, { versioned: false });
  await run(env.DB, "UPDATE connections SET token_enc = ?, expires_at = ?, refreshed_at = ?, status = 'ok', error = NULL WHERE provider = 'instagram'", await encrypt(env, r.access_token), inSeconds(r.expires_in), nowIso());
  c.api.token = r.access_token;
}

const FORMATS = { CAROUSEL_ALBUM: 'CAROUSEL', IMAGE: 'IMAGE', VIDEO: 'VIDEO' };
export const mapMedia = m => ({ external_id: m.id, published_at: new Date(m.timestamp).toISOString(), format: m.media_product_type === 'REELS' ? 'REEL' : FORMATS[m.media_type] || m.media_type || 'IMAGE', caption: m.caption || '', permalink: m.permalink || null, thumbnail_url: m.thumbnail_url || m.media_url || null, likes: m.like_count ?? null, comments: m.comments_count ?? null, views: m.view_count ?? null });

// Metric names, asked for in groups. When Meta retires one, the group falls back to one-by-one and the rest survive.
const MEDIA_METRICS = { REEL: ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions', 'ig_reels_avg_watch_time', 'reels_skip_rate'], other: ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions', 'follows', 'profile_visits'] };
const COLUMN = { saved: 'saves', total_interactions: 'interactions', ig_reels_avg_watch_time: 'avg_watch_sec', reels_skip_rate: 'skip_rate' };
const DAY_METRICS = ['views', 'reach', 'accounts_engaged', 'total_interactions', 'likes', 'comments', 'shares', 'saves', 'replies', 'profile_views', 'website_clicks'];
const DAY_NAME = { total_interactions: 'interactions', profile_views: 'profile_visits', website_clicks: 'link_taps' };

const valueOf = d => d.total_value?.value ?? d.values?.[0]?.value ?? null;
async function metrics(api, path, names, params, retired) {
  const ask = names.filter(n => !retired.has(n));
  try { return (await api.get(path, { ...params, metric: ask.join(',') })).data || []; }
  catch (e) {
    if (!(e instanceof MetaError) || e.code !== 100 || ask.length < 2 || !/metric/i.test(e.message)) throw e;
    const out = [];
    for (const n of ask) try { out.push(...((await api.get(path, { ...params, metric: n })).data || [])); } catch (x) { if (x instanceof MetaError && x.code === 100 && /metric/i.test(x.message)) retired.add(n); else throw x; }
    return out;
  }
}
export async function mediaInsights(api, media, retired) {
  const out = {}, names = media.format === 'REEL' ? MEDIA_METRICS.REEL : MEDIA_METRICS.other;
  for (const d of await metrics(api, `${media.external_id}/insights`, names, {}, retired)) {
    let v = valueOf(d); if (v === null) continue;
    if (d.name === 'ig_reels_avg_watch_time') v /= 1000; // milliseconds
    out[COLUMN[d.name] || d.name] = v;
  }
  return out;
}
export async function dayInsights(api, id, since, until, retired) {
  const base = { period: 'day', metric_type: 'total_value', since, until }, out = {};
  for (const d of await metrics(api, `${id}/insights`, DAY_METRICS, base, retired)) { const v = valueOf(d); if (v !== null) out[DAY_NAME[d.name] || d.name] = v; }
  for (const [list, map] of [
    [['follows_and_unfollows'], { FOLLOWER: 'follows', NON_FOLLOWER: 'unfollows' }],
    [['reach'], { FOLLOWER: 'reach_followers', NON_FOLLOWER: 'reach_non_followers' }],
  ]) try {
    const r = await api.get(`${id}/insights`, { ...base, metric: list.join(','), breakdown: 'follow_type' });
    for (const x of r.data?.[0]?.total_value?.breakdowns?.[0]?.results || []) if (map[x.dimension_values[0]]) out[map[x.dimension_values[0]]] = x.value;
  } catch (e) { if (!(e instanceof MetaError) || e.auth || e.limited || e.code !== 100) throw e; } // not offered below 100 followers
  return out;
}
export async function audienceInsights(api, id, metric, breakdown) {
  const r = await api.get(`${id}/insights`, { metric, period: 'lifetime', timeframe: 'this_month', metric_type: 'total_value', breakdown });
  return (r.data?.[0]?.total_value?.breakdowns?.[0]?.results || []).map(x => ({ key: x.dimension_values.join(' '), value: x.value }));
}
export async function onlineFollowers(api, id, since, until) {
  const r = await api.get(`${id}/insights`, { metric: 'online_followers', period: 'lifetime', since, until });
  return (r.data?.[0]?.values || []).filter(v => v.value && Object.keys(v.value).length);
}
export async function discover(api, igId, username) {
  const media = 'media.limit(50){id,caption,like_count,comments_count,view_count,media_type,media_product_type,timestamp,permalink}';
  return (await api.get(igId, { fields: `business_discovery.username(${username}){id,username,name,biography,website,followers_count,follows_count,media_count,profile_picture_url,${media}}` })).business_discovery;
}
export const ownConnection = async (env, budget) => await connection(env, 'instagram', budget) || await connection(env, 'facebook', budget);
