import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import { servicePlanLaunchGraceMs } from '@hummingbird/domain/service-plan';
import { createPool } from './pool.js';

// The normal build keeps migrations beside `dist/`; a compiled binary embeds
// them at `./migrations/` through `bun build --compile --asset`.
const migrationDirectoryCandidates = [
  new URL('./migrations/', import.meta.url),
  new URL('../migrations/', import.meta.url),
];

async function findMigrationDirectory(): Promise<URL> {
  for (const candidate of migrationDirectoryCandidates) {
    try {
      await readdir(candidate);
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  throw new Error(`migration directory not found next to ${import.meta.url}`);
}

/**
 * One fixed key, so every migrator in the fleet queues behind the first one
 * instead of racing it: a service booting, the job container, a laptop. The
 * lock is transaction-scoped, so COMMIT or ROLLBACK releases it and a crash
 * cannot leave it held.
 */
const MIGRATION_LOCK = 8_888_001;

export async function applyMigration(
  pool: Pool,
  name: string,
  sql: string,
): Promise<void> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('hummingbird.launch_grace_ms', $1, true)`,
      [String(servicePlanLaunchGraceMs)],
    );
    // Taken after BEGIN and before the marker is read, so the check and the
    // apply cannot be interleaved by another migrator: the second one waits
    // here, then finds the marker and does nothing.
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
    const applied = await client.query(
      'SELECT 1 FROM schema_migration WHERE name = $1',
      [name],
    );
    if (applied.rowCount) {
      await client.query('COMMIT');
      return;
    }
    await client.query(sql);
    await client.query('INSERT INTO schema_migration (name) VALUES ($1)', [
      name,
    ]);
    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original migration error.
    }
    throw error;
  } finally {
    client.release();
  }
}

async function createMigrationsTable(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migration (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original error.
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Apply every pending migration, or - with `until` - stop after the named one.
 *
 * Only tests stop early: a test seeds rows against the shape of an older schema
 * and then applies the rest, which is the only way to prove a migration works
 * on a database that already holds data. The app never passes `until`.
 */
export async function applyMigrations(
  pool: Pool,
  options: { until?: string } = {},
): Promise<void> {
  await createMigrationsTable(pool);
  const migrationDirectory = await findMigrationDirectory();
  const files = (await readdir(migrationDirectory))
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const until = options.until;
  if (until !== undefined && !files.includes(until))
    throw new Error(`no migration named ${until}`);
  for (const file of files) {
    const sql = await readFile(new URL(file, migrationDirectory), 'utf8');
    await applyMigration(pool, file, sql);
    if (file === until) return;
  }
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const pool = createPool();
  try {
    await applyMigrations(pool);
  } finally {
    await pool.end();
  }
}
