import Stripe from 'stripe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** 本物の署名を付けたリクエストで、Webhook が付与・記録・応答をどう行うかを確かめる。 */

vi.mock('@/db/queries/billing', () => ({
  activateEntitlement: vi.fn(async () => undefined),
  isStripeEventProcessed: vi.fn(async () => false),
  markStripeEventProcessed: vi.fn(async () => undefined),
}));

import { POST } from '@/app/api/stripe/webhook/route';
import {
  activateEntitlement,
  isStripeEventProcessed,
  markStripeEventProcessed,
} from '@/db/queries/billing';

const activate = vi.mocked(activateEntitlement);
const isProcessed = vi.mocked(isStripeEventProcessed);
const mark = vi.mocked(markStripeEventProcessed);

const SECRET = 'whsec_test_secret_for_unit';
const signer = new Stripe('sk_test_dummy_key_for_unit_only');

const PAID_SESSION = {
  id: 'cs_1',
  payment_status: 'paid',
  client_reference_id: 'user_1',
  customer: 'cus_1',
  metadata: { userId: 'user_1', product: 'matchfav' },
};

function signedRequest(
  type: string,
  session: Record<string, unknown> = PAID_SESSION,
  secret = SECRET,
): Request {
  const payload = JSON.stringify({ id: 'evt_1', type, data: { object: session } });
  return new Request('https://example.test/api/stripe/webhook', {
    method: 'POST',
    body: payload,
    headers: {
      'stripe-signature': signer.webhooks.generateTestHeaderString({ payload, secret }),
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_dummy_key_for_unit_only');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', SECRET);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('POST /api/stripe/webhook', () => {
  it.each(['checkout.session.completed', 'checkout.session.async_payment_succeeded'])(
    '%s で支払い済みなら付与し、その後に処理済みを記録する',
    async (type) => {
      const res = await POST(signedRequest(type));

      expect(res.status).toBe(200);
      expect(activate).toHaveBeenCalledExactlyOnceWith({
        userId: 'user_1',
        stripeCustomerId: 'cus_1',
        stripeSessionId: 'cs_1',
      });
      expect(activate.mock.invocationCallOrder[0]).toBeLessThan(mark.mock.invocationCallOrder[0]);
    },
  );

  it('付与に失敗したら 500 を返し、処理済みにしない（再送で付与できる）', async () => {
    activate.mockRejectedValueOnce(new Error('db down'));

    const res = await POST(signedRequest('checkout.session.completed'));

    expect(res.status).toBe(500);
    expect(mark).not.toHaveBeenCalled();
  });

  it('処理済みのイベントの再送では付与しない', async () => {
    isProcessed.mockResolvedValueOnce(true);

    const res = await POST(signedRequest('checkout.session.completed'));

    expect(res.status).toBe(200);
    expect(activate).not.toHaveBeenCalled();
  });

  it.each([
    ['他の商品の決済', { ...PAID_SESSION, metadata: { userId: 'user_1', product: 'other' } }],
    ['商品名のない決済', { ...PAID_SESSION, metadata: {} }],
    ['未払いの決済', { ...PAID_SESSION, payment_status: 'unpaid' }],
    ['利用者が分からない決済', { ...PAID_SESSION, client_reference_id: null, metadata: { product: 'matchfav' } }],
  ])('%s では付与せず 200 を返す', async (_label, session) => {
    const res = await POST(signedRequest('checkout.session.completed', session));

    expect(res.status).toBe(200);
    expect(activate).not.toHaveBeenCalled();
  });

  it('署名が合わなければ 400', async () => {
    const res = await POST(
      signedRequest('checkout.session.completed', PAID_SESSION, 'whsec_wrong_secret'),
    );

    expect(res.status).toBe(400);
    expect(activate).not.toHaveBeenCalled();
  });

  it('シークレットの設定がなければ 500（署名の不一致と区別する）', async () => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');

    const res = await POST(signedRequest('checkout.session.completed'));

    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ message: 'not configured' });
  });
});
