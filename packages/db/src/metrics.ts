import type { Pool } from 'pg';
import { oneRow } from './rows.js';

export type OperationalCounts = {
  claimsIssued: number;
  claimsRedeemed: number;
  ordersPendingConfirmation: number;
  ordersResolutionRequired: number;
};

export async function readOperationalCounts(
  pool: Pool,
): Promise<OperationalCounts> {
  const result = await pool.query<{
    claims_issued: number;
    claims_redeemed: number;
    orders_pending_confirmation: number;
    orders_resolution_required: number;
  }>(`
    SELECT
      (SELECT count(*) FROM claim_code)::int AS claims_issued,
      (SELECT count(*) FROM claim_code WHERE redeemed_at IS NOT NULL)::int
        AS claims_redeemed,
      (SELECT count(*) FROM commerce_order
        WHERE fulfillment_status = 'pending_confirmation')::int
        AS orders_pending_confirmation,
      (SELECT count(*) FROM commerce_order
        WHERE fulfillment_status = 'resolution_required')::int
        AS orders_resolution_required
  `);
  const row = oneRow(result.rows);
  return {
    claimsIssued: row.claims_issued,
    claimsRedeemed: row.claims_redeemed,
    ordersPendingConfirmation: row.orders_pending_confirmation,
    ordersResolutionRequired: row.orders_resolution_required,
  };
}
