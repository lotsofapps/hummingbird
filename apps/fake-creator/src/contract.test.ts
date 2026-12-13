import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { FakeCreatorServer } from './server.js';
import { createFakeCreator } from './server.js';

// The fake must satisfy the same creator contract that publishing depends on,
// so a local smoke run cannot fail for a reason inside the fake.

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const contractScript = fileURLToPath(
  new URL('../../../scripts/creator-contract.mjs', import.meta.url),
);
const token = 'dev-token';
const capacity = 2;

let fake: FakeCreatorServer | undefined;

afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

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
          CREATOR_ENDPOINT: endpoint,
          HUMMINGBIRD_SERVER_KEY: token,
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

describe('fake creator contract', () => {
  it('passes the creator endpoint contract and reports every call', async () => {
    fake = createFakeCreator({ serverKey: token, capacity });
    const { url } = await fake.listen();
    try {
      const result = await runContractCheck(`${url}/creator`);
      expect(result.stdout).toContain('PASS atomic capacity');
      expect(result.stdout).toContain('creator endpoint contract passed');
      expect(result.code).toBe(0);

      const report = fake.report();
      // capacity + 1 concurrent attempts, plus one idempotent repeat.
      expect(report.calls['POST /creator/v1/reservations']).toBe(capacity + 2);
      expect(report.calls['POST /creator/v1/metadata']).toBe(1);
      expect(report.reservations.granted).toBe(capacity);
    } finally {
      await fake.close();
      fake = undefined;
    }
  }, 30_000);
});
