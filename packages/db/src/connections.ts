import type { Pool, PoolClient } from 'pg';
import type { CommerceEncryption } from '@flea-market/application/commerce';
import {
  type CreatorConnectionReader,
  type CreatorEndpointAllowlist,
  isAllowedCreatorEndpoint,
  noCreatorEndpoints,
} from '@flea-market/providers';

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

export type StripeConnectionInput = {
  creatorId: string;
  providerAccountId: string;
  apiKey: string;
  webhookSecret: string;
  actorId: string;
};

export type PaddleConnectionInput = {
  creatorId: string;
  providerAccountId: string;
  apiKey: string;
  webhookSecret: string;
  actorId: string;
};

export type PaypalConnectionInput = {
  creatorId: string;
  providerAccountId: string;
  clientId: string;
  clientSecret: string;
  webhookId: string;
  actorId: string;
};

export type ConnectionStore = CreatorConnectionReader & {
  provisionCreator(input: CreatorConnectionInput): Promise<string>;
  provisionStripe(input: StripeConnectionInput): Promise<string>;
  provisionPaddle(input: PaddleConnectionInput): Promise<string>;
  provisionPaypal(input: PaypalConnectionInput): Promise<string>;
  forStripeConnection(id: string): Promise<{
    creatorId: string;
    providerAccountId: string;
    apiKey: string;
    webhookSecret: string;
  } | null>;
  forPaddleConnection(id: string): Promise<{
    creatorId: string;
    providerAccountId: string;
    apiKey: string;
    webhookSecret: string;
  } | null>;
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
  forPaypalConnection(id: string): Promise<{
    creatorId: string;
    providerAccountId: string;
    clientId: string;
    clientSecret: string;
    webhookId: string;
  } | null>;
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
    return transaction(this.pool, async (client) => {
      const existing = await client.query<{ id: string }>(
        `SELECT id FROM creator_connection
         WHERE creator_id = $1 AND project_id = $2 AND endpoint_url = $3
         LIMIT 1`,
        [input.creatorId, input.projectId, endpoint.toString()],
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
          endpoint.toString(),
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
          endpoint.toString(),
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
            endpoint.toString(),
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
          [input.creatorId, input.projectId, endpoint.toString(), token],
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

  async provisionStripe(input: StripeConnectionInput): Promise<string> {
    if (
      !input.apiKey.startsWith('sk_') ||
      !input.webhookSecret.startsWith('whsec_')
    )
      throw new ConnectionInputError('invalid Stripe credential');
    return transaction(this.pool, async (client) => {
      const result = await client.query<{ id: string }>(
        `INSERT INTO provider_connection
          (creator_id, provider, provider_account_id, api_key_ciphertext, webhook_secret_ciphertext)
         VALUES ($1, 'stripe', $2, $3, $4)
         ON CONFLICT (creator_id, provider, provider_account_id) DO NOTHING
         RETURNING id`,
        [
          input.creatorId,
          input.providerAccountId,
          this.encryption.encrypt(input.apiKey),
          this.encryption.encrypt(input.webhookSecret),
        ],
      );
      if (!result.rows[0])
        throw await duplicateProviderConnection(client, input, 'stripe');
      const id = result.rows[0].id;
      await auditConnection(client, input.creatorId, 'stripe', id, {
        id: input.actorId,
        kind: 'operator',
      });
      return id;
    });
  }

  async provisionPaddle(input: PaddleConnectionInput): Promise<string> {
    if (!input.apiKey || !input.webhookSecret)
      throw new ConnectionInputError('invalid Paddle credential');
    return this.provisionProvider(input, 'paddle', {
      apiKey: input.apiKey,
      webhookSecret: input.webhookSecret,
    });
  }

  async provisionPaypal(input: PaypalConnectionInput): Promise<string> {
    if (!input.clientId || !input.clientSecret || !input.webhookId)
      throw new ConnectionInputError('invalid PayPal credential');
    return this.provisionProvider(input, 'paypal', {
      clientId: input.clientId,
      clientSecret: input.clientSecret,
      webhookId: input.webhookId,
    });
  }

  private async provisionProvider(
    input: {
      creatorId: string;
      providerAccountId: string;
      actorId: string;
    },
    provider: 'paddle' | 'paypal',
    credentials: Record<string, string>,
  ): Promise<string> {
    return transaction(this.pool, async (client) => {
      const result = await client.query<{ id: string }>(
        `INSERT INTO provider_connection
          (creator_id, provider, provider_account_id, credentials_ciphertext)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (creator_id, provider, provider_account_id) DO NOTHING
         RETURNING id`,
        [
          input.creatorId,
          provider,
          input.providerAccountId,
          this.encryption.encrypt(JSON.stringify(credentials)),
        ],
      );
      if (!result.rows[0])
        throw await duplicateProviderConnection(client, input, provider);
      const id = result.rows[0].id;
      await auditConnection(client, input.creatorId, provider, id, {
        id: input.actorId,
        kind: 'operator',
      });
      return id;
    });
  }

  private async forProviderConnection(
    id: string,
    provider: 'paddle' | 'paypal',
  ): Promise<{
    creatorId: string;
    providerAccountId: string;
    credentials: Record<string, string>;
  } | null> {
    const result = await this.pool.query<{
      creator_id: string;
      provider_account_id: string;
      credentials_ciphertext: string | null;
    }>(
      `SELECT creator_id, provider_account_id, credentials_ciphertext
       FROM provider_connection AS connection
       WHERE id = $1 AND provider = $2
         AND EXISTS (
           SELECT 1 FROM sellable_item AS item
           WHERE item.creator_id = connection.creator_id
             AND item.provider_connection_id = connection.id
         )`,
      [id, provider],
    );
    const row = result.rows[0];
    if (!row || !row.credentials_ciphertext) return null;
    const parsed: unknown = JSON.parse(
      this.encryption.decrypt(row.credentials_ciphertext),
    );
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new Error('provider credentials are invalid');
    return {
      creatorId: row.creator_id,
      providerAccountId: row.provider_account_id,
      credentials: parsed as Record<string, string>,
    };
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

  async forStripeConnection(id: string) {
    const result = await this.pool.query<{
      creator_id: string;
      provider_account_id: string;
      api_key_ciphertext: string;
      webhook_secret_ciphertext: string;
    }>(
      `SELECT creator_id, provider_account_id, api_key_ciphertext, webhook_secret_ciphertext
       FROM provider_connection AS connection WHERE id = $1 AND provider = 'stripe'
         AND EXISTS (
           SELECT 1 FROM sellable_item AS item
           WHERE item.creator_id = connection.creator_id
             AND item.provider_connection_id = connection.id
         )`,
      [id],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      creatorId: row.creator_id,
      providerAccountId: row.provider_account_id,
      apiKey: this.encryption.decrypt(row.api_key_ciphertext),
      webhookSecret: this.encryption.decrypt(row.webhook_secret_ciphertext),
    };
  }

  async forPaddleConnection(id: string) {
    const row = await this.forProviderConnection(id, 'paddle');
    if (!row) return null;
    const { apiKey, webhookSecret } = row.credentials;
    if (!apiKey || !webhookSecret)
      throw new Error('Paddle credentials are incomplete');
    return {
      creatorId: row.creatorId,
      providerAccountId: row.providerAccountId,
      apiKey,
      webhookSecret,
    };
  }

  async forPaypalConnection(id: string) {
    const row = await this.forProviderConnection(id, 'paypal');
    if (!row) return null;
    const { clientId, clientSecret, webhookId } = row.credentials;
    if (!clientId || !clientSecret || !webhookId)
      throw new Error('PayPal credentials are incomplete');
    return {
      creatorId: row.creatorId,
      providerAccountId: row.providerAccountId,
      clientId,
      clientSecret,
      webhookId,
    };
  }
}

async function duplicateProviderConnection(
  client: PoolClient,
  input: { creatorId: string; providerAccountId: string },
  provider: 'stripe' | 'paddle' | 'paypal',
): Promise<ConnectionExistsError> {
  const existing = await client.query<{ id: string }>(
    `SELECT id FROM provider_connection
     WHERE creator_id = $1 AND provider = $2 AND provider_account_id = $3`,
    [input.creatorId, provider, input.providerAccountId],
  );
  return new ConnectionExistsError(
    `${provider} connection ${existing.rows[0]!.id} already exists for creator ${input.creatorId}`,
    existing.rows[0]!.id,
  );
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
