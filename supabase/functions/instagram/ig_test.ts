// npx deno test --no-lock supabase/functions/instagram/ig_test.ts
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { discoverReel, exchangeCode, IgError, isInstagramCdn, linkedInstagram, listOwnReels, reelInsights, shortcodeOf } from './ig.ts';

type Route = (u: URL) => Response | undefined;
function stub(...routes: Route[]): typeof fetch & { calls: URL[] } {
  const calls: URL[] = [];
  const f = ((input: string | URL | Request) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    calls.push(u);
    for (const r of routes) {
      const res = r(u);
      if (res) return Promise.resolve(res);
    }
    return Promise.resolve(new Response(JSON.stringify({ error: { message: `no stub for ${u.pathname}` } }), { status: 404 }));
  }) as typeof fetch & { calls: URL[] };
  f.calls = calls;
  return f;
}
const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
const fail = (status: number, error: Record<string, unknown>) => new Response(JSON.stringify({ error }), { status });

Deno.test('exchangeCode: code → short token → long-lived token', async () => {
  const f = stub((u) => {
    if (!u.pathname.endsWith('/oauth/access_token')) return;
    if (u.searchParams.get('code') === 'abc') return ok({ access_token: 'SHORT', token_type: 'bearer', expires_in: 3600 });
    if (u.searchParams.get('fb_exchange_token') === 'SHORT') return ok({ access_token: 'LONG', expires_in: 5183999 });
  });
  assertEquals(await exchangeCode(f, { appId: 'a', appSecret: 's', redirectUri: 'https://x/', code: 'abc#_=_' }), { accessToken: 'LONG', expiresIn: 5183999 });
});

Deno.test('linkedInstagram finds the Page with an IG professional account', async () => {
  const f = stub((u) => (u.pathname.endsWith('/me/accounts') ? ok({ data: [{ name: 'No IG' }, { name: 'Brand', instagram_business_account: { id: '1784', username: 'brand' } }] }) : undefined));
  assertEquals(await linkedInstagram(f, 'T'), { id: '1784', username: 'brand' });
  const none = stub((u) => (u.pathname.endsWith('/me/accounts') ? ok({ data: [{ name: 'Only page' }] }) : undefined));
  const e = await assertRejects(() => linkedInstagram(none, 'T'), IgError);
  assertEquals(e.status, 409);
});

Deno.test('expired token → 401, rate limit → 429', async () => {
  const exp = stub(() => fail(400, { message: 'Error validating access token', code: 190 }));
  assertEquals((await assertRejects(() => listOwnReels(exp, 'T', '1'), IgError)).status, 401);
  const rl = stub(() => fail(400, { message: 'Application request limit reached', code: 4 }));
  assertEquals((await assertRejects(() => listOwnReels(rl, 'T', '1'), IgError)).status, 429);
});

Deno.test('discoverReel pages through media, finds the shortcode and computes benchmarks', async () => {
  const page1 = Array.from({ length: 50 }, (_, i) => ({ id: `p1-${i}`, media_type: 'VIDEO', media_product_type: 'REELS', shortcode: `AAA${i}xx`, permalink: `https://www.instagram.com/reel/AAA${i}xx/`, view_count: 1000 + i, like_count: 100, comments_count: 10 }));
  const target = { id: 'target', media_type: 'VIDEO', media_product_type: 'REELS', shortcode: 'TARGET123', permalink: 'https://www.instagram.com/reel/TARGET123/', view_count: 9000, like_count: 700, comments_count: 40, media_url: 'https://scontent-xyz.cdninstagram.com/v/video.mp4' };
  const f = stub((u) => {
    if (!u.pathname.endsWith('/1784')) return;
    const fields = u.searchParams.get('fields')!;
    const second = fields.includes('.after(CUR1)');
    return ok({
      business_discovery: {
        username: 'natgeo',
        name: 'National Geographic',
        followers_count: 280000000,
        media_count: 32000,
        media: second ? { data: [target, { id: 'img', media_type: 'IMAGE' }], paging: { cursors: { after: 'CUR2' } } } : { data: page1, paging: { cursors: { after: 'CUR1' } } },
      },
    });
  });
  const r = await discoverReel(f, 'T', '1784', 'natgeo', 'TARGET123');
  assertEquals(r.reel?.id, 'target');
  assertEquals(r.reel?.views, 9000);
  assertEquals(r.reel?.mediaUrl, target.media_url);
  assertEquals(r.account.followers, 280000000);
  assertEquals(r.benchmarks.sample, 30);
  assertEquals(r.benchmarks.medianLikes, 100);
  assertEquals(f.calls.length, 2);
});

Deno.test('discoverReel: non-professional account → friendly 404', async () => {
  const f = stub(() => fail(400, { message: 'Invalid user id', code: 110 }));
  const e = await assertRejects(() => discoverReel(f, 'T', '1', 'someone', 'ABCDE'), IgError);
  assertEquals(e.status, 404);
});

Deno.test('reelInsights falls back to one metric at a time', async () => {
  const f = stub((u) => {
    if (!u.pathname.endsWith('/insights')) return;
    const m = u.searchParams.get('metric')!;
    if (m.includes(',')) return fail(400, { message: 'invalid metric', code: 100 });
    if (m === 'views') return ok({ data: [{ name: 'views', values: [{ value: 1200 }] }] });
    if (m === 'ig_reels_avg_watch_time') return ok({ data: [{ name: m, total_value: { value: 8300 } }] });
    return fail(400, { message: 'unsupported', code: 100 });
  });
  assertEquals(await reelInsights(f, 'T', '123'), { views: 1200, ig_reels_avg_watch_time: 8300 });
});

Deno.test('shortcodes and CDN allow-list', () => {
  assertEquals(shortcodeOf('https://www.instagram.com/natgeo/reel/DgSGcWtg4Tx/'), 'DgSGcWtg4Tx');
  assertEquals(shortcodeOf('https://instagram.com/p/C9x-Y_1/?igsh=abc'), 'C9x-Y_1');
  assertEquals(isInstagramCdn('https://scontent-lhr8-1.cdninstagram.com/o1/v/t16/f1/x.mp4?efg=1'), true);
  assertEquals(isInstagramCdn('https://video-lhr8-1.xx.fbcdn.net/v.mp4'), true);
  assertEquals(isInstagramCdn('https://evil.com/cdninstagram.com/x.mp4'), false);
  assertEquals(isInstagramCdn('http://scontent.cdninstagram.com/x.mp4'), false);
  assertEquals(isInstagramCdn('https://169.254.169.254/latest/meta-data'), false);
});
