export type Environment = Readonly<Record<string, string | undefined>>;

/** A variable the process cannot start without. */
export function requiredEnv(
  name: string,
  env: Environment = process.env,
): string {
  const value = env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

/** A TCP port from the environment, or the service's default when unset. */
export function parsePort(value: string | undefined, fallback: number): number {
  const raw = value?.trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw))
    throw new Error(`PORT must be an integer, got ${JSON.stringify(value)}`);
  const port = Number(raw);
  if (port > 65535) throw new Error('PORT must be between 0 and 65535');
  return port;
}
