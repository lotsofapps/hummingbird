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

const project = {
  id: 'project_1',
  name: 'Default',
  state: 'live',
  endpoint_count: 1,
  plan_count: 1,
  item_count: 1,
  created_at: fixtureTime,
  updated_at: fixtureTime,
};

const plan = {
  id: 'plan_version_1',
  project_id: project.id,
  name: 'Starter',
  version: 1,
  price_minor: 2000,
  currency: 'USD',
  quota: 100,
  quota_unit: 'requests',
  validity_seconds: 2_592_000,
  operations: { generate: 1 },
  created_at: fixtureTime,
  current: true,
  items: 1,
};

const item = {
  id: 'item_1',
  project_id: project.id,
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
      project_id: project.id,
      endpoint_url: 'https://creator.example/metadata',
      created_at: fixtureTime,
    },
  ],
  provider_connections: [
    {
      id: 'provider_connection_1',
      provider: 'stripe',
      provider_account_id: 'acct_demo_1',
      checkout_url: 'https://creator.example/checkout',
      verification_state: 'verified',
      retired_at: null,
      created_at: fixtureTime,
    },
  ],
};

const coupon = {
  id: 'coupon_1',
  sellable_item_id: item.id,
  code: 'SAVE10',
  discount_type: 'percent',
  percent: 10,
  amount_minor: null,
  currency: 'USD',
  starts_at: fixtureTime,
  ends_at: null,
  max_redemptions: 50,
  reserved_count: 2,
  redeemed_count: 3,
  active: true,
  provider_discount_ref: 'discount_demo_1',
};

const order = {
  id: 'order_1',
  project_id: project.id,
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
  project_id: project.id,
  order_id: order.id,
  plan_version_id: plan.id,
  quota: 100,
  expires_at: '2026-12-18T08:00:00.000Z',
  revoked_at: null,
  created_at: fixtureTime,
  slug: item.slug,
  buyer_ref: 'buyer ••••9f2c1a2b',
  used: 34,
  held: 6,
  remaining: 60,
  state: 'active',
};

const auditEntry = {
  id: 'audit_1',
  project_id: project.id,
  actor_type: 'creator',
  actor_id: 'creator_1',
  entity_type: 'plan',
  entity_id: plan.id,
  action: 'plan.created',
  before_state: {},
  after_state: { name: plan.name },
  occurred_at: fixtureTime,
};

const auditEntry2 = {
  id: 'audit_2',
  project_id: project.id,
  actor_type: 'buyer',
  actor_id: 'buyer_1',
  entity_type: 'order',
  entity_id: order.id,
  action: 'order.paid',
  before_state: { payment_status: 'pending' },
  after_state: { payment_status: 'paid', quota: 100 },
  occurred_at: fixtureTime,
};

const issuedClaim = {
  id: '9f2c0000-1111-4222-8333-444444444444',
  project_id: project.id,
  order_id: order.id,
  slug: item.slug,
  issued_at: fixtureTime,
  redeemed_at: null,
  valid_until: null,
  remaining: null,
  total: null,
  state: 'issued',
};

const redeemedClaim = {
  id: '7710a000-1111-4222-8333-444444444444',
  project_id: project.id,
  order_id: order.id,
  slug: item.slug,
  issued_at: fixtureTime,
  redeemed_at: fixtureTime,
  valid_until: '2026-12-18T08:00:00.000Z',
  remaining: 34,
  total: 100,
  state: 'redeemed',
};

const expiredClaim = {
  id: '30d4b000-1111-4222-8333-444444444444',
  project_id: project.id,
  order_id: order.id,
  slug: item.slug,
  issued_at: fixtureTime,
  redeemed_at: fixtureTime,
  valid_until: '2026-01-01T08:00:00.000Z',
  remaining: 0,
  total: 100,
  state: 'expired',
};

const voidClaim = {
  id: '55a1c000-1111-4222-8333-444444444444',
  project_id: project.id,
  order_id: order.id,
  slug: item.slug,
  issued_at: fixtureTime,
  redeemed_at: null,
  valid_until: null,
  remaining: null,
  total: null,
  state: 'void',
};

const claims = [issuedClaim, redeemedClaim, expiredClaim, voidClaim];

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
  '/v1/projects': [project],
  [`/v1/projects/${project.id}/offer-options`]: {
    currencies: ['USD', 'EUR'],
    quota_units: ['credits', 'requests'],
    validity_presets: [2_592_000, 7_776_000],
    operation_names: ['generate', 'analyze'],
    updated_at: fixtureTime,
  },
  '/v1/plans': [plan],
  '/v1/items': [item],
  '/v1/connections': connections,
  '/v1/provider-connections': {
    display_name: null,
    connections: connections.provider_connections,
  },
  '/v1/coupons': { coupons: [coupon] },
  '/v1/orders': [order],
  '/v1/claims': claims,
  '/v1/entitlements': [entitlement],
  '/v1/audit': [auditEntry, auditEntry2],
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
    name: 'projects',
    path: '/',
    heading: 'Projects',
    level: 1,
    content: '[data-project-row]',
  },
  {
    name: 'plans',
    path: '/',
    heading: 'Plans',
    level: 1,
    content: '[data-plan-row]',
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
    name: 'claims',
    path: '/',
    heading: 'Claims',
    level: 1,
    content: 'table tbody tr.claim-row',
    tab: 'Claims',
  },
  {
    name: 'coupons',
    path: '/',
    heading: 'Coupons',
    level: 1,
    content: 'table tbody tr',
    tab: 'Coupons',
  },
  {
    name: 'coupons-form',
    path: '/',
    heading: 'New coupon',
    level: 2,
    content: 'form.form',
    tab: 'Coupons',
    action: async (page) => {
      await page.getByRole('button', { name: 'New coupon' }).click();
    },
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
    content: '.alert-card',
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
    name: 'connections',
    path: '/',
    heading: 'Connections',
    level: 1,
    content: '[data-connections="creator"] tbody tr, .provider-card',
    tab: 'Connections',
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

const redToken = 'rgb(158, 42, 20)';
const blueToken = 'rgb(18, 88, 127)';
const greenToken = 'rgb(22, 113, 76)';

/** Every element whose text paints in a token colour, by class or tag name. */
async function textIn(page: Page, token: string): Promise<string[]> {
  return page.evaluate((colour) => {
    return Array.from(document.querySelectorAll<HTMLElement>('*'))
      .filter((element) => getComputedStyle(element).color === colour)
      .map((element) => element.className || element.tagName);
  }, token);
}

type PageOptions = {
  /** Replaces a global stub for one path; looked up on every request. */
  overrides?: Record<string, unknown>;
  /** Paths that answer 404, to exercise an error state without a 5xx. */
  notFound?: string[];
  /** Paths held back by this many milliseconds, to observe a loading state. */
  delayed?: Record<string, number>;
  /** Every /v1 and /auth path the page requests, in order. */
  requests?: string[];
  /** Every write the page sends, so a test can read what it actually posted. */
  written?: { path: string; method: string; body: unknown }[];
  /** A non-GET answer other than the default accept, keyed by path. */
  replies?: Record<string, { status: number; body: unknown }>;
};

async function openPage(
  browser: Browser,
  width: number,
  origin: string,
  path: string,
  reducedMotion: 'reduce' | 'no-preference' = 'no-preference',
  options: PageOptions = {},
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
    options.requests?.push(pathname);
    const method = route.request().method();
    if (method !== 'GET') {
      const raw = route.request().postData();
      options.written?.push({
        path: pathname,
        method,
        body: raw ? JSON.parse(raw) : null,
      });
      // A connection write is accepted and answers the id it names: this suite
      // tests what the page sends, not what the API does with it. A refusal a
      // test declares answers first. Other writes fall through to their stubs.
      const reply = options.replies?.[pathname];
      if (reply) {
        await route.fulfill({
          status: reply.status,
          contentType: 'application/json',
          body: JSON.stringify(reply.body),
        });
        return;
      }
      if (pathname.startsWith('/v1/connections')) {
        const id = pathname.split('/').pop() ?? 'connection-1';
        await route.fulfill({
          status: method === 'POST' ? 201 : 200,
          contentType: 'application/json',
          body: JSON.stringify({ connection_id: id, id }),
        });
        return;
      }
    }
    const delay = options.delayed?.[pathname];
    if (delay) await new Promise((done) => setTimeout(done, delay));
    if (options.notFound?.includes(pathname)) {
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
    const overridden = options.overrides;
    const body =
      overridden && pathname in overridden
        ? overridden[pathname]
        : (stubs[pathname] ??
          (/^\/v1\/projects\/[^/]+\/offer-options$/.test(pathname)
            ? stubs[`/v1/projects/${project.id}/offer-options`]
            : undefined));
    if (body === undefined) {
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
      body: JSON.stringify(body),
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
    'aligns every rail row on one icon column and one label inset',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(browser!, 1280, origin, '/');
      try {
        // evaluateAll does not auto-wait; every click in these tests does.
        await visible(
          page.getByRole('navigation', { name: 'Sections' }),
          'rail',
        );
        const icons = await page
          .locator('.tabs .tab-icon')
          .evaluateAll((els) =>
            els.map((el) => el.getBoundingClientRect().left),
          );
        const labels = await page
          .locator('.tabs .tab-label')
          .evaluateAll((els) =>
            els.map((el) => el.getBoundingClientRect().left),
          );
        expect(icons.length).toBeGreaterThan(4);
        // One column: a centred row would move its icon with its label's length.
        expect(Math.max(...icons) - Math.min(...icons)).toBeLessThan(0.6);
        expect(Math.max(...labels) - Math.min(...labels)).toBeLessThan(0.6);
        expect(failures, 'no console error while measuring the rail').toEqual(
          [],
        );
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'repoints an item from the editor through a confirmed plan version change',
    { timeout: 120_000 },
    async () => {
      const newerPlan = {
        ...plan,
        id: 'plan_version_2',
        version: 2,
        price_minor: 3500,
        quota: 250,
        items: 0,
      };
      const olderPlan = { ...plan, current: false, items: 1 };
      const requests: string[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/plans': [newerPlan, olderPlan],
            '/v1/items': [item],
            [`/v1/items/${item.id}`]: item,
          },
          requests,
        },
      );
      try {
        await page.getByRole('button', { name: 'Items' }).click();
        await page.getByRole('button', { name: 'demo-item' }).click();
        await page.getByRole('button', { name: 'Edit' }).click();
        await visible(
          page.getByRole('heading', { level: 2, name: 'Edit demo-item' }),
          'item editor',
        );

        const select = page.getByLabel('Plan version', { exact: true });
        const options = await select.locator('option').allTextContents();
        expect(options).toHaveLength(2);
        expect(options[0]).toContain('Starter v2');
        expect(options[0]).toContain('35.00');
        expect(options[0]).toContain('250');
        expect(options[1]).toContain('Starter v1');
        expect(options[1]).toContain('20.00');
        expect(options[1]).toContain('100');

        await select.selectOption(newerPlan.id);
        await page.getByRole('button', { name: 'Save changes' }).click();

        await visible(
          page.getByText('price 20.00 USD -> 35.00 USD, quota 100 -> 250', {
            exact: true,
          }),
          'plan version confirmation',
        );
        await visible(
          page.getByText(
            'Checkouts already open keep the price they started with.',
            { exact: true },
          ),
          'open checkout note',
        );

        await page.getByRole('button', { name: 'Confirm repoint' }).click();
        await page
          .getByRole('heading', { name: 'Edit demo-item' })
          .waitFor({ state: 'hidden' });
        expect(
          requests.filter((path) => path === `/v1/items/${item.id}`),
        ).toHaveLength(1);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows each plan once with its current version and its history behind it',
    { timeout: 180_000 },
    async () => {
      const starterV1 = {
        ...plan,
        id: 'plan_version_1',
        version: 1,
        price_minor: 2000,
        quota: 100,
        current: false,
        items: 1,
      };
      const starterV2 = {
        ...plan,
        id: 'plan_version_2',
        version: 2,
        price_minor: 3500,
        quota: 250,
        current: true,
        items: 2,
      };
      const teamV1 = {
        ...plan,
        id: 'plan_version_3',
        name: 'Team',
        version: 1,
        price_minor: 9000,
        quota: 1000,
        current: true,
        items: 0,
      };

      for (const width of [390, 1280]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/',
          'no-preference',
          { overrides: { '/v1/plans': [starterV2, starterV1, teamV1] } },
        );
        try {
          await page.getByRole('button', { name: 'Plans' }).click();
          await visible(
            page.locator('[data-plan-row]').first(),
            `plan rows at ${width}px`,
          );

          // One row per plan, not one per version.
          expect(
            await page.locator('[data-plan-row]').count(),
            `one row per plan at ${width}px`,
          ).toBe(2);

          const starter = page.locator('[data-plan="Starter"]');
          expect(await starter.locator('[data-plan-row]').count()).toBe(1);
          const summary = (
            await starter.locator('[data-plan-row]').innerText()
          ).toLowerCase();
          expect(summary).toContain('current v2');
          expect(summary).toContain('35.00');
          expect(summary).toContain('250 requests');
          expect(summary).toContain('2');

          // History is behind the plan, closed until asked for.
          expect(
            await starter.locator('details.plan-history').getAttribute('open'),
          ).toBeNull();
          await starter.locator('summary').click();
          const history = starter.locator('.plan-history tbody tr');
          await visible(history.first(), `starter history at ${width}px`);
          expect(
            await history.count(),
            `every version of one plan at ${width}px`,
          ).toBe(2);

          // Newest first, current marked, each with its item count.
          const newest = (await history.nth(0).innerText()).toLowerCase();
          const oldest = (await history.nth(1).innerText()).toLowerCase();
          expect(newest).toContain('v2');
          expect(newest).toContain('current');
          expect(await history.nth(0).locator('td').nth(3).innerText()).toBe(
            '2',
          );
          expect(oldest).toContain('v1');
          expect(oldest).not.toContain('current');
          expect(await history.nth(1).locator('td').nth(3).innerText()).toBe(
            '1',
          );

          // Rollback only on a version that is not current.
          expect(
            await history
              .nth(0)
              .getByRole('button', { name: 'Roll back' })
              .count(),
          ).toBe(0);
          expect(
            await history
              .nth(1)
              .getByRole('button', { name: 'Roll back' })
              .count(),
          ).toBe(1);

          // The confirm names both versions and the one thing it will not do.
          await history
            .nth(1)
            .getByRole('button', { name: 'Roll back' })
            .click();
          const confirm = page.getByRole('group', {
            name: 'Confirm rollback for Starter',
          });
          await visible(confirm, `rollback confirm at ${width}px`);
          const words = (await confirm.innerText()).toLowerCase();
          expect(words).toContain('v2 goes out');
          expect(words).toContain('v1 comes back');
          expect(words).toContain('items keep their version');
          await page.waitForTimeout(200);
          await page.screenshot({
            path: join(screenshotDir, `${width}-plans-history.png`),
            fullPage: true,
          });
          await page.getByRole('button', { name: 'Cancel' }).click();

          // Another plan is never a peer row of this one.
          expect(await starter.getByText('Team').count()).toBe(0);
          expect(
            await page.locator('[data-plan="Team"] [data-plan-row]').count(),
          ).toBe(1);

          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
            `no horizontal overflow at ${width}px`,
          ).toBeLessThanOrEqual(1);
          expect(
            failures,
            `plans at ${width}px: no console error or 5xx`,
          ).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'keeps plan and item details on real routes that browser back honours',
    { timeout: 180_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/plans/Starter',
      );
      try {
        // A cold load of a detail path opens the plan detail.
        await visible(
          page.locator('[data-plan-detail="Starter"]'),
          'plan detail from a cold URL',
        );
        expect(new URL(page.url()).pathname).toBe('/plans/Starter');

        await page.getByRole('button', { name: '← plans' }).click();
        await visible(page.locator('[data-plan-row]').first(), 'plan list');
        expect(new URL(page.url()).pathname).toBe('/plans');

        await page.goBack();
        await visible(
          page.locator('[data-plan-detail="Starter"]'),
          'plan detail after browser back',
        );
        expect(new URL(page.url()).pathname).toBe('/plans/Starter');

        // An item detail is a route too, and its back control names the list.
        await page.getByRole('button', { name: 'Items' }).click();
        await page.getByRole('button', { name: 'demo-item' }).click();
        await visible(
          page.locator('[data-item-detail="demo-item"]'),
          'item detail',
        );
        expect(new URL(page.url()).pathname).toBe('/items/item_1');
        await page.getByRole('button', { name: '← items' }).click();
        await visible(
          page.locator('table').getByText('demo-item'),
          'item list after back',
        );
        expect(new URL(page.url()).pathname).toBe('/items');

        expect(failures, 'routes: no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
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

        // §4/§9 — status is a word, never colour alone.
        const statusText = await page.locator('td .status').first().innerText();
        expect(statusText.trim().length).toBeGreaterThan(0);
        // §1/§9 — punk owns the cover, never a data page: on the ledger the
        // watermark collided with the toolbar and doubled the heading.
        expect(await page.locator('.content > .ghost').count()).toBe(0);
        await page.getByRole('button', { name: 'Plans' }).click();
        const ghost = page.locator('.content > .ghost');
        expect(await ghost.count()).toBe(1);
        expect((await ghost.innerText()).trim()).toBe('hummingbird');
        expect(await ghost.getAttribute('aria-hidden')).toBe('true');
        expect(await ghost.getAttribute('aria-hidden')).toBe('true');
        const ghostBox = await ghost.boundingBox();
        expect(ghostBox?.y ?? -1).toBeGreaterThanOrEqual(0);
        await page.getByRole('button', { name: 'Orders' }).click();
        expect(await page.locator('.content > .ghost').count()).toBe(0);

        // §11 — keyboard focus paints a 2 px blue outline. Rail items are
        // inset by 2 px (§9.2); every other focusable keeps the 2 px offset.
        await page.keyboard.press('Tab');
        const focus = await page.evaluate(() => {
          const style = getComputedStyle(document.activeElement!);
          return {
            width: style.outlineWidth,
            color: style.outlineColor,
            offset: style.outlineOffset,
            onRail: document.activeElement?.classList.contains('tab') ?? false,
          };
        });
        expect(focus.width).toBe('2px');
        expect(focus.color).toBe('rgb(18, 88, 127)');
        expect(focus.offset).toBe(focus.onRail ? '-2px' : '2px');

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

  it(
    'rail selection is an ink rule, band tint, 700 label and 14 px icons',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(browser!, 1280, origin, '/');
      try {
        await page.getByRole('button', { name: 'Orders' }).click();
        const active = page.locator('.tab.active');
        await visible(active, 'selected rail item');
        // Let the 120 ms tint settle before reading the computed colour.
        await page.waitForTimeout(200);

        expect(await active.getAttribute('aria-current')).toBe('page');
        const style = await active.evaluate((element) => {
          const computed = getComputedStyle(element);
          return {
            borderLeftWidth: computed.borderLeftWidth,
            borderLeftColor: computed.borderLeftColor,
            background: computed.backgroundColor,
            color: computed.color,
            fontWeight: computed.fontWeight,
            height: computed.height,
          };
        });
        // §9.2 — 2 px ink rule, band tint, ink label at 700. Never red.
        expect(style.borderLeftWidth).toBe('2px');
        expect(style.borderLeftColor).toBe('rgb(21, 19, 15)');
        expect(style.background).toBe('rgb(239, 235, 222)');
        expect(style.color).toBe('rgb(21, 19, 15)');
        expect(Number(style.fontWeight)).toBeGreaterThanOrEqual(700);
        expect(style.height).toBe('30px');
        expect(style.borderLeftColor).not.toBe('rgb(158, 42, 20)');

        // Icons are inline SVG on the 14 px grid at 1.25 px stroke, decorative.
        expect(await page.locator('.tab svg').count()).toBe(10);
        const icons = await page.locator('.tab svg').evaluateAll((nodes) =>
          nodes.map((node) => ({
            width: node.getAttribute('width'),
            height: node.getAttribute('height'),
            stroke: node.getAttribute('stroke-width'),
            hidden: node.getAttribute('aria-hidden'),
          })),
        );
        for (const icon of icons) {
          expect(icon.width).toBe('14');
          expect(icon.height).toBe('14');
          expect(icon.stroke).toBe('1.25');
          expect(icon.hidden).toBe('true');
        }

        expect(failures, 'rail: no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'every control renders the §9.1 shell and its states',
    { timeout: 180_000 },
    async () => {
      const { page, failures } = await openPage(browser!, 1280, origin, '/');
      try {
        await page.getByRole('button', { name: 'Plans' }).click();
        await page.getByRole('button', { name: 'New plan' }).click();
        const name = page.locator('form.card input').first();
        await visible(name, 'plan name input');

        const rest = await name.evaluate((element) => {
          const computed = getComputedStyle(element);
          return {
            height: computed.height,
            borderTopWidth: computed.borderTopWidth,
            borderTopColor: computed.borderTopColor,
            radius: computed.borderTopLeftRadius,
            background: computed.backgroundColor,
          };
        });
        expect(rest.height).toBe('36px');
        // Chrome reports a 1.5 px border as 1 px at an integer device pixel;
        // the declaration is 1.5 px and the ink boundary is drawn.
        expect(parseFloat(rest.borderTopWidth)).toBeGreaterThanOrEqual(1);
        expect(rest.borderTopColor).toBe('rgb(21, 19, 15)');
        expect(rest.radius).toBe('0px');
        expect(rest.background).toBe('rgb(252, 250, 243)');

        // Focus is a 2 px blue outline with a 1 px offset, never a border swap.
        await name.focus();
        const focus = await name.evaluate((element) => {
          const computed = getComputedStyle(element);
          return {
            width: computed.outlineWidth,
            color: computed.outlineColor,
            offset: computed.outlineOffset,
          };
        });
        expect(focus.width).toBe('2px');
        expect(focus.color).toBe('rgb(18, 88, 127)');
        expect(focus.offset).toBe('1px');

        // Disabled: rule border, ink3 text, paper fill, not-allowed.
        await page.getByRole('button', { name: 'Cancel' }).click();
        await page.getByRole('button', { name: 'New version' }).click();
        const disabled = page.locator('form.card input').first();
        await visible(disabled, 'disabled plan name input');
        expect(await disabled.isDisabled()).toBe(true);
        const disabledStyle = await disabled.evaluate((element) => {
          const computed = getComputedStyle(element);
          return {
            border: computed.borderTopColor,
            background: computed.backgroundColor,
            color: computed.color,
            cursor: computed.cursor,
          };
        });
        expect(disabledStyle.border).toBe('rgb(214, 208, 190)');
        expect(disabledStyle.background).toBe('rgb(245, 243, 236)');
        expect(disabledStyle.color).toBe('rgb(112, 106, 92)');
        expect(disabledStyle.cursor).toBe('not-allowed');

        // Invalid: red border; the message stays in words below the field.
        await page.getByRole('button', { name: 'Cancel' }).click();
        await page.getByRole('button', { name: 'New plan' }).click();
        const invalid = page.locator('form.card input').first();
        await visible(invalid, 'plan name input for invalid state');
        await invalid.evaluate((element) =>
          element.setAttribute('aria-invalid', 'true'),
        );
        expect(
          await invalid.evaluate(
            (element) => getComputedStyle(element).borderTopColor,
          ),
        ).toBe('rgb(158, 42, 20)');

        // Checkbox and radio share the shell; radio is the only round case.
        const atoms = await page.evaluate(() => {
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          const radio = document.createElement('input');
          radio.type = 'radio';
          document.body.append(checkbox, radio);
          const box = getComputedStyle(checkbox);
          const dot = getComputedStyle(radio);
          const result = {
            width: box.width,
            height: box.height,
            border: box.borderTopWidth,
            appearance: box.appearance,
            checkboxRadius: box.borderTopLeftRadius,
            radioRadius: dot.borderTopLeftRadius,
          };
          checkbox.remove();
          radio.remove();
          return result;
        });
        expect(atoms.width).toBe('16px');
        expect(atoms.height).toBe('16px');
        expect(parseFloat(atoms.border)).toBeGreaterThanOrEqual(1);
        expect(atoms.appearance).toBe('none');
        expect(atoms.checkboxRadius).toBe('0px');
        expect(atoms.radioRadius).toBe('50%');

        // Compact select: 32 px, appearance none, our 12 px chevron.
        await page.getByRole('button', { name: 'Audit log' }).click();
        const select = page.locator('.section-head select');
        await visible(select, 'audit show selector');
        const selectStyle = await select.evaluate((element) => {
          const computed = getComputedStyle(element);
          return {
            height: computed.height,
            appearance: computed.appearance,
            backgroundImage: computed.backgroundImage,
            borderTopWidth: computed.borderTopWidth,
            radius: computed.borderTopLeftRadius,
            background: computed.backgroundColor,
          };
        });
        expect(selectStyle.height).toBe('32px');
        expect(selectStyle.appearance).toBe('none');
        expect(selectStyle.backgroundImage).toContain('svg');
        expect(parseFloat(selectStyle.borderTopWidth)).toBeGreaterThanOrEqual(
          1,
        );
        expect(selectStyle.radius).toBe('0px');
        expect(selectStyle.background).toBe('rgb(252, 250, 243)');

        await page.getByRole('button', { name: 'Items' }).click();

        // The trailing action sits right: a header with an action and a title
        // spreads, and the action ends where the header ends.
        const actionBox = await page
          .locator('.section-head > button')
          .last()
          .boundingBox();
        const headBox = await page
          .locator('.section-head')
          .first()
          .boundingBox();
        expect(
          Math.abs(
            headBox!.x + headBox!.width - (actionBox!.x + actionBox!.width),
          ),
          'trailing action ends at the header edge',
        ).toBeLessThanOrEqual(2);

        await page.getByRole('button', { name: 'New item' }).click();

        // With the draft open the title is the header's only child. A
        // `:last-child` rule would match it and push the title right, so the
        // rule must skip the title and the title must stay flush left.
        const titleBox = await page
          .locator('.section-head h1')
          .first()
          .boundingBox();
        expect(
          titleBox!.x - headBox!.x,
          'title stays flush left with no action beside it',
        ).toBeLessThanOrEqual(1);
        const textarea = page.locator('form.card textarea');
        await visible(textarea, 'item description textarea');
        const areaStyle = await textarea.evaluate((element) => {
          const computed = getComputedStyle(element);
          return {
            minHeight: computed.minHeight,
            resize: computed.resize,
            borderTopWidth: computed.borderTopWidth,
            background: computed.backgroundColor,
          };
        });
        expect(areaStyle.minHeight).toBe('96px');
        expect(areaStyle.resize).toBe('vertical');
        expect(parseFloat(areaStyle.borderTopWidth)).toBeGreaterThanOrEqual(1);
        expect(areaStyle.background).toBe('rgb(252, 250, 243)');

        // Read-only is a paper fill with a bottom rule and a mono value.
        const readonly = page.locator('form.card input[readonly]').first();
        await visible(readonly, 'endpoint URL read-only control');
        const readonlyStyle = await readonly.evaluate((element) => {
          const computed = getComputedStyle(element);
          return {
            top: computed.borderTopWidth,
            bottom: computed.borderBottomWidth,
            background: computed.backgroundColor,
            font: computed.fontFamily,
          };
        });
        expect(readonlyStyle.top).toBe('0px');
        expect(parseFloat(readonlyStyle.bottom)).toBeGreaterThanOrEqual(1);
        expect(readonlyStyle.background).toBe('rgb(245, 243, 236)');
        expect(readonlyStyle.font.toLowerCase()).toContain('mono');

        expect(failures, 'controls: no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'the audit inspector never moves the page and keeps its keyboard contract',
    { timeout: 180_000 },
    async () => {
      const { page, failures } = await openPage(browser!, 1280, origin, '/');
      try {
        await page.getByRole('button', { name: 'Audit log' }).click();
        const rows = page.locator('tr[data-audit-row]');
        await visible(rows.first(), 'audit row');

        const before = await page.evaluate(() => ({
          height: document.documentElement.scrollHeight,
          width: document.documentElement.scrollWidth,
          scrollY: window.scrollY,
        }));

        await rows.first().click();
        const inspector = page.locator('[data-audit-inspector]');
        await visible(inspector, 'audit inspector');

        const after = await page.evaluate(() => ({
          height: document.documentElement.scrollHeight,
          width: document.documentElement.scrollWidth,
          scrollY: window.scrollY,
        }));
        // §9.3 — opening the inspector does not change list height or scroll.
        expect(after.height).toBe(before.height);
        expect(after.width).toBe(before.width);
        expect(after.scrollY).toBe(before.scrollY);
        expect(
          await inspector.evaluate(
            (element) => getComputedStyle(element).position,
          ),
        ).toBe('fixed');

        // The selected row takes the band tint; let the 120 ms tint settle.
        await page.waitForTimeout(200);
        await page.screenshot({
          path: join(screenshotDir, '1280-audit-inspector.png'),
          fullPage: true,
        });
        expect(await rows.first().getAttribute('class')).toContain(
          'is-selected',
        );
        expect(
          await rows
            .first()
            .locator('td')
            .first()
            .evaluate((cell) => getComputedStyle(cell).backgroundColor),
        ).toBe('rgb(239, 235, 222)');

        // Before and after are mono JSON blocks, one per side.
        expect(
          await inspector.locator('[data-audit-side="before"]').innerText(),
        ).toContain('{}');
        expect(
          await inspector.locator('[data-audit-side="after"]').innerText(),
        ).toContain('"name"');

        // ArrowDown moves the selection and the inspector follows.
        await page.keyboard.press('ArrowDown');
        expect(await rows.nth(1).getAttribute('class')).toContain(
          'is-selected',
        );
        expect(
          await inspector.locator('[data-audit-side="after"]').innerText(),
        ).toContain('"quota"');
        await page.keyboard.press('ArrowUp');
        expect(await rows.first().getAttribute('class')).toContain(
          'is-selected',
        );

        // Escape closes without moving the page.
        await page.keyboard.press('Escape');
        expect(await page.locator('[data-audit-inspector]').count()).toBe(0);
        const closed = await page.evaluate(() => ({
          height: document.documentElement.scrollHeight,
          scrollY: window.scrollY,
        }));
        expect(closed.height).toBe(before.height);
        expect(closed.scrollY).toBe(before.scrollY);

        // Enter on a focused row opens it again.
        await rows.nth(1).focus();
        await page.keyboard.press('Enter');
        await visible(inspector, 'audit inspector after Enter');
        expect(await rows.nth(1).getAttribute('class')).toContain(
          'is-selected',
        );

        expect(failures, 'inspector: no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }

      // Below 900 px the inspector is a fixed bottom sheet, still out of flow.
      const mobile = await openPage(browser!, 390, origin, '/');
      try {
        await mobile.page.getByRole('button', { name: 'Audit log' }).click();
        const rows = mobile.page.locator('tr[data-audit-row]');
        await visible(rows.first(), 'mobile audit row');
        const before = await mobile.page.evaluate(() => ({
          height: document.documentElement.scrollHeight,
          scrollY: window.scrollY,
        }));
        await rows.first().click();
        const inspector = mobile.page.locator('[data-audit-inspector]');
        await visible(inspector, 'mobile audit inspector');
        const after = await mobile.page.evaluate(() => ({
          height: document.documentElement.scrollHeight,
          scrollY: window.scrollY,
        }));
        await mobile.page.waitForTimeout(300);
        await mobile.page.screenshot({
          path: join(screenshotDir, '390-audit-inspector.png'),
          fullPage: true,
        });
        expect(after.height).toBe(before.height);
        expect(after.scrollY).toBe(before.scrollY);

        // §9.1/§9.3 — the header and the cell agree: the column that holds the
        // Inspect action is not labelled "State", and the hidden name says what
        // it opens. The list keeps no unfindable column.
        const headers = await mobile.page
          .locator('table.audit-table th')
          .allInnerTexts();
        expect(headers.map((header) => header.trim())).not.toContain('State');
        const actionHeader = mobile.page.locator(
          'table.audit-table th.cell-action',
        );
        // The label exists for a screen reader and takes no visible space.
        expect(await actionHeader.locator('.sr-only').count()).toBe(1);
        const hiddenLabel = await actionHeader
          .locator('.sr-only')
          .evaluate((element) => ({
            width: element.getBoundingClientRect().width,
            clip: getComputedStyle(element).clipPath,
          }));
        expect(hiddenLabel.width).toBeLessThanOrEqual(1);
        expect(hiddenLabel.clip).toContain('inset');
        expect(
          await rows.first().locator('button').getAttribute('aria-label'),
        ).toContain('before and after state');

        // §9.3 — at 390 the table is wider than the screen, so its right edge is
        // faded to say "there is more" instead of silently cutting a column.
        const wrapFade = await mobile.page
          .locator('.table-wrap')
          .first()
          .evaluate((element) => getComputedStyle(element).maskImage);
        expect(wrapFade).toContain('linear-gradient');
        const scrolls = await mobile.page
          .locator('.table-wrap')
          .first()
          .evaluate((element) => element.scrollWidth > element.clientWidth);
        expect(scrolls, 'the audit table is reachable by scroll').toBe(true);
        const sheet = await inspector.evaluate((element) => {
          const computed = getComputedStyle(element);
          return {
            position: computed.position,
            left: computed.left,
            right: computed.right,
            bottom: computed.bottom,
            maxHeight: computed.maxHeight,
            overflow: computed.overflowY,
          };
        });
        expect(sheet.position).toBe('fixed');
        expect(sheet.left).toBe('0px');
        expect(sheet.right).toBe('0px');
        expect(sheet.bottom).toBe('0px');
        expect(parseFloat(sheet.maxHeight)).toBeGreaterThan(0);
        expect(sheet.overflow).toBe('auto');
        expect(
          mobile.failures,
          'mobile inspector: no console error or 5xx',
        ).toEqual([]);

        // §9.2 — the strip scrolls the section you picked into view, and it owns
        // that scroll: the page itself never moves.
        const strip = mobile.page.locator('nav.tabs');
        await strip.evaluate((nav) => {
          nav.scrollLeft = 0;
        });
        const pageScrollBefore = await mobile.page.evaluate(
          () => window.scrollY,
        );
        await mobile.page.getByRole('button', { name: 'Audit log' }).click();
        await mobile.page.waitForTimeout(200);
        const stripState = await strip.evaluate((nav) => {
          const active = nav.querySelector('.tab.active')!;
          const navBox = nav.getBoundingClientRect();
          const item = active.getBoundingClientRect();
          return {
            inside:
              item.left >= navBox.left - 1 && item.right <= navBox.right + 1,
            scrolled: nav.scrollLeft > 0,
            scrollable: nav.scrollWidth > nav.clientWidth,
            fade: getComputedStyle(nav).maskImage,
          };
        });
        expect(stripState.scrollable, 'the strip holds more than fits').toBe(
          true,
        );
        expect(stripState.scrolled, 'the strip moved to the selection').toBe(
          true,
        );
        expect(stripState.inside, 'the selection is fully visible').toBe(true);
        expect(stripState.fade).toContain('linear-gradient');
        expect(
          await mobile.page.evaluate(() => window.scrollY),
          'the strip scrolls itself, not the page',
        ).toBe(pageScrollBefore);

        // The header names the tenant; it clips with an ellipsis rather than
        // cutting a word in half.
        const who = await mobile.page.locator('.who').evaluate((element) => {
          const computed = getComputedStyle(element);
          return {
            textOverflow: computed.textOverflow,
            whiteSpace: computed.whiteSpace,
            insideBar:
              element.getBoundingClientRect().right <= window.innerWidth,
          };
        });
        expect(who.textOverflow).toBe('ellipsis');
        expect(who.whiteSpace).toBe('nowrap');
        expect(who.insideBar, 'the tenant label stays inside the screen').toBe(
          true,
        );
      } finally {
        await mobile.page.context().close();
      }

      // Reduced motion crossfades the inspector instead of sliding it.
      const reduced = await openPage(browser!, 1280, origin, '/', 'reduce');
      try {
        await reduced.page.getByRole('button', { name: 'Audit log' }).click();
        await visible(
          reduced.page.locator('tr[data-audit-row]').first(),
          'reduced-motion audit row',
        );
        await reduced.page.locator('tr[data-audit-row]').first().click();
        const inspector = reduced.page.locator('[data-audit-inspector]');
        await visible(inspector, 'reduced-motion inspector');
        expect(
          await inspector.evaluate(
            (element) => getComputedStyle(element).animationName,
          ),
        ).toBe('inspector-fade');
        expect(
          reduced.failures,
          'reduced inspector: no console error or 5xx',
        ).toEqual([]);
      } finally {
        await reduced.page.context().close();
      }
    },
  );

  it(
    'names the four first-run steps, their owners and their live state',
    { timeout: 180_000 },
    async () => {
      for (const width of [1280, 390]) {
        const requests: string[] = [];
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/',
          'no-preference',
          {
            requests,
            overrides: {
              '/v1/plans': [],
              '/v1/items': [],
              '/v1/orders': [],
              '/v1/connections': {
                creator_connections: [],
                provider_connections: [],
              },
            },
          },
        );
        try {
          await page.getByRole('button', { name: 'Plans' }).click();
          const block = page.locator('.first-run');
          await visible(block, `first-run block at ${width}px`);
          await visible(
            block.locator('.first-run-state').first(),
            `first-run state word at ${width}px`,
          );
          // Let the connections read answer before reading the state words.
          await page.waitForFunction(
            () =>
              Array.from(document.querySelectorAll('.first-run-state')).every(
                (node) => node.textContent?.trim() !== 'reading',
              ),
            undefined,
            { timeout: 10_000 },
          );

          // ac-34 — four steps in order, with an owner and one state word.
          const names = (
            await block.locator('.first-run-name').allInnerTexts()
          ).map((name) => name.trim());
          expect(names, `step order at ${width}px`).toEqual([
            'Creator endpoint',
            'Payment provider',
            'First plan',
            'First sellable item',
          ]);
          const numbers = (
            await block.locator('.first-run-no').allInnerTexts()
          ).map((number) => number.trim());
          expect(numbers, `step numbers at ${width}px`).toEqual([
            '01',
            '02',
            '03',
            '04',
          ]);
          const owners = (
            await block.locator('.first-run-owner').allInnerTexts()
          ).map((owner) => owner.trim());
          expect(owners, `step owners at ${width}px`).toEqual([
            'OPERATOR',
            'OPERATOR',
            'YOU',
            'YOU',
          ]);
          const states = (
            await block.locator('.first-run-state').allInnerTexts()
          ).map((state) => state.trim());
          expect(states, `empty reads at ${width}px`).toEqual([
            'open',
            'open',
            'open',
            'open',
          ]);
          for (const state of states) {
            // One state word, never a sentence or a checklist percentage.
            expect(state).toMatch(/^[a-z]+$/);
          }

          // The two connection steps name the operator route in prose, send
          // no operator request, and carry no token or key.
          const text = await block.innerText();
          expect(text).toContain(
            'POST /v1/operator/creators/:creatorId/endpoint',
          );
          expect(text).toContain(
            'POST /v1/operator/creators/:creatorId/connections',
          );
          expect(text).not.toMatch(
            /\b(token|api[_ ]?key|bearer|authorization)\b/i,
          );
          expect(
            requests.filter((path) => path.startsWith('/v1/operator')),
            `the dashboard never calls the operator route at ${width}px`,
          ).toEqual([]);

          // The route breaks at its segment boundaries: no annotation
          // paragraph overflows its column, and no line ends inside a segment.
          const notes = await block
            .locator('.first-run-anno p')
            .evaluateAll((nodes) =>
              nodes.map((node) => ({
                overflow: node.scrollWidth - node.clientWidth,
                wrap: getComputedStyle(node).overflowWrap,
                segments: Array.from(node.querySelectorAll('wbr')).length,
              })),
            );
          expect(notes.length, 'four annotations').toBe(4);
          for (const note of notes) {
            expect(
              note.overflow,
              `the annotation fits its column at ${width}px`,
            ).toBeLessThanOrEqual(1);
            expect(note.wrap, 'no arbitrary mid-word break').toBe('normal');
          }
          expect(
            notes.slice(0, 2).map((note) => note.segments),
            'the two routes break after each segment',
          ).toEqual([4, 4]);

          // The corner mark belongs to a side column; stacked it marks nothing.
          const corner = await block
            .locator('.first-run-anno .tick')
            .evaluate((node) => getComputedStyle(node).display);
          expect(corner).toBe(width >= 900 ? 'block' : 'none');

          // §2 — numbered document steps with an ink rule between them.
          for (const number of await block
            .locator('.first-run-no')
            .evaluateAll((nodes) =>
              nodes.map((node) => getComputedStyle(node).fontFamily),
            )) {
            expect(number.toLowerCase()).toContain('mono');
          }
          const rules = await block
            .locator('.first-run-step')
            .evaluateAll((nodes) =>
              nodes.slice(1).map((node) => {
                const style = getComputedStyle(node);
                return {
                  width: parseFloat(style.borderTopWidth),
                  color: style.borderTopColor,
                };
              }),
            );
          expect(rules.length, `three rules between four steps`).toBe(3);
          for (const rule of rules) {
            expect(rule.width).toBeGreaterThanOrEqual(1);
            expect(rule.color).toBe('rgb(21, 19, 15)');
          }

          // §4 — blue lives in the annotation column only, and at most four
          // annotations explain the four steps.
          const blue = 'rgb(18, 88, 127)';
          const strayBlue = await block.evaluate((root, token) => {
            const hits: string[] = [];
            for (const element of root.querySelectorAll<HTMLElement>('*')) {
              if (
                getComputedStyle(element).color === token &&
                !element.closest('.annotation')
              ) {
                hits.push(element.className || element.tagName);
              }
            }
            return hits;
          }, blue);
          expect(
            strayBlue,
            `blue outside the annotation column at ${width}px`,
          ).toEqual([]);
          const annotations = block.locator('.annotation p');
          expect(await annotations.count()).toBeLessThanOrEqual(4);
          expect(await annotations.count()).toBeGreaterThanOrEqual(1);

          // §11 — the measured AA pairs: data ink, labels ink3, notes blue.
          expect(
            await block
              .locator('.first-run-state')
              .first()
              .evaluate((element) => getComputedStyle(element).color),
          ).toBe('rgb(21, 19, 15)');
          expect(
            await block
              .locator('.first-run-owner')
              .first()
              .evaluate((element) => getComputedStyle(element).color),
          ).toBe('rgb(112, 106, 92)');
          expect(
            await annotations
              .first()
              .evaluate((element) => getComputedStyle(element).color),
          ).toBe(blue);

          // Evidence before any focus ring or tab change: the settled cover.
          await page.screenshot({
            path: join(screenshotDir, `${width}-first-run.png`),
            fullPage: true,
          });

          // No checklist chrome and no disabled form: the block reads, it
          // does not imply progress it cannot measure.
          expect(
            await block
              .locator(
                'input[type="checkbox"], input[type="radio"], progress, [role="progressbar"], [aria-checked]',
              )
              .count(),
          ).toBe(0);
          expect(await block.locator(':disabled').count()).toBe(0);

          // The step links carry rest, hover, focus-visible and active.
          const itemLink = block.getByRole('button', {
            name: 'First sellable item',
          });
          await visible(itemLink, `item step link at ${width}px`);
          expect(
            await itemLink.evaluate(
              (element) => getComputedStyle(element).textDecorationThickness,
            ),
          ).toBe('1px');
          await itemLink.hover();
          expect(
            await itemLink.evaluate(
              (element) => getComputedStyle(element).textDecorationThickness,
            ),
          ).toBe('2px');
          await page.mouse.down();
          // The colour transition is 100 ms; read the settled active state.
          await page.waitForTimeout(150);
          const active = await itemLink.evaluate(
            (element) => getComputedStyle(element).color,
          );
          // Release off the button so the step does not navigate yet.
          await page.mouse.move(1, 1);
          await page.mouse.up();
          expect(active).toBe('rgb(95, 89, 76)');

          let onLink = false;
          for (let press = 0; press < 30 && !onLink; press += 1) {
            await page.keyboard.press('Tab');
            onLink = await page.evaluate(
              () =>
                document.activeElement?.classList.contains('first-run-link') ??
                false,
            );
          }
          expect(onLink, `a step link takes keyboard focus`).toBe(true);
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

          // §7 — 1280 puts the annotation beside the steps; 390 puts it below.
          const main = await block.locator('.first-run-main').boundingBox();
          const note = await block.locator('.annotation').boundingBox();
          expect(main && note, `first-run geometry at ${width}px`).toBeTruthy();
          if (width === 1280) {
            expect(note!.x).toBeGreaterThan(main!.x + main!.width - 1);
          } else {
            expect(note!.y).toBeGreaterThan(main!.y + main!.height - 1);
          }
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
            `no horizontal overflow at ${width}px`,
          ).toBeLessThanOrEqual(1);

          // The plan and item steps link to their tabs.
          await itemLink.click();
          await visible(
            page.getByRole('heading', {
              level: 1,
              name: 'Sellable items',
              exact: true,
            }),
            `item step reaches the Items tab at ${width}px`,
          );
          await page.getByRole('button', { name: 'Plans' }).click();
          await visible(
            page.locator('.first-run'),
            `first-run block after returning at ${width}px`,
          );
          await page
            .locator('.first-run')
            .getByRole('button', { name: 'First plan' })
            .click();
          await visible(
            page.getByRole('heading', {
              level: 1,
              name: 'Plans',
              exact: true,
            }),
            `plan step reaches the Plans tab at ${width}px`,
          );

          expect(
            failures,
            `first-run at ${width}px: no console error or 5xx`,
          ).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'shows the first-run block only while plans, items and orders are empty',
    { timeout: 180_000 },
    async () => {
      const emptyConnections = {
        creator_connections: [],
        provider_connections: [],
      };

      // The item step links to its tab, and one item is enough to retire the
      // block on the next read of the cover.
      const overrides: Record<string, unknown> = {
        '/v1/plans': [],
        '/v1/items': [],
        '/v1/orders': [],
        '/v1/connections': emptyConnections,
      };
      const empty = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        { overrides },
      );
      try {
        await empty.page.getByRole('button', { name: 'Plans' }).click();
        const block = empty.page.locator('.first-run');
        await visible(block, 'first-run block for an empty tenant');
        await empty.page
          .locator('.first-run')
          .getByRole('button', { name: 'First sellable item' })
          .click();
        await visible(
          empty.page.getByRole('heading', {
            level: 1,
            name: 'Sellable items',
            exact: true,
          }),
          'item step reaches the Items tab',
        );
        overrides['/v1/items'] = [item];
        await empty.page.getByRole('button', { name: 'Plans' }).click();
        await visible(
          empty.page.locator('.empty'),
          'plans empty state after one item exists',
        );
        expect(await empty.page.locator('.first-run').count()).toBe(0);
        expect(await empty.page.locator('.empty').innerText()).toContain(
          'No plans yet.',
        );
        expect(empty.failures, 'gate: no console error or 5xx').toEqual([]);
      } finally {
        await empty.page.context().close();
      }

      // A plan on its own retires the block.
      const withPlan = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/plans': [plan],
            '/v1/items': [],
            '/v1/orders': [],
            '/v1/connections': emptyConnections,
          },
        },
      );
      try {
        await withPlan.page.getByRole('button', { name: 'Plans' }).click();
        await visible(
          withPlan.page.locator('[data-plan-row]').first(),
          'plan row when a plan exists',
        );
        expect(await withPlan.page.locator('.first-run').count()).toBe(0);
        expect(withPlan.failures, 'plan gate: no console error or 5xx').toEqual(
          [],
        );
      } finally {
        await withPlan.page.context().close();
      }

      // Orders on their own retire it too: a tenant with trade is not a
      // first run, whatever the plan read says.
      const withOrder = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/plans': [],
            '/v1/items': [],
            '/v1/orders': [order],
            '/v1/connections': emptyConnections,
          },
        },
      );
      try {
        await withOrder.page.getByRole('button', { name: 'Plans' }).click();
        await visible(
          withOrder.page.locator('.empty'),
          'plans empty state when an order exists',
        );
        expect(await withOrder.page.locator('.first-run').count()).toBe(0);
        expect(
          withOrder.failures,
          'order gate: no console error or 5xx',
        ).toEqual([]);
      } finally {
        await withOrder.page.context().close();
      }

      // The connection steps read the real answer: one attached endpoint
      // says ready while the provider step still says open.
      const oneConnection = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/plans': [],
            '/v1/items': [],
            '/v1/orders': [],
            '/v1/connections': {
              creator_connections: connections.creator_connections,
              provider_connections: [],
            },
          },
        },
      );
      try {
        await oneConnection.page.getByRole('button', { name: 'Plans' }).click();
        await visible(oneConnection.page.locator('.first-run'), 'block');
        await oneConnection.page.waitForFunction(
          () =>
            document
              .querySelector(
                '.first-run-step[data-step="endpoint"] .first-run-state',
              )
              ?.textContent?.trim() !== 'reading',
          undefined,
          { timeout: 10_000 },
        );
        const states = (
          await oneConnection.page.locator('.first-run-state').allInnerTexts()
        ).map((state) => state.trim());
        expect(states).toEqual(['ready', 'open', 'open', 'open']);
        expect(
          oneConnection.failures,
          'connection state: no console error or 5xx',
        ).toEqual([]);
      } finally {
        await oneConnection.page.context().close();
      }

      // Loading: the gate is proven, the connection read is still in flight,
      // so the step says so in one word instead of guessing.
      const loading = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/plans': [],
            '/v1/items': [],
            '/v1/orders': [],
            '/v1/connections': emptyConnections,
          },
          delayed: { '/v1/connections': 1_500 },
        },
      );
      try {
        await loading.page.getByRole('button', { name: 'Plans' }).click();
        const block = loading.page.locator('.first-run');
        await visible(block, 'first-run block while connections load');
        expect(
          (
            await block
              .locator('.first-run-step[data-step="endpoint"] .first-run-state')
              .innerText()
          ).trim(),
        ).toBe('reading');
        await loading.page.waitForFunction(
          () =>
            document
              .querySelector(
                '.first-run-step[data-step="endpoint"] .first-run-state',
              )
              ?.textContent?.trim() === 'open',
          undefined,
          { timeout: 10_000 },
        );
        expect(
          loading.failures,
          'loading state: no console error or 5xx',
        ).toEqual([]);
      } finally {
        await loading.page.context().close();
      }

      // Error: the connection read fails, so the two operator steps say
      // unknown in one word and one red line explains it. The plan step keeps
      // its own answer, and the annotation column keeps four notes.
      const failed = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/plans': [],
            '/v1/items': [],
            '/v1/orders': [],
            '/v1/connections': emptyConnections,
          },
          notFound: ['/v1/connections'],
        },
      );
      try {
        await failed.page.getByRole('button', { name: 'Plans' }).click();
        const block = failed.page.locator('.first-run');
        await visible(block, 'first-run block after a failed read');
        const line = block.locator('.first-run-error');
        await visible(line, 'connection read error line');
        expect(await line.innerText()).toContain('connection read');
        const states = (
          await block.locator('.first-run-state').allInnerTexts()
        ).map((state) => state.trim());
        expect(states).toEqual(['unknown', 'unknown', 'open', 'open']);
        expect(await block.locator('.annotation p').count()).toBe(4);
        // A 404 fetch logs one browser console line; nothing else may fail.
        expect(
          failed.failures.filter(
            (failure) => !failure.includes('status of 404'),
          ),
          'error state: no other console error or 5xx',
        ).toEqual([]);
      } finally {
        await failed.page.context().close();
      }
    },
  );

  it(
    'replaces an endpoint without retyping its token',
    { timeout: 120_000 },
    async () => {
      const creatorConnection = {
        id: 'c0a8014e-1f2b-4c3d-8e9f-0a1b2c3d4e5f',
        endpoint_url: 'https://creator.example/api',
        created_at: fixtureTime,
        updated_at: fixtureTime,
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const requests: string[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          requests,
          written,
          overrides: {
            '/v1/items': [],
            '/v1/connections': {
              display_name: 'Acme',
              creator_connections: [creatorConnection],
              provider_connections: [],
            },
          },
        },
      );
      try {
        await page.getByRole('button', { name: 'Connections' }).click();
        const row = page.locator(
          `[data-connections="creator"] tr[data-connection-id="${creatorConnection.id}"]`,
        );
        await visible(row, 'the endpoint row');
        // The name the creator set is shown; nothing about the token is.
        expect(
          (
            await page.getByRole('heading', { level: 1 }).innerText()
          ).toLowerCase(),
        ).toContain('acme');

        await row.getByRole('button', { name: 'Replace' }).click();
        const form = row.locator('form');
        await visible(form, 'the replace form');
        const url = form.getByLabel('Endpoint url');
        // The stored path is not read back, so the form starts empty rather than
        // inventing one the save would then write over the real endpoint.
        expect(await url.inputValue()).toBe('');
        await url.fill('https://moved.example/api');
        // The token stays empty on purpose: it is write-only, and a creator
        // moving the host must not have to produce the secret again.
        await form.getByRole('button', { name: 'Save' }).click();

        await visible(
          page.getByRole('heading', { level: 1, name: /Connections/ }),
          'the page after the save',
        );
        const put = written.find((entry) => entry.method === 'PUT');
        expect(put?.path).toBe(`/v1/connections/${creatorConnection.id}`);
        expect(put?.body).toEqual({
          project_id: project.id,
          url: 'https://moved.example/api',
        });
        // Nothing was sent to the operator plane, and the read was refreshed.
        expect(
          requests.filter((path) => path.startsWith('/v1/operator')),
        ).toEqual([]);
        expect(failures, 'no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'renders a provider connection without a form',
    { timeout: 120_000 },
    async () => {
      const stripeConnection = {
        id: 'a1b2c3d4-1111-4222-8333-444455556666',
        provider: 'stripe',
        provider_account_id: 'acct_demo_1',
        checkout_url: 'https://creator.example/checkout',
        verification_state: 'verified',
        retired_at: null,
        created_at: fixtureTime,
      };
      const requests: string[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          requests,
          overrides: {
            '/v1/items': [],
            '/v1/connections': {
              creator_connections: [],
              provider_connections: [stripeConnection],
            },
          },
        },
      );
      try {
        await page.getByRole('button', { name: 'Connections' }).click();
        const card = page.locator(
          `.provider-card[data-connection-id="${stripeConnection.id}"]`,
        );
        await visible(card, 'the provider card');

        // The account is the creator's. The card holds one status word and two
        // quiet actions; no field accepts a provider write key (§9.9).
        expect((await card.locator('.provider-state').innerText()).trim()).toBe(
          'Verified',
        );
        expect(await card.locator('input, textarea').count()).toBe(0);
        expect(await card.getByRole('button', { name: 'retire' }).count()).toBe(
          1,
        );
        expect(
          await page.locator('.provider-attach input[type="password"]').count(),
        ).toBe(1);
        expect(
          await page
            .locator('.provider-attach')
            .getByText(/write key|api key|secret key/i)
            .count(),
        ).toBe(1);
        expect(
          requests.filter((path) => path.startsWith('/v1/provider')),
          'no provider write is attempted',
        ).toEqual([]);
        expect(failures, 'no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'keeps project endpoints above the creator-wide provider accounts',
    { timeout: 180_000 },
    async () => {
      const creatorConnection = {
        id: 'c0a8014e-1f2b-4c3d-8e9f-0a1b2c3d4e5f',
        endpoint_url: 'https://creator.example/metadata',
        created_at: fixtureTime,
        updated_at: fixtureTime,
      };
      const stripeConnection = {
        id: 'a1b2c3d4-1111-4222-8333-444455556666',
        provider: 'stripe',
        provider_account_id: 'acct_demo_1',
        checkout_url: 'https://creator.example/checkout',
        verification_state: 'verified',
        retired_at: null,
        created_at: fixtureTime,
      };
      const paddleConnection = {
        id: 'f0e1d2c3-9999-4888-8777-666655554444',
        provider: 'paddle',
        provider_account_id: 'biz_stgplaceholder',
        checkout_url: 'https://creator.example/paddle',
        verification_state: 'pending',
        retired_at: null,
        created_at: '2026-11-01T08:00:00.000Z',
      };
      const connectedItem = {
        ...item,
        creator_connection_id: creatorConnection.id,
        provider_connection_id: stripeConnection.id,
      };
      const cardFor = (page: Page, id: string) =>
        page.locator(`.provider-card[data-connection-id="${id}"]`);

      for (const width of [1280, 390]) {
        const requests: string[] = [];
        const overrides: Record<string, unknown> = {
          '/v1/items': [connectedItem],
          '/v1/connections': {
            display_name: null,
            creator_connections: [creatorConnection],
            provider_connections: [stripeConnection, paddleConnection],
          },
        };
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/',
          'no-preference',
          { requests, overrides },
        );
        try {
          await page.getByRole('button', { name: 'Connections' }).click();
          await visible(
            page.getByRole('heading', {
              level: 1,
              name: 'Connections',
              exact: true,
            }),
            `connections heading at ${width}px`,
          );
          await visible(
            page.locator('.provider-card').first(),
            `provider cards at ${width}px`,
          );

          // Projects and Connections sit outside the project group (§9.2).
          const labels = (
            await page.locator('.tab .tab-label').allInnerTexts()
          ).map((label) => label.trim());
          expect(labels, `rail order at ${width}px`).toEqual([
            'Projects',
            'Connections',
            'Plans',
            'Items',
            'Orders',
            'Claims',
            'Coupons',
            'Entitlements',
            'Alerts',
            'Audit log',
          ]);
          expect(
            await page.locator('.rail-group .rail-chip').count(),
            `no needs-a-project chip with a project at ${width}px`,
          ).toBe(0);

          // Two scopes, two headings, one dashed cut between them.
          expect(
            (await page.locator('[data-connections] h2').allInnerTexts()).map(
              (heading) => heading.trim(),
            ),
            `section headings at ${width}px`,
          ).toEqual(['project endpoints', 'provider accounts']);
          expect(
            await page.locator('.project-cut').count(),
            `one dashed cut at ${width}px`,
          ).toBe(1);

          // Endpoint row: host, item count, state, and its manage controls.
          const endpointRow = page.locator(
            '[data-connections="creator"] tbody tr',
          );
          await visible(endpointRow.first(), `endpoint row at ${width}px`);
          expect(await endpointRow.count()).toBe(1);
          expect(
            await endpointRow.first().locator('td').nth(1).innerText(),
          ).toBe('creator.example');
          const endpointText = (await endpointRow.first().innerText()).replace(
            /\s+/g,
            ' ',
          );
          expect(endpointText).toContain('1 · demo-item');
          expect(
            (await endpointRow.first().locator('.status').innerText())
              .trim()
              .toLowerCase(),
          ).toBe('in use');

          // Provider cards: provider, account, status word, one item.
          expect(await page.locator('.provider-card').count()).toBe(2);
          const stripeCard = cardFor(page, stripeConnection.id);
          await visible(stripeCard, `stripe card at ${width}px`);
          const stripeText = (await stripeCard.innerText()).replace(
            /\s+/g,
            ' ',
          );
          expect(stripeText).toContain('stripe');
          expect(stripeText).toContain('acct_demo_1');
          expect(stripeText).toContain('creator.example');
          expect(stripeText).toContain('1 · demo-item');
          expect(
            (await stripeCard.locator('.provider-state').innerText())
              .trim()
              .toLowerCase(),
          ).toBe('verified');
          const paddleCard = cardFor(page, paddleConnection.id);
          expect(
            (await paddleCard.locator('.provider-state').innerText())
              .trim()
              .toLowerCase(),
          ).toBe('waiting on hummingbird');

          // The attach form never asks for a write key (§9.9).
          const form = page.locator('.provider-attach');
          expect(await form.locator('input[type="password"]').count()).toBe(1);
          expect(
            await form.getByLabel('Notification secret (optional)').count(),
          ).toBe(1);
          expect(await form.locator('select').count()).toBe(1);

          // Advice and the four-step blueprint sit outside the data.
          const advice = page.locator('.connections-anno');
          await visible(advice, `provider advice at ${width}px`);
          expect(await advice.innerText()).toContain('ROTATION, FOUR STEPS');
          expect(await advice.innerText()).toContain('Paddle');

          // §7 — 1280 puts the advice beside the data; 390 puts it below.
          const main = await page.locator('.connections-main').boundingBox();
          const note = await advice.boundingBox();
          expect(main && note, `geometry at ${width}px`).toBeTruthy();
          if (width === 1280) {
            expect(note!.x).toBeGreaterThan(main!.x + main!.width - 1);
          } else {
            expect(note!.y).toBeGreaterThan(main!.y + main!.height - 1);
          }
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
            `no horizontal overflow at ${width}px`,
          ).toBeLessThanOrEqual(1);

          // The page never touches the operator plane.
          expect(
            requests.filter((path) => path.startsWith('/v1/operator')),
            `no operator request at ${width}px`,
          ).toEqual([]);
          expect(
            failures,
            `connections at ${width}px: no console error or 5xx`,
          ).toEqual([]);

          await page.screenshot({
            path: join(screenshotDir, `${width}-connections.png`),
            fullPage: true,
          });
        } finally {
          await page.context().close();
        }
      }

      // Loading: one word, and the refresh control waits.
      const loading = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/items': [],
            '/v1/connections': {
              creator_connections: [],
              provider_connections: [],
            },
          },
          delayed: { '/v1/connections': 1_200 },
        },
      );
      try {
        await loading.page.getByRole('button', { name: 'Connections' }).click();
        const status = loading.page.locator('.content .loading');
        await visible(status, 'connections loading state');
        expect((await status.innerText()).trim().toLowerCase()).toContain(
          'reading connections',
        );
        const refresh = loading.page.locator('.content .section-head button');
        expect(await refresh.isDisabled()).toBe(true);
        await visible(loading.page.locator('.content .empty'), 'empty state');
        expect(loading.failures, 'loading: no console error or 5xx').toEqual(
          [],
        );
      } finally {
        await loading.page.context().close();
      }

      // Empty: one sentence and the add form.
      const empty = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/items': [],
            '/v1/connections': {
              creator_connections: [],
              provider_connections: [],
            },
          },
        },
      );
      try {
        await empty.page.getByRole('button', { name: 'Connections' }).click();
        const box = empty.page.locator('.content .empty');
        await visible(box, 'connections empty state');
        expect(await box.innerText()).toContain('No connections yet');
        expect(
          await empty.page.locator('.provider-attach').count(),
          'the attach form is still offered',
        ).toBe(1);
        expect(empty.failures, 'empty: no console error or 5xx').toEqual([]);
      } finally {
        await empty.page.context().close();
      }

      // Error: one banner in words, no cards.
      const failed = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/items': [],
            '/v1/connections': {
              creator_connections: [],
              provider_connections: [],
            },
          },
          notFound: ['/v1/connections'],
        },
      );
      try {
        await failed.page.getByRole('button', { name: 'Connections' }).click();
        const banner = failed.page.locator('.content .error');
        await visible(banner, 'connections error state');
        expect(await banner.innerText()).toContain('connections');
        expect(await failed.page.locator('.provider-card').count()).toBe(0);
        // A 404 fetch logs one browser console line; nothing else may fail.
        expect(
          failed.failures.filter(
            (failure) => !failure.includes('status of 404'),
          ),
          'error state: no other console error or 5xx',
        ).toEqual([]);
      } finally {
        await failed.page.context().close();
      }
    },
  );

  it(
    'shows both connection kinds with their fields, their items and no probe',
    { timeout: 120_000 },
    async () => {
      const creatorConnection = connections.creator_connections[0]!;
      const providerConnection = connections.provider_connections[0]!;
      const heldItem = {
        ...item,
        creator_connection_id: creatorConnection.id,
        provider_connection_id: providerConnection.id,
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const requests: string[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          requests,
          written,
          overrides: {
            '/v1/items': [heldItem],
            '/v1/connections': {
              creator_connections: [creatorConnection],
              provider_connections: [providerConnection],
            },
          },
        },
      );
      try {
        await page.getByRole('button', { name: 'Connections' }).click();
        const endpoint = page.locator(
          `[data-connections="creator"] tr[data-connection-id="${creatorConnection.id}"]`,
        );
        await visible(endpoint, 'the project endpoint row');
        for (const field of [
          'id',
          'host',
          'created',
          'changed',
          'items',
          'state',
        ])
          expect(
            await endpoint.locator(`td[data-label="${field}"]`).count(),
            `the endpoint shows ${field}`,
          ).toBe(1);
        const endpointText = (await endpoint.innerText()).toLowerCase();
        expect(
          await endpoint.locator('td[data-label="id"]').getAttribute('title'),
          'the endpoint id is shown',
        ).toBe(creatorConnection.id);
        expect(endpointText).toContain('creator.example');
        expect(endpointText).toContain('1 · demo-item');
        expect(endpointText).toContain('in use');

        const card = page.locator(
          `.provider-card[data-connection-id="${providerConnection.id}"]`,
        );
        await visible(card, 'the provider connection card');
        const cardFields = (await card.innerText()).toLowerCase();
        for (const field of [
          'account',
          'checkout page',
          'items',
          'state',
          'attached',
        ])
          expect(cardFields, `the card shows ${field}`).toContain(field);
        expect(cardFields).toContain('acct_demo_1');
        expect(cardFields).toContain('stripe');
        expect(cardFields).toContain('creator.example');
        expect(cardFields).toContain('1 · demo-item');
        expect(cardFields).toContain('verified');
        for (const control of [/^replace$/i, /^rotate$/i])
          expect(
            await card.getByRole('button', { name: control }).count(),
            `the provider card offers ${control}`,
          ).toBe(1);
        expect(
          await page
            .getByRole('button', { name: /^attach provider$/i })
            .count(),
          'the page offers attach',
        ).toBe(1);
        for (const control of [/^replace$/i, /^remove$/i])
          expect(
            await endpoint.getByRole('button', { name: control }).count(),
            `the endpoint row offers ${control}`,
          ).toBe(1);
        expect(
          (
            await page.locator('[data-connections="creator"]').innerText()
          ).toLowerCase(),
          'the endpoint section states the reachability test',
        ).toContain('tested once for reachability');

        // Reading the page probes nothing: no write and no reachability test.
        expect(written, 'the read sends no write').toEqual([]);
        expect(
          requests.filter((path) => /probe|test|reach/i.test(path)),
          'the page probes no connection',
        ).toEqual([]);
        expect(failures, 'no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'warns once about items on an older connection and explains the rotation',
    { timeout: 120_000 },
    async () => {
      const older = {
        id: 'a1b2c3d4-0000-4000-8000-000000000001',
        provider: 'stripe',
        provider_account_id: 'acct_demo_1',
        checkout_url: 'https://old.example/checkout',
        verification_state: 'verified',
        retired_at: '2026-11-20T00:00:00.000Z',
        created_at: fixtureTime,
      };
      const active = {
        ...older,
        id: 'a1b2c3d4-0000-4000-8000-000000000002',
        checkout_url: 'https://new.example/checkout',
        verification_state: 'pending',
        retired_at: null,
      };
      const stale = { ...item, provider_connection_id: older.id };
      const fresh = {
        ...item,
        id: 'item_2',
        slug: 'fresh-item',
        provider_connection_id: active.id,
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/items': [stale, fresh],
            '/v1/connections': {
              creator_connections: connections.creator_connections,
              provider_connections: [older, active],
            },
          },
        },
      );
      try {
        await page.getByRole('button', { name: 'Connections' }).click();
        const warning = page.locator('.connections-stale');
        await visible(warning, 'the stale connection warning');
        // Exactly one line names every item that still points at the history.
        expect(await warning.count()).toBe(1);
        const words = (await warning.innerText()).replace(/\s+/g, ' ');
        expect(words).toContain('demo-item');
        expect(words).toContain('older connection of the same provider');
        expect(words).not.toContain('fresh-item');

        const advice = page.locator('.connections-anno');
        await visible(advice, 'the rotation blueprint');
        const adviceText = await advice.innerText();
        expect(adviceText).toContain('ROTATION, FOUR STEPS');
        expect(adviceText).toContain('add connection');
        expect(adviceText).toContain('repoint items');
        expect(adviceText).toContain('verify one event');
        expect(adviceText).toContain('retire old row');
        for (const number of ['01', '02', '03', '04'])
          expect(adviceText, `the steps are numbered ${number}`).toContain(
            number,
          );
        expect(adviceText).toContain('identity fields are immutable');

        expect(failures, 'no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }

      // With no item on an older row, the red line is absent.
      const clean = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/items': [fresh],
            '/v1/connections': {
              creator_connections: connections.creator_connections,
              provider_connections: [active],
            },
          },
        },
      );
      try {
        await clean.page.getByRole('button', { name: 'Connections' }).click();
        await visible(
          clean.page.locator(
            `.provider-card[data-connection-id="${active.id}"]`,
          ),
          'the only connection card',
        );
        expect(
          await clean.page.locator('.connections-stale').count(),
          'no red line when no item names an older connection',
        ).toBe(0);
        expect(clean.failures, 'no console error or 5xx').toEqual([]);
      } finally {
        await clean.page.context().close();
      }
    },
  );

  it(
    'shows one card per provider account and refuses a retire by name',
    { timeout: 180_000 },
    async () => {
      const creatorConnection = {
        id: 'c0a8014e-1f2b-4c3d-8e9f-0a1b2c3d4e5f',
        endpoint_url: 'https://creator.example/metadata',
        created_at: fixtureTime,
      };
      const stripeConnection = {
        id: 'a1b2c3d4-1111-4222-8333-444455556666',
        provider: 'stripe',
        provider_account_id: 'acct_demo_1',
        checkout_url: 'https://creator.example/checkout',
        verification_state: 'verified',
        retired_at: null,
        created_at: fixtureTime,
      };
      const paddleConnection = {
        id: 'b0a1b2c3-2222-4333-8444-555566667777',
        provider: 'paddle',
        provider_account_id: 'biz_stgplaceholder',
        checkout_url: 'https://creator.example/paddle',
        verification_state: 'invalid',
        retired_at: null,
        created_at: fixtureTime,
      };
      const heldItem = {
        ...item,
        creator_connection_id: creatorConnection.id,
        provider_connection_id: stripeConnection.id,
      };

      for (const width of [1280, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/',
          'no-preference',
          {
            overrides: {
              '/v1/items': [heldItem],
              '/v1/connections': {
                creator_connections: [creatorConnection],
                provider_connections: [stripeConnection, paddleConnection],
              },
            },
          },
        );
        try {
          await page.getByRole('button', { name: 'Connections' }).click();
          await visible(
            page.locator('.provider-card').first(),
            `provider cards at ${width}px`,
          );
          expect(await page.locator('.provider-card').count()).toBe(2);

          const stripeCard = page.locator(
            `.provider-card[data-connection-id="${stripeConnection.id}"]`,
          );
          expect((await stripeCard.innerText()).replace(/\s+/g, ' ')).toContain(
            '1 · demo-item',
          );
          expect(
            await page
              .locator(
                `.provider-card[data-connection-id="${paddleConnection.id}"] .provider-state`,
              )
              .innerText(),
          ).toBe('Needs attention');

          // One red word, no dot alone, and no stale warning any more: a
          // provider has one active account per provider.
          expect(await page.locator('.provider-invalid').count()).toBe(1);
          expect(await page.locator('.connections-stale').count()).toBe(0);

          // The blueprint explains rotation: how a row is replaced, never
          // edited, and how its items follow.
          const steps = (
            await page.locator('.checkout-steps li').allInnerTexts()
          ).map((step) => step.replace(/\s+/g, ' ').trim());
          expect(steps, `blueprint order at ${width}px`).toEqual([
            '01 add connection',
            '02 repoint items',
            '03 verify one event',
            '04 retire old row',
          ]);
          expect(
            await page.locator('.connections-anno .label').first().innerText(),
          ).toContain('ROTATION, FOUR STEPS');

          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
            `no horizontal overflow at ${width}px`,
          ).toBeLessThanOrEqual(1);
          expect(
            failures,
            `provider status at ${width}px: no console error or 5xx`,
          ).toEqual([]);
        } finally {
          await page.context().close();
        }
      }

      // A retire named by an item answers with the slugs and removes nothing.
      const refusedPath = `/v1/provider-connections/${stripeConnection.id}/retire`;
      const refused = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/items': [heldItem],
            '/v1/connections': {
              creator_connections: [creatorConnection],
              provider_connections: [stripeConnection],
            },
          },
          replies: {
            [refusedPath]: {
              status: 409,
              body: {
                code: 'conflict',
                message: 'items still name this connection',
                item_slugs: ['demo-item'],
              },
            },
          },
        },
      );
      try {
        await refused.page.getByRole('button', { name: 'Connections' }).click();
        const card = refused.page.locator(
          `.provider-card[data-connection-id="${stripeConnection.id}"]`,
        );
        await visible(card, 'the stripe card');
        await card.getByRole('button', { name: 'retire' }).click();
        await visible(
          refused.page.locator('.content .error'),
          'the refusal banner',
        );
        expect(
          await refused.page.locator('.content .error').innerText(),
        ).toContain('demo-item');
        expect(await card.count(), 'the card is still there').toBe(1);
        expect(
          refused.failures.filter(
            (failure) => !failure.includes('status of 409'),
          ),
          'refusal: no other console error or 5xx',
        ).toEqual([]);
      } finally {
        await refused.page.context().close();
      }
    },
  );

  it(
    'shows the items holding an endpoint in the red line, not a sentence',
    { timeout: 180_000 },
    async () => {
      const creatorConnection = {
        id: 'c0a8014e-1f2b-4c3d-8e9f-0a1b2c3d4e5f',
        endpoint_url: 'https://creator.example/metadata',
        created_at: fixtureTime,
        updated_at: fixtureTime,
      };
      const stripeConnection = {
        id: 'a1b2c3d4-1111-4222-8333-444455556666',
        provider: 'stripe',
        provider_account_id: 'acct_demo_1',
        checkout_url: null,
        verification_state: 'verified',
        retired_at: null,
        created_at: fixtureTime,
      };
      const held = ['stg-paid-500', 'stg-pro-2000'];
      const items = held.map((slug, index) => ({
        ...item,
        id: `item_held_${index}`,
        slug,
        creator_connection_id: creatorConnection.id,
        provider_connection_id: stripeConnection.id,
      }));
      const rowText = async (page: Page) =>
        (
          await page
            .locator('[data-connections="creator"] tbody tr')
            .first()
            .innerText()
        ).replace(/\s+/g, ' ');

      for (const width of [1280, 390]) {
        const written: { path: string; method: string; body: unknown }[] = [];
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/',
          'no-preference',
          {
            written,
            overrides: {
              '/v1/items': items,
              '/v1/connections': {
                creator_connections: [creatorConnection],
                provider_connections: [stripeConnection],
              },
            },
            // The real 409: a conflict whose body names the item slugs.
            replies: {
              [`/v1/connections/${creatorConnection.id}`]: {
                status: 409,
                body: {
                  code: 'conflict',
                  message: `an item still names this endpoint: ${held.join(', ')}`,
                  item_slugs: held,
                },
              },
            },
          },
        );
        try {
          await page.getByRole('button', { name: 'Connections' }).click();
          await visible(
            page.locator('[data-connections="creator"] tbody tr').first(),
            `endpoint row at ${width}px`,
          );
          expect(
            (await rowText(page)).includes('2 · stg-paid-500, stg-pro-2000'),
          ).toBe(true);
          // Nothing is red until something is refused.
          expect(await page.locator('.connections-stale').count()).toBe(0);

          await page.getByRole('button', { name: 'Remove' }).click();
          await visible(
            page.locator('.connections-stale'),
            `refused removal line at ${width}px`,
          );

          // ac-62 — the removal was attempted once and refused.
          expect(written, `one DELETE at ${width}px`).toEqual([
            {
              path: `/v1/connections/${creatorConnection.id}`,
              method: 'DELETE',
              body: null,
            },
          ]);

          // Exactly one red line, and it names both items and the consequence.
          expect(await textIn(page, redToken)).toEqual(['connections-stale']);
          const line = page.locator('.connections-stale');
          expect(await line.count()).toBe(1);
          const text = (await line.innerText()).replace(/\s+/g, ' ');
          expect(text).toContain('2 items still name the endpoint');
          expect(text).toContain('stg-paid-500');
          expect(text).toContain('stg-pro-2000');
          expect(text).toContain('refused');
          expect(text).toContain('stop resolving');
          // The API's plain sentence is not what the screen shows.
          expect(text).not.toContain('an item still names this endpoint');
          expect(await page.locator('.connections-problem').count()).toBe(0);

          // The endpoint still serves both items: nothing was removed.
          expect(
            (await rowText(page)).includes('2 · stg-paid-500, stg-pro-2000'),
          ).toBe(true);
          expect(
            (
              await page
                .locator('[data-connections="creator"] tbody tr .status')
                .first()
                .innerText()
            )
              .trim()
              .toLowerCase(),
          ).toBe('in use');

          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
            `no horizontal overflow at ${width}px`,
          ).toBeLessThanOrEqual(1);

          await page.screenshot({
            path: join(screenshotDir, `${width}-connections-refused.png`),
            fullPage: true,
          });
          // The browser logs the refused request itself; the 409 is the answer
          // this test declared, so only other errors are a failure.
          expect(
            failures.filter((line) => !line.includes('status of 409')),
            `refused removal at ${width}px: no other console error or 5xx`,
          ).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'shows claim states and budget behind a mask, then reveals the code once',
    { timeout: 240_000 },
    async () => {
      const code = 'HB-9F2C-4471';
      const ids = [
        '9f2c0000-1111-4222-8333-444444444444',
        '7710a000-1111-4222-8333-444444444444',
        '30d4b000-1111-4222-8333-444444444444',
        '55a1c000-1111-4222-8333-444444444444',
        '6b77d000-1111-4222-8333-444444444444',
        '0c19e000-1111-4222-8333-444444444444',
        '1111f000-1111-4222-8333-444444444444',
        '2222a000-1111-4222-8333-444444444444',
        '3333b000-1111-4222-8333-444444444444',
        '4444c000-1111-4222-8333-444444444444',
        '5555d000-1111-4222-8333-444444444444',
        '6666e000-1111-4222-8333-444444444444',
      ];
      const band = ids.map((id, index) => ({
        ...(index % 3 === 0
          ? issuedClaim
          : index % 3 === 1
            ? redeemedClaim
            : expiredClaim),
        id,
      }));
      const revealPath = `/v1/claims/${ids[0]}/reveal`;

      for (const width of [1280, 390]) {
        const requests: string[] = [];
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/',
          'no-preference',
          {
            requests,
            overrides: {
              '/v1/claims': band,
              [revealPath]: { id: ids[0], claim_code: code },
            },
            delayed: { [revealPath]: 500 },
          },
        );
        try {
          await page.getByRole('button', { name: 'Claims' }).click();
          await visible(
            page.getByRole('heading', {
              level: 1,
              name: 'Claims',
              exact: true,
            }),
            `claims heading at ${width}px`,
          );
          await visible(
            page.locator('tr.claim-row').first(),
            `claim rows at ${width}px`,
          );

          // Seven columns, receipt grammar at the ceiling (§8).
          expect(
            await page
              .locator('.claims-section thead th')
              .evaluateAll((headings) =>
                headings.map((heading) => (heading.textContent ?? '').trim()),
              ),
            `column headers at ${width}px`,
          ).toEqual([
            'Claim',
            'Order',
            'Item',
            'Issued',
            'Expires',
            'Budget',
            'State',
          ]);

          // The mask is four characters of the claim id and a bullet run. The
          // list response never carries the code, so the code is absent until
          // Reveal asks for it.
          const firstRow = page.locator('tr.claim-row').first();
          const masks = (
            await page.locator('tr.claim-row td:first-child').allInnerTexts()
          ).map((mask) => mask.trim());
          for (const mask of masks) expect(mask).toMatch(/^[0-9A-F]{4} ••••$/);
          // Four characters of the claim id, so two claims never share a mask.
          // Derived from the code instead, every row would read the same four
          // characters and the column would say nothing.
          expect(new Set(masks).size, 'masks are distinct').toBe(masks.length);
          expect(masks[0], 'mask is the id prefix').toBe('9F2C ••••');
          expect(masks[0], 'mask is not the code prefix').not.toContain(
            code.slice(0, 4),
          );
          expect(await page.locator('.claim-code').count()).toBe(0);
          const before = await page.locator('.content').innerText();
          expect(before, 'no code before reveal').not.toContain(code);

          // Every state word is present, and budget only exists once redeemed.
          const states = (
            await page.locator('tr.claim-row .status').allInnerTexts()
          ).map((state) => state.trim().toLowerCase());
          expect(new Set(states)).toEqual(
            new Set(['issued', 'redeemed', 'expired']),
          );
          const redeemedRow = page.locator(
            `tr.claim-row[data-claim-id="${ids[1]}"]`,
          );
          expect(
            (await redeemedRow.locator('td').nth(5).innerText()).trim(),
          ).toBe('34 / 100');
          const issuedRow = page.locator(
            `tr.claim-row[data-claim-id="${ids[0]}"]`,
          );
          expect(
            (await issuedRow.locator('td').nth(5).innerText()).trim(),
          ).toBe('—');
          expect(
            (await issuedRow.locator('td').nth(4).innerText()).trim(),
          ).toBe('—');

          // A subtotal band every band of rows: 12 rows → 10 then 2 (§8).
          expect(
            await page.locator('.claims-section tr.sub').count(),
            `subtotal bands at ${width}px`,
          ).toBe(2);
          const bandSizes = await page
            .locator('.claims-section tbody')
            .evaluateAll((bodies) =>
              bodies.map(
                (body) => body.querySelectorAll('tr.claim-row').length,
              ),
            );
          expect(bandSizes, `band sizes at ${width}px`).toEqual([10, 2]);

          // Expand in place: the slip carries the Reveal action. While the
          // request is in flight the button is disabled and says so.
          await firstRow.locator('.row-toggle').click();
          const slip = page.locator('.claim-slip');
          await visible(slip, `claim slip at ${width}px`);
          const reveal = slip.getByRole('button', { name: 'Reveal code' });
          await visible(reveal, `reveal action at ${width}px`);
          await reveal.click();
          const busy = slip.getByRole('button', { name: 'Revealing…' });
          await visible(busy, `reveal loading state at ${width}px`);
          expect(await busy.isDisabled()).toBe(true);

          await visible(
            page.locator('.claim-code'),
            `revealed code at ${width}px`,
          );
          expect((await page.locator('.claim-code').innerText()).trim()).toBe(
            code,
          );
          expect(requests, `reveal requested once at ${width}px`).toContain(
            revealPath,
          );
          expect(
            await slip.getByRole('button', { name: 'Reveal code' }).count(),
          ).toBe(0);

          // Closing the row drops the code from the DOM, and opening it again
          // offers Reveal rather than keeping the last answer.
          await firstRow.locator('.row-toggle').click();
          expect(await page.locator('.claim-code').count()).toBe(0);
          await firstRow.locator('.row-toggle').click();
          await visible(
            slip.getByRole('button', { name: 'Reveal code' }),
            `reveal offered again at ${width}px`,
          );

          // §4 — blue lives in the annotation column only, at most four notes.
          const strayBlue = await page.evaluate((colour) => {
            return Array.from(
              document.querySelectorAll<HTMLElement>('.content *'),
            )
              .filter(
                (element) =>
                  getComputedStyle(element).color === colour &&
                  !element.closest('.annotation'),
              )
              .map((element) => element.className || element.tagName);
          }, blueToken);
          expect(
            strayBlue,
            `blue outside the annotation column at ${width}px`,
          ).toEqual([]);
          const notes = page.locator('.claims-anno p');
          expect(await notes.count()).toBeGreaterThanOrEqual(1);
          expect(await notes.count()).toBeLessThanOrEqual(4);

          // §11 — measured AA pairs: data ink, labels ink3.
          expect(
            await firstRow
              .locator('td')
              .first()
              .evaluate((element) => getComputedStyle(element).color),
          ).toBe('rgb(21, 19, 15)');
          expect(
            await page
              .locator('.claims-section th')
              .first()
              .evaluate((element) => getComputedStyle(element).color),
          ).toBe('rgb(112, 106, 92)');

          if (width === 390) {
            // One column of truth: no sideways scroll, every cell keeps the
            // header its column named, and the state stays on screen.
            const wrap = page.locator('.claims-section .table-wrap');
            expect(
              await wrap.evaluate(
                (element) => element.scrollWidth - element.clientWidth,
              ),
              'the phone table does not scroll sideways',
            ).toBeLessThanOrEqual(1);
            const stateBox = await firstRow.locator('.status').boundingBox();
            const viewport = page.viewportSize()!;
            expect(stateBox).toBeTruthy();
            expect(stateBox!.x + stateBox!.width).toBeLessThanOrEqual(
              viewport.width,
            );
            expect(
              await firstRow
                .locator('td')
                .evaluateAll((cells) =>
                  cells.map((cell) => cell.getAttribute('data-label')),
                ),
            ).toEqual([
              'claim',
              'order',
              'item',
              'issued',
              'expires',
              'budget',
              'state',
            ]);
            expect(
              await page.evaluate(
                () => document.documentElement.scrollWidth - window.innerWidth,
              ),
              'the page does not overflow sideways',
            ).toBeLessThanOrEqual(1);
          }

          expect(
            failures,
            `claims at ${width}px: no console error or 5xx`,
          ).toEqual([]);
        } finally {
          await page.context().close();
        }
      }

      // Loading: the read is in flight, the control says so and is disabled.
      const loading = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        { delayed: { '/v1/claims': 1_200 } },
      );
      try {
        await loading.page.getByRole('button', { name: 'Claims' }).click();
        const status = loading.page.locator('.content .loading');
        await visible(status, 'claims loading state');
        expect((await status.innerText()).trim().toLowerCase()).toContain(
          'reading claims',
        );
        const refresh = loading.page.locator('.content .section-head button');
        expect(await refresh.isDisabled()).toBe(true);
        expect(
          Number(
            await refresh.evaluate(
              (element) => getComputedStyle(element).opacity,
            ),
          ),
        ).toBeLessThan(1);
        expect(loading.failures, 'claims loading: no console error').toEqual(
          [],
        );
      } finally {
        await loading.page.context().close();
      }

      // Empty: one sentence, no table and no invented rows.
      const empty = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        { overrides: { '/v1/claims': [] } },
      );
      try {
        await empty.page.getByRole('button', { name: 'Claims' }).click();
        const box = empty.page.locator('.content .empty');
        await visible(box, 'claims empty state');
        expect(await box.innerText()).toContain('No claims yet');
        expect(await empty.page.locator('tr.claim-row').count()).toBe(0);
        expect(empty.failures, 'claims empty: no console error').toEqual([]);
      } finally {
        await empty.page.context().close();
      }

      // Error: one banner in words, no table.
      const failed = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        { notFound: ['/v1/claims'] },
      );
      try {
        await failed.page.getByRole('button', { name: 'Claims' }).click();
        const banner = failed.page.locator('.content .error');
        await visible(banner, 'claims error state');
        expect(await failed.page.locator('tr.claim-row').count()).toBe(0);
        expect(
          failed.failures.filter(
            (failure) => !failure.includes('status of 404'),
          ),
          'claims error: no other console error or 5xx',
        ).toEqual([]);
      } finally {
        await failed.page.context().close();
      }

      // §10 — reduced motion: the slip crossfades in 120 ms, it never travels.
      const reduced = await openPage(browser!, 1280, origin, '/', 'reduce');
      try {
        await reduced.page.getByRole('button', { name: 'Claims' }).click();
        await visible(
          reduced.page.locator('tr.claim-row').first(),
          'reduced-motion claim row',
        );
        await reduced.page.locator('tr.claim-row .row-toggle').first().click();
        await visible(
          reduced.page.locator('.claim-slip'),
          'reduced-motion slip',
        );
        const duration = await reduced.page
          .locator('.row-detail-inner')
          .first()
          .evaluate((element) => getComputedStyle(element).animationDuration);
        expect(parseFloat(duration)).toBeLessThanOrEqual(0.13);
      } finally {
        await reduced.page.context().close();
      }
    },
  );

  it(
    'fills every entitlement row from one list read and asks for no balance',
    { timeout: 240_000 },
    async () => {
      const rows = [
        {
          ...entitlement,
          id: 'entitlement_active',
          buyer_ref: 'buyer ••••9f2c1a2b',
          slug: 'stg-paid-500',
          used: 34,
          held: 6,
          remaining: 60,
          state: 'active',
        },
        {
          ...entitlement,
          id: 'entitlement_nearly',
          buyer_ref: 'buyer ••••7710a000',
          slug: 'stg-team',
          used: 82,
          held: 0,
          remaining: 18,
          state: 'nearly_spent',
        },
        {
          ...entitlement,
          id: 'entitlement_issued',
          buyer_ref: 'buyer ••••30d4b000',
          slug: 'stg-starter',
          used: 0,
          held: 0,
          remaining: 100,
          state: 'issued',
        },
      ];

      for (const width of [1280, 390]) {
        const requests: string[] = [];
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/',
          'no-preference',
          {
            requests,
            overrides: { '/v1/entitlements': rows },
            delayed: { '/v1/entitlements': 400 },
          },
        );
        try {
          await page.getByRole('button', { name: 'Entitlements' }).click();

          // Loading reads as itself while the one read is in flight.
          await visible(
            page.getByText('Reading entitlements…'),
            `entitlements loading state at ${width}px`,
          );
          await visible(
            page.getByRole('heading', {
              level: 1,
              name: 'Entitlements',
              exact: true,
            }),
            `entitlements heading at ${width}px`,
          );
          await visible(
            page.locator('tr.entitlement-row').first(),
            `entitlement rows at ${width}px`,
          );

          // The drawn five columns, in order.
          expect(
            await page
              .locator('.entitlements-section thead th')
              .evaluateAll((headings) =>
                headings.map((heading) => (heading.textContent ?? '').trim()),
              ),
            `column headers at ${width}px`,
          ).toEqual(['Buyer', 'Item', 'Budget used', 'Window ends', 'State']);

          // Every row is filled from the same list response: masked buyer,
          // item, used / quota · left, window and one state word.
          expect(await page.locator('tr.entitlement-row').count()).toBe(3);
          const first = page.locator('tr.entitlement-row').first();
          expect((await first.locator('td').nth(0).innerText()).trim()).toBe(
            'buyer ••••9f2c1a2b',
          );
          expect((await first.locator('td').nth(1).innerText()).trim()).toBe(
            'stg-paid-500',
          );
          const budgetLine = (
            await first.locator('td').nth(2).innerText()
          ).trim();
          expect(budgetLine).toBe('34 / 100 · 60 left · 6 held');
          // The three numbers must close on the quota: used and held are not
          // part of "left", so a line without the hold reads as 94 of 100.
          const [used, quota, left, held] = (
            budgetLine.match(/\d+/g) ?? []
          ).map(Number);
          expect(used! + held! + left!, 'used + held + left = quota').toBe(
            quota,
          );
          expect(
            (await first.locator('td').nth(3).innerText()).trim(),
          ).not.toBe('—');
          expect((await first.locator('td').nth(3).innerText()).trim()).toMatch(
            /\d/,
          );
          const states = (
            await page.locator('tr.entitlement-row .status').allInnerTexts()
          ).map((state) => state.trim().toLowerCase());
          expect(states).toEqual(['active', 'nearly spent', 'issued']);

          // The list answers everything; no row asks for its own balance.
          // StrictMode mounts the page twice in the test build, so the one
          // list path may be requested twice; no per-row path may appear.
          expect(requests, `list read at ${width}px`).toContain(
            '/v1/entitlements',
          );
          expect(
            requests.filter((path) => path.startsWith('/v1/entitlements/')),
            `no per-row entitlement request at ${width}px`,
          ).toEqual([]);

          // The buyer column is a reference, never an address.
          expect(
            await page.locator('.entitlements-section').innerText(),
          ).not.toContain('@');

          if (width === 390) {
            const wrap = page.locator('.entitlements-section .table-wrap');
            expect(
              await wrap.evaluate(
                (element) => element.scrollWidth - element.clientWidth,
              ),
              'the phone table does not scroll sideways',
            ).toBeLessThanOrEqual(1);
            // Key and value stack, and the state word stays on the first line.
            const buyerRow = await first.boundingBox();
            const stateBox = await first.locator('.status').boundingBox();
            const viewport = page.viewportSize()!;
            expect(buyerRow).toBeTruthy();
            expect(stateBox).toBeTruthy();
            expect(stateBox!.x + stateBox!.width).toBeLessThanOrEqual(
              viewport.width,
            );
            expect((await first.locator('td').nth(0).innerText()).trim()).toBe(
              'buyer ••••9f2c1a2b',
            );
          }

          expect(failures, `entitlements: no console error or 5xx`).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'keeps spent rows red with the word and sums the footer from the rows',
    { timeout: 240_000 },
    async () => {
      const rows = [
        {
          ...entitlement,
          id: 'entitlement_active',
          buyer_ref: 'buyer ••••9f2c1a2b',
          slug: 'stg-paid-500',
          used: 34,
          held: 6,
          remaining: 60,
          state: 'active',
        },
        {
          ...entitlement,
          id: 'entitlement_nearly',
          buyer_ref: 'buyer ••••7710a000',
          slug: 'stg-team',
          used: 82,
          held: 0,
          remaining: 18,
          state: 'nearly_spent',
        },
        {
          ...entitlement,
          id: 'entitlement_spent',
          buyer_ref: 'buyer ••••55a1c000',
          slug: 'stg-starter',
          used: 25,
          held: 0,
          remaining: 0,
          state: 'spent',
          quota: 25,
        },
        {
          ...entitlement,
          id: 'entitlement_issued',
          buyer_ref: 'buyer ••••30d4b000',
          slug: 'stg-unused',
          used: 0,
          held: 0,
          remaining: 100,
          state: 'issued',
        },
      ];

      for (const width of [1280, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/',
          'no-preference',
          { overrides: { '/v1/entitlements': rows } },
        );
        try {
          await page.getByRole('button', { name: 'Entitlements' }).click();
          await visible(
            page.locator('tr.entitlement-row').first(),
            `entitlement rows at ${width}px`,
          );

          const spentRow = page.locator(
            'tr.entitlement-row[data-state="spent"]',
          );
          await visible(spentRow, `spent row at ${width}px`);

          // The exhausted row is red exactly once as text — the state word —
          // and its bar is red. The tint repeats the word, it does not
          // replace it, and no green area shares the row.
          expect(
            (await spentRow.locator('.status').innerText())
              .trim()
              .toLowerCase(),
            `spent word at ${width}px`,
          ).toBe('spent');
          const redTexts = await spentRow.evaluate((row, colour) => {
            return Array.from(row.querySelectorAll<HTMLElement>('*'))
              .filter((element) => getComputedStyle(element).color === colour)
              .map((element) => (element.textContent ?? '').trim());
          }, redToken);
          expect(redTexts, `red marks in the spent row at ${width}px`).toEqual([
            'spent',
          ]);
          const barColour = await spentRow
            .locator('.meter > i')
            .evaluate((element) => getComputedStyle(element).backgroundColor);
          expect(barColour, `spent bar at ${width}px`).toBe(redToken);
          const greenInSpent = await spentRow.evaluate((row, colour) => {
            return Array.from(row.querySelectorAll<HTMLElement>('*')).filter(
              (element) => getComputedStyle(element).backgroundColor === colour,
            ).length;
          }, greenToken);
          expect(greenInSpent, `no green in the spent row at ${width}px`).toBe(
            0,
          );

          // Every other row keeps a green bar and no red mark.
          for (const state of ['active', 'nearly_spent', 'issued']) {
            const row = page.locator(
              `tr.entitlement-row[data-state="${state}"]`,
            );
            const colour = await row
              .locator('.meter > i')
              .evaluate((element) => getComputedStyle(element).backgroundColor);
            expect(colour, `${state} bar at ${width}px`).toBe(greenToken);
            const redInRow = await row.evaluate((element, token) => {
              return Array.from(
                element.querySelectorAll<HTMLElement>('*'),
              ).filter((child) => getComputedStyle(child).color === token)
                .length;
            }, redToken);
            expect(redInRow, `no red in the ${state} row at ${width}px`).toBe(
              0,
            );
          }

          // The footer equals the sum of the rows: 34 + 82 + 25 + 0 = 141 of
          // 100 + 100 + 25 + 100 = 325, rounded to 43%.
          const footer = page.locator('.entitlements-section tr.sub');
          await visible(footer, `footer band at ${width}px`);
          const footerText = (await footer.innerText()).replace(/\s+/g, ' ');
          expect(footerText.toLowerCase(), `footer at ${width}px`).toContain(
            'across 4 entitlements',
          );
          expect(footerText, `footer at ${width}px`).toContain(
            '141 / 325 spent',
          );
          expect(footerText, `footer at ${width}px`).toContain('43%');

          expect(failures, `entitlements: no console error or 5xx`).toEqual([]);
        } finally {
          await page.context().close();
        }
      }

      // An empty read keeps the footer absent and says so in words.
      const empty = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: { '/v1/entitlements': [] },
        },
      );
      try {
        await empty.page.getByRole('button', { name: 'Entitlements' }).click();
        await visible(
          empty.page.getByText('No entitlements yet.'),
          'entitlements empty state',
        );
        expect(await empty.page.locator('tr.sub').count()).toBe(0);
        expect(await empty.page.locator('tr.entitlement-row').count()).toBe(0);
      } finally {
        await empty.page.context().close();
      }

      // A failed read reads as itself: one error banner, no rows, no footer.
      const failed = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          notFound: ['/v1/entitlements'],
        },
      );
      try {
        await failed.page.getByRole('button', { name: 'Entitlements' }).click();
        await visible(
          failed.page.locator('.content .error'),
          'entitlements error state',
        );
        expect(await failed.page.locator('tr.entitlement-row').count()).toBe(0);
        expect(await failed.page.locator('tr.sub').count()).toBe(0);
      } finally {
        await failed.page.context().close();
      }
    },
  );

  it(
    'lists projects and scopes every tab to the chosen one',
    { timeout: 180_000 },
    async () => {
      const second = {
        ...project,
        id: 'project_2',
        name: 'Second',
        endpoint_count: 0,
        plan_count: 0,
        item_count: 0,
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: { '/v1/projects': [project, second] },
          written,
          replies: {
            '/v1/projects': { status: 201, body: project },
            '/v1/projects/project_1': { status: 200, body: project },
          },
        },
      );
      try {
        await visible(
          page.getByRole('heading', {
            level: 1,
            name: 'Projects',
            exact: true,
          }),
          'the projects surface after sign-in',
        );
        const rows = page.locator('[data-project-row]');
        await visible(rows.first(), 'project rows');
        expect(await rows.count()).toBe(2);
        const first = (await rows.nth(0).innerText()).toLowerCase();
        expect(first).toContain('default');
        expect(first).toContain('live');
        expect(first).toContain('1');

        // Create and rename are offered, and each sends the name it holds.
        await page.getByRole('button', { name: 'New project' }).click();
        await page.getByLabel('Project name').fill('Billing');
        await page.getByRole('button', { name: 'Save' }).click();
        await page.getByLabel('Project name').waitFor({ state: 'detached' });
        await rows.first().getByRole('button', { name: 'rename' }).click();
        await page.getByLabel('Project name').fill('Primary');
        await page.getByRole('button', { name: 'Save' }).click();
        await page.getByLabel('Project name').waitFor({ state: 'detached' });
        expect(written).toContainEqual({
          path: '/v1/projects',
          method: 'POST',
          body: { name: 'Billing' },
        });
        expect(written).toContainEqual({
          path: '/v1/projects/project_1',
          method: 'PATCH',
          body: { name: 'Primary' },
        });

        const scoped: string[] = [];
        page.on('request', (request) => {
          const url = new URL(request.url());
          if (url.pathname.startsWith('/v1/')) {
            scoped.push(`${url.pathname}${url.search}`);
          }
        });

        // Choosing a row sets the working project and opens Plans.
        await rows.nth(1).click();
        await visible(
          page.getByRole('heading', { level: 1, name: 'Plans', exact: true }),
          'Plans after choosing a project',
        );
        expect(
          scoped.filter((url) => url.startsWith('/v1/plans?')),
          'the plan read is scoped to the chosen project',
        ).toContain('/v1/plans?project_id=project_2');

        const tabs = [
          ['Plans', '/v1/plans?'],
          ['Items', '/v1/items?'],
          ['Orders', '/v1/orders?'],
          ['Claims', '/v1/claims?'],
          ['Entitlements', '/v1/entitlements?'],
          ['Alerts', '/v1/alerts?'],
          ['Audit log', '/v1/audit?'],
          ['Connections', '/v1/connections?'],
        ] as const;
        for (const [tab, read] of tabs) {
          await page.getByRole('button', { name: tab }).click();
          const strip = page.locator('[data-project-strip]').first();
          await visible(strip, `the project strip on ${tab}`);
          expect((await strip.innerText()).toLowerCase()).toContain(
            'project · second',
          );
          expect((await strip.innerText()).toLowerCase()).toContain('live');
          const urls = scoped.filter((url) => url.startsWith(read));
          expect(
            urls.some(
              (url) =>
                new URLSearchParams(url.split('?')[1]).get('project_id') ===
                'project_2',
            ),
            `${tab} reads with the chosen project`,
          ).toBe(true);
          if (tab === 'Connections') {
            await visible(
              page.getByText('provider accounts · creator-wide'),
              'the creator-wide provider label',
            );
            await visible(
              page.getByText('acct_demo_1', { exact: true }),
              'the creator-wide provider connection',
            );
            await visible(
              page.locator('[data-connections="creator"] tbody td').nth(1),
              "the project's creator endpoint",
            );
          }
        }

        // The quiet change control returns to the Projects list.
        await page.locator('[data-project-strip] button').first().click();
        await visible(
          page.getByRole('heading', {
            level: 1,
            name: 'Projects',
            exact: true,
          }),
          'Projects after change',
        );

        expect(failures, 'projects: no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }

      // The phone renders projects as cards, not a 560px table in a scroller.
      const phone = await openPage(
        browser!,
        390,
        origin,
        '/',
        'no-preference',
        {
          overrides: { '/v1/projects': [project, second] },
        },
      );
      try {
        await visible(
          phone.page.locator('[data-project-row]').first(),
          'project cards on a phone',
        );
        const overflow = await phone.page.evaluate(() => {
          const table = document.querySelector('.projects-table');
          const wrap = table?.closest('.table-wrap');
          return wrap ? wrap.scrollWidth - wrap.clientWidth : 0;
        });
        expect(
          overflow,
          'the projects list does not scroll sideways',
        ).toBeLessThanOrEqual(1);
        const pick = await phone.page
          .locator('button.project-pick')
          .first()
          .boundingBox();
        expect(
          pick!.height,
          'the phone project name meets 44px',
        ).toBeGreaterThanOrEqual(44);
      } finally {
        await phone.page.context().close();
      }
    },
  );

  it(
    'edits a project option and shows it in the plan editor',
    { timeout: 120_000 },
    async () => {
      const options = {
        currencies: ['USD'],
        quota_units: ['credits'],
        validity_presets: [2_592_000],
        operation_names: ['generate'],
        updated_at: fixtureTime,
      };
      const optionsPath = `/v1/projects/${project.id}/offer-options`;
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        { written, overrides: { [optionsPath]: options, '/v1/plans': [plan] } },
      );
      try {
        await page.getByRole('button', { name: 'Plans' }).click();
        await visible(page.locator('[data-plan-row]').first(), 'the plan list');
        await page
          .getByRole('button', { name: 'Configure offer options' })
          .click();
        await visible(
          page.getByRole('heading', { name: 'Offer options', exact: true }),
          'the offer options editor',
        );

        const currencies = page
          .locator('fieldset.option-group')
          .filter({ hasText: 'Currencies' });
        await currencies.getByPlaceholder('USD').fill('JPY');
        await currencies.getByRole('button', { name: 'add' }).click();
        expect(await currencies.innerText()).toContain('JPY');

        // The read after the save reflects what the creator just wrote.
        options.currencies = ['USD', 'JPY'];
        await page.getByRole('button', { name: 'Save options' }).click();
        await visible(
          page.getByRole('heading', { name: 'Plans', exact: true }),
          'the plan list after saving options',
        );
        expect(written).toContainEqual({
          path: optionsPath,
          method: 'PUT',
          body: {
            currencies: ['USD', 'JPY'],
            quota_units: ['credits'],
            validity_presets: [2_592_000],
            operation_names: ['generate'],
          },
        });

        // The editor takes the pick list from the saved project option.
        await page.getByRole('button', { name: 'New version' }).click();
        await visible(
          page.getByRole('heading', { name: /New version of Starter/ }),
          'the plan editor',
        );
        expect(
          await page
            .locator('.plan-editor label')
            .filter({ hasText: 'Currency' })
            .locator('select')
            .innerText(),
        ).toContain('JPY');
        expect(failures, 'offer options: no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'opens a plan detail and uses pick lists in the editor',
    { timeout: 120_000 },
    async () => {
      const otherPlanItem = {
        ...item,
        id: 'item_other_plan',
        slug: 'team-item',
        plan_version_id: 'plan_version_team',
        display_metadata: { name: 'Team item' },
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        { overrides: { '/v1/items': [item, otherPlanItem] } },
      );
      try {
        await page.getByRole('button', { name: 'Plans' }).click();
        const row = page.locator('[data-plan-row]').first();
        await visible(row, 'the plan row');
        await row.getByRole('button', { name: 'Starter' }).click();
        const detail = page.locator('[data-plan-detail="Starter"]');
        await visible(detail, 'the plan detail');
        expect(new URL(page.url()).pathname).toBe('/plans/Starter');
        expect((await detail.innerText()).toLowerCase()).toContain(
          'version history',
        );
        expect(await detail.locator('tbody tr').count()).toBeGreaterThan(0);
        const planItems = detail.locator('.plan-items');
        await visible(planItems, 'the items that use the plan');
        expect(await planItems.locator('li').count()).toBe(1);
        const planItemsText = (await planItems.innerText()).toLowerCase();
        expect(planItemsText).toContain('demo-item');
        expect(planItemsText).toContain('v1');
        expect(
          planItemsText,
          'an item on another plan version is excluded',
        ).not.toContain('team-item');

        await detail.getByRole('button', { name: 'New version' }).click();
        await visible(
          page.getByRole('heading', { name: /New version of Starter/ }),
          'the plan editor',
        );
        // Every few-choice value is a pick list; only the name is typed.
        for (const label of ['Currency', 'Quota unit', 'Validity']) {
          const field = page
            .locator('.plan-editor label')
            .filter({ hasText: label })
            .locator('select');
          expect(
            await field.evaluate((element) => element.tagName),
            `${label} is a pick list`,
          ).toBe('SELECT');
        }
        expect(
          await page
            .locator('.plan-editor .operation-row select')
            .first()
            .evaluate((element) => element.tagName),
        ).toBe('SELECT');
        expect(await page.getByLabel('Plan name').isDisabled()).toBe(true);
        expect(failures, 'plan detail: no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    "links an item's references and opens a private preview",
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/items/item_1',
        'no-preference',
        { written },
      );
      try {
        const detail = page.locator('[data-item-detail="demo-item"]');
        await visible(detail, 'the item detail');
        const references = (await detail.locator('.reference-list').innerText())
          .replace(/\s+/g, ' ')
          .toLowerCase();
        expect(references).toContain('plan version');
        expect(references).toContain('starter v1');
        expect(references).toContain('stripe · acct_demo_1');
        expect(references).toContain('creator.example');

        // The preview mounts the buyer view and writes nothing.
        await detail
          .getByRole('button', { name: 'Preview', exact: true })
          .click();
        const preview = page.getByRole('dialog');
        await visible(preview, 'the buyer preview');
        expect((await preview.innerText()).toLowerCase()).toContain(
          'buyer preview',
        );
        expect(
          await preview.getByRole('heading', { name: 'Demo item' }).count(),
        ).toBe(1);
        expect(
          await preview.getByRole('button', { name: 'Buy now' }).isDisabled(),
        ).toBe(true);
        expect(written, 'the preview posts nothing').toEqual([]);
        await page.getByRole('button', { name: 'Close buyer preview' }).click();
        await page.getByRole('dialog').waitFor({ state: 'detached' });

        // The plan reference opens the plan detail; the others name the page
        // that owns them.
        await page.getByRole('button', { name: 'Starter v1' }).click();
        await visible(
          page.locator('[data-plan-detail="Starter"]'),
          'the plan detail from the item reference',
        );
        expect(failures, 'item references: no console error or 5xx').toEqual(
          [],
        );
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'lets a pending connection sell and blocks only a refused one',
    { timeout: 240_000 },
    async () => {
      const pending = {
        ...connections,
        provider_connections: [
          {
            ...connections.provider_connections[0]!,
            verification_state: 'pending',
          },
        ],
      };
      const refused = {
        ...connections,
        provider_connections: [
          {
            ...connections.provider_connections[0]!,
            verification_state: 'invalid',
          },
        ],
      };

      for (const width of [1280, 390]) {
        for (const [name, path] of [
          ['today', '/'],
          ['offers', '/items'],
          ['offer-detail', '/items/item_1'],
        ] as const) {
          const { page, failures } = await openPage(
            browser!,
            width,
            origin,
            path,
            'no-preference',
            { overrides: { '/v1/connections': pending } },
          );
          try {
            expect(
              await page.locator('.payment-warning').count(),
              `no payment warning on ${name} at ${width}px`,
            ).toBe(0);

            if (name === 'offers') {
              const state = page.locator('.offer-table [data-status]');
              await visible(state.first(), 'the offer state word');
              expect(
                (await state.first().innerText()).trim().toLowerCase(),
              ).toBe('live');
              expect(
                await page
                  .getByRole('button', { name: 'Copy buy link' })
                  .count(),
              ).toBe(1);
              expect(
                await page
                  .locator('.offer-table')
                  .getByRole('button', { name: 'Preview', exact: true })
                  .count(),
              ).toBe(1);
              const listOverflow = await page.evaluate(() => {
                const table = document.querySelector('.offer-table');
                const wrap = table?.closest('.table-wrap');
                return wrap ? wrap.scrollWidth - wrap.clientWidth : 0;
              });
              expect(
                listOverflow,
                'the offer list does not scroll sideways',
              ).toBeLessThanOrEqual(1);
            }

            if (name === 'offer-detail') {
              const state = page.locator('.detail-view [data-status]');
              await visible(state, 'the offer state word');
              expect((await state.innerText()).trim().toLowerCase()).toBe(
                'live',
              );
              expect(
                await page
                  .getByRole('button', { name: 'Copy buy link' })
                  .count(),
              ).toBe(1);
              expect(
                await page
                  .getByRole('button', { name: 'Preview', exact: true })
                  .count(),
              ).toBe(1);
              expect(
                (await page.locator('.buy-link-url').innerText()).trim(),
              ).toMatch(/\/buy\/demo-item$/);
              if (width === 390) {
                const back = await page.locator('.back-link').boundingBox();
                expect(
                  back!.height,
                  'the phone back control meets 44px',
                ).toBeGreaterThanOrEqual(44);
              }
            }

            await page.screenshot({
              path: join(screenshotDir, `${width}-pending-${name}.png`),
              fullPage: true,
            });
            expect(failures, `${name} at ${width}px: no console error`).toEqual(
              [],
            );
          } finally {
            await page.context().close();
          }
        }
      }

      for (const width of [1280, 390]) {
        const red = await openPage(
          browser!,
          width,
          origin,
          '/items',
          'no-preference',
          { overrides: { '/v1/connections': refused } },
        );
        try {
          const warning = red.page.locator('.payment-warning-seller');
          await visible(warning, `the refused checkout warning at ${width}px`);
          expect(await red.page.locator('.payment-warning').count()).toBe(1);
          expect(
            await warning
              .getByRole('heading', { name: 'Checkout is refused' })
              .count(),
          ).toBe(1);
          expect(
            await warning
              .getByRole('button', { name: 'Open Connections' })
              .count(),
          ).toBe(1);
          const state = red.page.locator('.offer-table [data-status]');
          await visible(state.first(), 'the refused offer state word');
          expect((await state.first().innerText()).trim().toLowerCase()).toBe(
            'needs attention',
          );
          await red.page.screenshot({
            path: join(screenshotDir, `${width}-invalid-offers.png`),
            fullPage: true,
          });
          expect(
            red.failures,
            `refused at ${width}px: no console error`,
          ).toEqual([]);
        } finally {
          await red.page.context().close();
        }
      }

      const alerts = await openPage(
        browser!,
        1280,
        origin,
        '/alerts',
        'no-preference',
        { overrides: { '/v1/alerts': { alerts: [] } } },
      );
      try {
        await visible(
          alerts.page.getByText(
            'No alerts. No action from you or Hummingbird.',
          ),
          'the empty alerts copy',
        );
      } finally {
        await alerts.page.context().close();
      }

      const claims = await openPage(
        browser!,
        1280,
        origin,
        '/claims',
        'no-preference',
        { overrides: { '/v1/claims': [issuedClaim] } },
      );
      try {
        const total = claims.page.locator('.ledger-total');
        // The total renders at 0 before the read resolves; wait for the count
        // itself, not just the element, or the assertion races the fetch.
        await visible(
          claims.page.locator('.ledger-total', {
            hasText: /1 claim · 1 unused/,
          }),
          'the claim count',
        );
        expect((await total.innerText()).replace(/\s+/g, ' ')).toContain(
          '1 claim · 1 unused',
        );
      } finally {
        await claims.page.context().close();
      }
    },
  );

  it(
    'groups the project tabs and disables them until a project is chosen',
    { timeout: 120_000 },
    async () => {
      const empty = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        { overrides: { '/v1/projects': [] } },
      );
      try {
        await visible(
          empty.page.locator('.projects-empty'),
          'Projects with no project',
        );
        const labels = (
          await empty.page.locator('.tab .tab-label').allInnerTexts()
        ).map((label) => label.trim());
        expect(labels).toEqual([
          'Projects',
          'Connections',
          'Plans',
          'Items',
          'Orders',
          'Claims',
          'Coupons',
          'Entitlements',
          'Alerts',
          'Audit log',
        ]);
        expect(
          await empty.page.locator('.rail-cut, .rail-group').count(),
          'the group rule sits between Connections and Plans',
        ).toBe(2);
        expect(
          (await empty.page.locator('.rail-group').innerText()).toLowerCase(),
        ).toContain('in a project');
        expect(
          (await empty.page.locator('.rail-chip').innerText()).toLowerCase(),
        ).toBe('needs a project');

        for (const tab of [
          'Plans',
          'Items',
          'Orders',
          'Claims',
          'Coupons',
          'Entitlements',
          'Alerts',
          'Audit log',
        ]) {
          const button = empty.page.getByRole('button', {
            name: `${tab} needs a project`,
            exact: true,
          });
          expect(
            await button.getAttribute('aria-disabled'),
            `${tab} is disabled`,
          ).toBe('true');
        }
        // A gated tab does not move the page. Playwright refuses to click an
        // aria-disabled button, so dispatch the DOM click the rail guards.
        await empty.page
          .getByRole('button', { name: 'Plans needs a project', exact: true })
          .evaluate((element) => (element as HTMLElement).click());
        await visible(
          empty.page.locator('.projects-empty'),
          'Projects after a gated click',
        );
        expect(empty.failures, 'gated rail: no console error or 5xx').toEqual(
          [],
        );
      } finally {
        await empty.page.context().close();
      }

      const loaded = await openPage(browser!, 1280, origin, '/');
      try {
        await visible(
          loaded.page.getByRole('heading', {
            level: 1,
            name: 'Projects',
            exact: true,
          }),
          'Projects with a project',
        );
        expect(await loaded.page.locator('.rail-chip').count()).toBe(0);
        expect(
          await loaded.page
            .getByRole('button', { name: 'Plans', exact: true })
            .getAttribute('aria-disabled'),
        ).toBeNull();
        await loaded.page.getByRole('button', { name: 'Plans' }).click();
        await visible(
          loaded.page.getByRole('heading', {
            level: 1,
            name: 'Plans',
            exact: true,
          }),
          'Plans once a project is chosen',
        );
        expect(loaded.failures, 'open rail: no console error or 5xx').toEqual(
          [],
        );
      } finally {
        await loaded.page.context().close();
      }
    },
  );
});
