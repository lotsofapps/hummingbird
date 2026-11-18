// Browser smoke test for every dashboard page, at phone and desktop width.
//
// It builds the dashboard exactly as `pnpm build` does, serves the static
// output from a loopback server, stubs the Creator API routes, and loads each
// page in Chromium. For every page and width it asserts the heading renders,
// the API-backed content is present, no console error or uncaught exception
// was raised, and no request answered 5xx. Screenshots land in
// apps/dashboard/test-results/dashboard-visual/.
//
// The browser is a system Chrome, or a Chromium installed by
// `pnpm exec playwright install chromium`, or the executable named in
// DASHBOARD_TEST_CHROMIUM. Only playwright-core is installed; the browser is
// not vendored.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  type Browser,
  type Locator,
  type Page,
} from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'vite';

const dashboardRoot = fileURLToPath(new URL('..', import.meta.url));
const screenshotDir = join(dashboardRoot, 'test-results', 'dashboard-visual');
const fixtureTime = '2026-11-18T08:00:00.000Z';
const onePixelGif =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const plan = {
  id: 'plan_version_1',
  name: 'Starter',
  version: 1,
  price_minor: 2000,
  currency: 'USD',
  quota: 100,
  quota_unit: 'requests',
  validity_seconds: 2_592_000,
  operations: { generate: 1 },
  created_at: fixtureTime,
};

const item = {
  id: 'item_1',
  slug: 'demo-item',
  plan_version_id: plan.id,
  provider: 'stripe',
  product_ref: 'prod_demo_1',
  endpoint_url: 'https://creator.example/metadata',
  creator_connection_id: 'connection_1',
  provider_connection_id: 'provider_connection_1',
  display_metadata: {
    name: 'Demo item',
    description: 'A sellable item served from the stub Creator API.',
    image_url: onePixelGif,
  },
  published_at: fixtureTime,
  created_at: fixtureTime,
};

const connections = {
  creator_connections: [
    {
      id: 'connection_1',
      endpoint_url: 'https://creator.example/metadata',
      created_at: fixtureTime,
    },
  ],
  provider_connections: [
    {
      id: 'provider_connection_1',
      provider: 'stripe',
      provider_account_id: 'acct_demo_1',
      created_at: fixtureTime,
    },
  ],
};

const order = {
  id: 'order_1',
  sellable_item_id: item.id,
  slug: item.slug,
  plan_version_id: plan.id,
  provider: 'stripe',
  payment_status: 'paid',
  fulfillment_status: 'fulfilled',
  price_minor: 2000,
  currency: 'USD',
  quota: 100,
  quota_unit: 'requests',
  validity_seconds: 2_592_000,
  product_ref: 'prod_demo_1',
  display_metadata: item.display_metadata,
  created_at: fixtureTime,
};

const entitlement = {
  id: 'entitlement_1',
  order_id: order.id,
  plan_version_id: plan.id,
  quota: 100,
  expires_at: '2026-12-18T08:00:00.000Z',
  revoked_at: null,
  created_at: fixtureTime,
};

const auditEntry = {
  id: 'audit_1',
  actor_type: 'creator',
  actor_id: 'creator_1',
  entity_type: 'plan',
  entity_id: plan.id,
  action: 'plan.created',
  before_state: {},
  after_state: { name: plan.name },
  occurred_at: fixtureTime,
};

const alerts = {
  alerts: [
    {
      type: 'confirmation_pending',
      order_id: order.id,
      created_at: fixtureTime,
      attempts: 3,
      delivered_at: null,
      last_error: null,
    },
  ],
};

const providerFees = {
  price_minor: 2000,
  currency: 'USD',
  quotes: [
    {
      provider: 'stripe',
      variant: 'standard',
      fee_minor: 88,
      net_minor: 1912,
      effective_bps: 440,
      suggested: true,
      requires_approval: false,
      minimum_for_under_10_percent_minor: null,
      source_url: 'https://stripe.com/pricing',
      confirmed_at: fixtureTime,
    },
  ],
};

const stubs: Record<string, unknown> = {
  '/auth/me': { creator_id: 'creator_1' },
  '/v1/plans': [plan],
  '/v1/items': [item],
  '/v1/connections': connections,
  '/v1/orders': [order],
  '/v1/entitlements': [entitlement],
  '/v1/audit': [auditEntry],
  '/v1/alerts': alerts,
  '/v1/provider-fees': providerFees,
  [`/v1/public/items/${item.slug}`]: {
    slug: item.slug,
    ...item.display_metadata,
    price_minor: order.price_minor,
    currency: order.currency,
    quota: order.quota,
    quota_unit: order.quota_unit,
    validity_seconds: order.validity_seconds,
  },
  '/v1/public/purchase': {
    payment_status: 'paid',
    fulfillment_status: 'fulfilled',
    claim_code: 'CLAIM-ABCD1234',
  },
};

type Case = {
  name: string;
  path: string;
  heading: string;
  level: 1 | 2;
  content: string;
  tab?: string;
  action?: (page: Page) => Promise<void>;
};

const cases: Case[] = [
  {
    name: 'plans',
    path: '/',
    heading: 'Plans',
    level: 1,
    content: 'table tbody tr',
    tab: 'Plans',
  },
  {
    name: 'items',
    path: '/',
    heading: 'Sellable items',
    level: 1,
    content: 'table tbody tr',
    tab: 'Items',
  },
  {
    name: 'items-editor',
    path: '/',
    heading: 'New sellable item',
    level: 2,
    content: 'h3:has-text("Provider fees")',
    tab: 'Items',
    action: async (page) => {
      await page.getByRole('button', { name: 'New item' }).click();
    },
  },
  {
    name: 'orders',
    path: '/',
    heading: 'Orders',
    level: 1,
    content: 'table tbody tr',
    tab: 'Orders',
  },
  {
    name: 'entitlements',
    path: '/',
    heading: 'Entitlements',
    level: 1,
    content: 'table tbody tr',
    tab: 'Entitlements',
  },
  {
    name: 'alerts',
    path: '/',
    heading: 'Alerts',
    level: 1,
    content: 'table tbody tr',
    tab: 'Alerts',
  },
  {
    name: 'audit',
    path: '/',
    heading: 'Audit log',
    level: 1,
    content: 'table tbody tr',
    tab: 'Audit log',
  },
  {
    name: 'buy',
    path: `/buy/${item.slug}`,
    heading: 'Demo item',
    level: 1,
    content: 'button:has-text("Buy now")',
  },
  {
    name: 'purchase',
    path: '/purchase',
    heading: 'Your purchase',
    level: 1,
    content: 'h2:has-text("Claim code")',
  },
  {
    name: 'recover',
    path: '/recover',
    heading: 'Recover your purchase',
    level: 1,
    content: 'button:has-text("Send code")',
  },
];

const widths = [390, 1280];

const mimeTypes: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

function staticServer(root: string): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(
      new URL(request.url ?? '/', 'http://127.0.0.1').pathname,
    );
    const target = normalize(join(root, pathname));
    const insideRoot = target === root || target.startsWith(root + sep);
    const candidate = insideRoot ? target : '';
    const file =
      candidate && existsSync(candidate) && statSync(candidate).isFile()
        ? candidate
        : extname(pathname)
          ? ''
          : join(root, 'index.html');
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'content-type': mimeTypes[extname(file)] ?? 'application/octet-stream',
    });
    response.end(readFileSync(file));
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        fail(new Error('static server did not get a port'));
        return;
      }
      ok({ server, url: `http://127.0.0.1:${address.port}` });
    });
  });
}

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
  // A browser installed by `pnpm exec playwright install chromium`, when its
  // revision matches this package.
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

async function visible(locator: Locator, label: string): Promise<void> {
  try {
    await locator.waitFor({ state: 'visible', timeout: 15_000 });
  } catch {
    throw new Error(`${label} did not become visible`);
  }
}

async function openPage(
  browser: Browser,
  width: number,
  origin: string,
  path: string,
  reducedMotion: 'reduce' | 'no-preference' = 'no-preference',
): Promise<{ page: Page; failures: string[] }> {
  const context = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 900 },
    reducedMotion,
  });
  await context.route('**/*', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (!pathname.startsWith('/v1/') && !pathname.startsWith('/auth/')) {
      await route.continue();
      return;
    }
    if (!(pathname in stubs)) {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'not_found',
          message: `No stub for ${pathname}`,
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(stubs[pathname]),
    });
  });
  const page = await context.newPage();
  const failures: string[] = [];
  // Attached before the first navigation so an error during load is caught.
  page.on('console', (message) => {
    if (message.type() === 'error') {
      failures.push(`console error: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    failures.push(`uncaught error: ${error.message}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 500) {
      failures.push(`HTTP ${response.status()}: ${response.request().url()}`);
    }
  });
  await page.goto(`${origin}${path}`, { waitUntil: 'load' });
  return { page, failures };
}

describe('dashboard visual', () => {
  let browser: Browser | undefined;
  let server: Server | undefined;
  let origin = '';
  let output = '';

  beforeAll(async () => {
    output = await mkdtemp(join(tmpdir(), 'flea-market-dashboard-'));
    await build({
      root: dashboardRoot,
      logLevel: 'silent',
      build: { outDir: output, emptyOutDir: true },
    });
    ({ server, url: origin } = await staticServer(output));
    await rm(screenshotDir, { recursive: true, force: true });
    mkdirSync(screenshotDir, { recursive: true });
    browser = await chromium.launch({
      executablePath: chromiumExecutable(),
      headless: true,
    });
  }, 180_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((closed) => {
      if (!server) {
        closed();
        return;
      }
      server.close(() => closed());
    });
    if (output) await rm(output, { recursive: true, force: true });
  }, 60_000);

  it(
    'every dashboard page renders at 390 and 1280 px without console error or 5xx',
    { timeout: 180_000 },
    async () => {
      for (const width of widths) {
        for (const testCase of cases) {
          const label = `${testCase.name} at ${width}px`;
          const { page, failures } = await openPage(
            browser!,
            width,
            origin,
            testCase.path,
          );

          try {
            if (testCase.tab) {
              await page.getByRole('button', { name: testCase.tab }).click();
            }
            await testCase.action?.(page);

            await visible(
              page.getByRole('heading', {
                level: testCase.level,
                name: testCase.heading,
                exact: true,
              }),
              `${label}: heading "${testCase.heading}"`,
            );
            await visible(
              page.locator(testCase.content).first(),
              `${label}: content "${testCase.content}"`,
            );

            const overflow = await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            );
            expect(
              overflow,
              `${label}: page does not overflow horizontally`,
            ).toBeLessThanOrEqual(1);

            // Let the 180 ms arrival finish so the screenshot shows the
            // settled receipt rather than a mid-animation frame.
            await page.waitForTimeout(300);

            await page.screenshot({
              path: join(screenshotDir, `${width}-${testCase.name}.png`),
              fullPage: true,
            });

            expect(
              failures,
              `${label}: no console error, uncaught error, or 5xx`,
            ).toEqual([]);
          } finally {
            await page.context().close();
          }
        }
      }
    },
  );

  it(
    'carries the paper tokens, receipt rules, motion budget and AA gates',
    { timeout: 180_000 },
    async () => {
      const { page, failures } = await openPage(browser!, 1280, origin, '/');
      try {
        await page.getByRole('button', { name: 'Orders' }).click();
        await visible(page.locator('tr.ledger-row').first(), 'ledger row');

        // §4 — every colour token is the measured value in the document.
        const tokens = await page.evaluate(() => {
          const sheet = getComputedStyle(document.documentElement);
          const names = [
            'paper',
            'slip',
            'band',
            'sel',
            'ink',
            'ink2',
            'ink3',
            'red',
            'blue',
            'green',
            'rule',
            'rule2',
          ];
          return Object.fromEntries(
            names.map((name) => [
              name,
              sheet.getPropertyValue(`--${name}`).trim(),
            ]),
          ) as Record<string, string>;
        });
        expect(tokens).toMatchObject({
          paper: '#f5f3ec',
          slip: '#fcfaf3',
          band: '#efebde',
          sel: '#fbf7e9',
          ink: '#15130f',
          ink2: '#5f594c',
          ink3: '#706a5c',
          red: '#9e2a14',
          blue: '#12587f',
          green: '#16714c',
          rule: '#d6d0be',
          rule2: '#e9e4d4',
        });

        // Paper is the page; ink is the data.
        const body = await page.evaluate(() => {
          const style = getComputedStyle(document.body);
          return {
            background: style.backgroundColor,
            color: style.color,
            radius: getComputedStyle(
              document.querySelector('.card, .slip, button')!,
            ).borderRadius,
          };
        });
        expect(body.background).toBe('rgb(245, 243, 236)');
        expect(body.color).toBe('rgb(21, 19, 15)');
        expect(parseFloat(body.radius || '0')).toBeLessThanOrEqual(2);

        // §8 — a receipt has day bands and one verifiable subtotal per band.
        expect(await page.locator('tr.day').count()).toBeGreaterThanOrEqual(1);
        expect(await page.locator('tr.sub').count()).toBeGreaterThanOrEqual(1);
        expect(await page.locator('thead th').count()).toBeLessThanOrEqual(9);

        // §5 — every number is mono and tabular; headings are lowercase.
        const numeric = await page
          .locator('td.num')
          .first()
          .evaluate((cell) => getComputedStyle(cell).fontFamily);
        expect(numeric.toLowerCase()).toContain('mono');
        const transform = await page
          .getByRole('heading', { level: 1, name: 'Orders', exact: true })
          .evaluate((heading) => getComputedStyle(heading).textTransform);
        expect(transform).toBe('lowercase');

        // §4/§9 — status is a word, never colour alone; one ghost wordmark.
        const statusText = await page.locator('td .status').first().innerText();
        expect(statusText.trim().length).toBeGreaterThan(0);
        const ghost = page.locator('.ghost');
        expect(await ghost.count()).toBe(1);
        expect(await ghost.first().getAttribute('aria-hidden')).toBe('true');

        // §11 — keyboard focus paints a 2 px blue outline with 2 px offset.
        await page.keyboard.press('Tab');
        const focus = await page.evaluate(() => {
          const style = getComputedStyle(document.activeElement!);
          return {
            width: style.outlineWidth,
            color: style.outlineColor,
            offset: style.outlineOffset,
          };
        });
        expect(focus.width).toBe('2px');
        expect(focus.color).toBe('rgb(18, 88, 127)');
        expect(focus.offset).toBe('2px');

        expect(failures, 'tokens: no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }

      // §10 — reduced motion stops presence and caps travel at a 120 ms crossfade.
      const reduced = await openPage(browser!, 390, origin, '/', 'reduce');
      try {
        await reduced.page.getByRole('button', { name: 'Orders' }).click();
        await visible(
          reduced.page.locator('tr.ledger-row').first(),
          'reduced-motion ledger row',
        );
        const motion = await reduced.page.evaluate(() => {
          const dot = document.querySelector('.live-dot');
          const row = document.querySelector('tr.ledger-row');
          return {
            dot: dot ? getComputedStyle(dot).animationName : '',
            row: row ? getComputedStyle(row).animationDuration : '',
          };
        });
        expect(motion.dot).toBe('none');
        expect(parseFloat(motion.row)).toBeLessThanOrEqual(0.13);
      } finally {
        await reduced.page.context().close();
      }

      // §9/§7 — the one-order slip is paper, stamped, and as wide as a phone.
      const slip = await openPage(browser!, 390, origin, '/purchase');
      try {
        await visible(slip.page.locator('.slip'), 'purchase slip');
        expect(await slip.page.locator('.slip-barcode').count()).toBe(1);
        expect(
          (await slip.page.locator('.slip-stamp .stamp').innerText())
            .trim()
            .toLowerCase(),
        ).toBe('paid');
        const pinned = await slip.page
          .locator('.slip-form .actions')
          .evaluate((bar) => getComputedStyle(bar).position);
        expect(pinned).toBe('fixed');
        const overflow = await slip.page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow).toBeLessThanOrEqual(1);
        expect(slip.failures, 'slip: no console error or 5xx').toEqual([]);
      } finally {
        await slip.page.context().close();
      }
    },
  );
});
