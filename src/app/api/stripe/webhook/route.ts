import { NextResponse } from 'next/server';

import type Stripe from 'stripe';

import {
  activateEntitlement,
  isStripeEventProcessed,
  markStripeEventProcessed,
} from '@/db/queries/billing';
import { paidSessionFromCheckout } from '@/lib/billing/paid-session';
import { getStripe, getWebhookSecret } from '@/lib/billing/stripe';

export const dynamic = 'force-dynamic';

/**
 * Stripe Webhook（T-14）。支払いが済んだ Checkout セッションの entitlement を active 化する。
 *
 * - 署名検証は必須。署名の不一致は 400、サーバの設定不足は 500 で返し、原因を見分けられるようにする。
 * - 付与してから処理済みを記録する。途中で落ちても Stripe の再送で付与できる（付与は冪等）。
 * - 後払い系の決済は completed の時点で未払いのため、async_payment_succeeded でも付与する。
 * - Clerk を使わない。proxy.ts でも Clerk を通さず、Clerk の障害や設定不足の影響を受けない。
 */
export async function POST(request: Request) {
  const signature = request.headers.get('stripe-signature');
  if (!signature) {
    return NextResponse.json({ ok: false, message: 'missing signature' }, { status: 400 });
  }

  let stripe: Stripe;
  let webhookSecret: string;
  try {
    stripe = getStripe();
    webhookSecret = getWebhookSecret();
  } catch (error) {
    console.error('[stripe/webhook] not configured', error);
    return NextResponse.json({ ok: false, message: 'not configured' }, { status: 500 });
  }

  // 署名は生のボディに対して検証するため、JSON としては読まない。
  const payload = await request.text();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  } catch (error) {
    console.error('[stripe/webhook] signature verification failed', error);
    return NextResponse.json({ ok: false, message: 'invalid signature' }, { status: 400 });
  }

  if (
    event.type !== 'checkout.session.completed' &&
    event.type !== 'checkout.session.async_payment_succeeded'
  ) {
    return NextResponse.json({ ok: true });
  }

  const paid = paidSessionFromCheckout(event.data.object);
  if (!paid) {
    console.warn('[stripe/webhook] skipped: not a paid MatchFav checkout', {
      sessionId: event.data.object.id,
    });
    return NextResponse.json({ ok: true });
  }

  try {
    if (await isStripeEventProcessed(event.id)) {
      return NextResponse.json({ ok: true, deduped: true });
    }
    await activateEntitlement({
      userId: paid.userId,
      stripeCustomerId: paid.customerId,
      stripeSessionId: paid.sessionId,
    });
    await markStripeEventProcessed(event.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    // 500 を返すと Stripe が再送する。
    console.error('[stripe/webhook] processing failed', error);
    return NextResponse.json({ ok: false, message: 'processing failed' }, { status: 500 });
  }
}
