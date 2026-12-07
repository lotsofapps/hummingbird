import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The checkout face is opt-in. A partly set environment is a startup error, and
// the message names the variables that are missing without ever printing a
// value, so a misconfigured staging service fails loudly instead of serving a
// half-open face.

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const entry = fileURLToPath(new URL('./index.ts', import.meta.url));

function startFake(env: NodeJS.ProcessEnv): Promise<{
  code: number;
  stderr: string;
}> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ['--import', 'tsx', entry],
      { cwd: repoRoot, env, timeout: 30_000 },
      (error, _stdout, stderr) => {
        const code =
          error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
        resolve({ code, stderr });
      },
    );
  });
}

describe('fake-creator entrypoint', () => {
  it('refuses to start when the checkout environment is only partly set', async () => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HUMMING_BIRD_BASE_URL: 'https://dashboard.test',
      PORT: '0',
    };
    for (const name of [
      'PADDLE_CONNECTION_ID',
      'PADDLE_WEBHOOK_SECRET',
      'PADDLE_BUSINESS_ID',
      'CHECKOUT_RETURN_URL',
      'FAKE_FAULTS',
    ])
      delete env[name];

    const { code, stderr } = await startFake(env);

    expect(code).toBe(1);
    expect(stderr).toContain('checkout is partly configured');
    expect(stderr).toContain('PADDLE_CONNECTION_ID');
    expect(stderr).toContain('PADDLE_WEBHOOK_SECRET');
    expect(stderr).not.toContain('https://dashboard.test');
  });
});
