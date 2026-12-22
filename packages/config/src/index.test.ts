import { describe, expect, it } from 'vitest';
import { parsePort, requiredEnv } from './index.js';

describe('requiredEnv', () => {
  it('reads a set value from the given environment', () => {
    expect(
      requiredEnv('DATABASE_URL', { DATABASE_URL: 'postgresql://db/flea' }),
    ).toBe('postgresql://db/flea');
  });

  it('names a missing or empty variable', () => {
    expect(() => requiredEnv('DATABASE_URL', {})).toThrow(
      'DATABASE_URL is required',
    );
    expect(() => requiredEnv('DATABASE_URL', { DATABASE_URL: '' })).toThrow(
      'DATABASE_URL is required',
    );
  });
});

describe('parsePort', () => {
  it('uses the fallback when the value is unset or blank', () => {
    expect(parsePort(undefined, 3001)).toBe(3001);
    expect(parsePort('  ', 3001)).toBe(3001);
  });

  it('parses a valid port', () => {
    expect(parsePort('4100', 3001)).toBe(4100);
    expect(parsePort('0', 3001)).toBe(0);
    expect(parsePort('65535', 3001)).toBe(65535);
  });

  it('refuses a non-integer or out-of-range value', () => {
    for (const value of ['abc', '12.5', '-1', '65536', '0x10'])
      expect(() => parsePort(value, 3001)).toThrow(/^PORT must be/);
  });
});
