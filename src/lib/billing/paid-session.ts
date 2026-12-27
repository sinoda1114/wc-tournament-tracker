import type Stripe from 'stripe';

import type { PaidSession } from '@/lib/billing/reconcile-core';
import { CHECKOUT_PRODUCT } from '@/lib/billing/stripe';

/**
 * 利用権を付与してよい Checkout セッションなら必要な値を返し、そうでなければ null を返す。
 * 同じ Stripe アカウントを他の商品と共有しているため、product が違う決済は対象にしない。
 * Webhook と突合（reconcile）の両方がこの判定を使う。
 */
export function paidSessionFromCheckout(session: Stripe.Checkout.Session): PaidSession | null {
  if (session.payment_status !== 'paid') return null;
  if (session.metadata?.product !== CHECKOUT_PRODUCT) return null;
  const userId = session.client_reference_id ?? session.metadata.userId ?? null;
  if (!userId) return null;
  return {
    userId,
    sessionId: session.id,
    customerId:
      typeof session.customer === 'string' ? session.customer : (session.customer?.id ?? null),
    email: session.customer_details?.email ?? null,
  };
}
