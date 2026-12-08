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
  '/v1/offers': {
    plan,
    item: { ...item, id: 'item_2', slug: 'starter-pack', published_at: null },
  },
  '/v1/connections': connections,
  '/v1/keys': {
    keys: [
      { id: 'key_active_1', created_at: fixtureTime, revoked_at: null },
      { id: 'key_revoked_1', created_at: fixtureTime, revoked_at: fixtureTime },
    ],
  },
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
    provider: item.provider,
    endpoint_url: item.endpoint_url,
    seller_name: 'Willow Labs',
    operations: { classify: 1 },
    purchasable: true,
  },
  '/v1/public/purchase': {
    payment_status: 'paid',
    fulfillment_status: 'fulfilled',
    claim_code: 'CLAIM-ABCD1234',
    order_id: order.id,
    offer_name: item.display_metadata.name,
    provider: item.provider,
    endpoint_url: item.endpoint_url,
    price_minor: order.price_minor,
    currency: order.currency,
    quota: order.quota,
    quota_unit: order.quota_unit,
    validity_seconds: order.validity_seconds,
    created_at: fixtureTime,
    claimed_at: null,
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
    name: 'today',
    path: '/',
    heading: 'Today',
    level: 1,
    content: '.numbers',
  },
  {
    name: 'offers',
    path: '/offers',
    heading: 'Offers',
    level: 1,
    content: '[data-offer-row]',
  },
  {
    name: 'offer-detail',
    path: `/offers/${item.id}`,
    heading: 'Demo item',
    level: 1,
    content: '[data-price-versions]',
  },
  {
    name: 'offer-editor',
    path: '/offers',
    heading: 'New offer',
    level: 2,
    content: 'form.form',
    action: async (page) => {
      await page.getByRole('button', { name: 'New offer' }).click();
    },
  },
  {
    name: 'plans',
    path: '/offers/plans',
    heading: 'Plans',
    level: 2,
    content: '[data-plan-row]',
  },
  {
    name: 'coupons',
    path: '/offers/coupons',
    heading: 'Coupons',
    level: 2,
    content: 'table tbody tr',
  },
  {
    name: 'coupons-form',
    path: '/offers/coupons',
    heading: 'New coupon',
    level: 2,
    content: 'form.form',
    action: async (page) => {
      await page.getByRole('button', { name: 'New coupon' }).click();
    },
  },
  {
    name: 'sales',
    path: '/sales',
    heading: 'Sales',
    level: 1,
    content: 'tr.ledger-row',
  },
  {
    name: 'access',
    path: '/access',
    heading: 'Access',
    level: 1,
    content: '[data-entitlement-row], table tbody tr',
  },
  {
    name: 'claims',
    path: '/access/claims',
    heading: 'Claims',
    level: 2,
    content: 'table tbody tr.claim-row',
  },
  {
    name: 'shop',
    path: '/shop',
    heading: 'Shop',
    level: 1,
    content: '[data-connections="creator"] tbody tr, .provider-card',
  },
  {
    // The store is served under /store on this host and renders the shop page.
    name: 'store',
    path: '/store',
    heading: 'Shop',
    level: 1,
    content: '[data-connections="creator"] tbody tr, .provider-card',
  },
  {
    name: 'alerts',
    path: '/alerts',
    heading: 'Alerts',
    level: 1,
    content: '.alert-card',
  },
  {
    name: 'audit',
    path: '/audit',
    heading: 'Audit log',
    level: 1,
    content: 'table tbody tr',
  },
  {
    name: 'settings',
    path: '/settings',
    heading: 'Project settings',
    level: 1,
    content: '[data-settings="keys"], [data-settings="guide"]',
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
    heading: 'Payment received.',
    level: 1,
    content: '[data-receipt-claim]',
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

async function openSection(page: Page, name: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  const tabs =
    width <= 900 ? page.locator('.mobile-tabs') : page.locator('.destinations');
  await tabs.getByRole('button', { name }).first().click();
}

async function openOffers(
  page: Page,
  view: 'Plans' | 'Coupons',
): Promise<void> {
  await openSection(page, 'Offers');
  await page.getByRole('tab', { name: view, exact: true }).click();
}

async function openAccess(
  page: Page,
  view: 'Claims' | 'Entitlements',
): Promise<void> {
  await openSection(page, 'Access');
  await page.getByRole('tab', { name: view, exact: true }).click();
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
      // A key is issued once and shown once; the harness keeps it out of any
      // later read, the way the API does.
      if (pathname === '/v1/keys' && method === 'POST') {
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            key_id: 'key_new_1',
            api_key: 'fm_creator_key_shown_once',
          }),
        });
        return;
      }
      if (pathname.startsWith('/v1/keys/') && method === 'DELETE') {
        await route.fulfill({ status: 204 });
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

            if (!['buy', 'purchase', 'recover'].includes(testCase.name)) {
              const small = await page.evaluate(() => {
                const hits: {
                  text: string;
                  size: string;
                  className: string;
                }[] = [];
                const walker = document.createTreeWalker(
                  document.querySelector('.app') ?? document.body,
                  NodeFilter.SHOW_TEXT,
                );
                while (walker.nextNode()) {
                  const node = walker.currentNode;
                  const text = node.textContent?.trim() ?? '';
                  const element = node.parentElement;
                  if (!text || !element) continue;
                  if (element.closest('[aria-hidden="true"], .sr-only'))
                    continue;
                  const box = element.getBoundingClientRect();
                  if (box.width === 0 || box.height === 0) continue;
                  const size = parseFloat(getComputedStyle(element).fontSize);
                  if (size > 0 && size < 11) {
                    hits.push({
                      text: text.slice(0, 40),
                      size: getComputedStyle(element).fontSize,
                      className: element.className || element.tagName,
                    });
                  }
                }
                return hits;
              });
              expect(small, `${label}: no text below 11px`).toEqual([]);
            }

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
    'shows exactly five destinations in order, with the account foot',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(browser!, 1280, origin, '/');
      try {
        const rail = page.getByRole('navigation', { name: 'Console' }).first();
        await visible(rail, 'rail');
        const labels = await rail.locator('.tab-label').allInnerTexts();
        expect(labels).toEqual(['Today', 'Offers', 'Sales', 'Access', 'Shop']);

        const dots = await rail
          .locator('.tab')
          .evaluateAll((rows) => rows.map((row) => row.className));
        expect(dots[0]).toContain('active');

        const foot = page.locator('.railfoot');
        expect(await foot.getByRole('button').allInnerTexts()).toEqual([
          'Alerts',
          'Audit log',
          'Project settings',
          'Notification email',
          'Sign out',
        ]);
        expect(await page.locator('.rail [role="tab"]').count()).toBe(0);
        expect(await page.locator('.project-caption').innerText()).toContain(
          'change',
        );
        expect(failures, 'shell: no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'selects a destination with an ink rule, band tint and 16 px icons',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
      );
      try {
        const active = page.locator('.destinations .tab.active');
        await visible(active, 'selected destination');
        await page.waitForTimeout(200);

        expect(await active.getAttribute('aria-current')).toBe('page');
        const style = await active.evaluate((element) => {
          const computed = getComputedStyle(element);
          return {
            borderLeftWidth: computed.borderLeftWidth,
            borderLeftColor: computed.borderLeftColor,
            background: computed.backgroundColor,
            height: computed.height,
          };
        });
        expect(style.borderLeftWidth).toBe('2px');
        expect(style.borderLeftColor).toBe('rgb(21, 19, 15)');
        expect(style.background).toBe('rgb(239, 235, 222)');
        expect(style.height).toBe('40px');

        const icons = await page
          .locator('.destinations .tab svg')
          .evaluateAll((nodes) =>
            nodes.map((node) => ({
              width: node.getAttribute('width'),
              height: node.getAttribute('height'),
              stroke: node.getAttribute('stroke-width'),
              hidden: node.getAttribute('aria-hidden'),
            })),
          );
        expect(icons).toHaveLength(5);
        for (const icon of icons) {
          expect(icon.width).toBe('16');
          expect(icon.height).toBe('16');
          expect(icon.stroke).toBe('1.25');
          expect(icon.hidden).toBe('true');
        }

        // At 390 the rail is gone and the five destinations are a fixed bar.
        const mobile = await openPage(browser!, 390, origin, '/sales');
        try {
          await visible(mobile.page.locator('.mobile-tabs'), 'mobile tabs');
          const tabs = await mobile.page
            .locator('.mobile-tabs .tab-label')
            .allInnerTexts();
          expect(tabs).toEqual(['Today', 'Offers', 'Sales', 'Access', 'Shop']);
          expect(
            await mobile.page
              .locator('.mobile-tabs')
              .evaluate((element) => getComputedStyle(element).position),
          ).toBe('fixed');
          expect(
            await mobile.page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
          ).toBeLessThanOrEqual(1);
          expect(mobile.failures, 'mobile shell: no console error').toEqual([]);
        } finally {
          await mobile.page.context().close();
        }

        expect(failures, 'rail: no console error or 5xx').toEqual([]);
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
        await openSection(page, 'Offers');
        await page.getByRole('button', { name: 'Demo item' }).click();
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
    'creates an offer on an existing plan without creating a plan',
    { timeout: 120_000 },
    async () => {
      const proPlan = {
        ...plan,
        id: 'plan_version_pro',
        name: 'Pro',
        price_minor: 5000,
        quota: 500,
        items: 0,
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const createdItem = {
        ...item,
        id: 'item_pro',
        slug: 'pro-pack',
        plan_version_id: proPlan.id,
        published_at: null,
        display_metadata: { ...item.display_metadata, name: 'Pro pack' },
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/plans': [plan, proPlan],
            '/v1/items': [],
          },
          replies: {
            '/v1/items': { status: 201, body: createdItem },
          },
          written,
        },
      );
      try {
        await openSection(page, 'Offers');
        await page.getByRole('button', { name: 'New offer' }).click();
        await visible(
          page.getByRole('heading', { level: 2, name: 'New offer' }),
          'offer wizard',
        );

        await page.getByLabel('Plan source').selectOption('existing');
        const select = page.getByLabel('Existing plan', { exact: true });
        const options = await select.locator('option').allTextContents();
        expect(options).toHaveLength(2);
        expect(options[0]).toContain('Pro · v1');
        expect(options[0]).toContain('50.00');
        expect(options[0]).toContain('500');
        expect(options[0]).toContain('current');
        expect(options[1]).toContain('Starter · v1');

        await select.selectOption(proPlan.id);
        await page.getByLabel('Slug').fill('pro-pack');
        await page.getByLabel('Product reference').fill('prod_pro_1');
        await page.getByLabel('Name', { exact: true }).fill('Pro pack');
        await page.getByLabel('Image URL').fill(onePixelGif);
        await page.getByRole('button', { name: 'Create offer' }).click();

        await visible(
          page.getByRole('heading', { level: 2, name: 'Offer created' }),
          'offer created',
        );
        const create = written.find(
          (entry) => entry.path === '/v1/items' && entry.method === 'POST',
        );
        expect(create?.body).toMatchObject({
          project_id: project.id,
          plan_version_id: proPlan.id,
          slug: 'pro-pack',
        });
        expect(written.some((entry) => entry.path === '/v1/offers')).toBe(
          false,
        );
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'creates a new plan and its item through one offer write',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        { overrides: { '/v1/items': [] }, written },
      );
      try {
        await openSection(page, 'Offers');
        await page.getByRole('button', { name: 'New offer' }).click();
        await visible(
          page.getByRole('heading', { level: 2, name: 'New offer' }),
          'offer wizard',
        );

        expect(await page.getByLabel('Plan source').inputValue()).toBe('new');
        await page.getByLabel('Plan name').fill('Growth');
        await page.getByLabel('Price').fill('9.00');
        await page.getByLabel('Slug').fill('growth-pack');
        await page.getByLabel('Product reference').fill('prod_growth_1');
        await page.getByLabel('Name', { exact: true }).fill('Growth pack');
        await page.getByLabel('Image URL').fill(onePixelGif);
        await page.getByRole('button', { name: 'Create offer' }).click();

        await visible(
          page.getByRole('heading', { level: 2, name: 'Offer created' }),
          'offer created',
        );
        const create = written.find((entry) => entry.path === '/v1/offers');
        expect(create?.body).toMatchObject({
          project_id: project.id,
          plan: { name: 'Growth', price_minor: 900 },
          item: { slug: 'growth-pack' },
        });
        expect(
          written.some(
            (entry) => entry.path === '/v1/items' && entry.method === 'POST',
          ),
        ).toBe(false);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'lists another plan in the item editor and saves the switch',
    { timeout: 120_000 },
    async () => {
      const proPlan = {
        ...plan,
        id: 'plan_version_pro',
        name: 'Pro',
        price_minor: 5000,
        quota: 500,
        items: 0,
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: {
            '/v1/plans': [plan, proPlan],
            '/v1/items': [item],
            [`/v1/items/${item.id}`]: item,
          },
          written,
        },
      );
      try {
        await openSection(page, 'Offers');
        await page.getByRole('button', { name: 'Demo item' }).click();
        await page.getByRole('button', { name: 'Edit' }).click();
        await visible(
          page.getByRole('heading', { level: 2, name: 'Edit demo-item' }),
          'item editor',
        );

        const select = page.getByLabel('Plan version', { exact: true });
        const groups = await select
          .locator('optgroup')
          .evaluateAll((nodes) =>
            nodes.map((node) => node.getAttribute('label')),
          );
        expect(groups).toEqual(['Pro', 'Starter']);
        const options = await select.locator('option').allTextContents();
        expect(options.some((text) => text.includes('Pro v1'))).toBe(true);

        await select.selectOption(proPlan.id);
        await page.getByRole('button', { name: 'Save changes' }).click();
        await visible(
          page.getByText(
            'The new version needs its provider price acknowledged before the item can sell.',
            { exact: true },
          ),
          'provider price note',
        );
        await page.getByRole('button', { name: 'Confirm repoint' }).click();
        await page
          .getByRole('heading', { name: 'Edit demo-item' })
          .waitFor({ state: 'hidden' });

        const update = written.find(
          (entry) =>
            entry.path === `/v1/items/${item.id}` && entry.method === 'PATCH',
        );
        expect(update?.body).toMatchObject({ plan_version_id: proPlan.id });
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
          await openOffers(page, 'Plans');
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
        '/offers/plans/Starter',
      );
      try {
        // A cold load of a detail path opens the plan detail.
        await visible(
          page.locator('[data-plan-detail="Starter"]'),
          'plan detail from a cold URL',
        );
        expect(new URL(page.url()).pathname).toBe('/offers/plans/Starter');

        await page.getByRole('button', { name: '← plans' }).click();
        await visible(page.locator('[data-plan-row]').first(), 'plan list');
        expect(new URL(page.url()).pathname).toBe('/offers/plans');

        await page.goBack();
        await visible(
          page.locator('[data-plan-detail="Starter"]'),
          'plan detail after browser back',
        );
        expect(new URL(page.url()).pathname).toBe('/offers/plans/Starter');

        // An item detail is a route too, and its back control names the list.
        await openSection(page, 'Offers');
        await page.getByRole('button', { name: 'Demo item' }).click();
        await visible(
          page.locator('[data-item-detail="demo-item"]'),
          'item detail',
        );
        expect(new URL(page.url()).pathname).toBe('/offers/item_1');
        await page.getByRole('button', { name: '← Offers' }).click();
        await visible(
          page.locator('table').getByText('demo-item'),
          'item list after back',
        );
        expect(new URL(page.url()).pathname).toBe('/offers');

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
        await openSection(page, 'Sales');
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
              document.querySelector('.card, .receipt, button')!,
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

        // §5 — every number is mono and tabular; headings are sentence case.
        const numeric = await page
          .locator('td.sale-amount')
          .first()
          .evaluate((cell) => getComputedStyle(cell).fontFamily);
        expect(numeric.toLowerCase()).toContain('mono');
        const transform = await page
          .getByRole('heading', { level: 1, name: 'Sales', exact: true })
          .evaluate((heading) => getComputedStyle(heading).textTransform);
        expect(transform).not.toBe('uppercase');

        // §4/§9 — status is a word, never colour alone.
        const statusText = await page.locator('td .status').first().innerText();
        expect(statusText.trim().length).toBeGreaterThan(0);
        // Build notes and watermarks stay off the product screens.
        expect(await page.locator('.content > .ghost').count()).toBe(0);
        await openOffers(page, 'Plans');
        expect(await page.locator('.content > .ghost').count()).toBe(0);
        await openSection(page, 'Sales');
        expect(await page.locator('.content > .ghost').count()).toBe(0);

        // §11 — keyboard focus paints a 2 px blue outline at a 3 px offset.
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
        expect(focus.offset).toBe('3px');

        expect(failures, 'tokens: no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }

      // §10 — reduced motion stops presence and caps travel at a 120 ms crossfade.
      const reduced = await openPage(browser!, 390, origin, '/', 'reduce');
      try {
        await openSection(reduced.page, 'Sales');
        await visible(
          reduced.page.locator('tr.ledger-row').first(),
          'reduced-motion ledger row',
        );
        const motion = await reduced.page.evaluate(() => {
          const row = document.querySelector('tr.ledger-row');
          return {
            row: row ? getComputedStyle(row).animationDuration : '',
          };
        });
        expect(parseFloat(motion.row)).toBeLessThanOrEqual(0.13);
      } finally {
        await reduced.page.context().close();
      }

      // §9/§7 — the one-order receipt is paper, stamped, and as wide as a phone.
      const slip = await openPage(browser!, 390, origin, '/purchase');
      try {
        await visible(slip.page.locator('[data-receipt]'), 'purchase receipt');
        expect(
          (await slip.page.locator('.receipt-stamp').innerText())
            .trim()
            .toLowerCase(),
        ).toMatch(/^paid · /);
        expect(await slip.page.locator('.receipt-code').innerText()).toBe(
          'CLAIM-ABCD1234',
        );
        expect(
          await slip.page.locator('.receipt-facts').first().innerText(),
        ).toContain('Demo item');
        const overflow = await slip.page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow).toBeLessThanOrEqual(1);
        expect(slip.failures, 'receipt: no console error or 5xx').toEqual([]);
      } finally {
        await slip.page.context().close();
      }
    },
  );

  it(
    'every control renders the §9.1 shell and its states',
    { timeout: 180_000 },
    async () => {
      const { page, failures } = await openPage(browser!, 1280, origin, '/');
      try {
        await openSection(page, 'Offers');
        await openOffers(page, 'Plans');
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
        expect(rest.height).toBe('40px');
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
        expect(focus.offset).toBe('3px');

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

        await openSection(page, 'Offers');

        // The trailing action sits right: the offers toolbar spreads, and the
        // action ends where the toolbar ends.
        const actionBox = await page
          .locator('.offers-head > button')
          .last()
          .boundingBox();
        const headBox = await page
          .locator('.offers-head')
          .first()
          .boundingBox();
        expect(
          Math.abs(
            headBox!.x + headBox!.width - (actionBox!.x + actionBox!.width),
          ),
          'trailing action ends at the toolbar edge',
        ).toBeLessThanOrEqual(2);

        await page.getByRole('button', { name: 'New offer' }).click();

        // The form title starts at the card's content edge, never pushed right.
        const card = await page
          .locator('form.card')
          .first()
          .evaluate((element) => ({
            x: element.getBoundingClientRect().x,
            padLeft: parseFloat(getComputedStyle(element).paddingLeft),
          }));
        const titleBox = await page
          .locator('form.card h2')
          .first()
          .boundingBox();
        expect(
          titleBox!.x - card.x - card.padLeft,
          'title stays flush left inside the card',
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
        await page.getByRole('button', { name: 'Cancel' }).click();
        await page.getByRole('button', { name: 'Demo item' }).first().click();
        await visible(page.locator('[data-item-detail]'), 'item detail');
        await page.getByRole('button', { name: 'Edit', exact: true }).click();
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
    'shows each item the fee for its own provider when two are connected',
    { timeout: 180_000 },
    async () => {
      const stripeItem = { ...item, id: 'item_stripe', slug: 'stripe-item' };
      const paddleItem = {
        ...item,
        id: 'item_paddle',
        slug: 'paddle-item',
        provider: 'paddle',
        provider_connection_id: 'provider_connection_paddle',
      };
      const paypalItem = {
        ...item,
        id: 'item_paypal',
        slug: 'paypal-item',
        provider: 'paypal',
        provider_connection_id: 'provider_connection_paypal',
      };
      const overrides = {
        '/v1/items': [stripeItem, paddleItem, paypalItem],
        '/v1/connections': {
          ...connections,
          provider_connections: [
            connections.provider_connections[0]!,
            {
              id: 'provider_connection_paddle',
              provider: 'paddle',
              provider_account_id: 'seller_demo_1',
              checkout_url: 'https://creator.example/checkout',
              verification_state: 'verified',
              retired_at: null,
              created_at: fixtureTime,
            },
          ],
        },
        '/v1/provider-fees': {
          ...providerFees,
          quotes: [
            providerFees.quotes[0]!,
            {
              ...providerFees.quotes[0]!,
              provider: 'paddle',
              fee_minor: 150,
              net_minor: 1850,
              effective_bps: 750,
              suggested: false,
            },
          ],
        },
      };

      async function feeText(
        id: string,
        slug: string,
        expected: string,
      ): Promise<string> {
        const { page, failures } = await openPage(
          browser!,
          1280,
          origin,
          `/offers/${id}`,
          'no-preference',
          { overrides },
        );
        try {
          const block = page.locator(
            `[data-item-detail="${slug}"] [data-what-you-receive]`,
          );
          await visible(block, `${slug} fee block`);
          await expect
            .poll(() => block.innerText(), { timeout: 15_000 })
            .toContain(expected);
          const text = await block.innerText();
          expect(failures, `${slug}: no console error or 5xx`).toEqual([]);
          return text;
        } finally {
          await page.context().close();
        }
      }

      const stripeText = await feeText(
        'item_stripe',
        'stripe-item',
        'Stripe keeps $0.88',
      );
      expect(stripeText).toContain('Stripe keeps $0.88');
      expect(stripeText).toContain('You receive $19.12');
      expect(stripeText).not.toContain('Paddle keeps');

      const paddleText = await feeText(
        'item_paddle',
        'paddle-item',
        'Paddle keeps $1.50',
      );
      expect(paddleText).toContain('Paddle keeps $1.50');
      expect(paddleText).toContain('You receive $18.50');
      expect(paddleText).not.toContain('Stripe keeps');

      const paypalText = await feeText(
        'item_paypal',
        'paypal-item',
        'Fees are not available right now.',
      );
      expect(paypalText).toContain('Fees are not available right now.');
    },
  );

  it(
    'puts the four Today figures in order with one warning and the buy link',
    { timeout: 180_000 },
    async () => {
      const paidToday = {
        ...order,
        id: 'order_today',
        created_at: new Date().toISOString(),
      };
      const pendingToday = {
        ...order,
        id: 'order_pending',
        created_at: new Date().toISOString(),
        payment_status: 'paid',
        fulfillment_status: 'pending_confirmation',
      };
      const awaitingToday = {
        ...order,
        id: 'order_awaiting',
        created_at: new Date().toISOString(),
        payment_status: 'pending',
        fulfillment_status: 'pending',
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
              '/v1/orders': [paidToday, pendingToday, awaitingToday],
            },
          },
        );
        try {
          const numbers = page.locator('.numbers .n');
          await visible(numbers.first(), `Today figures at ${width}px`);
          expect(
            await numbers
              .locator('span')
              .evaluateAll((items) =>
                items.map((item) => item.textContent?.trim() ?? ''),
              ),
          ).toEqual([
            'Paid today',
            'Awaiting payment · 1',
            'Access in use',
            'Orders this week',
          ]);

          expect(await page.locator('.warnbox').count()).toBe(1);
          await visible(
            page.getByRole('heading', {
              name: 'A paid order is waiting for fulfilment',
            }),
            `the one warning at ${width}px`,
          );

          const link = page.locator('.linkfield');
          await visible(link, `buy link at ${width}px`);
          expect(await link.getByRole('button', { name: 'Copy' }).count()).toBe(
            1,
          );
          await visible(
            page.getByRole('heading', { level: 2, name: 'Recent sales' }),
            `recent sales at ${width}px`,
          );
          await visible(
            page.getByText('Access today', { exact: true }),
            `access today at ${width}px`,
          );
          await visible(
            page.getByText('This week', { exact: true }),
            `this week at ${width}px`,
          );

          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
          ).toBeLessThanOrEqual(1);
          await page.screenshot({
            path: join(screenshotDir, `${width}-today.png`),
            fullPage: true,
          });
          expect(failures, `Today at ${width}px: no console error`).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'selects a whole sales row and keeps the inspector fixed',
    { timeout: 180_000 },
    async () => {
      for (const width of [1280, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/sales',
        );
        try {
          const row = page.locator('tr.ledger-row').first();
          await visible(row, `sales row at ${width}px`);
          const ledger = page.locator('table.sales-ledger');
          await row.scrollIntoViewIfNeeded();
          const before = await ledger.boundingBox();
          const scrollBefore = await page.evaluate(() => window.scrollY);
          await row.click();
          const inspector = page.locator('.sales-inspector');
          await visible(inspector, `sales inspector at ${width}px`);
          expect(await row.getAttribute('aria-selected')).toBe('true');
          expect(await row.getAttribute('class')).toContain('is-selected');
          const after = await ledger.boundingBox();
          const scrollAfter = await page.evaluate(() => window.scrollY);
          expect(after).toEqual(before);
          expect(scrollAfter).toBe(scrollBefore);
          expect(
            await inspector.evaluate(
              (element) => getComputedStyle(element).position,
            ),
          ).toBe(width === 1280 ? 'sticky' : 'static');

          // The keyboard selects the same row, and Enter opens it.
          await page.keyboard.press('Escape');
          await row.focus();
          await page.keyboard.press('Enter');
          await visible(inspector, `inspector after Enter at ${width}px`);
          expect(await row.getAttribute('aria-selected')).toBe('true');

          await page.screenshot({
            path: join(screenshotDir, `${width}-sales-inspector.png`),
            fullPage: true,
          });
          expect(failures, `Sales at ${width}px: no console error`).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'reads a paid order whose fulfilment is still retrying as paid · awaiting',
    { timeout: 180_000 },
    async () => {
      const waiting = {
        ...order,
        id: 'order_waiting',
        payment_status: 'paid',
        fulfillment_status: 'pending_confirmation',
      };
      const awaiting = {
        ...order,
        id: 'order_awaiting',
        payment_status: 'pending',
        fulfillment_status: 'pending',
      };
      const green = 'rgb(22, 113, 76)';
      const amber = 'rgb(138, 90, 17)';

      for (const width of [1280, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/sales',
          'no-preference',
          {
            overrides: {
              '/v1/orders': [order, waiting, awaiting],
              '/v1/claims': [issuedClaim],
            },
          },
        );
        try {
          await visible(
            page.locator('tr.ledger-row').first(),
            `ledger rows at ${width}px`,
          );

          // At desktop width the fixed inspector leaves no room to hide a
          // column: every header and the fulfilment cell sit inside the wrap.
          if (width === 1280) {
            const bounds = await page.evaluate(() => {
              const wrap = document.querySelector<HTMLElement>('.table-wrap')!;
              const box = wrap.getBoundingClientRect();
              const right = (element: Element) =>
                element.getBoundingClientRect().right;
              const left = (element: Element) =>
                element.getBoundingClientRect().left;
              const heads = Array.from(
                wrap.querySelectorAll('table.sales-ledger thead th'),
              ).map((heading) => ({
                label: (heading.textContent ?? '').trim(),
                left: left(heading),
                right: right(heading),
              }));
              const fulfilment = wrap.querySelector(
                '[data-order-row="order_waiting"] .sale-fulfilment',
              )!;
              return {
                wrapLeft: box.left,
                wrapRight: box.right,
                clientWidth: wrap.clientWidth,
                scrollWidth: wrap.scrollWidth,
                heads,
                fulfilment: {
                  left: left(fulfilment),
                  right: right(fulfilment),
                },
              };
            });
            expect(bounds.heads).toHaveLength(8);
            for (const heading of bounds.heads) {
              expect(
                heading.left,
                `${heading.label} starts inside the ledger`,
              ).toBeGreaterThanOrEqual(bounds.wrapLeft - 0.5);
              expect(
                heading.right,
                `${heading.label} ends inside the ledger`,
              ).toBeLessThanOrEqual(bounds.wrapRight + 0.5);
            }
            expect(
              bounds.fulfilment.left,
              'the fulfilment cell starts inside the ledger',
            ).toBeGreaterThanOrEqual(bounds.wrapLeft - 0.5);
            expect(
              bounds.fulfilment.right,
              'the fulfilment cell ends inside the ledger',
            ).toBeLessThanOrEqual(bounds.wrapRight + 0.5);
            expect(
              bounds.scrollWidth,
              'the ledger fits its wrapper without sideways scroll',
            ).toBeLessThanOrEqual(bounds.clientWidth + 1);
          }

          // Payment and fulfilment are separate columns.
          expect(
            await page
              .locator('table.sales-ledger thead th')
              .evaluateAll((headings) =>
                headings.map((heading) => (heading.textContent ?? '').trim()),
              ),
            `ledger columns at ${width}px`,
          ).toEqual([
            'Order',
            'Offer',
            'Buyer',
            'Provider',
            'Time',
            'Amount',
            'Payment',
            'Fulfilment',
          ]);

          const paidRow = page.locator(`[data-order-row="${order.id}"]`);
          const paidStatus = paidRow.locator('.sale-payment .status');
          expect((await paidStatus.innerText()).trim()).toBe('Paid');
          expect(await paidStatus.getAttribute('data-status')).toBe('paid');
          expect(
            await paidStatus.evaluate(
              (element) => getComputedStyle(element).color,
            ),
          ).toBe(green);

          const waitingRow = page.locator(`[data-order-row="${waiting.id}"]`);
          const waitingStatus = waitingRow.locator('.sale-payment .status');
          expect((await waitingStatus.innerText()).trim()).toBe(
            'Paid · awaiting fulfilment',
          );
          expect(await waitingStatus.getAttribute('data-status')).toBe(
            'paid-awaiting',
          );
          expect(
            await waitingStatus.evaluate(
              (element) => getComputedStyle(element).color,
            ),
            `the wait is amber at ${width}px`,
          ).toBe(amber);
          const waitingFulfilment = waitingRow.locator('.sale-fulfilment');
          expect((await waitingFulfilment.innerText()).trim()).toBe(
            'pending confirmation',
          );
          expect(
            await waitingRow.locator('.sale-payment').count(),
            `payment stays its own cell at ${width}px`,
          ).toBe(1);
          expect(
            await waitingRow.locator('.sale-fulfilment').count(),
            `fulfilment stays its own cell at ${width}px`,
          ).toBe(1);

          // The inspector agrees, and offers no claim action.
          await waitingRow.click();
          const inspector = page.locator('[data-sales-inspector]');
          await visible(inspector, `the waiting inspector at ${width}px`);
          const facts = await inspector.innerText();
          expect(facts).toContain('Paid · awaiting fulfilment');
          expect(facts).toContain('pending_confirmation');
          expect(facts).toContain('none');
          expect(
            await inspector.getByRole('button', { name: 'View claim' }).count(),
            `no claim action at ${width}px`,
          ).toBe(0);
          expect(
            await inspector
              .getByRole('button', { name: 'Copy order id' })
              .count(),
          ).toBe(1);

          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
            `no overflow at ${width}px`,
          ).toBeLessThanOrEqual(1);
          await page.screenshot({
            path: join(screenshotDir, `${width}-sales-awaiting.png`),
            fullPage: true,
          });
          expect(
            failures,
            `sales awaiting at ${width}px: no console error`,
          ).toEqual([]);
        } finally {
          await page.context().close();
        }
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
        '/settings',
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
        const row = page.locator(
          `[data-settings="endpoint"] tr[data-endpoint-row="${creatorConnection.id}"]`,
        );
        await visible(row, 'the endpoint row');
        // The stored URL is the one value the page exists to show.
        expect(await row.innerText()).toContain('https://creator.example/api');
        expect(await row.innerText()).not.toContain('bearer');

        await row.getByRole('button', { name: 'Replace' }).click();
        const form = page.locator('[data-settings="endpoint"] form');
        await visible(form, 'the replace form');
        const url = form.getByLabel('Endpoint URL');
        // The stored URL is read back, so a move starts from what is saved.
        expect(await url.inputValue()).toBe('https://creator.example/api');
        await url.fill('https://moved.example/api');
        // The token stays empty on purpose: it is write-only, and a creator
        // moving the host must not have to produce the secret again.
        await form.getByRole('button', { name: 'save & test' }).click();

        // The form closes only after the PUT resolves, so this waits for the
        // save itself. The page heading is visible the whole time and would let
        // the read below race the write.
        await visible(
          row.getByRole('button', { name: 'Replace' }),
          'the row after the save',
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
    'issues a key once, then revokes it by id and never reads it back',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/settings',
        'no-preference',
        { written },
      );
      try {
        const keys = page.locator('[data-settings="keys"]');
        await visible(keys, 'the key panel');

        const active = page.locator('[data-key-row="key_active_1"]');
        const revoked = page.locator('[data-key-row="key_revoked_1"]');
        await visible(active, 'the active key row');
        await visible(revoked, 'the revoked key row');
        expect((await active.innerText()).toLowerCase()).toContain('active');
        expect((await revoked.innerText()).toLowerCase()).toContain('revoked');
        expect(
          await revoked.getByRole('button', { name: 'Revoke' }).count(),
          'a revoked key offers no revoke',
        ).toBe(0);

        await keys.getByRole('button', { name: 'Issue key' }).click();
        const reveal = page.locator('[data-key-reveal]');
        await visible(reveal, 'the one-time key');
        // The key exists on screen only in the reveal.
        expect(await reveal.innerText()).toContain('fm_creator_key_shown_once');
        expect((await reveal.innerText()).toLowerCase()).toContain(
          'shown once',
        );
        expect(
          await reveal.getByRole('button', { name: 'Copy key' }).count(),
          'the reveal offers a copy control',
        ).toBe(1);
        expect(written).toEqual([
          { path: '/v1/keys', method: 'POST', body: null },
        ]);

        await reveal.getByRole('button', { name: 'I stored it' }).click();
        await expect
          .poll(() => reveal.count(), { message: 'the reveal is dismissed' })
          .toBe(0);
        expect(
          await page.locator('.content').innerText(),
          'the secret is gone once dismissed',
        ).not.toContain('fm_creator_key_shown_once');

        await active.getByRole('button', { name: 'Revoke' }).click();
        await expect
          .poll(() => written.at(-1)?.method, { message: 'the revoke is sent' })
          .toBe('DELETE');
        expect(written.at(-1)).toEqual({
          path: '/v1/keys/key_active_1',
          method: 'DELETE',
          body: null,
        });
        expect(failures, 'no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows an in-page guide with diagrams and copyable values, never a secret',
    { timeout: 120_000 },
    async () => {
      const endpointUrl = 'https://creator.example/api';
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/settings',
        'no-preference',
        {
          overrides: {
            '/v1/connections': {
              creator_connections: [
                {
                  id: 'c0a8014e-1f2b-4c3d-8e9f-0a1b2c3d4e5f',
                  endpoint_url: endpointUrl,
                  created_at: fixtureTime,
                  updated_at: fixtureTime,
                },
              ],
              provider_connections: [],
            },
          },
        },
      );
      try {
        const guide = page.locator('[data-settings="guide"]');
        await visible(guide, 'the integration guide');
        // The owner asked for plenty of visuals, and no external document.
        expect(
          await guide.locator('svg.guide-figure').count(),
          'the guide draws its diagrams',
        ).toBeGreaterThanOrEqual(3);
        expect(
          await guide.locator('a[href^="http"]').count(),
          'the guide links no external doc',
        ).toBe(0);
        const urls = [
          `${endpointUrl}/v1/metadata`,
          `${endpointUrl}/v1/reservations`,
          `${endpointUrl}/v1/reservations/confirm`,
          `${origin}/v1/provider/catalog`,
          `${origin}/v1/items/{sellable_item_id}/provider-price`,
        ];
        const urlRows = guide.locator('.guide-calls dt, .copy-row');
        expect(await urlRows.count(), 'the guide shows one row per URL').toBe(
          urls.length,
        );
        for (const [index, value] of urls.entries()) {
          const row = urlRows.nth(index);
          expect(await row.innerText(), `the guide names ${value}`).toContain(
            value,
          );
          expect(
            await row.locator('button.copy-value').count(),
            `the guide copies ${value}`,
          ).toBe(1);
        }

        const text = (await guide.innerText()).replace(/\s+/g, ' ');
        for (const secret of ['fm_', 'bearer_token', 'notification_secret'])
          expect(text, `the guide shows no ${secret}`).not.toContain(secret);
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
        await openSection(page, 'Shop');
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
          await openSection(page, 'Shop');
          await visible(
            page.getByRole('heading', {
              level: 1,
              name: 'Shop',
              exact: true,
            }),
            `shop heading at ${width}px`,
          );
          await visible(
            page.getByRole('heading', {
              level: 2,
              name: 'Connections',
              exact: true,
            }),
            `connections heading at ${width}px`,
          );
          await visible(
            page.locator('.provider-card').first(),
            `provider cards at ${width}px`,
          );

          const labels = (
            await page.locator('.destinations .tab-label').allInnerTexts()
          ).map((label) => label.trim());
          expect(labels, `rail order at ${width}px`).toEqual([
            'Today',
            'Offers',
            'Sales',
            'Access',
            'Shop',
          ]);

          // Two scopes, two headings, one dashed cut between them.
          expect(
            (await page.locator('[data-connections] h2').allInnerTexts()).map(
              (heading) => heading.trim(),
            ),
            `section headings at ${width}px`,
          ).toEqual(['Project endpoints', 'Provider accounts']);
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
          expect(stripeText).toContain('Stripe');
          expect(stripeText).toContain('acct_••••DEMO');
          expect(stripeText).not.toContain('acct_demo_1');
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

          // The attach form never asks for a write key (§9.9). The optional
          // identity fields stay folded until the creator opens them.
          const form = page.locator('.provider-attach');
          const optional = form.locator('details.provider-optional');
          expect(await optional.getAttribute('open')).toBeNull();
          await optional.locator('summary').click();
          expect(await form.locator('input[type="password"]').count()).toBe(1);
          expect(
            await form.getByLabel('Notification secret (optional)').count(),
          ).toBe(1);
          expect(await form.locator('select').count()).toBe(1);
          // Every field that needs it carries plain words, and the secret
          // stays optional because the paid-notice API is the default.
          const help = (await form.locator('.field-help').innerText()).replace(
            /\s+/g,
            ' ',
          );
          expect(help).toContain('Account id');
          expect(help).toContain('Checkout page');
          expect(help).toContain('notification secret is optional');
          expect(help).toContain('sign its payment webhook');
          expect(help).toContain('paid-notice API');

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
        await openSection(loading.page, 'Shop');
        const status = loading.page
          .locator('.content .loading')
          .filter({ hasText: /reading connections/i })
          .first();
        await visible(status, 'connections loading state');
        expect((await status.innerText()).trim().toLowerCase()).toContain(
          'reading connections',
        );
        const refresh = loading.page.getByRole('button', {
          name: 'Reading…',
        });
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
        await openSection(empty.page, 'Shop');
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
        await openSection(failed.page, 'Shop');
        const banner = failed.page.locator('.content .error').first();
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
        await openSection(page, 'Shop');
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
        expect(cardFields).toContain('acct_••••demo');
        expect(cardFields).not.toContain('acct_demo_1');
        expect(cardFields).toContain('stripe');
        expect(cardFields).toContain('creator.example');
        expect(cardFields).toContain('1 · demo-item');
        expect(cardFields).toContain('verified');
        for (const control of [/^change details$/i, /^retire$/i])
          expect(
            await card.getByRole('button', { name: control }).count(),
            `the provider card offers ${control}`,
          ).toBe(1);
        expect(
          await page
            .getByRole('button', { name: /^attach connection$/i })
            .count(),
          'the page offers attach',
        ).toBe(1);
        // Endpoints are read here and changed in one place only.
        for (const control of [/^replace$/i, /^remove$/i])
          expect(
            await endpoint.getByRole('button', { name: control }).count(),
            `the endpoint row offers no ${control}`,
          ).toBe(0);
        const manage = page.getByRole('button', {
          name: 'Manage endpoints and API keys in Project settings',
        });
        expect(await manage.count(), 'Shop links to settings').toBe(1);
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

        await manage.click();
        await visible(
          page.getByRole('heading', { level: 1, name: 'Project settings' }),
          'the settings page',
        );
        expect(failures, 'no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'saves the account id, checkout page and secret from one details form',
    { timeout: 120_000 },
    async () => {
      const providerConnection = connections.provider_connections[0]!;
      const rotatePath = `/v1/provider-connections/${providerConnection.id}/rotate`;
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          written,
          overrides: {
            '/v1/items': [],
            '/v1/connections': {
              creator_connections: [],
              provider_connections: [providerConnection],
            },
          },
          replies: {
            [rotatePath]: {
              status: 201,
              body: { connection_id: 'provider_connection_2' },
            },
          },
        },
      );
      try {
        await openSection(page, 'Shop');
        const card = page.locator(
          `.provider-card[data-connection-id="${providerConnection.id}"]`,
        );
        await visible(card, 'the provider connection card');
        await card.getByRole('button', { name: 'change details' }).click();
        const form = card.locator('form.provider-rotate');
        await visible(form, 'the one details form');
        await form.getByLabel('Account id (optional)').fill('acct_editor_1');
        await form
          .getByLabel('Checkout page (optional)')
          .fill('https://creator.example/moved');
        await form
          .getByLabel('Notification secret (optional)')
          .fill('notify_editor_1');
        await form.getByRole('button', { name: /^save$/i }).click();

        await expect
          .poll(() => written.length, { message: 'the save is sent' })
          .toBe(1);
        expect(written[0]).toEqual({
          path: rotatePath,
          method: 'POST',
          body: {
            provider_account_id: 'acct_editor_1',
            checkout_url: 'https://creator.example/moved',
            notification_secret: 'notify_editor_1',
          },
        });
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
        await openSection(page, 'Shop');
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
        await openSection(clean.page, 'Shop');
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
          await openSection(page, 'Shop');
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
        await openSection(refused.page, 'Shop');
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
            .locator('[data-settings="endpoint"] tbody tr')
            .first()
            .innerText()
        ).replace(/\s+/g, ' ');

      for (const width of [1280, 390]) {
        const written: { path: string; method: string; body: unknown }[] = [];
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/settings',
          'no-preference',
          {
            written,
            overrides: {
              '/v1/items': items,
              '/v1/connections': {
                creator_connections: [creatorConnection],
                provider_connections: [stripeConnection],
              },
              // No revoked key here: the refusal line must be the only red.
              '/v1/keys': {
                keys: [
                  {
                    id: 'key_active_1',
                    created_at: fixtureTime,
                    revoked_at: null,
                  },
                ],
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
          await visible(
            page.locator('[data-settings="endpoint"] tbody tr').first(),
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
          expect(text).toContain('2 items still name this endpoint');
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
                .locator('[data-settings="endpoint"] tbody tr .status')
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
          await openAccess(page, 'Claims');
          await visible(
            page.getByRole('heading', {
              level: 2,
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
        await openAccess(loading.page, 'Claims');
        const status = loading.page.locator('.content .loading');
        await visible(status, 'claims loading state');
        expect((await status.innerText()).trim().toLowerCase()).toContain(
          'reading claims',
        );
        const refresh = loading.page.getByRole('button', {
          name: 'Reading…',
        });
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
        await openAccess(empty.page, 'Claims');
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
        await openAccess(failed.page, 'Claims');
        const banner = failed.page.locator('.content .error').first();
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
        await openAccess(reduced.page, 'Claims');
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
          await openAccess(page, 'Entitlements');

          // Loading reads as itself while the one read is in flight.
          await visible(
            page.getByText('Reading entitlements…'),
            `entitlements loading state at ${width}px`,
          );
          await visible(
            page.getByRole('heading', {
              level: 2,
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
            '9F2C ••••',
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
              '9F2C ••••',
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
          await openAccess(page, 'Entitlements');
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
        await openAccess(empty.page, 'Entitlements');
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
        await openAccess(failed.page, 'Entitlements');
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
    'changes the project from a caption, never a tab',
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
      const requests: string[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/',
        'no-preference',
        {
          overrides: { '/v1/projects': [project, second] },
          written,
          requests,
          replies: {
            '/v1/projects': { status: 201, body: project },
            '/v1/projects/project_1': { status: 200, body: project },
            '/v1/projects/project_1/archive': { status: 200, body: project },
          },
        },
      );
      try {
        expect(
          await page.getByRole('button', { name: 'Projects' }).count(),
        ).toBe(0);
        const caption = page.locator('.project-caption');
        await visible(caption, 'project caption');
        await caption
          .filter({ hasText: 'Default' })
          .waitFor({ state: 'visible', timeout: 15_000 });
        expect(await caption.innerText()).toContain('Default');

        await caption.click();
        const dialog = page.getByRole('dialog', { name: 'Choose project' });
        await visible(dialog, 'project switcher');
        expect(await dialog.locator('.switcher-pick').count()).toBe(2);
        await page.screenshot({
          path: join(screenshotDir, '1280-project-switcher.png'),
          fullPage: true,
        });

        await dialog.getByRole('button', { name: 'Create project' }).click();
        await dialog.getByLabel('Project name').fill('Billing');
        await dialog.getByRole('button', { name: 'Save' }).click();
        await dialog.getByLabel('Project name').waitFor({ state: 'detached' });
        expect(written).toContainEqual({
          path: '/v1/projects',
          method: 'POST',
          body: { name: 'Billing' },
        });

        await dialog
          .locator('li', { hasText: 'Default' })
          .getByRole('button', { name: 'Rename' })
          .click();
        await dialog.getByLabel('Project name').fill('Primary');
        await dialog.getByRole('button', { name: 'Save' }).click();
        await dialog.getByLabel('Project name').waitFor({ state: 'detached' });
        expect(written).toContainEqual({
          path: '/v1/projects/project_1',
          method: 'PATCH',
          body: { name: 'Primary' },
        });

        await dialog
          .locator('li', { hasText: 'Default' })
          .getByRole('button', { name: 'Archive' })
          .click();
        await dialog.getByRole('button', { name: 'Confirm archive' }).click();
        expect(written).toContainEqual({
          path: '/v1/projects/project_1/archive',
          method: 'POST',
          body: null,
        });

        // Choosing another project closes the switcher and scopes reads.
        requests.length = 0;
        await dialog.locator('.switcher-pick', { hasText: 'Second' }).click();
        await visible(
          page.getByRole('heading', { level: 1, name: 'Today', exact: true }),
          'Today after choosing a project',
        );
        expect(await page.locator('.project-caption').innerText()).toContain(
          'Second',
        );
        expect(await dialog.count()).toBe(0);
        await openSection(page, 'Offers');
        await visible(page.locator('[data-offer-row]').first(), 'offers');
        expect(requests, 'offers read for the chosen project').toContain(
          '/v1/items',
        );
        expect(failures, 'projects: no console error or 5xx').toEqual([]);
      } finally {
        await page.context().close();
      }

      const phone = await openPage(browser!, 390, origin, '/');
      try {
        const caption = phone.page.locator('.mobile-project');
        await visible(caption, 'phone project caption');
        await caption.click();
        await visible(
          phone.page.getByRole('dialog', { name: 'Choose project' }),
          'phone project switcher',
        );
        await phone.page.screenshot({
          path: join(screenshotDir, '390-project-switcher.png'),
          fullPage: true,
        });
        expect(
          await phone.page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          ),
        ).toBeLessThanOrEqual(1);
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
        await openOffers(page, 'Plans');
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
        await openOffers(page, 'Plans');
        const row = page.locator('[data-plan-row]').first();
        await visible(row, 'the plan row');
        await row.getByRole('button', { name: 'Starter' }).click();
        const detail = page.locator('[data-plan-detail="Starter"]');
        await visible(detail, 'the plan detail');
        expect(new URL(page.url()).pathname).toBe('/offers/plans/Starter');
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
        '/offers/item_1',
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
        expect(references).toContain('stripe · acct_••••demo');
        expect(references).toContain('creator.example');

        // The preview mounts the buyer view and writes nothing.
        await detail
          .getByRole('button', { name: 'Preview', exact: true })
          .click();
        const preview = page.getByRole('dialog');
        await visible(preview, 'the buyer preview');
        const previewText = (await preview.innerText()).replace(/\s+/g, ' ');
        expect(previewText.toLowerCase()).toContain('buyer preview');
        expect(
          await preview.getByRole('heading', { name: 'Demo item' }).count(),
        ).toBe(1);

        // The preview is the buyer page, not a summary card: sample request,
        // seller line, live provider box and a live buy button.
        expect(previewText).toContain('POST /v1/classify');
        expect(previewText).toContain('{ "image": "flower.jpg" }');
        expect(previewText).toContain('{ "label": "daisy", "score": 0.97 }');
        expect(previewText).toContain('SAMPLE REQUEST · 100 PER PACK');
        expect(previewText).toContain('Sold by Willow Labs');
        expect(previewText).toContain('Contact');
        expect(previewText).toContain('Terms');
        expect(previewText).toContain('Stripe · secure');
        expect(previewText).not.toContain('BUYING IS PAUSED');

        const buy = preview.getByRole('button', {
          name: 'Buy now',
          exact: true,
        });
        expect(await buy.isDisabled()).toBe(false);
        const buyBox = await buy.boundingBox();
        expect(buyBox).toBeTruthy();
        expect(Math.round(buyBox!.height)).toBe(44);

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
    'draws the buyer page in the preview and pauses only an unsellable item',
    { timeout: 240_000 },
    async () => {
      const paddleConnection = {
        ...connections.provider_connections[0]!,
        id: 'provider_paddle',
        provider: 'paddle' as const,
        provider_account_id: 'acct_7F3Q',
        verification_state: 'verified' as const,
      };
      const paddleItem = {
        ...item,
        id: 'item_paddle',
        slug: 'paddle-item',
        provider: 'paddle' as const,
        provider_connection_id: paddleConnection.id,
      };
      const variants = [
        {
          name: 'live',
          connection: paddleConnection,
          item: paddleItem,
          project: project,
          paused: false,
        },
        {
          name: 'invalid connection',
          connection: {
            ...paddleConnection,
            verification_state: 'invalid' as const,
          },
          item: paddleItem,
          project: project,
          paused: true,
        },
        {
          name: 'no acknowledged price',
          connection: paddleConnection,
          item: { ...paddleItem, product_ref: '' },
          project: project,
          paused: true,
        },
        {
          name: 'archived project',
          connection: paddleConnection,
          item: paddleItem,
          project: { ...project, state: 'archived' as const },
          paused: true,
        },
      ];

      for (const width of [1280, 390]) {
        for (const variant of variants) {
          const label = `${variant.name} at ${width}px`;
          const { page, failures } = await openPage(
            browser!,
            width,
            origin,
            `/offers/${variant.item.id}`,
            'no-preference',
            {
              overrides: {
                '/v1/items': [variant.item],
                '/v1/projects': [variant.project],
                '/v1/connections': {
                  ...connections,
                  provider_connections: [variant.connection],
                },
              },
            },
          );
          try {
            await visible(
              page.locator(`[data-item-detail="${variant.item.slug}"]`),
              `${label}: item detail`,
            );
            await page
              .getByRole('button', { name: 'Preview', exact: true })
              .click();
            const preview = page.getByRole('dialog');
            await visible(preview, `${label}: buyer preview`);
            const text = (await preview.innerText()).replace(/\s+/g, ' ');
            expect(text).toContain('SAMPLE REQUEST · 100 PER PACK');
            expect(text).toContain('POST /v1/classify');
            expect(text).toContain('Sold by Willow Labs');
            expect(text).toContain('Contact');
            expect(text).toContain('Terms');
            expect(text).toContain('Paddle · secure');

            if (variant.paused) {
              expect(text).toContain('BUYING IS PAUSED');
              expect(text).toContain('No payment can be taken right now.');
              const buy = preview.getByRole('button', {
                name: 'Buy now · paused',
              });
              expect(await buy.isDisabled(), label).toBe(true);
              const box = await buy.boundingBox();
              expect(box, label).toBeTruthy();
              expect(Math.round(box!.height), label).toBe(44);
              expect(
                await preview
                  .getByRole('button', { name: 'Buy now', exact: true })
                  .count(),
                label,
              ).toBe(0);
            } else {
              expect(text).not.toContain('BUYING IS PAUSED');
              const buy = preview.getByRole('button', {
                name: 'Buy now',
                exact: true,
              });
              expect(await buy.isDisabled(), label).toBe(false);
              const box = await buy.boundingBox();
              expect(box, label).toBeTruthy();
              expect(Math.round(box!.height), label).toBe(44);
            }

            expect(
              await page.evaluate(
                () => document.documentElement.scrollWidth - window.innerWidth,
              ),
              `${label}: no horizontal overflow`,
            ).toBeLessThanOrEqual(1);
            expect(failures, `${label}: no console error`).toEqual([]);
          } finally {
            await page.context().close();
          }
        }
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
          ['offers', '/offers'],
          ['offer-detail', '/offers/item_1'],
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
                await page.getByRole('button', { name: 'Copy link' }).count(),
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
          '/offers',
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
        '/access/claims',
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
    'keeps the five destinations and asks for a project when none exists',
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
          empty.page.getByRole('heading', {
            level: 1,
            name: 'No project yet',
            exact: true,
          }),
          'Today with no project',
        );
        const labels = (
          await empty.page.locator('.destinations .tab-label').allInnerTexts()
        ).map((label) => label.trim());
        expect(labels).toEqual(['Today', 'Offers', 'Sales', 'Access', 'Shop']);
        expect(
          await empty.page
            .getByRole('button', { name: 'Create project' })
            .count(),
        ).toBe(1);
        expect(empty.failures, 'no project: no console error or 5xx').toEqual(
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
            name: 'Today',
            exact: true,
          }),
          'Today with a project',
        );
        await openSection(loaded.page, 'Offers');
        await visible(
          loaded.page.getByRole('heading', {
            level: 1,
            name: 'Offers',
            exact: true,
          }),
          'Offers once a project is chosen',
        );
        expect(loaded.failures, 'open rail: no console error or 5xx').toEqual(
          [],
        );
      } finally {
        await loaded.page.context().close();
      }
    },
  );

  it(
    'keeps the review-named text at or above the 12px information floor',
    { timeout: 240_000 },
    async () => {
      expect(
        readFileSync(join(dashboardRoot, 'src', 'styles.css'), 'utf8'),
        'no 10.5px text rule survives',
      ).not.toContain('10.5px');

      const pendingConnection = {
        ...connections.provider_connections[0]!,
        verification_state: 'pending' as const,
      };
      const draftItem = { ...item, published_at: null };
      const revealPath = `/v1/claims/${issuedClaim.id}/reveal`;

      for (const width of [1280, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/',
          'no-preference',
          {
            overrides: {
              '/v1/items': [draftItem],
              '/v1/connections': {
                ...connections,
                provider_connections: [pendingConnection],
              },
              '/v1/claims': [issuedClaim],
            },
            replies: {
              [revealPath]: {
                status: 409,
                body: {
                  code: 'conflict',
                  message: 'The code was not revealed.',
                },
              },
            },
          },
        );
        const size = (locator: Locator) =>
          locator
            .first()
            .evaluate((element) =>
              parseFloat(getComputedStyle(element).fontSize),
            );
        try {
          // A pending connection explains itself in a readable note.
          await openSection(page, 'Shop');
          const note = page.locator('.provider-note');
          await visible(note, `provider note at ${width}px`);
          expect(
            await size(note),
            `provider note at ${width}px`,
          ).toBeGreaterThanOrEqual(12);

          // A draft explains why it cannot sell yet.
          await openSection(page, 'Offers');
          await page.getByRole('button', { name: 'Demo item' }).click();
          const reason = page.locator('.not-sellable');
          await visible(reason, `not-sellable reason at ${width}px`);
          expect(
            await size(reason),
            `not-sellable reason at ${width}px`,
          ).toBeGreaterThanOrEqual(12);

          // The preview's own help line clears the floor too.
          await page
            .getByRole('button', { name: 'Preview', exact: true })
            .click();
          const preview = page.getByRole('dialog');
          await visible(preview, `buyer preview at ${width}px`);
          expect(
            await size(preview.locator('.field-help')),
            `preview help at ${width}px`,
          ).toBeGreaterThanOrEqual(12);
          await page
            .getByRole('button', { name: 'Close buyer preview' })
            .click();

          // Claim ids and the reveal error are information, not labels.
          await openAccess(page, 'Claims');
          const claimRow = page.locator('tr.claim-row').first();
          await visible(claimRow, `claim row at ${width}px`);
          await claimRow.locator('.row-toggle').click();
          const slip = page.locator('.claim-slip');
          await visible(slip, `claim slip at ${width}px`);
          expect(
            await size(slip.locator('.claim-detail-grid span.mono')),
            `claim id at ${width}px`,
          ).toBeGreaterThanOrEqual(12);
          await slip.getByRole('button', { name: 'Reveal code' }).click();
          const revealError = page.locator('.claim-reveal-error');
          await visible(revealError, `reveal error at ${width}px`);
          expect(
            await size(revealError),
            `reveal error at ${width}px`,
          ).toBeGreaterThanOrEqual(12);

          // The option remove control is a control, not a caption.
          await openOffers(page, 'Plans');
          await visible(
            page.locator('[data-plan-row]').first(),
            `plan rows at ${width}px`,
          );
          await page
            .getByRole('button', { name: 'Configure offer options' })
            .click();
          await visible(
            page.getByRole('heading', { name: 'Offer options', exact: true }),
            `offer options at ${width}px`,
          );
          const quiet = page.locator('.option-list .quiet');
          await visible(quiet.first(), `option control at ${width}px`);
          expect(
            await size(quiet),
            `option control at ${width}px`,
          ).toBeGreaterThanOrEqual(12);

          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
            `no overflow at ${width}px`,
          ).toBeLessThanOrEqual(1);
          expect(
            failures.filter((failure) => !failure.includes('409')),
            `text floor at ${width}px: no unexpected console error`,
          ).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'draws the buyer page and the receipt in the Counter system at both widths',
    { timeout: 180_000 },
    async () => {
      for (const width of widths) {
        const buyer = await openPage(
          browser!,
          width,
          origin,
          `/buy/${item.slug}`,
        );
        try {
          const title = buyer.page.locator('.buyer-title');
          await visible(title, `buyer title at ${width}px`);
          expect(await title.innerText()).toBe('Demo item');
          const titleStyle = await title.evaluate((element) => {
            const computed = getComputedStyle(element);
            return {
              font: computed.fontFamily.toLowerCase(),
              size: parseFloat(computed.fontSize),
            };
          });
          expect(titleStyle.font).toMatch(/georgia|serif/);
          expect(titleStyle.size).toBeGreaterThanOrEqual(30);

          expect(
            await buyer.page.locator('.buyer-sample').innerText(),
          ).toContain('POST /v1/classify');
          expect(
            await buyer.page.locator('.buyer-seller').innerText(),
          ).toContain('Willow Labs');
          expect(
            await buyer.page.locator('.buyer-price-panel').innerText(),
          ).toContain('$20.00');
          expect(await buyer.page.locator('[data-buyer-paused]').count()).toBe(
            0,
          );

          await buyer.page.getByText('Why add an email?').click();
          expect(await buyer.page.locator('.disclosure').innerText()).toContain(
            'recover access',
          );

          const buy = buyer.page.getByRole('button', {
            name: 'Buy now',
            exact: true,
          });
          await visible(buy, `buy control at ${width}px`);
          const box = await buy.boundingBox();
          expect(box!.height).toBeGreaterThanOrEqual(44);
          expect(
            await buyer.page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
            `buyer page does not overflow at ${width}px`,
          ).toBeLessThanOrEqual(1);
          expect(buyer.failures, `buyer at ${width}px`).toEqual([]);
        } finally {
          await buyer.page.context().close();
        }

        const receipt = await openPage(browser!, width, origin, '/purchase');
        try {
          await visible(receipt.page.locator('[data-receipt]'), 'receipt');
          expect(
            await receipt.page.getByRole('heading', { level: 1 }).innerText(),
          ).toBe('Payment received.');
          expect(
            (await receipt.page.locator('.receipt-stamp').innerText()).trim(),
          ).toMatch(/^PAID · /);
          expect(await receipt.page.locator('.receipt-code').innerText()).toBe(
            'CLAIM-ABCD1234',
          );
          const facts = await receipt.page
            .locator('.receipt-facts')
            .first()
            .innerText();
          expect(facts).toContain('Demo item');
          expect(facts).toContain('$20.00');
          expect(facts).toContain('Stripe');
          expect(facts).toContain('creator.example');

          const claim = receipt.page.getByRole('button', {
            name: 'Claim this code',
          });
          await visible(claim, `claim control at ${width}px`);
          const claimBox = await claim.boundingBox();
          expect(claimBox!.height).toBeGreaterThanOrEqual(44);
          expect(
            await receipt.page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
            `receipt does not overflow at ${width}px`,
          ).toBeLessThanOrEqual(1);
          expect(receipt.failures, `receipt at ${width}px`).toEqual([]);
        } finally {
          await receipt.page.context().close();
        }
      }
    },
  );

  it(
    'creates a plan version and an item in one offer step, with fees and the buy link first',
    { timeout: 180_000 },
    async () => {
      for (const width of widths) {
        const written: { path: string; method: string; body: unknown }[] = [];
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/offers',
          'no-preference',
          { written },
        );
        try {
          await page.getByRole('button', { name: 'New offer' }).click();
          const wizard = page.locator('[data-offer-wizard]');
          await visible(wizard, `offer wizard at ${width}px`);

          const provider = page.getByLabel('Provider account');
          expect(await provider.innerText()).toContain('acct_••••DEMO');
          expect(await provider.innerText()).not.toContain('acct_demo_1');

          await page.getByLabel('Plan name').fill('Starter pack');
          await page.getByLabel('Price').fill('5.00');
          await page.getByLabel('Slug').fill('starter-pack');
          await page.getByLabel('Product reference').fill('prod_pack_1');
          await page.getByLabel('Name', { exact: true }).fill('Starter pack');
          await page
            .getByLabel('Image URL')
            .fill('https://img.example/pack.png');
          await page
            .getByLabel('Description')
            .fill('One pack of requests for the demo service.');

          const fees = page.locator('.fee-panel');
          await visible(fees, `fee preview at ${width}px`);
          expect(await fees.innerText()).toContain('Provider fees');

          const link = page.locator('[data-wizard-link]');
          await visible(link, `buy link before publish at ${width}px`);
          expect(await link.innerText()).toContain('/buy/starter-pack');
          expect(await link.innerText()).toContain('works after you publish');

          await page.getByRole('button', { name: 'Create offer' }).click();
          await visible(
            page.locator('[data-offer-created]'),
            `offer result at ${width}px`,
          );
          const request = written.find((entry) => entry.path === '/v1/offers');
          expect(request, 'one combined offer request').toBeDefined();
          expect(request!.method).toBe('POST');
          expect(request!.body).toMatchObject({
            project_id: project.id,
            plan: {
              name: 'Starter pack',
              price_minor: 500,
              quota: 100,
              quota_unit: 'credits',
              validity_seconds: 2_592_000,
            },
            item: {
              slug: 'starter-pack',
              provider: 'stripe',
              product_ref: 'prod_pack_1',
              provider_connection_id: 'provider_connection_1',
            },
          });
          expect(
            written.filter((entry) => entry.path === '/v1/plans').length,
            'no separate plan write',
          ).toBe(0);
          expect(
            written.filter((entry) => entry.path === '/v1/items').length,
            'no separate item write',
          ).toBe(0);

          const result = await page.locator('[data-offer-created]').innerText();
          expect(result).toContain('Offer created');
          expect(result).toContain('is a draft');
          expect(result).toContain('/buy/starter-pack');
          expect(result).toContain('Publish offer');
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
            `offer wizard does not overflow at ${width}px`,
          ).toBeLessThanOrEqual(1);
          expect(failures, `offer wizard at ${width}px`).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'shows the operator request queue with masked subjects, state and next step',
    { timeout: 180_000 },
    async () => {
      const requests = {
        requests: [
          {
            id: 'request-1',
            kind: 'verification',
            creator_id: 'creator-1',
            creator_name: 'Willow Labs',
            subject: 'Stripe · acct_••••LIVE',
            state: 'Waiting on Hummingbird',
            next_step: 'The first signed payment verifies it.',
            occurred_at: fixtureTime,
          },
          {
            id: 'order-1a2b3c4d',
            kind: 'support',
            creator_id: '22222222-2222-4222-8222-222222222222',
            creator_name: null,
            subject: 'starter-pack · 1a2b3c4d',
            state: 'Needs attention',
            next_step:
              'Check the order with the provider, then handle support.',
            occurred_at: fixtureTime,
          },
        ],
      };
      for (const width of widths) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/operator/requests',
          'no-preference',
          { overrides: { '/v1/operator/requests': requests } },
        );
        try {
          await visible(
            page.getByRole('heading', { name: 'Requests', exact: true }),
            `operator gate at ${width}px`,
          );
          await page.getByLabel('Operator token').fill('operator-secret');
          await page.getByRole('button', { name: 'Open requests' }).click();

          const table = page.locator('[data-operator-requests]');
          await visible(table, `operator request table at ${width}px`);
          const text = await table.innerText();
          expect(text).toContain('Verification');
          expect(text).toContain('Support');
          expect(text).toContain('Willow Labs');
          expect(text).toContain('Stripe · acct_••••LIVE');
          expect(text).toContain('Waiting on Hummingbird');
          expect(text).toContain('The first signed payment verifies it.');
          expect(text).toContain('Needs attention');
          expect(text).toContain('starter-pack · 1a2b3c4d');
          expect(text).not.toContain('acct_live_9f3q');
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
            `operator queue does not overflow at ${width}px`,
          ).toBeLessThanOrEqual(1);
          expect(failures, `operator queue at ${width}px`).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );
});
