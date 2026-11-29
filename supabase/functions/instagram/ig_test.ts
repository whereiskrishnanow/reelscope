// deno test supabase/functions/instagram/ig_test.ts
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { exchangeCode, IgError, listReels, reelInsights, shortcodeOf, shouldRefresh } from './ig.ts';

type Route = (u: URL, init?: RequestInit) => Response | undefined;
function stub(...routes: Route[]): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    for (const r of routes) {
      const res = r(u, init);
      if (res) return Promise.resolve(res);
    }
    return Promise.resolve(new Response(JSON.stringify({ error: { message: `no stub for ${u.pathname}` } }), { status: 404 }));
  }) as typeof fetch;
}
const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });

Deno.test('exchangeCode handles the data-wrapped response and strips #_', async () => {
  let sentCode = '';
  const f = stub(
    (u, init) => {
      if (u.host === 'api.instagram.com') {
        sentCode = String((init!.body as FormData).get('code'));
        return ok({ data: [{ access_token: 'SHORT', user_id: '1789', permissions: 'instagram_business_basic' }] });
      }
    },
    (u) => (u.pathname === '/access_token' && u.searchParams.get('access_token') === 'SHORT' ? ok({ access_token: 'LONG', token_type: 'bearer', expires_in: 5184000 }) : undefined),
  );
  const r = await exchangeCode(f, { appId: 'a', appSecret: 's', redirectUri: 'https://x/', code: 'abc#_' });
  assertEquals(sentCode, 'abc');
  assertEquals(r, { accessToken: 'LONG', expiresIn: 5184000, userId: '1789' });
});

Deno.test('exchangeCode also accepts the older flat response', async () => {
  const f = stub(
    (u) => (u.host === 'api.instagram.com' ? ok({ access_token: 'SHORT', user_id: 42 }) : undefined),
    (u) => (u.pathname === '/access_token' ? ok({ access_token: 'LONG', expires_in: 100 }) : undefined),
  );
  assertEquals((await exchangeCode(f, { appId: 'a', appSecret: 's', redirectUri: 'r', code: 'c' })).userId, '42');
});

Deno.test('expired token surfaces as 401', async () => {
  const f = stub(() => new Response(JSON.stringify({ error: { message: 'Error validating access token', code: 190 } }), { status: 400 }));
  const e = await assertRejects(() => listReels(f, 'T'), IgError);
  assertEquals(e.status, 401);
});

Deno.test('listReels keeps videos only and reads paging', async () => {
  const f = stub((u) =>
    u.pathname.endsWith('/me/media')
      ? ok({
          data: [
            { id: '1', media_type: 'VIDEO', permalink: 'https://www.instagram.com/reel/DgU_xnEAXkM/', thumbnail_url: 't', timestamp: '2026-11-01T00:00:00+0000', like_count: 5, comments_count: 1, caption: 'hi' },
            { id: '2', media_type: 'IMAGE', permalink: 'https://www.instagram.com/p/AAA/' },
          ],
          paging: { cursors: { after: 'CUR' }, next: 'https://next' },
        })
      : undefined,
  );
  const r = await listReels(f, 'T');
  assertEquals(r.items.length, 1);
  assertEquals(r.items[0].shortcode, 'DgU_xnEAXkM');
  assertEquals(r.after, 'CUR');
});

Deno.test('reelInsights falls back to one metric at a time', async () => {
  const f = stub((u) => {
    if (!u.pathname.endsWith('/insights')) return;
    const m = u.searchParams.get('metric')!;
    if (m.includes(',')) return new Response(JSON.stringify({ error: { message: 'invalid metric', code: 100 } }), { status: 400 });
    if (m === 'views') return ok({ data: [{ name: 'views', period: 'lifetime', values: [{ value: 1200 }] }] });
    if (m === 'ig_reels_avg_watch_time') return ok({ data: [{ name: m, total_value: { value: 8300 } }] });
    return new Response(JSON.stringify({ error: { message: 'unsupported', code: 100 } }), { status: 400 });
  });
  assertEquals(await reelInsights(f, 'T', '123'), { views: 1200, ig_reels_avg_watch_time: 8300 });
});

Deno.test('shortcode parsing and refresh window', () => {
  assertEquals(shortcodeOf('https://www.instagram.com/natgeo/reel/DgSGcWtg4Tx/'), 'DgSGcWtg4Tx');
  assertEquals(shortcodeOf('https://instagram.com/p/C9x-Y_1/?igsh=abc'), 'C9x-Y_1');
  const now = new Date('2026-12-01T00:00:00Z');
  assertEquals(shouldRefresh(new Date('2026-10-05T00:00:00Z'), new Date('2026-12-05T00:00:00Z'), now), true);
  assertEquals(shouldRefresh(new Date('2026-11-30T12:00:00Z'), new Date('2027-01-29T00:00:00Z'), now), false);
});
