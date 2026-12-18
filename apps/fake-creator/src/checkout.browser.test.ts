// Real-browser check for the checkout handoff.
//
// Chromium checks `form-action` on the redirect that follows a form POST
// against the form document's policy, not the 303 response's header. This test
// loads the checkout page in Chromium, submits the form, and proves the browser
// lands on the handoff origin's /purchase page.
//
// The browser is a system Chrome, or the executable named in
// DASHBOARD_TEST_CHROMIUM. Only playwright-core is installed; the browser is
// not vendored, the same as apps/dashboard/src/dashboard.visual.test.ts.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { chromium, type Browser } from 'playwright-core';
import { afterEach, describe, expect, it } from 'vitest';
import type { FakeCreatorOptions, FakeCreatorServer } from './server.js';
import { createFakeCreator } from './server.js';

let fake: FakeCreatorServer | undefined;
let platform: Server | undefined;
let browser: Browser | undefined;

afterEach(async () => {
  await browser?.close();
  browser = undefined;
  await fake?.close();
  fake = undefined;
  if (platform) {
    const server = platform;
    platform = undefined;
    await new Promise<void>((closed) => server.close(() => closed()));
  }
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

async function startPlatform(): Promise<{
  url: string;
  requests: string[];
}> {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url ?? '');
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><title>Purchase</title><h1>Purchase</h1>');
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  platform = server;
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('the platform server did not get a port');
  return { url: `http://127.0.0.1:${address.port}`, requests };
}

describe('fake-creator checkout handoff in a real browser', () => {
  it('follows the 303 to the handoff origin /purchase page', async () => {
    const site = await startPlatform();
    const checkout = {
      notificationSecret: 'whsec_test',
      serverKey: 'hb_creator_key',
      allowedPlatformOrigins: [site.url],
      fetch: async (): Promise<Response> => new Response('{}', { status: 200 }),
    } satisfies NonNullable<FakeCreatorOptions['checkout']>;
    fake = createFakeCreator({ serverKey: 'fake-token', checkout });
    const { url } = await fake.listen();

    browser = await chromium.launch({
      executablePath: chromiumExecutable(),
      headless: true,
    });
    const page = await browser.newPage();
    const params = new URLSearchParams({
      order_id: 'order-1',
      checkout_key: 'checkout-key-1',
      amount_minor: '500',
      currency: 'USD',
      platform_base_url: `${site.url}/buy/order-1`,
    });
    const response = await page.goto(`${url}/checkout?${params}`);
    expect(response?.status()).toBe(200);
    expect(response?.headers()['content-security-policy'] ?? '').toContain(
      `form-action 'self' ${site.url};`,
    );

    await Promise.all([
      page.waitForURL(`${site.url}/purchase`),
      page.click('button[type=submit]'),
    ]);
    expect(page.url()).toBe(`${site.url}/purchase`);
    expect(site.requests).toContain('/purchase');
    await page.waitForLoadState('load');
    expect(await page.textContent('h1')).toBe('Purchase');
  }, 60_000);
});
