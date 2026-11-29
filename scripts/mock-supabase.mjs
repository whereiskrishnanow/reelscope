// Dev-only mock of the Supabase endpoints ReelScope uses (anonymous auth, reports table,
// `instagram` Edge Function), so the Instagram flow can be exercised without real accounts.
//
//   node scripts/mock-supabase.mjs            # listens on :54329
//   npm run dev:mock                           # app on :5181 pointed at the mock
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.MOCK_PORT ?? 54329);
let APP = 'http://localhost:5181';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const samples = path.join(root, 'public', 'samples');

const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
const session = () => ({ access_token: 'mock-jwt', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'mock-refresh', user });
let connected = false;
const reports = new Map();

const reels = [
  { id: '17900000000000001', file: 'sample-morning-habits', caption: '3 morning habits that doubled my focus ☀️ #productivity #morningroutine', likes: 1840, comments: 96, days: 3 },
  { id: '17900000000000002', file: 'sample-street-food', caption: 'Hyderabad street food under ₹200 🍛\nFull tour in comments', likes: 612, comments: 41, days: 9 },
  { id: '17900000000000003', file: 'sample-pasta', caption: 'Pasta cremosa en 10 minutos', likes: 233, comments: 12, days: 20 },
].map((r, i) => ({
  ...r,
  shortcode: ['DgMOCK0001a', 'DgMOCK0002b', 'DgMOCK0003c'][i],
  timestamp: new Date(Date.now() - r.days * 86400_000).toISOString(),
}));

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'access-control-allow-origin': APP, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-length', 'content-type': 'application/json', ...headers });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b ? JSON.parse(b) : {})); });

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (/^http:\/\/localhost:\d+$/.test(req.headers.origin ?? '')) APP = req.headers.origin; // dev only
  if (req.method === 'OPTIONS') return send(res, 204, '');
  // ---- auth
  if (url.pathname === '/auth/v1/signup' || url.pathname === '/auth/v1/token') return send(res, 200, session());
  if (url.pathname === '/auth/v1/user') return send(res, 200, user);
  // ---- reports table
  if (url.pathname === '/rest/v1/reports') {
    if (req.method === 'GET') return send(res, 200, [...reports.values()].map((data) => ({ data })));
    if (req.method === 'POST') { const rows = await readBody(req); for (const r of [].concat(rows)) reports.set(r.id, r.data); return send(res, 201, []); }
    if (req.method === 'DELETE') return send(res, 204, '');
  }
  // ---- static thumbnails for the fake media list
  if (url.pathname.startsWith('/media/')) {
    const f = path.join(samples, path.basename(url.pathname));
    if (fs.existsSync(f)) return send(res, 200, fs.readFileSync(f), { 'content-type': 'image/jpeg' });
  }
  // ---- instagram edge function
  if (url.pathname === '/functions/v1/instagram' && req.method === 'POST') {
    const body = await readBody(req);
    const authed = req.headers.authorization === 'Bearer mock-jwt';
    const reel = reels.find((r) => r.id === body.mediaId);
    switch (body.action) {
      case 'config': return send(res, 200, { appId: '1234567890', scopes: ['instagram_business_basic', 'instagram_business_manage_insights'], redirectUris: [`${APP}/`] });
      case 'status': return send(res, authed ? 200 : 401, authed ? (connected ? { connected: true, username: 'demo_creator' } : { connected: false }) : { error: 'Not signed in.' });
      case 'exchange': if (body.code !== 'GOODCODE') return send(res, 400, { error: 'Invalid sign-in response.' }); connected = true; return send(res, 200, { username: 'demo_creator', accountType: 'MEDIA_CREATOR' });
      case 'disconnect': connected = false; return send(res, 200, { ok: true });
      case 'media':
        if (!connected) return send(res, 404, { error: 'Instagram is not connected.' });
        return send(res, 200, { items: reels.map((r) => ({ id: r.id, caption: r.caption, permalink: `https://www.instagram.com/reel/${r.shortcode}/`, shortcode: r.shortcode, thumbnail: `http://localhost:${PORT}/media/${r.file}.jpg`, timestamp: r.timestamp, likes: r.likes, comments: r.comments })), after: null });
      case 'insights':
        if (!reel) return send(res, 400, { error: 'Bad media id.' });
        return send(res, 200, { metrics: { views: reel.likes * 21, reach: reel.likes * 15, likes: reel.likes, comments: reel.comments, shares: Math.round(reel.likes * 0.12), saved: Math.round(reel.likes * 0.3), ig_reels_avg_watch_time: 9400, reels_skip_rate: 38.5 } });
      case 'video': {
        if (!reel) return send(res, 400, { error: 'Bad media id.' });
        const f = path.join(samples, `${reel.file}.mp4`);
        const buf = fs.readFileSync(f);
        return send(res, 200, buf, { 'content-type': 'video/mp4', 'content-length': String(buf.length) });
      }
    }
    return send(res, 400, { error: 'Unknown action.' });
  }
  send(res, 404, { error: `mock: no route for ${req.method} ${url.pathname}` });
}).listen(PORT, () => console.log(`mock supabase on http://localhost:${PORT}`));
