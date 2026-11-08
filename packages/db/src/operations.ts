import type { Pool } from 'pg';
import type { OperationPolicyReader } from '@flea-market/application';

export class PostgresOperationPolicies implements OperationPolicyReader {
  constructor(private readonly pool: Pool) {}

  async unitsForOperation(input: {
    creatorId: string;
    entitlementId: string;
    operation: string;
  }): Promise<number | null> {
    const result = await this.pool.query<{
      operation_costs: Record<string, unknown> | null;
    }>(
      `SELECT plan.operation_costs
       FROM entitlement
       JOIN plan_version AS plan
         ON plan.creator_id = entitlement.creator_id
        AND plan.id = entitlement.plan_version_id
       WHERE entitlement.creator_id = $1 AND entitlement.id = $2`,
      [input.creatorId, input.entitlementId],
    );
    const costs = result.rows[0]?.operation_costs;
    if (!costs || typeof costs !== 'object' || Array.isArray(costs))
      return null;
    const units = costs[input.operation];
    return typeof units === 'number' && Number.isSafeInteger(units) && units > 0
      ? units
      : null;
  }
}
