import { createAesGcmEncryption } from '@hummingbird/application/commerce';
import {
  createPool,
  ConnectionExistsError,
  PostgresConnectionStore,
} from '@hummingbird/db';
import { parseCreatorEndpointAllowlist } from '@hummingbird/providers';

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

async function readSecret(name: string): Promise<string> {
  const existing = process.env[name];
  if (existing) return existing;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin)
    chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString('utf8').trim();
}

const [kind, creatorId, actorId, ...publicArgs] = process.argv.slice(2);
if (!kind || !creatorId || !actorId)
  throw new Error(
    'usage: provision-connection creator <creator-id> <actor-id> <project-id> <endpoint-url>',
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
    const bearerToken = await readSecret('hummingbird_service_secret');
    if (!bearerToken) throw new Error('service secret is required');
    const id = await connections.provisionCreator({
      creatorId,
      projectId,
      endpointUrl,
      bearerToken,
      actorId,
    });
    process.stdout.write(`${id}\n`);
  } else {
    throw new Error('connection kind must be creator');
  }
} catch (error) {
  if (!(error instanceof ConnectionExistsError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
