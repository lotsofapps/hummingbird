import { createAesGcmEncryption } from '@flea-market/application/commerce';
import {
  createPool,
  ConnectionExistsError,
  PostgresConnectionStore,
} from '@flea-market/db';
import { parseCreatorEndpointAllowlist } from '@flea-market/providers';

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

async function readSecret(name: string): Promise<string> {
  if (process.env[name]) return process.env[name]!;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8').trim();
}

function requiredSecret(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const [kind, creatorId, actorId, ...publicArgs] = process.argv.slice(2);
if (!kind || !creatorId || !actorId)
  throw new Error(
    'usage: provision-connection <creator|stripe|paddle|paypal> <creator-id> <actor-id> <project-id|account-id> [endpoint-url]',
  );

const encryption = createAesGcmEncryption(
  requiredEnv('COMMERCE_ENCRYPTION_KEY'),
);
const pool = createPool();
const connections = new PostgresConnectionStore(
  pool,
  encryption,
  parseCreatorEndpointAllowlist(process.env.CREATOR_ENDPOINT_ALLOWLIST, {
    production: process.env.NODE_ENV === 'production',
  }),
);
try {
  if (kind === 'creator') {
    const [projectId, endpointUrl] = publicArgs;
    if (!projectId) throw new Error('creator project ID is required');
    if (!endpointUrl) throw new Error('creator endpoint URL is required');
    const bearerToken = await readSecret('CREATOR_BEARER_TOKEN');
    if (!bearerToken) throw new Error('creator bearer token is required');
    const id = await connections.provisionCreator({
      creatorId,
      projectId,
      endpointUrl,
      bearerToken,
      actorId,
    });
    process.stdout.write(`${id}\n`);
  } else if (kind === 'stripe') {
    const [providerAccountId] = publicArgs;
    if (!providerAccountId) throw new Error('Stripe account ID is required');
    const apiKey = await readSecret('STRIPE_API_KEY');
    const webhookSecret = await readSecret('STRIPE_WEBHOOK_SECRET');
    if (!apiKey || !webhookSecret)
      throw new Error('Stripe credentials are required');
    const id = await connections.provisionStripe({
      creatorId,
      providerAccountId,
      apiKey,
      webhookSecret,
      actorId,
    });
    process.stdout.write(`${id}\n`);
  } else if (kind === 'paddle') {
    const [providerAccountId] = publicArgs;
    if (!providerAccountId) throw new Error('Paddle seller ID is required');
    const id = await connections.provisionPaddle({
      creatorId,
      providerAccountId,
      apiKey: requiredSecret('PADDLE_API_KEY'),
      webhookSecret: requiredSecret('PADDLE_WEBHOOK_SECRET'),
      actorId,
    });
    process.stdout.write(`${id}\n`);
  } else if (kind === 'paypal') {
    const [providerAccountId] = publicArgs;
    if (!providerAccountId) throw new Error('PayPal merchant ID is required');
    const id = await connections.provisionPaypal({
      creatorId,
      providerAccountId,
      clientId: requiredSecret('PAYPAL_CLIENT_ID'),
      clientSecret: requiredSecret('PAYPAL_CLIENT_SECRET'),
      webhookId: requiredSecret('PAYPAL_WEBHOOK_ID'),
      actorId,
    });
    process.stdout.write(`${id}\n`);
  } else {
    throw new Error(
      'connection kind must be creator, stripe, paddle or paypal',
    );
  }
} catch (error) {
  if (!(error instanceof ConnectionExistsError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
