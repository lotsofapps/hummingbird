import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import { createPool } from './pool.js';

const migrationDirectory = new URL('../migrations/', import.meta.url);

export async function applyMigration(
  pool: Pool,
  name: string,
  sql: string,
): Promise<void> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query('BEGIN');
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

export async function applyMigrations(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migration (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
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
