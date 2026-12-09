import { afterEach, describe, expect, it, vi } from 'vitest';
import { platformOrigins, postToPlatform } from './index.js';

describe('creator SDK platform target', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses the configured environment origins', () => {
    expect(platformOrigins.development).toBe('http://127.0.0.1:8080');
    expect(platformOrigins.staging).toBe(
      'https://flea-market-creator-api-sg.onrender.com',
    );
  });

  it('posts to the local platform outside production when no target is named', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    let posted: string | undefined;
    await postToPlatform({
      path: '/v1/ping',
      body: '{}',
      headers: {},
      fetch: async (input) => {
        posted = String(input);
        return new Response('{}', { status: 200 });
      },
    });

    expect(posted).toBe(`${platformOrigins.development}/v1/ping`);
  });

  it('refuses to choose a platform in production without a named target', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const send = vi.fn(async () => new Response('{}', { status: 200 }));

    await expect(
      postToPlatform({
        path: '/v1/ping',
        body: '{}',
        headers: {},
        fetch: send,
      }),
    ).rejects.toThrow('explicit platform target');
    expect(send).not.toHaveBeenCalled();
  });

  it('posts to the named target in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    let posted: string | undefined;
    await postToPlatform({
      target: 'staging',
      path: '/v1/ping',
      body: '{}',
      headers: {},
      fetch: async (input) => {
        posted = String(input);
        return new Response('{}', { status: 200 });
      },
    });

    expect(posted).toBe(`${platformOrigins.staging}/v1/ping`);
  });
});

describe('creator SDK generic send', () => {
  it('posts the body and headers to origin plus path and returns the response', async () => {
    const answer = new Response('{"ok":true}', { status: 202 });
    const controller = new AbortController();
    let url: string | undefined;
    let init: RequestInit | undefined;

    const result = await postToPlatform({
      target: 'development',
      path: '/v1/public/things/a%20b',
      body: '{"a":1}',
      headers: { 'content-type': 'application/json', 'x-test': 'yes' },
      signal: controller.signal,
      fetch: async (input, requestInit) => {
        url = String(input);
        init = requestInit;
        return answer;
      },
    });

    expect(result).toBe(answer);
    expect(url).toBe(`${platformOrigins.development}/v1/public/things/a%20b`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"a":1}');
    expect(init?.headers).toEqual({
      'content-type': 'application/json',
      'x-test': 'yes',
    });
    expect(init?.signal).toBe(controller.signal);
  });

  it('refuses a path that does not start with a slash and sends nothing', async () => {
    const send = vi.fn(async () => new Response('{}', { status: 200 }));

    await expect(
      postToPlatform({
        target: 'development',
        path: 'v1/ping',
        body: '{}',
        headers: {},
        fetch: send,
      }),
    ).rejects.toThrow('path must start with');
    expect(send).not.toHaveBeenCalled();
  });
});
