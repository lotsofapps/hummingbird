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

const auditEntry2 = {
  id: 'audit_2',
  actor_type: 'buyer',
  actor_id: 'buyer_1',
  entity_type: 'order',
  entity_id: order.id,
  action: 'order.paid',
  before_state: { payment_status: 'pending' },
  after_state: { payment_status: 'paid', quota: 100 },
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
        expect(await page.locator('.tab svg').count()).toBe(6);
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
        await page.getByRole('button', { name: 'New item' }).click();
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
});
