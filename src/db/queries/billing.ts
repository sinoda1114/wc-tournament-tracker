import { getDb } from '@/db/client';

/**
 * 買い切り課金（T-14）の entitlement 永続化。libSQL のみに依存（純 SQL）。
 *
 * - 購入の記録は、署名検証済みの webhook と Stripe との突合（reconcile）からのみ書き込む。
 * - 付与は UPSERT なので、同じ event が二重に届いても結果は変わらない。処理済みの event は
 *   stripe_processed_events（event_id PRIMARY KEY）に記録し、再送では付与を省く。
 * - 読み出しは「購入済みか（status === 'active'）」のみを entitlement 判定へ渡す。
 *
 * クライアント由来の値は一切書かない（金額・status はサーバ/Stripe が決定）。
 */

const db = () => getDb();

/** entitlements 1行の生データ。 */
export type EntitlementRow = {
  userId: string;
  status: string;
  purchasedAt: string | null;
  stripeCustomerId: string | null;
  stripeSessionId: string | null;
};

/** ユーザーが買い切り購入済み（status === 'active'）か。未行は false。 */
export async function hasActiveEntitlement(userId: string): Promise<boolean> {
  const result = await db().execute({
    sql: 'SELECT 1 FROM entitlements WHERE user_id = ? AND status = ? LIMIT 1',
    args: [userId, 'active'],
  });
  return result.rows.length > 0;
}

/** entitlement 行を取得（無ければ null）。 */
export async function getEntitlement(userId: string): Promise<EntitlementRow | null> {
  const result = await db().execute({
    sql: `SELECT user_id, status, purchased_at, stripe_customer_id, stripe_session_id
          FROM entitlements WHERE user_id = ? LIMIT 1`,
    args: [userId],
  });
  const raw = result.rows[0];
  if (!raw) return null;
  // libSQL の Row は動的形状。SELECT した列名で読み出すためアサートする。
  const row = raw as unknown as {
    user_id: string;
    status: string;
    purchased_at: string | null;
    stripe_customer_id: string | null;
    stripe_session_id: string | null;
  };
  return {
    userId: row.user_id,
    status: row.status,
    purchasedAt: row.purchased_at,
    stripeCustomerId: row.stripe_customer_id,
    stripeSessionId: row.stripe_session_id,
  };
}

/** この Stripe イベントの処理が済んでいるか（再送の判定）。 */
export async function isStripeEventProcessed(eventId: string): Promise<boolean> {
  const result = await db().execute({
    sql: 'SELECT 1 FROM stripe_processed_events WHERE event_id = ? LIMIT 1',
    args: [eventId],
  });
  return result.rows.length > 0;
}

/**
 * Stripe イベントを処理済みとして記録する（記録済みなら何もしない）。
 * 付与が終わってから呼ぶ。先に記録すると、付与の前に処理が落ちたとき再送が無視されてしまう。
 */
export async function markStripeEventProcessed(eventId: string): Promise<void> {
  await db().execute({
    sql: 'INSERT OR IGNORE INTO stripe_processed_events (event_id) VALUES (?)',
    args: [eventId],
  });
}

/**
 * 購入を確定して entitlement を active にする（UPSERT）。
 * webhook と突合（reconcile）からのみ呼ぶ。
 */
export async function activateEntitlement(input: {
  userId: string;
  stripeCustomerId: string | null;
  stripeSessionId: string | null;
}): Promise<void> {
  const { userId, stripeCustomerId, stripeSessionId } = input;
  await db().execute({
    sql: `INSERT INTO entitlements
            (user_id, status, purchased_at, stripe_customer_id, stripe_session_id, updated_at)
          VALUES
            (?, 'active', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
          ON CONFLICT(user_id) DO UPDATE SET
            status = 'active',
            purchased_at = COALESCE(entitlements.purchased_at, excluded.purchased_at),
            stripe_customer_id = excluded.stripe_customer_id,
            stripe_session_id = excluded.stripe_session_id,
            updated_at = excluded.updated_at`,
    args: [userId, stripeCustomerId, stripeSessionId],
  });
}
