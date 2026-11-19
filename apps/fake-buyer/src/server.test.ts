import { describe, expect, it } from 'vitest';
import { assertFakeBuyerEnvironment } from './server.js';

describe('fake buyer environment', () => {
  it('refuses to run in production', () => {
    expect(() =>
      assertFakeBuyerEnvironment({ NODE_ENV: 'production' }),
    ).toThrow('NODE_ENV=production');
  });

  it('runs in development and when NODE_ENV is unset', () => {
    expect(() =>
      assertFakeBuyerEnvironment({ NODE_ENV: 'development' }),
    ).not.toThrow();
    expect(() => assertFakeBuyerEnvironment({})).not.toThrow();
  });
});
