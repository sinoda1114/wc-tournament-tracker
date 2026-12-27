import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReactElement } from 'react';

/** 提供期間（2026-09-30 23:59:59 JST まで）が終わったら、購入の導線も決済の作成も止める。 */

vi.mock('@clerk/nextjs/server', () => ({
  auth: vi.fn(async () => ({ userId: 'user_1' })),
  currentUser: vi.fn(async () => null),
}));
vi.mock('@/lib/billing/stripe', () => ({
  createCheckoutSession: vi.fn(async () => 'https://checkout.example.test/session'),
}));
vi.mock('@/components/RouterLink', () => ({ ButtonLink: () => null }));
vi.mock('@/components/billing/PurchaseButton', () => ({ PurchaseButton: () => null }));

import { POST } from '@/app/api/stripe/checkout/route';
import { PaywallLock } from '@/components/billing/PaywallLock';
import { PurchaseButton } from '@/components/billing/PurchaseButton';
import { createCheckoutSession } from '@/lib/billing/stripe';
import { LOCALES } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n/dictionary';
import { isOfferEnded } from '@/lib/pricing';

const LAST_MOMENT = new Date('2026-09-30T23:59:59+09:00');
const AFTER = new Date('2026-10-01T00:00:00+09:00');

type AnyEl = ReactElement<{ children?: unknown }>;

function flatten(node: unknown): AnyEl[] {
  if (Array.isArray(node)) return node.flatMap(flatten);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const el = node as AnyEl;
  return [el, ...flatten(el.props.children)];
}

const checkout = () =>
  POST(new Request('https://example.test/api/stripe/checkout', { method: 'POST', body: '{}' }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('提供期間の終了', () => {
  it('最後の1秒までは期間内、翌日0時から終了', () => {
    expect(isOfferEnded(LAST_MOMENT)).toBe(false);
    expect(isOfferEnded(AFTER)).toBe(true);
  });

  it('期間内は決済セッションを作る', async () => {
    vi.setSystemTime(LAST_MOMENT);
    const res = await checkout();
    expect(res.status).toBe(200);
    expect(createCheckoutSession).toHaveBeenCalledOnce();
  });

  it('終了後は 410 を返し、決済セッションを作らない', async () => {
    vi.setSystemTime(AFTER);
    const res = await checkout();
    expect(res.status).toBe(410);
    expect(createCheckoutSession).not.toHaveBeenCalled();
  });

  it('課金壁は、期間内だけ購入ボタンを出す', async () => {
    const props = { locale: 'ja' as const, dict: getDictionary('ja') };
    vi.setSystemTime(LAST_MOMENT);
    expect(flatten(await PaywallLock(props)).some((el) => el.type === PurchaseButton)).toBe(true);
    vi.setSystemTime(AFTER);
    expect(flatten(await PaywallLock(props)).some((el) => el.type === PurchaseButton)).toBe(false);
  });

  it('全言語の案内に終了日を入れる場所がある', () => {
    for (const locale of LOCALES) {
      expect(getDictionary(locale).paywall.endedBody).toContain('{offerEnd}');
    }
  });
});
