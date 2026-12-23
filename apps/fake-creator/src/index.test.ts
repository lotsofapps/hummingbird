import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The checkout face is opt-in by two values: PADDLE_NOTIFICATION_SECRET and
// HUMMINGBIRD_API_TOKEN. Code owns the platform origin.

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
    'PADDLE_NOTIFICATION_SECRET',
    'HUMMINGBIRD_API_TOKEN',
    'HUMMINGBIRD_SERVICE_SECRET',
    'HUMMINGBIRD_PLATFORM',
    'FAKE_ALLOWED_PLATFORM_ORIGINS',
    'USAGE_BASE_URL',
    'FAKE_USAGE_OPERATION',
    // Retired names: nothing may read them.
    'hummingbird_api_token',
    'hummingbird_service_secret',
    'CHECKOUT_RETURN_URL',
    'FAKE_FAULTS',
    'NODE_ENV',
  ])
    delete env[name];
  return env;
}

describe('fake-creator entrypoint', () => {
  it('serves the checkout face when the notification secret and API token are set', async () => {
    const line = await startupLine({
      ...baseEnv(),
      PADDLE_NOTIFICATION_SECRET: 'whsec_test',
      HUMMINGBIRD_API_TOKEN: 'hb_live_token',
    });

    expect(line).toContain('checkout served at /checkout');
  });

  it('names the platform from HUMMINGBIRD_PLATFORM', async () => {
    const line = await startupLine({
      ...baseEnv(),
      PADDLE_NOTIFICATION_SECRET: 'whsec_test',
      HUMMINGBIRD_API_TOKEN: 'hb_live_token',
      HUMMINGBIRD_PLATFORM: 'staging',
      FAKE_ALLOWED_PLATFORM_ORIGINS: 'https://dashboard.test',
    });

    expect(line).toContain('posts to the staging platform');
    expect(line).not.toContain('dashboard.test');
  });

  it('keeps the local platform as the default when HUMMINGBIRD_PLATFORM is unset', async () => {
    const line = await startupLine({
      ...baseEnv(),
      NODE_ENV: 'production',
      PADDLE_NOTIFICATION_SECRET: 'whsec_test',
      HUMMINGBIRD_API_TOKEN: 'hb_live_token',
    });

    expect(line).toContain('posts to the development platform');
  });

  it('refuses an unknown HUMMINGBIRD_PLATFORM', async () => {
    await expect(
      startupLine({
        ...baseEnv(),
        PADDLE_NOTIFICATION_SECRET: 'whsec_test',
        HUMMINGBIRD_API_TOKEN: 'hb_live_token',
        HUMMINGBIRD_PLATFORM: 'production-eu',
      }),
    ).rejects.toThrow('exited with 1');
  });

  it('serves the use face when USAGE_BASE_URL and the API token are set', async () => {
    const line = await startupLine({
      ...baseEnv(),
      USAGE_BASE_URL: 'http://127.0.0.1:3001',
      HUMMINGBIRD_API_TOKEN: 'hb_live_token',
    });

    expect(line).toContain(
      'use link served at /use using the answer operation',
    );
    expect(line).not.toContain('127.0.0.1:3001');
  });

  it('names the use operation and keeps the face off without a base URL', async () => {
    const named = await startupLine({
      ...baseEnv(),
      USAGE_BASE_URL: 'http://127.0.0.1:3001',
      FAKE_USAGE_OPERATION: 'generate',
      HUMMINGBIRD_API_TOKEN: 'hb_live_token',
    });
    expect(named).toContain(
      'use link served at /use using the generate operation',
    );

    const missing = await startupLine({
      ...baseEnv(),
      FAKE_USAGE_OPERATION: 'generate',
      HUMMINGBIRD_API_TOKEN: 'hb_live_token',
    });
    expect(missing).toContain('use disabled, /use answers 404');
  });

  it('keeps the checkout face off without both values, and ignores the retired names', async () => {
    const missingKey = await startupLine({
      ...baseEnv(),
      NODE_ENV: 'production',
      HUMMING_BIRD_BASE_URL: 'https://dashboard.test',
      PADDLE_CONNECTION_ID: 'connection-1',
      PADDLE_NOTIFICATION_SECRET: 'whsec_test',
    });
    expect(missingKey).toContain('checkout disabled, /checkout answers 404');
    expect(missingKey).not.toContain('https://dashboard.test');
    expect(missingKey).not.toContain('connection-1');

    const missingSecret = await startupLine({
      ...baseEnv(),
      HUMMINGBIRD_API_TOKEN: 'hb_live_token',
    });
    expect(missingSecret).toContain('checkout disabled, /checkout answers 404');

    const retiredKey = await startupLine({
      ...baseEnv(),
      NODE_ENV: 'production',
      PADDLE_NOTIFICATION_SECRET: 'whsec_test',
      hummingbird_api_token: 'hb_live_token',
    });
    expect(retiredKey).toContain('checkout disabled, /checkout answers 404');
  });
});
