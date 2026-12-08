import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The checkout face is opt-in by one value: PADDLE_WEBHOOK_SECRET. The platform
// origin and connection id come from each checkout link, so the old env names
// HUMMING_BIRD_BASE_URL and PADDLE_CONNECTION_ID are ignored.

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const entry = fileURLToPath(new URL('./index.ts', import.meta.url));

// Starts the entrypoint and resolves with its first stdout line once it is
// listening. A started process stays up, so it is stopped here.
function startupLine(env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', entry], {
      cwd: repoRoot,
      env,
    });
    let stdout = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('fake-creator did not start within 30 seconds'));
    }, 30_000);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      const line = stdout.split('\n')[0];
      if (line?.includes('listening on')) {
        clearTimeout(timer);
        child.kill();
        resolve(line);
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`fake-creator exited with ${code}: ${stdout}`));
    });
  });
}

function baseEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: '0' };
  for (const name of [
    'HUMMING_BIRD_BASE_URL',
    'PADDLE_CONNECTION_ID',
    'PADDLE_WEBHOOK_SECRET',
    'PADDLE_BUSINESS_ID',
    'CHECKOUT_RETURN_URL',
    'FAKE_ALLOWED_PLATFORM_ORIGINS',
    'FAKE_FAULTS',
  ])
    delete env[name];
  return env;
}

describe('fake-creator entrypoint', () => {
  it('serves the checkout face when only the notification secret is set', async () => {
    const line = await startupLine({
      ...baseEnv(),
      PADDLE_WEBHOOK_SECRET: 'whsec_test',
    });

    expect(line).toContain('checkout served at /checkout');
  });

  it('names the allowed platform origins on startup', async () => {
    const line = await startupLine({
      ...baseEnv(),
      PADDLE_WEBHOOK_SECRET: 'whsec_test',
      FAKE_ALLOWED_PLATFORM_ORIGINS:
        ' https://platform.test , https://second.test ',
    });

    expect(line).toContain(
      'Pay posts only to https://platform.test, https://second.test',
    );
  });

  it('says Pay refuses every origin when the allowlist is unset', async () => {
    const line = await startupLine({
      ...baseEnv(),
      PADDLE_WEBHOOK_SECRET: 'whsec_test',
    });

    expect(line).toContain('Pay refuses every origin');
    expect(line).toContain('FAKE_ALLOWED_PLATFORM_ORIGINS');
  });

  it('keeps the checkout face off without the secret, and ignores the retired names', async () => {
    const line = await startupLine({
      ...baseEnv(),
      HUMMING_BIRD_BASE_URL: 'https://dashboard.test',
      PADDLE_CONNECTION_ID: 'connection-1',
    });

    expect(line).toContain('checkout disabled, /checkout answers 404');
    expect(line).not.toContain('https://dashboard.test');
    expect(line).not.toContain('connection-1');
  });
});
