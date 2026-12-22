import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import type { CreatorSettingsStore } from '@hummingbird/application/notifications';
import { CommerceError } from '@hummingbird/domain/errors';
import { oneRow } from './rows.js';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

// The email and its audit row commit together. The audit records only whether an
// address is configured, never the address, so clearing the email leaves no copy.
export class PostgresCreatorSettingsStore implements CreatorSettingsStore {
  constructor(private readonly pool: Pool) {}

  async getNotificationEmailCiphertext(
    creatorId: string,
  ): Promise<string | null> {
    const result = await this.pool.query<{
      notification_email_ciphertext: string | null;
    }>(`SELECT notification_email_ciphertext FROM creator WHERE id = $1`, [
      creatorId,
    ]);
    return result.rows[0]?.notification_email_ciphertext ?? null;
  }

  async setNotificationEmail(input: {
    creatorId: string;
    ciphertext: string | null;
    now: Date;
  }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query<{
        notification_email_ciphertext: string | null;
      }>(
        `SELECT notification_email_ciphertext FROM creator
         WHERE id = $1 FOR UPDATE`,
        [input.creatorId],
      );
      if (current.rowCount === 0)
        throw new CommerceError('not_found', 'creator not found');
      const before = {
        configured: oneRow(current.rows).notification_email_ciphertext !== null,
      };
      const after = { configured: input.ciphertext !== null };
      await client.query(
        `UPDATE creator SET notification_email_ciphertext = $2 WHERE id = $1`,
        [input.creatorId, input.ciphertext],
      );
      await client.query(
        `INSERT INTO audit_log
          (creator_id, entitlement_id, actor_type, actor_id, entity_type,
           entity_id, action, before_state, after_state, payload_hash,
           idempotency_key_hash, occurred_at)
         VALUES ($1, NULL, 'creator_service', $2, 'creator', $3, $4, $5, $6,
                 $7, $8, $9)`,
        [
          input.creatorId,
          input.creatorId,
          input.creatorId,
          after.configured
            ? 'notification_email_set'
            : 'notification_email_cleared',
          before,
          after,
          sha256(JSON.stringify({ before, after })),
          sha256(
            `notification_email:${input.creatorId}:${input.now.toISOString()}`,
          ),
          input.now,
        ],
      );
      await client.query('COMMIT');
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Preserve the original transaction error.
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
