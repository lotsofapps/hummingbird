// Real-browser check for the use page.
//
// The page reads the use secret from the URL fragment and posts it to the
// fake creator, which asks the Usage API for a hold. Chromium proves the nonce
// script runs under the CSP, the fragment is never part of the page request,
// the remaining quota is shown, and settle updates it.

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
      ? { settled: 1, units_returned: 0, remaining: 8 }
      : body.access_secret === 'secret-abc'
        ? {
            decision: 'allowed',
            hold_id: '7c2f9b41-5d6a-4f3e-9b21-abcdef012345',
            units_held: 1,
            remaining: 9,
            expires_at: '2026-10-27T12:05:00.000Z',
          }
        : {
            decision: 'denied',
            hold_id: null,
            units_held: 0,
            remaining: 0,
            expires_at: null,
          };
    return new Response(JSON.stringify(answer), {
      status: 200,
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
  it('reads the fragment secret, verifies it, shows quota and settles', async () => {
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
    const response = await page.goto(`${url}/use#hb_use=secret-abc`);
    expect(response?.status()).toBe(200);

    await page.waitForFunction(
      () => document.getElementById('remaining')?.textContent === '9',
    );
    expect(await page.textContent('#status')).toBe(
      'Access allowed. Held 1 unit(s).',
    );
    expect(await page.isVisible('#settle')).toBe(true);
    expect(page.url()).toBe(`${url}/use#hb_use=secret-abc`);
    // The fragment stays in the browser; no page request names the secret.
    expect(pageRequests.some((request) => request.includes('secret-abc'))).toBe(
      false,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toMatchObject({
      access_secret: 'secret-abc',
      operation: 'answer',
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
  }, 60_000);

  it('shows the denial and keeps the actions hidden when quota is exhausted', async () => {
    const { usage } = fakeUsage();
    fake = createFakeCreator({ serverKey: 'fake-token', usage });
    const { url } = await fake.listen();

    browser = await chromium.launch({
      executablePath: chromiumExecutable(),
      headless: true,
    });
    const page = await browser.newPage();
    await page.goto(`${url}/use#hb_use=wrong-secret`);
    await page.waitForFunction(() =>
      (document.getElementById('status')?.textContent ?? '').startsWith(
        'Access denied: not enough quota',
      ),
    );
    expect(await page.textContent('#remaining')).toBe('0');
    expect(await page.isVisible('#settle')).toBe(false);
  }, 60_000);
});
