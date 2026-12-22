import { parsePort, requiredEnv, type Environment } from '@hummingbird/config';

export type UsageApiEnvironment = Readonly<{
  databaseUrl: string;
  port: number;
}>;

/**
 * Startup contract for the Usage API. Refuse a missing or malformed value
 * before any pool or server is built, so the process fails closed at boot.
 */
export function parseUsageApiEnvironment(
  env: Environment = process.env,
): UsageApiEnvironment {
  const databaseUrl = requiredEnv('DATABASE_URL', env);
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL must be a valid URL');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:')
    throw new Error('DATABASE_URL must use postgres:// or postgresql://');
  return { databaseUrl, port: parsePort(env.PORT, 3001) };
}
