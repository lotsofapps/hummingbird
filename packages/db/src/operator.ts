import type { Pool } from 'pg';
import type {
  OperatorRequestRecord,
  OperatorStore,
} from '@hummingbird/application/operator';

/**
 * The operator queue is a read across creators. It selects only what the
 * queue needs to name the wait: no secret, no buyer email, no full provider
 * account id (the application masks it).
 */
export class PostgresOperatorStore implements OperatorStore {
  constructor(private readonly pool: Pool) {}

  async listRequests(): Promise<OperatorRequestRecord[]> {
    const verification = await this.pool.query<{
      id: string;
      creator_id: string;
      creator_name: string | null;
      provider: string;
      provider_account_id: string;
      verification_state: 'pending' | 'invalid';
      created_at: Date;
    }>(
      `SELECT connection.id, connection.creator_id,
              creator.display_name AS creator_name,
              connection.provider, connection.provider_account_id,
              connection.verification_state, connection.created_at
       FROM provider_connection AS connection
       JOIN creator ON creator.id = connection.creator_id
       WHERE connection.retired_at IS NULL
         AND connection.verification_state IN ('pending', 'invalid')`,
    );

    const support = await this.pool.query<{
      id: string;
      creator_id: string;
      creator_name: string | null;
      slug: string;
      fulfillment_status: 'pending_confirmation' | 'resolution_required';
      created_at: Date;
    }>(
      `SELECT order_row.id, order_row.creator_id,
              creator.display_name AS creator_name,
              item.slug, order_row.fulfillment_status, order_row.created_at
       FROM commerce_order AS order_row
       JOIN creator ON creator.id = order_row.creator_id
       JOIN sellable_item AS item
         ON item.creator_id = order_row.creator_id
        AND item.id = order_row.sellable_item_id
       WHERE order_row.payment_status = 'paid'
         AND order_row.fulfillment_status IN
           ('pending_confirmation', 'resolution_required')`,
    );

    return [
      ...verification.rows.map((row) => ({
        id: row.id,
        kind: 'verification' as const,
        creatorId: row.creator_id,
        creatorName: row.creator_name,
        provider: row.provider,
        subject: row.provider_account_id,
        state: row.verification_state,
        occurredAt: row.created_at,
      })),
      ...support.rows.map((row) => ({
        id: row.id,
        kind: 'support' as const,
        creatorId: row.creator_id,
        creatorName: row.creator_name,
        provider: null,
        subject: `${row.slug} · ${row.id.slice(0, 8)}`,
        state: row.fulfillment_status,
        occurredAt: row.created_at,
      })),
    ].sort(
      (left, right) => right.occurredAt.getTime() - left.occurredAt.getTime(),
    );
  }
}
