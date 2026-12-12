import type { Pool } from 'pg';
import type {
  OperationCost,
  OperationPolicyReader,
} from '@hummingbird/application';

export class PostgresOperationPolicies implements OperationPolicyReader {
  constructor(private readonly pool: Pool) {}

  async operationCost(input: {
    creatorId: string;
    entitlementId: string;
    operation: string;
  }): Promise<OperationCost | null> {
    const result = await this.pool.query<{
      has_plan: boolean;
      operation_costs: Record<string, unknown> | null;
    }>(
      `SELECT entitlement.plan_version_id IS NOT NULL AS has_plan,
              plan.operation_costs
       FROM entitlement
       LEFT JOIN plan_version AS plan
         ON plan.creator_id = entitlement.creator_id
        AND plan.id = entitlement.plan_version_id
       WHERE entitlement.creator_id = $1 AND entitlement.id = $2`,
      [input.creatorId, input.entitlementId],
    );
    const row = result.rows[0];
    if (!row) return null;
    if (!row.has_plan) return { status: 'not_configured' };
    const costs = row.operation_costs;
    if (!costs || typeof costs !== 'object' || Array.isArray(costs))
      return { status: 'not_configured' };
    const units = costs[input.operation];
    if (typeof units !== 'number' || !Number.isSafeInteger(units) || units < 1)
      return { status: 'unknown_operation' };
    return { status: 'priced', units };
  }
}
