import { pathToFileURL } from 'node:url';
import { createAesGcmEncryption } from '@hummingbird/application/commerce';
import { requiredEnv } from '@hummingbird/config';
import {
  createPool,
  ConnectionExistsError,
  PostgresConnectionStore,
  type ConnectionStore,
} from '@hummingbird/db';
import { parseCreatorEndpointAllowlist } from '@hummingbird/providers';

export type ProvisionArgs = Readonly<{
  kind: string;
  creatorId: string;
  actorId: string;
  publicArgs: string[];
}>;

export function parseProvisionArgs(argv: string[]): ProvisionArgs {
  const [kind, creatorId, actorId, ...publicArgs] = argv;
  if (!kind || !creatorId || !actorId)
    throw new Error(
      'usage: provision-connection creator <creator-id> <actor-id> <project-id> <endpoint-url>',
    );
  return { kind, creatorId, actorId, publicArgs };
}

export type ProvisionConnectionDependencies = {
  connections: Pick<ConnectionStore, 'provisionCreator'>;
  readSecret: (name: string) => Promise<string>;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
};

/** Run one provisioning command. Returns the process exit code. */
export async function provisionConnection(
  args: ProvisionArgs,
  dependencies: ProvisionConnectionDependencies,
): Promise<number> {
  const stdout =
    dependencies.stdout ?? ((text: string) => process.stdout.write(text));
  const stderr =
    dependencies.stderr ?? ((text: string) => process.stderr.write(text));
  try {
    if (args.kind !== 'creator')
      throw new Error('connection kind must be creator');
    const [projectId, endpointUrl] = args.publicArgs;
    if (!projectId) throw new Error('creator project ID is required');
    if (!endpointUrl) throw new Error('creator endpoint URL is required');
    const bearerToken = await dependencies.readSecret(
      'HUMMINGBIRD_SERVICE_SECRET',
    );
    if (!bearerToken) throw new Error('service secret is required');
    const id = await dependencies.connections.provisionCreator({
      creatorId: args.creatorId,
      projectId,
      endpointUrl,
      bearerToken,
      actorId: args.actorId,
    });
    stdout(`${id}\n`);
    return 0;
  } catch (error) {
    if (!(error instanceof ConnectionExistsError)) throw error;
    stderr(`${error.message}\n`);
    return 1;
  }
}

async function readSecret(name: string): Promise<string> {
  const existing = process.env[name];
  if (existing) return existing;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin)
    chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString('utf8').trim();
}

// Read through a parameter so Bun's compiler cannot inline the build-time
// NODE_ENV into a compiled binary.
function nodeEnvValue(env: NodeJS.ProcessEnv): string | undefined {
  return env.NODE_ENV;
}

async function main(): Promise<void> {
  const args = parseProvisionArgs(process.argv.slice(2));
  const encryption = createAesGcmEncryption(
    requiredEnv('COMMERCE_ENCRYPTION_KEY'),
  );
  const pool = createPool();
  const connections = new PostgresConnectionStore(
    pool,
    encryption,
    parseCreatorEndpointAllowlist(process.env.CREATOR_ENDPOINT_ALLOWLIST, {
      production: nodeEnvValue(process.env) === 'production',
    }),
  );
  try {
    process.exitCode = await provisionConnection(args, {
      connections,
      readSecret,
    });
  } finally {
    await pool.end();
  }
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  await main();
}
