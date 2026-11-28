import { describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FakeBuyerOptions, FakeBuyerResult } from './server.js';
import { createSmokeServer, type SmokeRun, type SmokeState } from './web.js';

const token = 'test-token-1234567890';

const options: FakeBuyerOptions = {
  creatorApiUrl: 'http://127.0.0.1:3000',
  usageApiUrl: 'http://127.0.0.1:3001',
  operatorToken: 'test-operator-token',
  creatorEndpoint: 'http://127.0.0.1:4100/creator',
  creatorBearerToken: 'test-creator-token',
  paddleApiKey: 'test-paddle-key',
  paddleWebhookSecret: 'test-paddle-secret',
};

const passed: FakeBuyerResult = {
  runId: 'fb-test-1',
  journalPath: '/tmp/fb-test-1.jsonl',
  ok: true,
  exitCode: 0,
  steps: 18,
  failure: null,
};

async function start(
  overrides: { run?: SmokeRun; dashboardUrl?: string } = {},
): Promise<{ server: Server; base: string }> {
  const server = createSmokeServer({ token, options, ...overrides });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the smoke server has no address');
  }
  return {
    server,
    base: `http://127.0.0.1:${(address as AddressInfo).port}`,
  };
}

async function stop(server: Server): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function status(base: string): Promise<SmokeState> {
  const response = await fetch(`${base}/status`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return (await response.json()) as SmokeState;
}

async function waitForDone(base: string): Promise<SmokeState> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const state = await status(base);
    if (state.status === 'done') return state;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('the run did not finish');
}

function runRequest(base: string, authorization?: string): Promise<Response> {
  return fetch(`${base}/run`, {
    method: 'POST',
    headers: authorization ? { Authorization: authorization } : {},
  });
}

describe('smoke page', () => {
  it('serves the page and health without a token', async () => {
    const { server, base } = await start();
    try {
      const page = await fetch(`${base}/`);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain('Run full buyer');
      const health = await fetch(`${base}/health`);
      expect(health.status).toBe(200);
    } finally {
      await stop(server);
    }
  });

  it('refuses status and run without the token', async () => {
    const { server, base } = await start();
    try {
      expect((await fetch(`${base}/status`)).status).toBe(401);
      expect((await runRequest(base)).status).toBe(401);
      expect((await runRequest(base, 'Bearer wrong-token-123456')).status).toBe(
        401,
      );
    } finally {
      await stop(server);
    }
  });

  it('runs once and reports the steps and the buyer link', async () => {
    const run: SmokeRun = async (runOptions) => {
      runOptions.write?.('{"event":"item.created","outcome":"ok"}\n');
      return passed;
    };
    const { server, base } = await start({
      run,
      dashboardUrl: 'https://dash.example/',
    });
    try {
      const started = await runRequest(base, `Bearer ${token}`);
      expect(started.status).toBe(202);
      const state = await waitForDone(base);
      expect(state.status).toBe('done');
      if (state.status !== 'done') return;
      expect(state.ok).toBe(true);
      expect(state.steps).toBe(18);
      expect(state.lines).toHaveLength(1);
      expect(state.itemLink).toBe(
        'https://dash.example/buy/fake-buyer-fb-test-1',
      );
    } finally {
      await stop(server);
    }
  });

  it('refuses a second run while one is in progress', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const run: SmokeRun = async () => {
      await gate;
      return passed;
    };
    const { server, base } = await start({ run });
    try {
      const first = await runRequest(base, `Bearer ${token}`);
      expect(first.status).toBe(202);
      const second = await runRequest(base, `Bearer ${token}`);
      expect(second.status).toBe(409);
      release?.();
      const state = await waitForDone(base);
      expect(state.status).toBe('done');
      expect(state.status === 'done' && state.ok).toBe(true);
    } finally {
      await stop(server);
    }
  });

  it('reports a failed step', async () => {
    const run: SmokeRun = async () => ({
      ...passed,
      ok: false,
      exitCode: 1,
      failure: {
        step: 'buyer.checkout.started',
        cause: 'payment not verified',
      },
    });
    const { server, base } = await start({ run });
    try {
      expect((await runRequest(base, `Bearer ${token}`)).status).toBe(202);
      const state = await waitForDone(base);
      expect(state.status).toBe('done');
      if (state.status !== 'done') return;
      expect(state.ok).toBe(false);
      expect(state.failure).toEqual({
        step: 'buyer.checkout.started',
        cause: 'payment not verified',
      });
      expect(state.itemLink).toBeNull();
    } finally {
      await stop(server);
    }
  });
});
