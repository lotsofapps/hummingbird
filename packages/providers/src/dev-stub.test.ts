import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The checked-in development stub stands in for a creator endpoint and for the
// Paddle transaction endpoint while the buyer path is exercised locally. These
// tests prove the stub satisfies the creator contract that publishing depends
// on, so a smoke run cannot fail for a reason inside the stub.

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const stubScript = fileURLToPath(
  new URL('../../../scripts/dev-stub.mjs', import.meta.url),
);
const contractScript = fileURLToPath(
  new URL('../../../scripts/creator-contract.mjs', import.meta.url),
);
const token = 'dev-token';
const capacity = 2;

type Stub = { url: string; close: () => Promise<void> };

function startStub(): Promise<Stub> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [stubScript], {
      cwd: repoRoot,
      env: {
        ...process.env,
        PORT: '0',
        CREATOR_TOKEN: token,
        CAPACITY: String(capacity),
      },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('dev stub did not start'));
    }, 10_000);
    child.stdout.setEncoding('utf8');
    child.stdout.once('data', (chunk: string) => {
      clearTimeout(timer);
      const match = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(chunk);
      if (!match) {
        child.kill();
        reject(new Error(`unexpected dev stub output: ${chunk}`));
        return;
      }
      resolve({
        url: match[1]!,
        close: () =>
          new Promise((done) => {
            child.once('exit', () => done());
            child.kill();
          }),
      });
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function runContractCheck(endpoint: string): Promise<{
  code: number;
  stdout: string;
}> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [contractScript],
      {
        cwd: repoRoot,
        env: {
          ...process.env,
          CREATOR_ENDPOINT: `${endpoint}/creator`,
          CREATOR_TOKEN: token,
          PRODUCT_REF: 'product-1',
          CAPACITY: String(capacity),
        },
        timeout: 20_000,
      },
      (error, stdout) => {
        const code =
          error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
        resolve({ code, stdout });
      },
    );
  });
}

describe('development stub', () => {
  it('passes the creator endpoint contract and answers the Paddle boundary', async () => {
    const stub = await startStub();
    try {
      const unauthorized = await fetch(`${stub.url}/creator/v1/metadata`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ product_ref: 'product-1' }),
      });
      expect(unauthorized.status).toBe(401);

      const transaction = await fetch(`${stub.url}/paddle/transactions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ items: [] }),
      });
      expect(transaction.status).toBe(200);
      const payload = (await transaction.json()) as {
        data: { id: string; checkout: { url: string } };
      };
      expect(payload.data.id).toBe('txn_stub_1');
      expect(new URL(payload.data.checkout.url).protocol).toBe('https:');

      const result = await runContractCheck(stub.url);
      expect(result.stdout).toContain('PASS atomic capacity');
      expect(result.stdout).toContain('creator endpoint contract passed');
      expect(result.code).toBe(0);

      const report = (await (
        await fetch(`${stub.url}/stub/report`)
      ).json()) as Record<string, number>;
      // Two metadata calls: the unauthenticated one and the contract check.
      expect(report.metadata_fetches).toBe(2);
      // capacity + 1 concurrent attempts, plus one idempotent repeat.
      expect(report.reservation_requests).toBe(capacity + 2);
      expect(report.transactions).toBe(1);
      expect(report.granted).toBe(capacity);
    } finally {
      await stub.close();
    }
  }, 30_000);
});
