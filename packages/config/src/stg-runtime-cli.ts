// Write the staging runtime environment to standard output:
//
//   node stg-runtime-cli.js <source-env-file> <tunnel-origin> [connection-id]
//
// scripts/stg.sh redirects this output into the state directory with mode 600.
// Nothing here prints a value; the caller never echoes the file.

import { readFileSync } from 'node:fs';
import { applyStgRuntime, deriveStgRuntime } from './stg-runtime.js';

const [envFile, tunnelOrigin, connectionId] = process.argv.slice(2);
if (!envFile || !tunnelOrigin) {
  console.error(
    'usage: stg-runtime-cli <source-env-file> <tunnel-origin> [connection-id]',
  );
  process.exit(2);
}

const runtime = deriveStgRuntime(tunnelOrigin, connectionId ?? null);
process.stdout.write(applyStgRuntime(readFileSync(envFile, 'utf8'), runtime));
