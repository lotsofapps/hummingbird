import { pathToFileURL } from 'node:url';
import { PostgresLedger } from './ledger.js';
import { createPool } from './pool.js';

/** Holds requested per ledger transaction. */
export const DEFAULT_BATCH_SIZE = 100;

/**
 * Transactions per run. A run stops here even when holds remain, so one stuck
 * sweep cannot hold a database connection indefinitely; the next run resumes.
 */
export const MAX_BATCHES = 50;

export type ExpireDue = (now: Date, batchSize: number) => Promise<number>;

export type SweepOptions = {
  expireDue: ExpireDue;
  batchSize?: number;
  now?: Date;
};

export type SweepResult = {
  expired: number;
  batches: number;
  capped: boolean;
};

/**
 * Release every open hold that expired at or before `now`.
 *
 * Each `expireDue` call is one transaction, so the loop is safe to run
 * repeatedly and from two hosts at once: a hold is released once, and a batch
 * that another host already released returns nothing. `now` is fixed for the
 * run, so a hold that expires mid-run is released by the next run.
 */
export async function sweepExpiredHolds(
  options: SweepOptions,
): Promise<SweepResult> {
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const now = options.now ?? new Date();
  let expired = 0;
  let batches = 0;
  while (batches < MAX_BATCHES) {
    const count = await options.expireDue(now, batchSize);
    batches += 1;
    expired += count;
    if (count === 0) return { expired, batches, capped: false };
  }
  return { expired, batches, capped: true };
}

export type ExpireHoldsOptions = SweepOptions & {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
};

// Same field shape as the API logs: pino writes a numeric level and epoch ms.
const levelNumbers = { info: 30, error: 50 } as const;

function logLine(
  level: keyof typeof levelNumbers,
  msg: string,
  fields: Record<string, boolean | number | string>,
): string {
  return `${JSON.stringify({
    level: levelNumbers[level],
    time: Date.now(),
    msg,
    ...fields,
  })}\n`;
}

/**
 * Run one sweep, print the total released, and log the result. Returns the
 * process exit code: 0 when the sweep finished, 1 on a database error.
 */
export async function expireHolds(
  options: ExpireHoldsOptions,
): Promise<number> {
  try {
    const result = await sweepExpiredHolds(options);
    options.stdout(`${result.expired}\n`);
    options.stderr(
      logLine('info', 'expired holds swept', {
        expired: result.expired,
        batches: result.batches,
        capped: result.capped,
      }),
    );
    return 0;
  } catch (error) {
    options.stderr(
      logLine('error', 'expired holds sweep failed', {
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return 1;
  }
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const pool = createPool();
  try {
    const ledger = new PostgresLedger(pool);
    process.exitCode = await expireHolds({
      expireDue: (now, batchSize) => ledger.expireDue(now, batchSize),
      stdout: (line) => process.stdout.write(line),
      stderr: (line) => process.stderr.write(line),
    });
  } finally {
    await pool.end();
  }
}
