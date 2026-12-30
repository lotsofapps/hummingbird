// Browser test for the buyer pages, at phone and desktop width.
//
// It builds the buyer app exactly as `bun run build` does, serves the static
// output from a loopback server, stubs the public Creator API routes, and
// loads the buy, purchase and recovery pages in Chromium. Screenshots land in
// apps/buyer/test-results/buyer-visual/.
//
// The browser is a system Chrome, or a Chromium installed by
// `bunx playwright install chromium`, or the executable named in
// BUYER_TEST_CHROMIUM. Only playwright-core is installed; the browser is not
// vendored.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
  type Route,
} from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { build } from 'vite';
import { createBuyerServer } from './server/server.js';

const buyerRoot = fileURLToPath(new URL('..', import.meta.url));
const defaultsDir = fileURLToPath(
  new URL('../../dashboard/public/defaults', import.meta.url),
);
const screenshotDir = join(buyerRoot, 'test-results', 'buyer-visual');
/** Set to a folder to also keep review screenshots there (for docs/evidence). */
const evidenceDir = process.env.BUYER_EVIDENCE_DIR;
const fixtureTime = '2026-11-18T08:00:00.000Z';
const onePixelGif =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const order = {
  id: 'order_1',
  project_id: 'project_1',
  sellable_item_id: 'item_1',
  slug: 'demo-item',
  plan_version_id: 'plan_version_1',
  payment_status: 'paid',
  fulfillment_status: 'fulfilled',
  price_minor: 2000,
  currency: 'USD',
  quota: 100,
  quota_unit: 'requests',
  validity_seconds: 2_592_000,
  product_ref: 'prod_demo_1',
  created_at: fixtureTime,
};

const item = {
  id: 'item_1',
  project_id: 'project_1',
  slug: 'demo-item',
  link_id: 'demoLink1234',
  plan_version_id: 'plan_version_1',
  product_ref: 'prod_demo_1',
  endpoint_url: 'https://creator.example/metadata',
  service_url: null,
  creator_connection_id: 'connection_1',
  display_metadata: {
    name: 'Demo item',
    description: 'A sellable item served from the stub Creator API.',
    image_url: onePixelGif,
  },
  cover_url: null,
  video_url: null,
  gallery_urls: [],
  gallery_layout: null,
  offer_position: 1,
  published_at: fixtureTime,
  created_at: fixtureTime,
};

const project = {
  public_id: 'willow-labs',
  name: 'Willow Labs',
  status: 'live',
  theme: 'slip',
  accent: 'rust',
  mark_url: null,
  cover_url: null,
  intro_video_url: null,
  list_layout: null,
  cover_style: null,
};

const publicItem = {
  slug: item.slug,
  ...item.display_metadata,
  cover_url: item.cover_url,
  video_url: item.video_url,
  gallery_urls: item.gallery_urls,
  price_minor: order.price_minor,
  currency: order.currency,
  quota: order.quota,
  quota_unit: order.quota_unit,
  validity_seconds: order.validity_seconds,
  endpoint_url: item.endpoint_url,
  seller_name: 'Willow Labs',
  operations: { classify: 1 },
  availability: 'available',
  available: true,
  unavailable_reason: null,
  purchasable: true,
  offer_state: 'published',
  gallery_layout: null,
  offer_position: 1,
  project,
};

const projectStub = {
  public_id: project.public_id,
  name: project.name,
  seller_name: 'Willow Labs',
  theme: project.theme,
  accent: project.accent,
  mark_url: project.mark_url,
  cover_url: project.cover_url,
  intro_video_url: project.intro_video_url,
  list_layout: null,
  cover_style: null,
  offers: [
    {
      link_id: item.link_id,
      slug: item.slug,
      name: item.display_metadata.name,
      cover_url: item.cover_url,
      price_minor: order.price_minor,
      currency: order.currency,
      quota: order.quota,
      quota_unit: order.quota_unit,
      validity_seconds: order.validity_seconds,
      availability: 'available',
      purchasable: true,
      gallery_layout: null,
      offer_position: 1,
    },
  ],
};

const stubs: Record<string, unknown> = {
  [`/v1/public/items/${item.link_id}`]: publicItem,
  [`/v1/public/projects/${project.public_id}`]: projectStub,
  '/v1/public/checkouts': { checkout_url: '/purchase' },
  '/v1/public/purchase': {
    payment_status: 'paid',
    fulfillment_status: 'fulfilled',
    claim_code: 'CLAIM-ABCD1234',
    order_id: order.id,
    offer_name: item.display_metadata.name,
    endpoint_url: item.endpoint_url,
    price_minor: order.price_minor,
    currency: order.currency,
    quota: order.quota,
    quota_unit: order.quota_unit,
    validity_seconds: order.validity_seconds,
    created_at: fixtureTime,
    payment_due_at: fixtureTime,
    offer_link_id: item.link_id,
    claimed_at: null,
    service_url: null,
    access_active: false,
    use_link: null,
  },
  '/v1/public/purchases': {
    purchases: [
      {
        order_id: order.id,
        offer_name: item.display_metadata.name,
        created_at: fixtureTime,
        payment_status: 'paid',
        fulfillment_status: 'fulfilled',
        claimed_at: null,
        access_active: false,
        use_link: null,
      },
    ],
  },
};

let activeOverrides: Record<string, unknown> = {};

function chromiumExecutable(): string {
  const candidates = [
    process.env.BUYER_TEST_CHROMIUM,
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
    'No Chromium found. Install Chrome, run `bunx playwright install chromium`, or set BUYER_TEST_CHROMIUM.',
  );
}

type ApiHandler = (
  route: Route,
  pathname: string,
  method: string,
) => Promise<boolean>;

type PageOptions = {
  /** Replaces a global stub for one path; looked up on every request. */
  overrides?: Record<string, unknown>;
  /** A non-GET answer, keyed by path. */
  replies?: Record<string, { status: number; body: unknown }>;
  /** Cookies set on the browser context before the page loads. */
  cookies?: Parameters<BrowserContext['addCookies']>[0];
  /** Handles a public API request before the default stubs; true if handled. */
  api?: ApiHandler;
};

async function openPage(
  browser: Browser,
  width: number,
  origin: string,
  path: string,
  options: PageOptions = {},
): Promise<{ page: Page; failures: string[]; apiRequests: string[] }> {
  const context = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 900 },
    reducedMotion: 'no-preference',
  });
  const apiRequests: string[] = [];
  activeOverrides = options.overrides ?? {};
  if (options.cookies) await context.addCookies(options.cookies);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    // Keep the test off the network: the font stylesheet appears, but empty.
    if (url.hostname === 'fonts.googleapis.com') {
      await route.fulfill({
        status: 200,
        contentType: 'text/css',
        body: '',
      });
      return;
    }
    if (url.hostname === 'fonts.gstatic.com') {
      await route.fulfill({ status: 404 });
      return;
    }
    if (url.hostname === 'img.example') {
      const name = url.pathname.replace(/^\/+/, '');
      const file = join(defaultsDir, name);
      if (
        name.endsWith('.svg') &&
        existsSync(file) &&
        normalize(file).startsWith(normalize(defaultsDir) + sep)
      ) {
        await route.fulfill({
          status: 200,
          contentType: 'image/svg+xml',
          body: readFileSync(file),
        });
      } else {
        await route.fulfill({ status: 404 });
      }
      return;
    }
    const pathname = url.pathname;
    if (!pathname.startsWith('/v1/')) {
      await route.continue();
      return;
    }
    apiRequests.push(pathname);
    const method = route.request().method();
    if (options.api && (await options.api(route, pathname, method))) return;
    if (method !== 'GET') {
      const reply = options.replies?.[pathname];
      if (reply) {
        await route.fulfill({
          status: reply.status,
          contentType: 'application/json',
          body: JSON.stringify(reply.body),
        });
        return;
      }
    }
    const overridden = options.overrides;
    const body =
      overridden && pathname in overridden
        ? overridden[pathname]
        : stubs[pathname];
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
  return { page, failures, apiRequests };
}

async function visible(
  locator: ReturnType<Page['locator']>,
  label: string,
): Promise<void> {
  try {
    await locator.waitFor({ state: 'visible', timeout: 15_000 });
  } catch {
    throw new Error(`${label} did not become visible`);
  }
}

/** Keep a viewport-sized screenshot at the width and height under test. */
async function captureViewport(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(screenshotDir, name) });
  if (evidenceDir) {
    mkdirSync(evidenceDir, { recursive: true });
    await page.screenshot({ path: join(evidenceDir, name) });
  }
}

describe('buyer visual', () => {
  let browser: Browser | undefined;
  let buyer: ReturnType<typeof createBuyerServer> | undefined;
  let origin = '';
  let output = '';

  beforeAll(async () => {
    output = await mkdtemp(join(tmpdir(), 'hummingbird-buyer-'));
    await build({
      root: buyerRoot,
      logLevel: 'silent',
      build: { outDir: output, emptyOutDir: true },
    });
    buyer = createBuyerServer({ clientDir: output });
    ({ url: origin } = await buyer.listen(0, '127.0.0.1'));
    await rm(screenshotDir, { recursive: true, force: true });
    mkdirSync(screenshotDir, { recursive: true });
    browser = await chromium.launch({
      executablePath: chromiumExecutable(),
      headless: true,
    });
  }, 180_000);

  afterAll(async () => {
    await browser?.close();
    await buyer?.close();
    if (output) await rm(output, { recursive: true, force: true });
  }, 60_000);

  it(
    'every buyer page renders at 390 and 1280 px without console error or 5xx',
    { timeout: 240_000 },
    async () => {
      const pages = [
        {
          name: 'home',
          path: `/p/${project.public_id}`,
          heading: 'Willow Labs',
          content: `a[href="/buy/${item.link_id}"]`,
        },
        {
          name: 'buy',
          path: `/buy/${item.link_id}`,
          heading: 'Demo item',
          content: 'button:has-text("Buy now")',
        },
        {
          name: 'purchase',
          path: '/purchase',
          heading: 'Payment received.',
          content: '[data-receipt-claim]',
        },
        {
          name: 'recover',
          path: '/recover',
          heading: 'Recover your purchase',
          content: 'button:has-text("Send code")',
        },
        {
          name: 'redeem',
          path: '/redeem',
          heading: 'Redeem a claim code',
          content: 'button:has-text("Check code")',
        },
        {
          name: 'purchases',
          path: '/purchases',
          heading: 'Your purchases',
          content: 'a[href="/purchase?order_id=order_1"]',
        },
      ];
      for (const width of [390, 1280]) {
        for (const entry of pages) {
          const label = `${entry.name} at ${width}px`;
          const { page, failures } = await openPage(
            browser!,
            width,
            origin,
            entry.path,
          );
          try {
            await visible(
              page.getByRole('heading', {
                level: 1,
                name: entry.heading,
                exact: true,
              }),
              `${label}: heading "${entry.heading}"`,
            );
            await visible(
              page.locator(entry.content).first(),
              `${label}: content "${entry.content}"`,
            );
            const overflow = await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            );
            expect(
              overflow,
              `${label}: page does not overflow horizontally`,
            ).toBeLessThanOrEqual(1);
            await page.waitForTimeout(250);
            await page.screenshot({
              path: join(screenshotDir, `${width}-${entry.name}.png`),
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
    'keeps the buy, receipt and recovery pages on their old contracts',
    { timeout: 120_000 },
    async () => {
      const buy = await openPage(browser!, 390, origin, `/buy/${item.link_id}`);
      try {
        await visible(
          buy.page.getByRole('heading', { level: 1, name: 'Demo item' }),
          'buy heading',
        );
        await visible(
          buy.page.getByRole('button', { name: 'Buy now' }),
          'buy action',
        );
        expect(buy.failures).toEqual([]);
      } finally {
        await buy.page.context().close();
      }

      const purchase = await openPage(browser!, 390, origin, '/purchase');
      try {
        await visible(
          purchase.page.locator('[data-receipt]'),
          'purchase receipt',
        );
        expect(
          (await purchase.page.locator('.receipt-stamp').innerText())
            .trim()
            .toLowerCase(),
        ).toMatch(/^paid · /);
        expect(await purchase.page.locator('.receipt-code').innerText()).toBe(
          'CLAIM-ABCD1234',
        );
        expect(purchase.failures).toEqual([]);
      } finally {
        await purchase.page.context().close();
      }
    },
  );

  it(
    'puts Your purchases first in the buyer header and drops the Guide link',
    { timeout: 120_000 },
    async () => {
      const page = await openPage(browser!, 390, origin, '/purchases');
      try {
        const right = page.page.locator('.buyer-band-right');
        const links = right.locator('a');
        expect(await links.count()).toBe(1);
        expect(await links.first().textContent()).toBe('Your purchases');
        expect(await links.first().getAttribute('href')).toBe('/purchases');
        expect(await right.locator('a', { hasText: 'Guide' }).count()).toBe(0);
        expect(await right.locator('a').first().isVisible()).toBe(true);
        expect(page.failures).toEqual([]);
      } finally {
        await page.page.context().close();
      }
    },
  );

  it(
    'lists remembered purchases with a purchase page link and a copy reminder',
    { timeout: 120_000 },
    async () => {
      const purchases = await openPage(browser!, 390, origin, '/purchases');
      try {
        await visible(
          purchases.page.getByRole('heading', {
            level: 1,
            name: 'Your purchases',
          }),
          'purchases heading',
        );
        await visible(
          purchases.page.locator('a[href="/purchase?order_id=order_1"]'),
          'purchase page link',
        );
        expect(
          (
            await purchases.page.locator('[data-purchases-page]').innerText()
          ).trim(),
        ).toContain('Demo item');
        expect(
          (
            await purchases.page.locator('[data-purchases-page]').innerText()
          ).trim(),
        ).toContain('reminder');
        expect(
          await purchases.page.locator('a[href="/recover"]').count(),
        ).toBeGreaterThanOrEqual(1);
        expect(purchases.failures).toEqual([]);
      } finally {
        await purchases.page.context().close();
      }
    },
  );

  it(
    'migrates a legacy fm_purchase cookie when listing purchases',
    { timeout: 120_000 },
    async () => {
      const legacyHandle = 'legacy-handle';
      const migratedValue = encodeURIComponent(JSON.stringify([legacyHandle]));
      const purchases = await openPage(browser!, 390, origin, '/purchases', {
        cookies: [
          {
            name: 'fm_purchase',
            value: legacyHandle,
            domain: new URL(origin).hostname,
            path: '/v1/public/purchase',
          },
        ],
        api: async (route, pathname) => {
          const cookie = (await route.request().allHeaders()).cookie ?? '';
          if (pathname === '/v1/public/purchases') {
            // Only the /v1/public list cookie reaches this route.
            const migrated = cookie.includes(`hb_purchase=${migratedValue}`);
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(
                migrated ? stubs['/v1/public/purchases'] : { purchases: [] },
              ),
            });
            return true;
          }
          if (pathname === '/v1/public/purchase') {
            const legacy = cookie.includes(
              `fm_purchase=${encodeURIComponent(legacyHandle)}`,
            );
            if (!legacy) {
              await route.fulfill({
                status: 404,
                contentType: 'application/json',
                body: JSON.stringify({
                  code: 'not_found',
                  message: 'purchase not found',
                }),
              });
              return true;
            }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              headers: {
                'set-cookie': `hb_purchase=${migratedValue}; Path=/v1/public; HttpOnly; SameSite=Lax`,
              },
              body: JSON.stringify(stubs['/v1/public/purchase']),
            });
            return true;
          }
          return false;
        },
      });
      try {
        await visible(
          purchases.page.locator('a[href="/purchase?order_id=order_1"]'),
          'migrated purchase link',
        );
        expect(purchases.failures).toEqual([]);
      } finally {
        await purchases.page.context().close();
      }
    },
  );

  it(
    'stops fetching remembered purchases after it loads them',
    { timeout: 120_000 },
    async () => {
      const purchases = await openPage(browser!, 390, origin, '/purchases');
      try {
        await visible(
          purchases.page.getByRole('heading', {
            level: 1,
            name: 'Your purchases',
          }),
          'purchases heading',
        );
        const loads = () =>
          purchases.apiRequests.filter(
            (path) => path === '/v1/public/purchases',
          ).length;
        await purchases.page.waitForTimeout(250);
        const settled = loads();
        await purchases.page.waitForTimeout(500);
        expect(loads()).toBe(settled);
      } finally {
        await purchases.page.context().close();
      }
    },
  );

  it(
    'shows the paid use link on the purchase page while access is active',
    { timeout: 120_000 },
    async () => {
      const useLink = 'https://creator.example/use?hb_use=test-secret';
      const purchase = await openPage(browser!, 390, origin, '/purchase', {
        overrides: {
          '/v1/public/purchase': {
            ...(stubs['/v1/public/purchase'] as Record<string, unknown>),
            claim_code: null,
            claimed_at: fixtureTime,
            service_url: 'https://creator.example/use',
            access_active: true,
            use_link: useLink,
          },
        },
      });
      try {
        await visible(
          purchase.page.getByRole('heading', {
            level: 1,
            name: 'Your access is live.',
          }),
          'purchase live heading',
        );
        expect(
          (
            await purchase.page.locator('[data-receipt-use-link]').innerText()
          ).trim(),
        ).toContain(useLink);
        await visible(
          purchase.page.getByRole('button', { name: 'Copy' }),
          'copy use link',
        );
        const open = purchase.page.getByRole('link', { name: 'Open' });
        await visible(open, 'open use link');
        expect(await open.getAttribute('href')).toBe(useLink);
        expect(await open.getAttribute('target')).toBe('_blank');
        expect(await open.getAttribute('rel')).toBe('noopener noreferrer');
        expect(
          await purchase.page.locator('.receipt-access .label').innerText(),
        ).toBe('USE LINK');
        const linkBox = await purchase.page
          .locator('[data-receipt-use-link] .mono')
          .boundingBox();
        const actionsBox = await purchase.page
          .locator('.receipt-secret-actions')
          .boundingBox();
        const copyBox = await purchase.page
          .locator('.receipt-secret-actions .copy-secret')
          .boundingBox();
        const openBox = await open.boundingBox();
        expect(linkBox && actionsBox && copyBox && openBox).toBeTruthy();
        if (linkBox && actionsBox && copyBox && openBox) {
          expect(actionsBox.y).toBeGreaterThanOrEqual(
            linkBox.y + linkBox.height - 1,
          );
          expect(Math.abs(actionsBox.x - linkBox.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(copyBox.y - openBox.y)).toBeLessThanOrEqual(1);
          expect(Math.abs(copyBox.height - openBox.height)).toBeLessThanOrEqual(
            1,
          );
          expect(openBox.x - (copyBox.x + copyBox.width)).toBeCloseTo(10, 0);
        }
        expect(purchase.failures).toEqual([]);
      } finally {
        await purchase.page.context().close();
      }
    },
  );

  it(
    'keeps the access-key wording when a no-service-URL order is claimed again',
    { timeout: 120_000 },
    async () => {
      const purchase = await openPage(browser!, 390, origin, '/purchase', {
        overrides: {
          '/v1/public/purchase': {
            ...(stubs['/v1/public/purchase'] as Record<string, unknown>),
            claim_code: null,
            claimed_at: fixtureTime,
            service_url: null,
            access_active: true,
            use_link: null,
          },
        },
      });
      try {
        await visible(
          purchase.page.getByRole('heading', {
            level: 1,
            name: 'Your access is live.',
          }),
          'purchase access-key heading',
        );
        expect(
          (await purchase.page.locator('.receipt-sub').innerText()).trim(),
        ).toBe('Use this key with the endpoint.');
        expect(
          await purchase.page.locator('.receipt-access .label').innerText(),
        ).toBe('ACCESS KEY');
        expect(
          await purchase.page.locator('[data-receipt-use-link]').count(),
        ).toBe(0);
        expect(
          (await purchase.page.locator('.receipt-note').innerText()).trim(),
        ).toContain('This key was shown once when you claimed it.');
        expect(
          await purchase.page.locator('[data-receipt]').innerText(),
        ).not.toContain('no longer active');
        expect(
          await purchase.page.getByRole('link', { name: 'Open' }).count(),
        ).toBe(0);
        expect(purchase.failures).toEqual([]);
      } finally {
        await purchase.page.context().close();
      }
    },
  );

  it(
    'shows the access key with no link right after claiming a no-service-URL order',
    { timeout: 120_000 },
    async () => {
      const purchase = await openPage(browser!, 390, origin, '/purchase', {
        replies: {
          '/v1/public/claims/redeem': {
            status: 200,
            body: {
              entitlement_id: 'entitlement_1',
              access_secret: 'hb_paid_secret_shown_once',
              expires_at: fixtureTime,
              use_link: null,
            },
          },
        },
      });
      try {
        await visible(
          purchase.page.getByRole('button', { name: 'Claim this code' }),
          'claim button',
        );
        await purchase.page
          .getByRole('button', { name: 'Claim this code' })
          .click();
        await visible(
          purchase.page.getByRole('heading', {
            level: 1,
            name: 'Your access is live.',
          }),
          'purchase claimed access-key heading',
        );
        expect(
          (await purchase.page.locator('.receipt-sub').innerText()).trim(),
        ).toBe('Use this key with the endpoint.');
        expect(
          await purchase.page.locator('.receipt-access .label').innerText(),
        ).toBe('ACCESS KEY');
        expect(
          await purchase.page.locator('[data-receipt-access]').innerText(),
        ).toContain('hb_paid_••••••once');
        expect(
          await purchase.page.locator('[data-receipt-use-link]').count(),
        ).toBe(0);
        expect(
          await purchase.page.locator('[data-receipt]').innerText(),
        ).not.toContain('Use the link below');
        expect(purchase.failures).toEqual([]);
      } finally {
        await purchase.page.context().close();
      }
    },
  );

  it(
    'shows a no-longer-active message after a service-URL order ends',
    { timeout: 120_000 },
    async () => {
      const purchase = await openPage(browser!, 390, origin, '/purchase', {
        overrides: {
          '/v1/public/purchase': {
            ...(stubs['/v1/public/purchase'] as Record<string, unknown>),
            claim_code: null,
            claimed_at: fixtureTime,
            service_url: 'https://creator.example/use',
            access_active: false,
            use_link: null,
          },
        },
      });
      try {
        await visible(
          purchase.page.getByRole('heading', {
            level: 1,
            name: 'Your order is paid.',
          }),
          'purchase ended heading',
        );
        expect(
          (await purchase.page.locator('.receipt-sub').innerText()).trim(),
        ).toBe('Your order is paid. This access is no longer active.');
        expect(
          await purchase.page.locator('.receipt-access .label').innerText(),
        ).toBe('USE LINK');
        expect(
          (await purchase.page.locator('.receipt-access').innerText()).trim(),
        ).toContain('The use link is shown only while your access is active.');
        expect(
          await purchase.page.locator('[data-receipt-use-link]').count(),
        ).toBe(0);
        expect(purchase.failures).toEqual([]);
      } finally {
        await purchase.page.context().close();
      }
    },
  );

  it(
    'previews a claim code, claims it, and shows the live use link receipt',
    { timeout: 120_000 },
    async () => {
      const useLink = 'https://creator.example/use?hb_use=hb_redeem_secret';
      const redeem = await openPage(browser!, 390, origin, '/redeem', {
        replies: {
          '/v1/public/claims/preview': {
            status: 200,
            body: {
              name: item.display_metadata.name,
              description: item.display_metadata.description,
              image_url: item.display_metadata.image_url,
              price_minor: order.price_minor,
              currency: order.currency,
              quota: order.quota,
              quota_unit: order.quota_unit,
              validity_seconds: order.validity_seconds,
              seller_name: 'Willow Labs',
              endpoint_url: item.endpoint_url,
              created_at: fixtureTime,
            },
          },
          '/v1/public/claims/redeem': {
            status: 200,
            body: {
              entitlement_id: 'entitlement_1',
              access_secret: 'hb_redeem_secret',
              expires_at: fixtureTime,
              use_link: useLink,
            },
          },
        },
      });
      try {
        await visible(
          redeem.page.getByRole('heading', {
            level: 1,
            name: 'Redeem a claim code',
          }),
          'redeem heading',
        );
        await redeem.page.getByLabel('Claim code').fill('CLAIM-ABCD1234');
        await redeem.page.getByRole('button', { name: 'Check code' }).click();
        await visible(
          redeem.page.getByRole('heading', {
            level: 1,
            name: 'Demo item',
          }),
          'redeem preview heading',
        );
        expect(
          (await redeem.page.locator('.buyer-seller').innerText()).trim(),
        ).toContain('Willow Labs');
        expect(
          await redeem.page
            .locator('[data-redeem-confirm] img.buyer-hero-image')
            .getAttribute('src'),
        ).toBe(item.display_metadata.image_url);
        expect(
          await redeem.page.locator('[data-redeem-confirm]').innerText(),
        ).toContain('creator.example');
        expect(redeem.page.url()).toContain('/redeem');
        expect(redeem.page.url()).not.toContain('CLAIM-ABCD1234');
        await redeem.page
          .getByRole('button', { name: 'Claim this code' })
          .click();
        await visible(
          redeem.page.locator('[data-redeem-receipt]'),
          'redeem receipt',
        );
        await visible(
          redeem.page.getByRole('heading', {
            level: 1,
            name: 'Your access is live.',
          }),
          'redeem live heading',
        );
        expect(
          (
            await redeem.page.locator('[data-receipt-use-link]').innerText()
          ).trim(),
        ).toContain(useLink);
        const open = redeem.page.getByRole('link', { name: 'Open' });
        await visible(open, 'redeem open use link');
        expect(await open.getAttribute('href')).toBe(useLink);
        expect(await open.getAttribute('target')).toBe('_blank');
        expect(await open.getAttribute('rel')).toBe('noopener noreferrer');
        expect(
          await redeem.page.locator('.receipt-access .label').innerText(),
        ).toBe('USE LINK');
        expect(
          await redeem.page.locator('[data-redeem-receipt]').innerText(),
        ).not.toContain('CLAIM-ABCD1234');
        expect(redeem.failures).toEqual([]);
      } finally {
        await redeem.page.context().close();
      }
    },
  );

  it(
    'shows the access key once when a redeemed claim has no service URL',
    { timeout: 120_000 },
    async () => {
      const redeem = await openPage(browser!, 390, origin, '/redeem', {
        replies: {
          '/v1/public/claims/preview': {
            status: 200,
            body: {
              name: item.display_metadata.name,
              description: item.display_metadata.description,
              image_url: item.display_metadata.image_url,
              price_minor: order.price_minor,
              currency: order.currency,
              quota: order.quota,
              quota_unit: order.quota_unit,
              validity_seconds: order.validity_seconds,
              seller_name: 'Willow Labs',
              endpoint_url: item.endpoint_url,
              created_at: fixtureTime,
            },
          },
          '/v1/public/claims/redeem': {
            status: 200,
            body: {
              entitlement_id: 'entitlement_1',
              access_secret: 'hb_redeem_secret',
              expires_at: fixtureTime,
              use_link: null,
            },
          },
        },
      });
      try {
        await redeem.page.getByLabel('Claim code').fill('CLAIM-ABCD1234');
        await redeem.page.getByRole('button', { name: 'Check code' }).click();
        await visible(
          redeem.page.getByRole('heading', {
            level: 1,
            name: 'Demo item',
          }),
          'redeem preview heading',
        );
        await redeem.page
          .getByRole('button', { name: 'Claim this code' })
          .click();
        await visible(
          redeem.page.locator('[data-redeem-receipt]'),
          'redeem receipt',
        );
        expect(
          (await redeem.page.locator('.receipt-sub').innerText()).trim(),
        ).toBe('Use this key with the endpoint.');
        expect(
          await redeem.page.locator('.receipt-access .label').innerText(),
        ).toBe('ACCESS KEY');
        expect(
          (
            await redeem.page.locator('[data-receipt-access]').innerText()
          ).trim(),
        ).toContain('hb_redee••••••cret');
        expect(
          await redeem.page.locator('[data-receipt-use-link]').count(),
        ).toBe(0);
        expect(
          await redeem.page.getByRole('link', { name: 'Open' }).count(),
        ).toBe(0);
        expect(redeem.failures).toEqual([]);
      } finally {
        await redeem.page.context().close();
      }
    },
  );

  it(
    'keeps a buyer on the claim code form when the code is not found',
    { timeout: 120_000 },
    async () => {
      const redeem = await openPage(browser!, 390, origin, '/redeem', {
        replies: {
          '/v1/public/claims/preview': {
            status: 404,
            body: { code: 'not_found', message: 'claim not found' },
          },
        },
      });
      try {
        await redeem.page.getByLabel('Claim code').fill('NOPE');
        await redeem.page.getByRole('button', { name: 'Check code' }).click();
        await visible(
          redeem.page.getByText(
            'No unredeemed claim matches that code. Check the code and try again.',
          ),
          'redeem not found message',
        );
        expect(
          await redeem.page
            .getByRole('heading', {
              level: 1,
              name: 'Redeem a claim code',
            })
            .count(),
        ).toBe(1);
        expect(
          redeem.failures.filter((line) => !line.includes('status of 404')),
        ).toEqual([]);
      } finally {
        await redeem.page.context().close();
      }
    },
  );

  it(
    'renders client pages and buys after validating the recovery email',
    { timeout: 120_000 },
    async () => {
      const home = await openPage(
        browser!,
        390,
        origin,
        `/p/${project.public_id}`,
      );
      try {
        await visible(
          home.page.getByRole('heading', { level: 1, name: 'Willow Labs' }),
          'client-rendered project page heading',
        );
        const offerLink = home.page.getByRole('link', { name: /Demo item/ });
        await visible(offerLink, 'client-rendered offer link');
        expect(await offerLink.getAttribute('href')).toBe(
          `/buy/${item.link_id}`,
        );
        expect(home.failures).toEqual([]);
      } finally {
        await home.page.context().close();
      }

      const buy = await openPage(browser!, 390, origin, `/buy/${item.link_id}`);
      try {
        await visible(
          buy.page.getByRole('heading', { level: 1, name: 'Demo item' }),
          'client-rendered buy heading',
        );
        await buy.page.locator('#email').fill('not-an-email');
        await buy.page.getByRole('button', { name: 'Buy now' }).click();
        await visible(buy.page.locator('.errmsg'), 'client email error');
        expect(await buy.page.locator('.errmsg').textContent()).toBe(
          'Check that email address.',
        );
        expect(await buy.page.locator('#email').inputValue()).toBe(
          'not-an-email',
        );
        expect(
          await buy.page.locator('#email').getAttribute('aria-invalid'),
        ).toBe('true');
        expect(
          await buy.page.locator('#email').getAttribute('aria-describedby'),
        ).toBe('email-error');
        expect(buy.page.url()).toBe(`${origin}/buy/${item.link_id}`);
        await buy.page.locator('#email').pressSequentially('x');
        await expect.poll(() => buy.page.locator('.errmsg').count()).toBe(0);
        await buy.page.locator('#email').fill('');
        await Promise.all([
          buy.page.waitForURL(`${origin}/purchase`),
          buy.page.getByRole('button', { name: 'Buy now' }).click(),
        ]);
        expect(buy.page.url()).toBe(`${origin}/purchase`);
        expect(buy.failures).toEqual([]);
      } finally {
        await buy.page.context().close();
      }
    },
  );

  it(
    'applies coupon codes on the live buy page and sends only a valid code to checkout',
    { timeout: 120_000 },
    async () => {
      const quoteRequests: unknown[] = [];
      const checkoutBodies: Record<string, unknown>[] = [];
      let releaseValidQuote = () => {};
      const validQuoteGate = new Promise<void>((resolve) => {
        releaseValidQuote = resolve;
      });
      const api = async (
        route: Route,
        pathname: string,
        method: string,
      ): Promise<boolean> => {
        if (pathname === '/v1/public/coupons/quote' && method === 'POST') {
          const body = route.request().postDataJSON() as {
            sellable_item_link_id: string;
            code: string;
          };
          quoteRequests.push(body);
          if (body.code === 'SAVE20') await validQuoteGate;
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(
              body.code === 'SAVE20'
                ? { valid: true, discount_minor: 500, final_price_minor: 1500 }
                : { valid: false },
            ),
          });
          return true;
        }
        if (pathname === '/v1/public/checkouts' && method === 'POST') {
          checkoutBodies.push(
            route.request().postDataJSON() as Record<string, unknown>,
          );
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ checkout_url: '/purchase' }),
          });
          return true;
        }
        return false;
      };

      const invalid = await openPage(
        browser!,
        390,
        origin,
        `/buy/${item.link_id}`,
        { api },
      );
      try {
        await visible(
          invalid.page.getByRole('heading', { level: 1, name: 'Demo item' }),
          'buy heading for invalid coupon',
        );
        await invalid.page.locator('details.buyer-coupon summary').click();
        const input = invalid.page.getByLabel('Coupon code');
        await visible(input, 'coupon code input');
        expect(
          await invalid.page.locator('#buyer-coupon').getAttribute('maxlength'),
        ).toBe('64');
        expect(
          await invalid.page
            .locator('#buyer-coupon')
            .getAttribute('autocomplete'),
        ).toBe('off');
        const apply = invalid.page.getByRole('button', { name: 'Apply' });
        expect(await apply.isDisabled()).toBe(true);
        await input.fill('NOPE');
        expect(await apply.isDisabled()).toBe(false);
        await apply.click();
        await visible(
          invalid.page.getByText('That code is not valid for this offer.'),
          'invalid coupon message',
        );
        expect(await invalid.page.locator('.buyer-coupon-ok').count()).toBe(0);
        expect(
          (await invalid.page.locator('.price-lg').innerText()).trim(),
        ).toBe('$20.00');
        expect(quoteRequests).toEqual([
          { sellable_item_link_id: item.link_id, code: 'NOPE' },
        ]);
        await Promise.all([
          invalid.page.waitForURL(`${origin}/purchase`),
          invalid.page.getByRole('button', { name: 'Buy now' }).click(),
        ]);
        expect(checkoutBodies).toHaveLength(1);
        expect(checkoutBodies[0]).not.toHaveProperty('coupon_code');
        expect(invalid.failures).toEqual([]);
      } finally {
        await invalid.page.context().close();
      }

      const valid = await openPage(
        browser!,
        390,
        origin,
        `/buy/${item.link_id}`,
        { api },
      );
      try {
        await visible(
          valid.page.getByRole('heading', { level: 1, name: 'Demo item' }),
          'buy heading for valid coupon',
        );
        await valid.page.locator('details.buyer-coupon summary').click();
        const input = valid.page.getByLabel('Coupon code');
        await visible(input, 'coupon code input for valid code');
        await input.fill('SAVE20');
        await valid.page.getByRole('button', { name: 'Apply' }).click();
        const checking = valid.page.getByRole('button', { name: 'Checking…' });
        await visible(checking, 'coupon checking button');
        expect(await checking.isDisabled()).toBe(true);
        releaseValidQuote();
        await visible(
          valid.page.getByText('Code SAVE20 applied · $5.00 off'),
          'valid coupon message',
        );
        expect((await valid.page.locator('.price-lg').innerText()).trim()).toBe(
          '$15.00',
        );
        expect(quoteRequests).toContainEqual({
          sellable_item_link_id: item.link_id,
          code: 'SAVE20',
        });
        await Promise.all([
          valid.page.waitForURL(`${origin}/purchase`),
          valid.page.getByRole('button', { name: 'Buy now' }).click(),
        ]);
        expect(checkoutBodies).toHaveLength(2);
        expect(checkoutBodies[1]).toMatchObject({
          sellable_item_link_id: item.link_id,
          coupon_code: 'SAVE20',
        });
        expect(valid.failures).toEqual([]);
      } finally {
        await valid.page.context().close();
      }
    },
  );

  it(
    're-checks availability on Try again without starting checkout',
    { timeout: 120_000 },
    async () => {
      const itemPath = `/v1/public/items/${item.link_id}`;
      const checkout = vi.fn();
      const buy = await openPage(
        browser!,
        390,
        origin,
        `/buy/${item.link_id}`,
        {
          overrides: {
            [itemPath]: {
              ...publicItem,
              availability: 'unknown',
              available: false,
              purchasable: false,
            },
          },
          api: async (route, pathname, method) => {
            if (pathname === '/v1/public/checkouts' && method === 'POST') {
              checkout();
            }
            return false;
          },
        },
      );
      try {
        await visible(
          buy.page.getByRole('button', { name: 'Try again' }),
          'Try again button',
        );
        expect(
          await buy.page
            .getByText('The seller’s service could not be reached. Try again.')
            .isVisible(),
        ).toBe(true);
        activeOverrides[itemPath] = publicItem;
        await buy.page.getByRole('button', { name: 'Try again' }).click();
        await visible(
          buy.page.getByRole('button', { name: 'Buy now' }),
          'Buy now after retry',
        );
        expect(checkout).not.toHaveBeenCalled();
        expect(buy.failures).toEqual([]);
      } finally {
        await buy.page.context().close();
      }
    },
  );

  it(
    'falls back to theme art and clears the email error with JavaScript on',
    { timeout: 120_000 },
    async () => {
      const broken = 'https://img.example/missing.svg';
      const brokenVideo = 'https://img.example/missing.mp4';
      const projectPath = `/v1/public/projects/${project.public_id}`;
      const itemPath = `/v1/public/items/${item.link_id}`;

      const exhibit = await openPage(
        browser!,
        390,
        origin,
        `/p/${project.public_id}`,
        {
          overrides: {
            [projectPath]: {
              ...projectStub,
              theme: 'exhibit',
              accent: 'amber',
              mark_url: broken,
              cover_url: broken,
              intro_video_url: brokenVideo,
              offers: [{ ...projectStub.offers[0], cover_url: broken }],
            },
          },
        },
      );
      try {
        await visible(
          exhibit.page.locator('body.t-exhibit'),
          'exhibit project page',
        );
        await expect
          .poll(() => exhibit.page.locator('.mark, .vblock').count())
          .toBe(0);
        await expect
          .poll(() => exhibit.page.locator('.hero .bg').getAttribute('src'))
          .toBe('/media/defaults/exhibit-cover.svg');
        await expect
          .poll(() => exhibit.page.locator('.card .img').getAttribute('src'))
          .toBe('/media/defaults/exhibit-offer-1.svg');
        await visible(
          exhibit.page.locator('.hero .title'),
          'exhibit hero title after failed media',
        );
        expect(await exhibit.page.locator('.card').count()).toBe(1);
      } finally {
        await exhibit.page.context().close();
      }

      const index = await openPage(
        browser!,
        390,
        origin,
        `/p/${project.public_id}`,
        {
          overrides: {
            [projectPath]: {
              ...projectStub,
              theme: 'index',
              accent: 'cobalt',
              mark_url: broken,
              cover_url: broken,
              offers: [{ ...projectStub.offers[0], cover_url: broken }],
            },
          },
        },
      );
      try {
        await visible(index.page.locator('body.t-index'), 'index project page');
        await expect
          .poll(() => index.page.locator('.banner').getAttribute('src'))
          .toBe('/media/defaults/index-cover.svg');
        await expect
          .poll(() => index.page.locator('.row .thumb').getAttribute('src'))
          .toBe('/media/defaults/index-offer-1.svg');
        expect(await index.page.locator('.nothumb').count()).toBe(0);
      } finally {
        await index.page.context().close();
      }

      const buy = await openPage(
        browser!,
        390,
        origin,
        `/buy/${item.link_id}`,
        {
          overrides: {
            [itemPath]: {
              ...publicItem,
              cover_url: broken,
              gallery_urls: [broken, 'https://img.example/missing2.svg'],
            },
          },
        },
      );
      try {
        await visible(buy.page.locator('body.t-slip'), 'slip buy page');
        await expect.poll(() => buy.page.locator('.gblock').count()).toBe(0);
        await expect
          .poll(() => buy.page.locator('.cover').getAttribute('src'))
          .toBe('/media/defaults/slip-offer-1.svg');
        expect(
          buy.failures.filter((line) => !line.includes('status of 404')),
        ).toEqual([]);
        await visible(
          buy.page.getByRole('button', { name: 'Buy now' }),
          'buy form after failed media',
        );
      } finally {
        await buy.page.context().close();
      }

      const form = await openPage(
        browser!,
        390,
        origin,
        `/buy/${item.link_id}`,
      );
      try {
        await form.page.locator('#email').fill('not-an-email');
        await form.page.getByRole('button', { name: 'Buy now' }).click();
        await visible(form.page.locator('.errmsg'), 'client email error');
        expect(
          await form.page.locator('#email').getAttribute('aria-invalid'),
        ).toBe('true');
        expect(form.page.url()).toBe(`${origin}/buy/${item.link_id}`);
        expect(
          await form.page
            .locator('#email')
            .evaluate((element) => element === document.activeElement),
        ).toBe(true);
        await form.page.locator('#email').pressSequentially('x');
        await expect.poll(() => form.page.locator('.errmsg').count()).toBe(0);
        expect(
          await form.page.locator('#email').getAttribute('aria-invalid'),
        ).toBeNull();
        expect(
          await form.page.locator('#email').getAttribute('aria-describedby'),
        ).toBeNull();
        expect(form.failures).toEqual([]);
      } finally {
        await form.page.context().close();
      }
    },
  );

  it(
    'renders the six buyer themes at both widths',
    { timeout: 180_000 },
    async () => {
      const themes = [
        {
          theme: 'slip',
          accent: 'rust',
          cover: 'https://img.example/aurora.svg',
        },
        {
          theme: 'exhibit',
          accent: 'amber',
          cover: 'https://img.example/ember.svg',
        },
        {
          theme: 'index',
          accent: 'cobalt',
          cover: 'https://img.example/grove.svg',
        },
        {
          theme: 'pillow',
          accent: 'bubblegum',
          cover: 'https://img.example/aurora.svg',
        },
        {
          theme: 'prompt',
          accent: 'phosphor',
          cover: 'https://img.example/ember.svg',
        },
        {
          theme: 'stamp',
          accent: 'tomato',
          cover: 'https://img.example/grove.svg',
        },
      ] as const;
      const gallery = [
        'https://img.example/tide.svg',
        'https://img.example/grove.svg',
      ];

      for (const width of [1440, 390]) {
        for (const entry of themes) {
          const path = `/v1/public/items/${item.link_id}`;
          const { page, failures } = await openPage(
            browser!,
            width,
            origin,
            `/buy/${item.link_id}`,
            {
              overrides: {
                [path]: {
                  ...publicItem,
                  cover_url: entry.cover,
                  video_url: null,
                  gallery_urls: [...gallery],
                  project: {
                    ...project,
                    theme: entry.theme,
                    accent: entry.accent,
                  },
                },
              },
            },
          );
          try {
            await visible(
              page.locator(`body.t-${entry.theme}.acc-${entry.accent}`),
              `${entry.theme} buyer page`,
            );
            await page.waitForFunction(() =>
              Array.from(document.images).every((image) => image.complete),
            );
            expect(failures).toEqual([]);
            await captureViewport(page, `buyer-${entry.theme}-${width}.png`);
          } finally {
            await page.context().close();
          }
        }
      }
    },
  );
});
