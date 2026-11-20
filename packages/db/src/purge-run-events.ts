import { pathToFileURL } from 'node:url';
import type { Pool } from 'pg';
import { createServiceLog } from '@flea-market/observability';
import { createPool } from './pool.js';

/** Money-path run events are kept this long unless the env says otherwise. */
export const DEFAULT_RETENTION_DAYS = 400;

/**
 * Read the retention period. A missing value is the stated default; a value
 * that is not a positive whole number is refused, so a typo cannot turn into a
 * purge of everything.
 */
export function retentionDays(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return DEFAULT_RETENTION_DAYS;
  const days = Number(value);
  if (!Number.isInteger(days) || days <= 0)
    throw new Error('RETENTION_RUN_EVENT_DAYS must be a positive whole number');
  return days;
}

/**
 * Delete run_event rows older than the retention period. One statement, no
 * cascade: only this table is purged, and only rows past the stated period.
 */
export async function purgeRunEvents(
  pool: Pool,
  options: { days?: number; now?: Date } = {},
): Promise<number> {
  const days = options.days ?? DEFAULT_RETENTION_DAYS;
  const now = options.now ?? new Date();
  const result = await pool.query(
    `DELETE FROM run_event
      WHERE at < $1::timestamptz - ($2::int * interval '1 day')`,
    [now, days],
  );
  return result.rowCount ?? 0;
}

export type PurgeRunEventsOptions = {
  pool: Pool;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  env?: NodeJS.ProcessEnv;
  now?: Date;
};

/**
 * Run one purge, print the deleted count, and log the result in the same shape
 * as every other line. Returns the process exit code: 0 when the purge
 * finished, 1 on a database or configuration error.
 */
export async function purgeRunEventsJob(
  options: PurgeRunEventsOptions,
): Promise<number> {
  const log = createServiceLog({
    service: 'jobs',
    write: (line) => options.stderr(`${JSON.stringify(line)}\n`),
  });
  try {
    const days = retentionDays(
      (options.env ?? process.env).RETENTION_RUN_EVENT_DAYS,
    );
    const purged = await purgeRunEvents(options.pool, {
      days,
      ...(options.now ? { now: options.now } : {}),
    });
    options.stdout(`${purged}\n`);
    log.write({ event: 'run.events.purged', purged, retention_days: days });
    return 0;
  } catch (error) {
    log.write({
      event: 'run.events.purge.failed',
      level: 'error',
      cause: error instanceof Error ? error.message : String(error),
    });
    return 1;
  }
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const pool = createPool();
  try {
    process.exitCode = await purgeRunEventsJob({
      pool,
      stdout: (line) => process.stdout.write(line),
      stderr: (line) => process.stderr.write(line),
    });
  } finally {
    await pool.end();
  }
}
