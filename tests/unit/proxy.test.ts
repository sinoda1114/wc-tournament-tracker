import { NextRequest, type NextFetchEvent } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const clerkHandler = vi.hoisted(() => vi.fn(async () => new Response(null, { status: 299 })));
vi.mock('@clerk/nextjs/server', () => ({ clerkMiddleware: () => clerkHandler }));

import proxy, { config } from '@/proxy';

const event = {} as NextFetchEvent;

beforeEach(() => {
  clerkHandler.mockClear();
});

describe('proxy', () => {
  it('Stripe の Webhook は Clerk を通さない', async () => {
    await proxy(new NextRequest('https://example.test/api/stripe/webhook', { method: 'POST' }), event);
    expect(clerkHandler).not.toHaveBeenCalled();
  });

  it.each(['/api/stripe/checkout', '/api/stripe/webhook/other', '/matches/51', '/'])(
    '%s は Clerk を通す',
    async (path) => {
      await proxy(new NextRequest(`https://example.test${path}`), event);
      expect(clerkHandler).toHaveBeenCalledOnce();
    },
  );

  // Next.js はマッチャーを先頭と末尾を固定した正規表現として扱う。
  const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);

  it.each(['/', '/matches/51', '/matches/51.0', '/wp-login.php', '/x.html', '/_next/zzz', '/docs/robots.txt'])(
    '%s は proxy を通す（通さないとヘッダーの auth() が 500 になる）',
    (path) => {
      expect(matches(path)).toBe(true);
    },
  );

  it.each(['/_next/static/a.js', '/favicon.ico', '/robots.txt', '/sitemap.xml', '/llms.txt'])(
    '%s は proxy を通さない',
    (path) => {
      expect(matches(path)).toBe(false);
    },
  );
});
