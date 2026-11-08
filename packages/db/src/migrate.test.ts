import { describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { applyMigration } from './migrate.js';

function migrationPool(failOn: string) {
  const calls: string[] = [];
  const client = {
    query: vi.fn(async (sql: string) => {
      calls.push(sql);
      if (sql === failOn) throw new Error('migration failed');
      if (sql.startsWith('SELECT 1 FROM schema_migration'))
        return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 1 };
    }),
    release: vi.fn(),
  };
  const pool = {
    connect: vi.fn(async () => client),
  } as unknown as Pool;
  return { pool, client: client as unknown as PoolClient, calls };
}

describe('applyMigration', () => {
  it('runs the migration and marker on the same client in one transaction', async () => {
    const { pool, client, calls } = migrationPool('');
    await applyMigration(
      pool,
      '0002_test.sql',
      'CREATE TABLE test_table (id int)',
    );
    expect(pool.connect).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledTimes(5);
    expect(calls).toEqual([
      'BEGIN',
      'SELECT 1 FROM schema_migration WHERE name = $1',
      'CREATE TABLE test_table (id int)',
      expect.stringContaining('INSERT INTO schema_migration'),
      'COMMIT',
    ]);
    expect(client.release).toHaveBeenCalledOnce();
  });

  it('rolls back a failed migration on its transaction client', async () => {
    const { pool, client, calls } = migrationPool('BROKEN SQL');
    await expect(
      applyMigration(pool, '0002_test.sql', 'BROKEN SQL'),
    ).rejects.toThrow('migration failed');
    expect(calls.at(-1)).toBe('ROLLBACK');
    expect(client.release).toHaveBeenCalledOnce();
  });
});
