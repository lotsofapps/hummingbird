import type { Pool, PoolClient } from 'pg';
import type { CommerceEncryption } from '@hummingbird/application/commerce';
import {
  type CreatorConnectionReader,
  type CreatorEndpointAllowlist,
  isAllowedCreatorEndpoint,
  noCreatorEndpoints,
} from '@hummingbird/providers';
import { normalizeCreatorEndpoint } from './endpoint-url.js';

export type CreatorConnectionInput = {
  creatorId: string;
  projectId: string;
  endpointUrl: string;
  bearerToken: string;
  actorId: string;
};

/**
 * A creator saving their own endpoint. `connectionId` names the row to replace;
 * absent means attach a new one. `bearerToken` is write-only and absent keeps
 * the stored one, so a creator can move the host without retyping the token.
 */
export type CreatorEndpointSaveInput = {
  creatorId: string;
  projectId: string;
  /** The signed-in creator's platform-user id, recorded as the actor. */
  actorId: string;
  connectionId?: string | undefined;
  endpointUrl: string;
  bearerToken?: string | undefined;
};

export type CreatorEndpointRemoval =
  | { outcome: 'removed' }
  | { outcome: 'not_found' }
  | { outcome: 'referenced'; itemSlugs: string[] };

export type ConnectionStore = CreatorConnectionReader & {
  provisionCreator(input: CreatorConnectionInput): Promise<string>;
  forCreatorEndpoint(
    creatorId: string,
    projectId: string,
    connectionId: string,
  ): Promise<{ endpointUrl: string; bearerToken: string } | null>;
  saveCreatorEndpoint(input: CreatorEndpointSaveInput): Promise<string | null>;
  setDisplayName(input: {
    creatorId: string;
    displayName: string | null;
  }): Promise<void>;
  removeCreatorEndpoint(input: {
    creatorId: string;
    projectId: string;
    connectionId: string;
    actorId: string;
  }): Promise<CreatorEndpointRemoval>;
  attachOwnedConnection?(input: {
    creatorId: string;
    provider: 'stripe' | 'paddle' | 'paypal';
    providerAccountId?: string | undefined;
    checkoutUrl?: string | undefined;
    actorId: string;
  }): Promise<string>;
  creatorExists?(creatorId: string): Promise<boolean>;
  retireOwnedConnection?(input: {
    creatorId: string;
    connectionId: string;
    actorId: string;
  }): Promise<
    | { outcome: 'retired' }
    | { outcome: 'not_found' }
    | { outcome: 'referenced'; itemSlugs: string[] }
  >;
  rotateOwnedConnection?(input: {
    creatorId: string;
    connectionId: string;
    providerAccountId?: string | undefined;
    checkoutUrl?: string | undefined;
    actorId: string;
  }): Promise<{ outcome: 'rotated'; id: string } | { outcome: 'not_found' }>;
};

export class ConnectionExistsError extends Error {
  constructor(
    message: string,
    readonly connectionId: string,
  ) {
    super(message);
    this.name = 'ConnectionExistsError';
  }
}

/** A connection request the store refuses before it writes anything. */
export class ConnectionInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConnectionInputError';
  }
}

async function transaction<T>(
  pool: Pool,
  run: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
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

export class PostgresConnectionStore implements ConnectionStore {
  constructor(
    private readonly pool: Pool,
    private readonly encryption: CommerceEncryption,
    private readonly allowlist: CreatorEndpointAllowlist = noCreatorEndpoints,
  ) {}

  async provisionCreator(input: CreatorConnectionInput): Promise<string> {
    const endpoint = new URL(input.endpointUrl);
    if (!isAllowedCreatorEndpoint(endpoint, this.allowlist))
      throw new ConnectionInputError(
        'creator endpoint must be HTTPS without credentials',
      );
    const storedEndpoint = normalizeCreatorEndpoint(endpoint);
    return transaction(this.pool, async (client) => {
      const existing = await client.query<{ id: string }>(
        `SELECT id FROM creator_connection
         WHERE creator_id = $1 AND project_id = $2 AND endpoint_url = $3
         LIMIT 1`,
        [input.creatorId, input.projectId, storedEndpoint],
      );
      if (existing.rows[0])
        throw new ConnectionExistsError(
          `creator connection ${existing.rows[0].id} already exists for creator ${input.creatorId}`,
          existing.rows[0].id,
        );
      const result = await client.query<{ id: string }>(
        `INSERT INTO creator_connection
          (creator_id, project_id, endpoint_url, bearer_token_ciphertext)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [
          input.creatorId,
          input.projectId,
          storedEndpoint,
          this.encryption.encrypt(input.bearerToken),
        ],
      );
      const id = result.rows[0]!.id;
      await auditConnection(client, input.creatorId, 'creator', id, {
        id: input.actorId,
        kind: 'operator',
      });
      return id;
    });
  }

  /**
   * Save the creator's own endpoint. The row is updated in place so every
   * sellable item that names it follows without a rewrite, and the save is
   * only acceptable once the caller has proved the candidate answers metadata.
   */
  async saveCreatorEndpoint(
    input: CreatorEndpointSaveInput,
  ): Promise<string | null> {
    const endpoint = new URL(input.endpointUrl);
    if (!isAllowedCreatorEndpoint(endpoint, this.allowlist))
      throw new ConnectionInputError(
        'creator endpoint must be HTTPS without credentials',
      );
    if (!input.connectionId && !input.bearerToken)
      throw new ConnectionInputError('creator endpoint needs a bearer token');
    const storedEndpoint = normalizeCreatorEndpoint(endpoint);
    const token = input.bearerToken
      ? this.encryption.encrypt(input.bearerToken)
      : null;
    return transaction(this.pool, async (client) => {
      const duplicate = await client.query<{ id: string }>(
        `SELECT id FROM creator_connection
          WHERE creator_id = $1 AND project_id = $2 AND endpoint_url = $3
            AND ($4::uuid IS NULL OR id <> $4::uuid)
          LIMIT 1`,
        [
          input.creatorId,
          input.projectId,
          storedEndpoint,
          input.connectionId ?? null,
        ],
      );
      if (duplicate.rows[0])
        throw new ConnectionExistsError(
          `creator connection ${duplicate.rows[0].id} already exists for creator ${input.creatorId}`,
          duplicate.rows[0].id,
        );
      let id: string;
      if (input.connectionId) {
        const updated = await client.query<{ id: string }>(
          `UPDATE creator_connection
              SET endpoint_url = $4,
                  bearer_token_ciphertext = COALESCE($5, bearer_token_ciphertext),
                  updated_at = now()
            WHERE creator_id = $1 AND project_id = $2 AND id = $3
            RETURNING id`,
          [
            input.creatorId,
            input.projectId,
            input.connectionId,
            storedEndpoint,
            token,
          ],
        );
        if (!updated.rows[0]) return null;
        id = updated.rows[0].id;
      } else {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO creator_connection
            (creator_id, project_id, endpoint_url, bearer_token_ciphertext)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [input.creatorId, input.projectId, storedEndpoint, token],
        );
        id = inserted.rows[0]!.id;
      }
      await auditConnection(client, input.creatorId, 'creator', id, {
        id: input.actorId,
        kind: 'creator',
      });
      return id;
    });
  }

  /**
   * Remove the creator's own endpoint. An endpoint a sellable item still names
   * is refused with the slugs that hold it: the item would otherwise call a
   * host nobody owns.
   */
  async removeCreatorEndpoint(input: {
    creatorId: string;
    projectId: string;
    connectionId: string;
    actorId: string;
  }): Promise<CreatorEndpointRemoval> {
    return transaction(this.pool, async (client) => {
      const holding = await client.query<{ slug: string }>(
        `SELECT slug FROM sellable_item
          WHERE creator_id = $1 AND project_id = $2
            AND creator_connection_id = $3
          ORDER BY slug`,
        [input.creatorId, input.projectId, input.connectionId],
      );
      if (holding.rows.length)
        return {
          outcome: 'referenced',
          itemSlugs: holding.rows.map((row) => row.slug),
        };
      const removed = await client.query<{ id: string }>(
        `DELETE FROM creator_connection
          WHERE creator_id = $1 AND project_id = $2 AND id = $3 RETURNING id`,
        [input.creatorId, input.projectId, input.connectionId],
      );
      if (!removed.rows[0]) return { outcome: 'not_found' };
      await auditConnection(
        client,
        input.creatorId,
        'creator',
        input.connectionId,
        {
          id: input.actorId,
          kind: 'creator',
        },
      );
      return { outcome: 'removed' };
    });
  }

  /** One display name per tenant; null clears it and no name is invented. */
  async setDisplayName(input: {
    creatorId: string;
    displayName: string | null;
  }): Promise<void> {
    await this.pool.query(
      `UPDATE creator SET display_name = $2 WHERE id = $1`,
      [input.creatorId, input.displayName],
    );
  }

  /** The tenant's own row, for a save that may keep the stored token. */
  async forCreatorEndpoint(
    creatorId: string,
    projectId: string,
    connectionId: string,
  ) {
    const result = await this.pool.query<{
      endpoint_url: string;
      bearer_token_ciphertext: string;
    }>(
      `SELECT endpoint_url, bearer_token_ciphertext FROM creator_connection
       WHERE creator_id = $1 AND project_id = $2 AND id = $3`,
      [creatorId, projectId, connectionId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      endpointUrl: row.endpoint_url,
      bearerToken: this.encryption.decrypt(row.bearer_token_ciphertext),
    };
  }

  async forCreatorConnection(id: string) {
    const result = await this.pool.query<{
      endpoint_url: string;
      bearer_token_ciphertext: string;
    }>(
      `SELECT endpoint_url, bearer_token_ciphertext FROM creator_connection
       WHERE id = $1 AND EXISTS (
         SELECT 1 FROM sellable_item AS item
         WHERE item.creator_id = creator_connection.creator_id
           AND item.creator_connection_id = creator_connection.id
       )`,
      [id],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      endpointUrl: row.endpoint_url,
      bearerToken: this.encryption.decrypt(row.bearer_token_ciphertext),
    };
  }

  /**
   * Attach a creator-owned connection. The row starts pending and carries the
   * creator's checkout page when one is supplied; it never stores a provider
   * write key or a provider webhook secret. Every identity field is optional,
   * so an empty row is valid.
   */
  async attachOwnedConnection(
    input: Parameters<NonNullable<ConnectionStore['attachOwnedConnection']>>[0],
  ): Promise<string> {
    if (input.checkoutUrl && !/^https:\/\//.test(input.checkoutUrl))
      throw new ConnectionInputError('checkout page must be HTTPS');
    let id: string;
    try {
      id = await transaction(this.pool, async (client) => {
        const result = await client.query<{ id: string }>(
          `INSERT INTO provider_connection
            (creator_id, provider, provider_account_id, checkout_url,
             verification_state)
           VALUES ($1, $2, $3, $4, 'pending')
           RETURNING id`,
          [
            input.creatorId,
            input.provider,
            input.providerAccountId ?? null,
            input.checkoutUrl ?? null,
          ],
        );
        const connectionId = result.rows[0]!.id;
        await auditConnection(
          client,
          input.creatorId,
          input.provider,
          connectionId,
          { id: input.actorId, kind: 'creator' },
        );
        return connectionId;
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        const existing = await this.pool.query<{ id: string }>(
          `SELECT id FROM provider_connection
           WHERE creator_id = $1 AND provider = $2 AND retired_at IS NULL
           ORDER BY created_at DESC LIMIT 1`,
          [input.creatorId, input.provider],
        );
        const connectionId = existing.rows[0]?.id;
        if (!connectionId)
          throw new ConnectionInputError(
            'an active connection for this provider already exists',
          );
        throw new ConnectionExistsError(
          `an active connection for this provider already exists: ${connectionId}`,
          connectionId,
        );
      }
      throw error;
    }
    return id;
  }

  async creatorExists(creatorId: string): Promise<boolean> {
    const result = await this.pool.query(
      'SELECT 1 FROM creator WHERE id = $1',
      [creatorId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  /** Retire, never delete: an item that still names the row refuses first. */
  async retireOwnedConnection(
    input: Parameters<NonNullable<ConnectionStore['retireOwnedConnection']>>[0],
  ): Promise<
    | { outcome: 'retired' }
    | { outcome: 'not_found' }
    | { outcome: 'referenced'; itemSlugs: string[] }
  > {
    return transaction(this.pool, async (client) => {
      const holding = await client.query<{ slug: string }>(
        `SELECT slug FROM sellable_item
         WHERE creator_id = $1 AND provider_connection_id = $2
         ORDER BY slug`,
        [input.creatorId, input.connectionId],
      );
      if (holding.rows.length)
        return {
          outcome: 'referenced',
          itemSlugs: holding.rows.map((row) => row.slug),
        };
      const retired = await client.query<{ provider: string }>(
        `UPDATE provider_connection SET retired_at = now()
         WHERE creator_id = $1 AND id = $2 AND retired_at IS NULL
         RETURNING provider`,
        [input.creatorId, input.connectionId],
      );
      const row = retired.rows[0];
      if (!row) return { outcome: 'not_found' };
      await auditConnection(
        client,
        input.creatorId,
        row.provider as 'stripe' | 'paddle' | 'paypal',
        input.connectionId,
        { id: input.actorId, kind: 'creator' },
      );
      return { outcome: 'retired' };
    });
  }

  /**
   * Rotate a creator-owned connection. Identity fields are immutable, so a
   * rotation retires the old row, inserts the replacement and repoints every
   * item that named the old row — one transaction, so no item ever names a
   * retired row.
   */
  async rotateOwnedConnection(
    input: Parameters<NonNullable<ConnectionStore['rotateOwnedConnection']>>[0],
  ): Promise<{ outcome: 'rotated'; id: string } | { outcome: 'not_found' }> {
    if (input.checkoutUrl && !/^https:\/\//.test(input.checkoutUrl))
      throw new ConnectionInputError('checkout page must be HTTPS');
    return transaction(this.pool, async (client) => {
      const found = await client.query<{
        provider: 'stripe' | 'paddle' | 'paypal';
        provider_account_id: string | null;
        checkout_url: string | null;
      }>(
        `SELECT provider, provider_account_id, checkout_url
         FROM provider_connection
         WHERE creator_id = $1 AND id = $2 AND retired_at IS NULL
         FOR UPDATE`,
        [input.creatorId, input.connectionId],
      );
      const old = found.rows[0];
      if (!old) return { outcome: 'not_found' };
      await client.query(
        `UPDATE provider_connection SET retired_at = now() WHERE id = $1`,
        [input.connectionId],
      );
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO provider_connection
          (creator_id, provider, provider_account_id, checkout_url,
           verification_state)
         VALUES ($1, $2, $3, $4, 'pending')
         RETURNING id`,
        [
          input.creatorId,
          old.provider,
          input.providerAccountId ?? old.provider_account_id,
          input.checkoutUrl ?? old.checkout_url,
        ],
      );
      const id = inserted.rows[0]!.id;
      await client.query(
        `UPDATE sellable_item SET provider_connection_id = $2
         WHERE creator_id = $1 AND provider_connection_id = $3`,
        [input.creatorId, id, input.connectionId],
      );
      await auditConnection(client, input.creatorId, old.provider, id, {
        id: input.actorId,
        kind: 'creator',
      });
      return { outcome: 'rotated', id };
    });
  }
}

type ConnectionActor = {
  id: string;
  /** `operator` is the platform's own action, `creator` a self-service one. */
  kind: 'operator' | 'creator';
};

async function auditConnection(
  client: PoolClient,
  creatorId: string,
  type: 'creator' | 'stripe' | 'paddle' | 'paypal',
  id: string,
  actor: ConnectionActor,
) {
  await client.query(
    `INSERT INTO operator_connection_audit
      (creator_id, connection_type, connection_id, actor_id, actor_kind)
     VALUES ($1, $2, $3, $4, $5)`,
    [creatorId, type, id, actor.id, actor.kind],
  );
}
