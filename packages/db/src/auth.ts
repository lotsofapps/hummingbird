import { createHash } from 'node:crypto';
import type { Pool } from 'pg';

export type ApiTokenReader = {
  findActiveApiToken(tokenHash: string): Promise<string | null>;
};

export class PostgresApiTokenReader implements ApiTokenReader {
  constructor(private readonly pool: Pool) {}

  async findActiveApiToken(tokenHash: string): Promise<string | null> {
    const result = await this.pool.query<{ creator_id: string }>(
      `SELECT creator_id FROM creator_key WHERE key_hash = $1 AND revoked_at IS NULL`,
      [tokenHash],
    );
    return result.rows[0]?.creator_id ?? null;
  }
}

export function hashApiToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}
