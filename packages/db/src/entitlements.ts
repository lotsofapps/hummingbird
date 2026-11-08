import type { Pool } from 'pg';
import type { TrustedCreator } from '@flea-market/application';

export type Entitlement = {
  id: string;
  creatorId: string;
  quota: number;
  expiresAt: Date;
  revokedAt: Date | null;
};

export class PostgresEntitlements {
  constructor(private readonly pool: Pool) {}

  async getForCreator(
    input: TrustedCreator & { entitlementId: string },
  ): Promise<Entitlement | null> {
    const result = await this.pool.query<{
      id: string;
      creator_id: string;
      quota: string;
      expires_at: Date;
      revoked_at: Date | null;
    }>(
      `SELECT id, creator_id, quota, expires_at, revoked_at
       FROM entitlement WHERE creator_id = $1 AND id = $2`,
      [input.creatorId, input.entitlementId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      creatorId: row.creator_id,
      quota: Number(row.quota),
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
    };
  }
}
