import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { CommerceEncryption } from '@hummingbird/application/commerce';
import {
  type CreatorConnectionReader,
  type CreatorEndpointAllowlist,
  isAllowedCreatorEndpoint,
  noCreatorEndpoints,
} from '@hummingbird/providers';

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
  apiKey?: string | undefined;
  webhookSecret?: string | undefined;
  checkoutUrl?: string | undefined;
  actorId: string;
};

export type ProviderSecretPurpose =
  'notification' | 'transaction_read' | 'catalog_read';

export type ProviderSecretSaveInput = {
  connectionId: string;
  purpose: ProviderSecretPurpose;
  value: string;
  actorId: string;
  /** Set when a creator writes; the row must belong to this creator. */
  creatorId?: string | undefined;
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
    providerAccountId: string | null;
    sellerOwned: boolean;
    apiKey: string | null;
    webhookSecret: string | null;
    checkoutUrl: string | null;
    verificationState: 'pending' | 'verified' | 'invalid';
  } | null>;
  markNotificationVerified(connectionId: string, at: Date): Promise<void>;
  saveProviderSecret?(input: ProviderSecretSaveInput): Promise<void>;
  deleteProviderSecret?(input: {
    connectionId: string;
    purpose: ProviderSecretPurpose;
    actorId: string;
  }): Promise<void>;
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
    notificationSecret?: string | undefined;
    transactionReadKey?: string | undefined;
    actorId: string;
  }): Promise<string>;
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
    notificationSecret?: string | undefined;
    transactionReadKey?: string | undefined;
    actorId: string;
  }): Promise<{ outcome: 'rotated'; id: string } | { outcome: 'not_found' }>;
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
         ON CONFLICT (creator_id, provider) WHERE retired_at IS NULL DO NOTHING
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
    if (input.checkoutUrl) {
      if (!/^https:\/\//.test(input.checkoutUrl))
        throw new ConnectionInputError('invalid Paddle checkout URL');
      const id = await transaction(this.pool, async (client) => {
        const result = await client.query<{ id: string }>(
          `INSERT INTO provider_connection
            (creator_id, provider, provider_account_id, checkout_url,
             verification_state)
           VALUES ($1, 'paddle', $2, $3, $4)
           ON CONFLICT (creator_id, provider) WHERE retired_at IS NULL DO NOTHING
           RETURNING id`,
          [
            input.creatorId,
            input.providerAccountId,
            input.checkoutUrl,
            'pending',
          ],
        );
        if (!result.rows[0])
          throw await duplicateProviderConnection(client, input, 'paddle');
        const connectionId = result.rows[0].id;
        await auditConnection(client, input.creatorId, 'paddle', connectionId, {
          id: input.actorId,
          kind: 'operator',
        });
        return connectionId;
      });
      if (input.webhookSecret)
        await this.saveProviderSecret({
          connectionId: id,
          purpose: 'notification',
          value: input.webhookSecret,
          actorId: input.actorId,
        });
      return id;
    }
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
         ON CONFLICT (creator_id, provider) WHERE retired_at IS NULL DO NOTHING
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
    const result = await this.pool.query<{
      creator_id: string;
      provider_account_id: string | null;
      credentials_ciphertext: string | null;
      checkout_url: string | null;
      verification_state: 'pending' | 'verified' | 'invalid';
      notification_ciphertext: string | null;
      transaction_read_ciphertext: string | null;
      catalog_read_ciphertext: string | null;
    }>(
      `SELECT connection.creator_id, connection.provider_account_id,
              connection.credentials_ciphertext, connection.checkout_url,
              connection.verification_state,
              notification.ciphertext AS notification_ciphertext,
              transaction_read.ciphertext AS transaction_read_ciphertext,
              catalog_read.ciphertext AS catalog_read_ciphertext
       FROM provider_connection AS connection
       LEFT JOIN provider_secret AS notification
         ON notification.provider_connection_id = connection.id
        AND notification.purpose = 'notification'
       LEFT JOIN provider_secret AS transaction_read
         ON transaction_read.provider_connection_id = connection.id
        AND transaction_read.purpose = 'transaction_read'
       LEFT JOIN provider_secret AS catalog_read
         ON catalog_read.provider_connection_id = connection.id
        AND catalog_read.purpose = 'catalog_read'
       WHERE connection.id = $1 AND connection.provider = 'paddle'
         AND EXISTS (
           SELECT 1 FROM sellable_item AS item
           WHERE item.creator_id = connection.creator_id
             AND item.provider_connection_id = connection.id
         )`,
      [id],
    );
    const row = result.rows[0];
    if (!row) return null;
    const credentials = row.credentials_ciphertext
      ? (JSON.parse(
          this.encryption.decrypt(row.credentials_ciphertext),
        ) as Record<string, string>)
      : {};
    const decrypt = (value: string | null) =>
      value ? this.encryption.decrypt(value) : null;
    return {
      creatorId: row.creator_id,
      providerAccountId: row.provider_account_id,
      sellerOwned: row.credentials_ciphertext === null,
      apiKey:
        decrypt(row.transaction_read_ciphertext) ??
        decrypt(row.catalog_read_ciphertext) ??
        credentials.apiKey ??
        null,
      webhookSecret:
        decrypt(row.notification_ciphertext) ??
        credentials.webhookSecret ??
        null,
      checkoutUrl: row.checkout_url,
      verificationState: row.verification_state,
    };
  }

  async markNotificationVerified(connectionId: string, at: Date) {
    await this.pool.query(
      `UPDATE provider_connection
       SET verification_state = 'verified', verified_at = $2
       WHERE id = $1 AND provider = 'paddle'`,
      [connectionId, at],
    );
  }
  async saveProviderSecret(input: ProviderSecretSaveInput): Promise<void> {
    await transaction(this.pool, async (client) => {
      const creatorId = await this.lockSellerOwnedConnection(
        client,
        input.connectionId,
        input.creatorId,
      );
      const wrappedDek = this.encryption.encrypt(
        `local:${creatorId}:${input.purpose}`,
      );
      const ciphertext = this.encryption.encrypt(input.value);
      await client.query(
        `INSERT INTO provider_secret
          (creator_id, provider_connection_id, purpose, ciphertext,
           wrapped_dek, key_version, aad)
         VALUES ($1, $2, $3, $4, $5, 'commerce-v1', $6)
         ON CONFLICT (provider_connection_id, purpose) DO UPDATE
         SET ciphertext = EXCLUDED.ciphertext,
             wrapped_dek = EXCLUDED.wrapped_dek,
             key_version = EXCLUDED.key_version,
             aad = EXCLUDED.aad,
             rotated_at = now()`,
        [
          creatorId,
          input.connectionId,
          input.purpose,
          ciphertext,
          wrappedDek,
          `${creatorId}:${input.purpose}`,
        ],
      );
      if (input.purpose === 'notification')
        await client.query(
          `UPDATE provider_connection
           SET verification_state = 'pending', verified_at = NULL
           WHERE id = $1`,
          [input.connectionId],
        );
      await this.auditSecret(client, { ...input, creatorId }, 'set');
    });
  }

  async deleteProviderSecret(input: {
    connectionId: string;
    purpose: ProviderSecretPurpose;
    actorId: string;
  }): Promise<void> {
    await transaction(this.pool, async (client) => {
      const creatorId = await this.lockSellerOwnedConnection(
        client,
        input.connectionId,
      );
      const deleted = await client.query(
        `DELETE FROM provider_secret
         WHERE provider_connection_id = $1 AND purpose = $2`,
        [input.connectionId, input.purpose],
      );
      if (input.purpose === 'notification')
        await client.query(
          `UPDATE provider_connection
           SET verification_state = 'invalid', verified_at = NULL
           WHERE id = $1`,
          [input.connectionId],
        );
      if (deleted.rowCount)
        await this.auditSecret(client, { ...input, creatorId }, 'delete');
    });
  }

  private async lockSellerOwnedConnection(
    client: PoolClient,
    connectionId: string,
    creatorId?: string,
  ): Promise<string> {
    const found = await client.query<{ creator_id: string }>(
      `SELECT creator_id FROM provider_connection
       WHERE id = $1
         AND ($2::uuid IS NULL OR creator_id = $2::uuid)
         AND credentials_ciphertext IS NULL
         AND api_key_ciphertext IS NULL
         AND checkout_url IS NOT NULL
         AND retired_at IS NULL
       FOR UPDATE`,
      [connectionId, creatorId ?? null],
    );
    const row = found.rows[0];
    if (!row)
      throw new ConnectionInputError(
        'creator-owned provider connection not found',
      );
    return row.creator_id;
  }
  private async auditSecret(
    client: PoolClient,
    input: {
      creatorId: string;
      connectionId: string;
      purpose: ProviderSecretPurpose;
      actorId: string;
    },
    action: 'set' | 'delete',
  ) {
    const at = new Date();
    await auditConnection(
      client,
      input.creatorId,
      'paddle',
      input.connectionId,
      {
        id: input.actorId,
        kind: 'operator',
      },
    );
    const after = { purpose: input.purpose, action };
    await client.query(
      `INSERT INTO audit_log
        (creator_id, entitlement_id, actor_type, actor_id, entity_type,
         entity_id, action, before_state, after_state, payload_hash,
         idempotency_key_hash, occurred_at)
       VALUES ($1, NULL, 'operator', $2, 'provider_secret', $3, $4, '{}', $5,
               $6, $7, $8)`,
      [
        input.creatorId,
        input.actorId,
        input.connectionId,
        `provider_secret.${action}`,
        after,
        createHash('sha256').update(JSON.stringify(after)).digest('hex'),
        createHash('sha256')
          .update(
            `${input.connectionId}:${input.purpose}:${action}:${at.toISOString()}`,
          )
          .digest('hex'),
        at,
      ],
    );
  }

  /**
   * Attach a creator-owned connection. The row starts pending and carries the
   * creator's checkout page when one is supplied; it never stores a provider
   * write key. Every identity field is optional, so an empty row is valid.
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
      if ((error as { code?: string }).code === '23505')
        throw new ConnectionInputError(
          'an active connection for this provider already exists',
        );
      throw error;
    }
    if (input.notificationSecret)
      await this.saveProviderSecret({
        connectionId: id,
        purpose: 'notification',
        value: input.notificationSecret,
        actorId: input.actorId,
      });
    if (input.transactionReadKey)
      await this.saveProviderSecret({
        connectionId: id,
        purpose: 'transaction_read',
        value: input.transactionReadKey,
        actorId: input.actorId,
      });
    return id;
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
   * retired row. A secret in the request is written to the replacement; the
   * old row keeps its own secrets for history.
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
        credentials_ciphertext: string | null;
        api_key_ciphertext: string | null;
      }>(
        `SELECT provider, provider_account_id, checkout_url,
                credentials_ciphertext, api_key_ciphertext
         FROM provider_connection
         WHERE creator_id = $1 AND id = $2 AND retired_at IS NULL
         FOR UPDATE`,
        [input.creatorId, input.connectionId],
      );
      const old = found.rows[0];
      if (!old) return { outcome: 'not_found' };
      if (
        old.credentials_ciphertext !== null ||
        old.api_key_ciphertext !== null
      )
        throw new ConnectionInputError(
          'only a creator-owned connection can be rotated',
        );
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
      if (input.notificationSecret)
        await this.upsertSecret(
          client,
          id,
          input.creatorId,
          'notification',
          input.notificationSecret,
        );
      if (input.transactionReadKey)
        await this.upsertSecret(
          client,
          id,
          input.creatorId,
          'transaction_read',
          input.transactionReadKey,
        );
      await auditConnection(client, input.creatorId, old.provider, id, {
        id: input.actorId,
        kind: 'creator',
      });
      return { outcome: 'rotated', id };
    });
  }

  private async upsertSecret(
    client: PoolClient,
    connectionId: string,
    creatorId: string,
    purpose: ProviderSecretPurpose,
    value: string,
  ) {
    await client.query(
      `INSERT INTO provider_secret
        (creator_id, provider_connection_id, purpose, ciphertext, wrapped_dek,
         key_version, aad)
       VALUES ($1, $2, $3, $4, $5, 'commerce-v1', $6)
       ON CONFLICT (provider_connection_id, purpose) DO UPDATE
       SET ciphertext = EXCLUDED.ciphertext,
           wrapped_dek = EXCLUDED.wrapped_dek,
           key_version = EXCLUDED.key_version,
           aad = EXCLUDED.aad,
           rotated_at = now()`,
      [
        creatorId,
        connectionId,
        purpose,
        this.encryption.encrypt(value),
        this.encryption.encrypt(`local:${creatorId}:${purpose}`),
        `${creatorId}:${purpose}`,
      ],
    );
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
  input: { creatorId: string },
  provider: 'stripe' | 'paddle' | 'paypal',
): Promise<ConnectionExistsError> {
  // The live-row rule is one active connection per provider, so the conflict
  // names that row whatever account it carries.
  const existing = await client.query<{ id: string }>(
    `SELECT id FROM provider_connection
     WHERE creator_id = $1 AND provider = $2 AND retired_at IS NULL`,
    [input.creatorId, provider],
  );
  const row = existing.rows[0];
  if (!row)
    throw new ConnectionInputError(
      'an active connection for this provider already exists',
    );
  return new ConnectionExistsError(
    `${provider} connection ${row.id} already exists for creator ${input.creatorId}`,
    row.id,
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
