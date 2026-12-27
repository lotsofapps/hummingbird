import { afterEach, describe, expect, it } from 'vitest';
import { platformOrigins, postToPlatform } from './platform.js';

const originalNodeEnv = process.env.NODE_ENV;

afterEach(() => {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

describe('fake-creator platform target', () => {
  it('uses the development origin when no target is named outside production', async () => {
    delete process.env.NODE_ENV;
    const urls: string[] = [];
    await postToPlatform({
      path: '/v1/paid-notice',
      body: '{}',
      headers: { 'content-type': 'application/json' },
      fetch: async (input) => {
        urls.push(String(input));
        return new Response('{}', { status: 200 });
      },
    });
    expect(urls).toEqual([`${platformOrigins.development}/v1/paid-notice`]);
  });

  it('requires an explicit target in production', async () => {
    process.env.NODE_ENV = 'production';
    await expect(
      postToPlatform({
        path: '/v1/paid-notice',
        body: '{}',
        headers: { 'content-type': 'application/json' },
        fetch: async () => new Response('{}', { status: 200 }),
      }),
    ).rejects.toThrow('NODE_ENV=production needs an explicit platform target');
  });
});
