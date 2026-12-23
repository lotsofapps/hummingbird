import type { Pool, PoolClient } from 'pg';
import type { CommerceEncryption } from '@hummingbird/application/commerce';
import { normalizeProjectConfig } from '@hummingbird/domain';
import {
  type CreatorConnectionReader,
  type CreatorEndpointAllowlist,
  isAllowedCreatorEndpoint,
  noCreatorEndpoints,
} from '@hummingbird/providers';
import { normalizeCreatorEndpoint } from './endpoint-url.js';
import { oneRow } from './rows.js';

export type CreatorConnectionInput = {
  creatorId: string;
  projectId: string;
  endpointUrl: string;
  bearerToken: string;
  actorId: string;
};

/**
 * A creator saving their own endpoint. `connectionId` names the row to replace;
 * absent means attach a new one. `serviceSecret` is present only on create:
 * the platform generates it and a replace keeps the stored one, so the
 * creator never types or retypes the secret.
 */
export type CreatorEndpointSaveInput = {
  creatorId: string;
  projectId: string;
  /** The signed-in creator's platform-user id, recorded as the actor. */
  actorId: string;
  connectionId?: string | undefined;
  endpointUrl: string;
  serviceSecret?: string | undefined;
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
  ): Promise<{ endpointUrl: string; serviceSecret: string } | null>;
  saveCreatorEndpoint(input: CreatorEndpointSaveInput): Promise<string | null>;
  regenerateCreatorServiceSecret(input: {
    creatorId: string;
    projectId: string;
    connectionId: string;
    actorId: string;
    serviceSecret: string;
  }): Promise<string | null>;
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
  projectContext(
    creatorId: string,
    projectId: string,
  ): Promise<{
    mode: 'sandbox' | 'live';
    params: Record<string, string>;
    serviceUrl: string | null;
    checkoutUrls: {
      mode: 'sandbox' | 'live';
      url: string;
      params: Record<string, string>;
    }[];
  }>;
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
      const id = oneRow(result.rows).id;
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
    if (!input.connectionId && !input.serviceSecret)
      throw new ConnectionInputError('creator endpoint needs a service secret');
    const storedEndpoint = normalizeCreatorEndpoint(endpoint);
    const secret = input.serviceSecret
      ? this.encryption.encrypt(input.serviceSecret)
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
            secret,
          ],
        );
        if (!updated.rows[0]) return null;
        id = updated.rows[0].id;
      } else {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO creator_connection
            (creator_id, project_id, endpoint_url, bearer_token_ciphertext)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [input.creatorId, input.projectId, storedEndpoint, secret],
        );
        id = oneRow(inserted.rows).id;
      }
      await auditConnection(client, input.creatorId, 'creator', id, {
        id: input.actorId,
        kind: 'creator',
      });
      return id;
    });
  }

  /**
   * Replace the stored service secret in place and write its audit row. The
   * old secret stops being sent at once; no probe runs because the endpoint is
   * already stored. Returns null when the row is unknown to this tenant.
   */
  async regenerateCreatorServiceSecret(input: {
    creatorId: string;
    projectId: string;
    connectionId: string;
    actorId: string;
    serviceSecret: string;
  }): Promise<string | null> {
    return transaction(this.pool, async (client) => {
      const updated = await client.query<{ id: string }>(
        `UPDATE creator_connection
            SET bearer_token_ciphertext = $4,
                updated_at = now()
          WHERE creator_id = $1 AND project_id = $2 AND id = $3
          RETURNING id`,
        [
          input.creatorId,
          input.projectId,
          input.connectionId,
          this.encryption.encrypt(input.serviceSecret),
        ],
      );
      const id = updated.rows[0]?.id;
      if (!id) return null;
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

  async projectContext(creatorId: string, projectId: string) {
    const result = await this.pool.query<{
      status: 'sandbox' | 'live' | 'archived';
      config: unknown;
    }>(
      `SELECT status, config FROM project
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, projectId],
    );
    const row = result.rows[0];
    if (!row)
      return {
        mode: 'live' as const,
        params: {},
        serviceUrl: null,
        checkoutUrls: [],
      };
    const mode =
      row.status === 'live' ? ('live' as const) : ('sandbox' as const);
    const config = normalizeProjectConfig(row.config);
    const active = config[mode];
    const checkoutUrls: {
      mode: 'sandbox' | 'live';
      url: string;
      params: Record<string, string>;
    }[] = [];
    for (const configMode of ['sandbox', 'live'] as const) {
      const modeConfig = config[configMode];
      if (
        modeConfig.payment_paths.includes('provider_checkout') &&
        modeConfig.checkout_url
      )
        checkoutUrls.push({
          mode: configMode,
          url: modeConfig.checkout_url,
          params: modeConfig.params,
        });
    }
    return {
      mode,
      params: active.params,
      serviceUrl: active.service_url,
      checkoutUrls,
    };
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

  /** The tenant's own row, for a save that keeps the stored service secret. */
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
      serviceSecret: this.encryption.decrypt(row.bearer_token_ciphertext),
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
}

type ConnectionActor = {
  id: string;
  /** `operator` is the platform's own action, `creator` a self-service one. */
  kind: 'operator' | 'creator';
};

async function auditConnection(
  client: PoolClient,
  creatorId: string,
  type: 'creator',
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
