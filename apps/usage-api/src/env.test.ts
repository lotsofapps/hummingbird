import { describe, expect, it } from 'vitest';
import { parseUsageApiEnvironment } from './env.js';

describe('parseUsageApiEnvironment', () => {
  it('reads the database URL and default port', () => {
    expect(
      parseUsageApiEnvironment({
        DATABASE_URL: 'postgresql://flea:pass@db:5432/flea',
      }),
    ).toEqual({
      databaseUrl: 'postgresql://flea:pass@db:5432/flea',
      port: 3001,
    });
  });

  it('accepts an explicit port', () => {
    expect(
      parseUsageApiEnvironment({
        DATABASE_URL: 'postgres://db/flea',
        PORT: '3101',
      }).port,
    ).toBe(3101);
  });

  it('refuses a missing database URL', () => {
    expect(() => parseUsageApiEnvironment({})).toThrow(
      'DATABASE_URL is required',
    );
  });

  it('refuses a malformed or non-postgres database URL', () => {
    expect(() =>
      parseUsageApiEnvironment({ DATABASE_URL: 'not a url' }),
    ).toThrow('DATABASE_URL must be a valid URL');
    expect(() =>
      parseUsageApiEnvironment({ DATABASE_URL: 'mysql://db/flea' }),
    ).toThrow('DATABASE_URL must use postgres:// or postgresql://');
  });

  it('refuses a malformed port', () => {
    expect(() =>
      parseUsageApiEnvironment({
        DATABASE_URL: 'postgresql://db/flea',
        PORT: 'abc',
      }),
    ).toThrow(/^PORT must be/);
  });
});
