import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPool } from './pool.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('createPool', () => {
  it('uses DATABASE_URL when no connection string is given', async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://flea@db/flea');
    const pool = createPool();
    expect(pool.options.connectionString).toBe('postgresql://flea@db/flea');
    await pool.end();
  });

  it('accepts an explicit connection string', async () => {
    const pool = createPool('postgresql://explicit@db/flea');
    expect(pool.options.connectionString).toBe('postgresql://explicit@db/flea');
    await pool.end();
  });

  it('refuses a missing DATABASE_URL', () => {
    vi.stubEnv('DATABASE_URL', '');
    expect(() => createPool()).toThrow('DATABASE_URL is required');
  });
});
