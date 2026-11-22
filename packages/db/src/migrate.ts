import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import { createPool } from './pool.js';

const migrationDirectory = new URL('../migrations/', import.meta.url);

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

export async function applyMigrations(pool: Pool): Promise<void> {
  await createMigrationsTable(pool);
  const files = (await readdir(migrationDirectory))
    .filter((file) => file.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sql = await readFile(new URL(file, migrationDirectory), 'utf8');
    await applyMigration(pool, file, sql);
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
