#!/usr/bin/env node
// The buyer host's server: static buyer build plus same-origin proxy to the
// Creator API. See server.ts for the route boundary.
import { createBuyerServer } from './server.js';

function integer(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new Error(`${name} must be an integer`);
  return value;
}

function text(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  if (!raw) return undefined;
  return raw;
}

const port = integer('PORT', 3002);
if (port < 0 || port > 65535) throw new Error('PORT must be a port number');
const host = text('HOST') ?? '0.0.0.0';
const upstream = text('CREATOR_API_UPSTREAM');

const buyer = createBuyerServer({
  ...(upstream ? { creatorApiUpstream: upstream } : {}),
  version: text('HB_VERSION') ?? null,
  commit: text('HB_COMMIT') ?? null,
  log: (line) => process.stdout.write(`${JSON.stringify(line)}\n`),
});

try {
  const { url } = await buyer.listen(port, host);
  process.stdout.write(
    `buyer listening on ${url} (proxying to ${upstream ?? 'http://creator-api:3000'})\n`,
  );
} catch (error) {
  process.stderr.write(
    `buyer failed to start: ${
      error instanceof Error ? error.message : String(error)
    }\n`,
  );
  process.exitCode = 1;
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void buyer.close().finally(() => process.exit(0));
  });
}
