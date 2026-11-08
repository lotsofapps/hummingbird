import { createHash } from 'node:crypto';
import type { Pool } from 'pg';

export type CreatorKeyReader = {
  findActiveCreatorKey(keyHash: string): Promise<string | null>;
};

export class PostgresCreatorKeyReader implements CreatorKeyReader {
  constructor(private readonly pool: Pool) {}

  async findActiveCreatorKey(keyHash: string): Promise<string | null> {
    const result = await this.pool.query<{ creator_id: string }>(
      `SELECT creator_id FROM creator_key WHERE key_hash = $1 AND revoked_at IS NULL`,
      [keyHash],
    );
    return result.rows[0]?.creator_id ?? null;
  }
}

export function hashCreatorKey(rawKey: string): string {
  return createHash('sha256').update(rawKey).digest('hex');
}
