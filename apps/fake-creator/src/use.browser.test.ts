// Real-browser check for the use page.
//
// The buyer opens the use link with the secret in the `hb_use` query. The
// fake creator's server reads it, asks the Usage API for a hold, and renders
// the result without echoing the secret. Chromium proves the nonce script runs
// under the CSP, the page HTML and later requests never carry the secret, the
// remaining quota is shown, and settle updates it.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright-core';
import { afterEach, describe, expect, it } from 'vitest';
import type { FakeCreatorOptions, FakeCreatorServer } from './server.js';
import { createFakeCreator } from './server.js';

let fake: FakeCreatorServer | undefined;
let browser: Browser | undefined;

afterEach(async () => {
  await browser?.close();
  browser = undefined;
  await fake?.close();
  fake = undefined;
});

function chromiumExecutable(): string {
  const candidates = [
    process.env.DASHBOARD_TEST_CHROMIUM,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/opt/google/chrome/chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter((entry): entry is string => Boolean(entry));
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  try {
    const installed = chromium.executablePath();
    if (installed && existsSync(installed)) return installed;
  } catch {
    // No Playwright browser is installed.
  }
  try {
    const found = execFileSync('which', ['chromium'], {
      encoding: 'utf8',
    }).trim();
    if (found) return found;
  } catch {
    // No Chromium on PATH.
  }
  throw new Error(
    'No Chromium found. Install Chrome, run `pnpm exec playwright install chromium`, or set DASHBOARD_TEST_CHROMIUM.',
  );
}

type UsageCall = { url: string; body: Record<string, unknown> };

function fakeUsage() {
  const calls: UsageCall[] = [];
  const fetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<
      string,
      unknown
    >;
    calls.push({ url, body });
    const answer = url.endsWith('/settle')
      ? { status: 200, body: { settled: 1, units_returned: 0, remaining: 8 } }
      : body.access_secret === 'secret-abc'
        ? {
            status: 200,
            body: {
              decision: 'allowed',
              hold_id: '7c2f9b41-5d6a-4f3e-9b21-abcdef012345',
              units_held: 1,
              remaining: 9,
              expires_at: '2026-10-27T12:05:00.000Z',
            },
          }
        : body.access_secret === 'empty-secret'
          ? {
              status: 200,
              body: {
                decision: 'denied',
                hold_id: null,
                units_held: 0,
                remaining: 0,
                expires_at: null,
              },
            }
          : {
              status: 403,
              body: { code: 'forbidden', message: 'invalid access secret' },
            };
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { 'content-type': 'application/json' },
    });
  };
  return {
    usage: {
      baseUrl: 'http://127.0.0.1:3001',
      serverKey: 'fm_creator_key',
      operation: 'answer',
      fetch,
    } satisfies NonNullable<FakeCreatorOptions['usage']>,
    calls,
  };
}

describe('fake-creator use page in a real browser', () => {
  it('reads the hb_use query, verifies it, shows quota and settles', async () => {
    const { usage, calls } = fakeUsage();
    fake = createFakeCreator({ serverKey: 'fake-token', usage });
    const { url } = await fake.listen();

    browser = await chromium.launch({
      executablePath: chromiumExecutable(),
      headless: true,
    });
    const page = await browser.newPage();
    const pageRequests: string[] = [];
    page.on('request', (request) => pageRequests.push(request.url()));
    const useUrl = `${url}/use?channel=web&hb_use=secret-abc`;
    const response = await page.goto(useUrl);
    expect(response?.status()).toBe(200);

    await page.waitForFunction(
      () => document.getElementById('remaining')?.textContent === '9',
    );
    expect(await page.textContent('#status')).toBe(
      'Access allowed. Held 1 unit(s).',
    );
    expect(await page.isVisible('#settle')).toBe(true);
    expect(page.url()).toBe(useUrl);
    // The buyer request carries the code; the page HTML and later requests do not.
    expect(pageRequests[0]).toContain('hb_use=secret-abc');
    expect(
      pageRequests.slice(1).some((request) => request.includes('secret-abc')),
    ).toBe(false);
    expect(await page.content()).not.toContain('secret-abc');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toMatchObject({
      access_secret: 'secret-abc',
      operation: 'answer',
      units: 1,
      ttl_seconds: 300,
    });

    await page.click('#settle');
    await page.waitForFunction(
      () => document.getElementById('remaining')?.textContent === '8',
    );
    expect(await page.textContent('#status')).toBe('Settled 1 unit(s).');
    expect(calls[1]?.url).toContain('/v1/usage/settle');
    expect(calls[1]?.body).toMatchObject({
      hold_id: '7c2f9b41-5d6a-4f3e-9b21-abcdef012345',
      actual_units: 1,
    });
    expect(
      pageRequests.slice(2).some((request) => request.includes('secret-abc')),
    ).toBe(false);
  }, 60_000);

  it('shows the denial and keeps the actions hidden when quota is exhausted', async () => {
    const { usage, calls } = fakeUsage();
    fake = createFakeCreator({ serverKey: 'fake-token', usage });
    const { url } = await fake.listen();

    browser = await chromium.launch({
      executablePath: chromiumExecutable(),
      headless: true,
    });
    const page = await browser.newPage();
    const response = await page.goto(`${url}/use?hb_use=empty-secret`);
    expect(response?.status()).toBe(200);
    await page.waitForFunction(() =>
      (document.getElementById('status')?.textContent ?? '').startsWith(
        'Access denied: not enough quota',
      ),
    );
    expect(await page.textContent('#remaining')).toBe('0');
    expect(await page.isVisible('#settle')).toBe(false);
    expect(await page.content()).not.toContain('empty-secret');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toMatchObject({ access_secret: 'empty-secret' });
  }, 60_000);

  it('rejects an invalid or revoked code with a 403 page', async () => {
    const { usage, calls } = fakeUsage();
    fake = createFakeCreator({ serverKey: 'fake-token', usage });
    const { url } = await fake.listen();

    browser = await chromium.launch({
      executablePath: chromiumExecutable(),
      headless: true,
    });
    const page = await browser.newPage();
    const response = await page.goto(`${url}/use?hb_use=revoked-secret`);
    expect(response?.status()).toBe(403);
    expect(await page.textContent('#status')).toContain(
      'Access denied: usage API answered 403: invalid access secret',
    );
    expect(await page.textContent('#remaining')).toBe('—');
    expect(await page.isVisible('#settle')).toBe(false);
    expect(await page.content()).not.toContain('revoked-secret');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toMatchObject({ access_secret: 'revoked-secret' });
  }, 60_000);

  it('rejects a missing code without calling the Usage API', async () => {
    const { usage, calls } = fakeUsage();
    fake = createFakeCreator({ serverKey: 'fake-token', usage });
    const { url } = await fake.listen();

    browser = await chromium.launch({
      executablePath: chromiumExecutable(),
      headless: true,
    });
    const page = await browser.newPage();
    const response = await page.goto(`${url}/use`);
    expect(response?.status()).toBe(400);
    expect(await page.textContent('#status')).toContain(
      'Open this page from the use link in your purchase page.',
    );
    expect(await page.textContent('#remaining')).toBe('—');
    expect(await page.isVisible('#settle')).toBe(false);
    expect(calls).toHaveLength(0);
  }, 60_000);
});
