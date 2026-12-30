// Browser test for the Hummingbird console, at phone and desktop width.
//
// It builds the dashboard exactly as `bun run build` does, serves the static
// output from a loopback server, stubs the Creator API routes, and loads each
// place and Setup page in Chromium. For every page and width it asserts the
// heading renders, the API-backed content is present, no console error or
// uncaught exception was raised, and no request answered 5xx. Behaviour tests
// then drive the flows the function map names: a sale pane, the offer wizard,
// plan rollback, project rename and archive, endpoint replace, token issue and
// revoke, and the activity range. Screenshots land in
// apps/dashboard/test-results/dashboard-visual/.
//
// The browser is a system Chrome, or a Chromium installed by
// `bunx playwright install chromium`, or the executable named in
// DASHBOARD_TEST_CHROMIUM. Only playwright-core is installed; the browser is
// not vendored.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
import { integrationClaimCodeRequest } from '@hummingbird/contracts';
import { build } from 'vite';

const dashboardRoot = fileURLToPath(new URL('..', import.meta.url));
const screenshotDir = join(dashboardRoot, 'test-results', 'dashboard-visual');
/** Set to a folder to also keep review screenshots there (for docs/evidence). */
const evidenceDir = process.env.DASHBOARD_EVIDENCE_DIR;
const fixtureTime = '2026-11-18T08:00:00.000Z';
const onePixelGif =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const project = {
  id: 'project_1',
  name: 'Default',
  public_id: 'pub_project_1',
  theme: 'slip',
  accent: 'rust',
  mark_url: null,
  cover_url: null,
  intro_video_url: null,
  list_layout: null,
  cover_style: null,
  status: 'live',
  config: {
    sandbox: {
      service_url: 'https://creator.example/sandbox',
      payment_paths: ['direct_sale'],
      checkout_url: null,
      params: { env: 'sandbox' },
    },
    live: {
      service_url: 'https://creator.example/use',
      payment_paths: ['provider_checkout'],
      checkout_url: 'https://creator.example/checkout',
      params: { tenant: 'acme' },
    },
  },
  on_sale: { on_sale: true },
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
  link_id: 'demoLink1234',
  plan_version_id: plan.id,
  product_ref: 'prod_demo_1',
  endpoint_url: 'https://creator.example/metadata',
  service_id: null,
  service_name: null,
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
  stage: 'published',
  on_sale: { on_sale: true },
  published_at: fixtureTime,
  created_at: fixtureTime,
};

const connections = {
  display_name: 'Acme Studio',
  creator_connections: [
    {
      id: 'connection_1',
      project_id: project.id,
      endpoint_url: 'https://creator.example/metadata',
      created_at: fixtureTime,
      updated_at: fixtureTime,
    },
  ],
};

const service = {
  id: 'service_1',
  project_id: project.id,
  name: 'Credit lookup',
  path: '/use',
  normalized_path: '/use',
  service_url: 'https://creator.example/use',
  linked_offers: 1,
  created_at: fixtureTime,
  updated_at: fixtureTime,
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
};

const order = {
  id: 'order_1',
  project_id: project.id,
  sellable_item_id: item.id,
  slug: item.slug,
  plan_version_id: plan.id,
  payment_status: 'paid',
  fulfillment_status: 'fulfilled',
  price_minor: 2000,
  currency: 'USD',
  paid_amount_minor: 2000,
  paid_currency: 'USD',
  quota: 100,
  quota_unit: 'requests',
  validity_seconds: 2_592_000,
  product_ref: 'prod_demo_1',
  display_metadata: item.display_metadata,
  mode: 'live',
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
  occurred_at: new Date().toISOString(),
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
  occurred_at: new Date(Date.now() - 2 * 86_400_000).toISOString(),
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

const signInProviders = [
  { id: 'oidc', label: 'OIDC', login_path: '/auth/login/oidc' },
  { id: 'github', label: 'GitHub', login_path: '/auth/login/github' },
];

const signedOut = {
  getReplies: {
    '/auth/me': {
      status: 401,
      body: { code: 'unauthorized', message: 'Not signed in' },
    },
  },
};

/** A signed-out `/auth/me` is the expected 401, not a page failure. */
function withoutSignedOut401(failures: string[]): string[] {
  return failures.filter((failure) => !failure.includes('401 (Unauthorized)'));
}

/** A route that answers 404 on purpose is not a page failure. */
function withoutExpected404(failures: string[]): string[] {
  return failures.filter((failure) => !failure.includes('404 (Not Found)'));
}

const stubs: Record<string, unknown> = {
  '/auth/me': { creator_id: 'creator_1' },
  '/v1/projects': [project],
  '/v1/service-plan': {
    status: 'active',
    tier: 'studio',
    studio_extra_blocks: 1,
    waffo_order_id: 'sub_1',
    current_period_end: '2027-01-01T00:00:00.000Z',
    price_minor: 2500,
    currency: 'USD',
    live_service_limit: 15,
    live_services: 1,
    available_live_services: 14,
    sandbox_limit: 7,
    sandbox_projects: 0,
    restricted_service_count: 0,
    restricted_services: [],
    pending_change: null,
    notices: [],
  },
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
    item: {
      ...item,
      id: 'item_2',
      slug: 'starter-pack',
      stage: 'draft',
      on_sale: {
        on_sale: false,
        reason_code: 'offer_draft',
        reason: 'This offer is a draft. Publish it before it can sell.',
        fix_url: '/offers',
      },
      published_at: null,
    },
  },
  '/v1/connections': connections,
  '/v1/services': [service],
  '/v1/api-tokens': {
    api_tokens: [
      { id: 'token_active_1', created_at: fixtureTime, revoked_at: null },
      {
        id: 'token_revoked_1',
        created_at: fixtureTime,
        revoked_at: fixtureTime,
      },
    ],
  },
  '/v1/coupons': { coupons: [coupon] },
  '/v1/orders': [order],
  '/v1/public/config': { buyer_url: null },
  '/v1/claims': [issuedClaim],
  '/v1/notifications': { email: 'y***@northline.dev' },
  '/v1/entitlements': [entitlement],
  '/v1/audit': [auditEntry, auditEntry2],
};

type Case = {
  name: string;
  path: string;
  heading: string;
  level: 1 | 2;
  content: string;
  trail: string;
  parentHref?: string | string[];
  back?: 'disabled' | 'enabled';
  screenshot?: boolean;
};

const cases: Case[] = [
  {
    name: 'sales',
    path: '/sales',
    heading: 'Sales',
    level: 2,
    content: '.sale',
    trail: 'Back · Sales',
    screenshot: true,
  },
  {
    name: 'offers',
    path: '/offers',
    heading: 'Offers',
    level: 2,
    content: '.orow',
    trail: 'Back · Offers',
    screenshot: true,
  },
  {
    name: 'offer',
    path: '/offers/item_1',
    heading: 'demo-item',
    level: 2,
    content: '.pane.buy',
    trail: 'Back · Offers / demo-item',
    parentHref: '/offers',
    screenshot: true,
  },
  {
    name: 'plans',
    path: '/offers/plans',
    heading: 'Plans',
    level: 2,
    content: '.orow',
    trail: 'Back · Offers / Plans',
    parentHref: '/offers',
    screenshot: true,
  },
  {
    name: 'setup',
    path: '/setup',
    heading: 'Setup',
    level: 2,
    content: '.srow',
    trail: 'Back · Setup',
    screenshot: true,
  },
  {
    name: 'project',
    path: '/setup/project',
    heading: 'Project',
    level: 2,
    content: '.slist',
    trail: 'Back · Setup / Project',
    parentHref: '/setup',
  },
  {
    name: 'project-name',
    path: '/setup/project/name',
    heading: 'Name',
    level: 2,
    content: '.sect',
    trail: 'Back · Setup / Project / Name',
    parentHref: ['/setup', '/setup/project'],
    back: 'enabled',
  },
  {
    name: 'project-payment',
    path: '/setup/project/payment',
    heading: 'Payment',
    level: 2,
    content: '.sect',
    trail: 'Back · Setup / Project / Payment',
    parentHref: ['/setup', '/setup/project'],
    back: 'enabled',
  },
  {
    name: 'project-offer-options',
    path: '/setup/project/offer-options',
    heading: 'Offer options',
    level: 2,
    content: '.sect',
    trail: 'Back · Setup / Project / Offer options',
    parentHref: ['/setup', '/setup/project'],
    back: 'enabled',
  },
  {
    name: 'project-archive',
    path: '/setup/project/archive',
    heading: 'Archive',
    level: 2,
    content: '.danger',
    trail: 'Back · Setup / Project / Archive',
    parentHref: ['/setup', '/setup/project'],
    back: 'enabled',
  },
  {
    name: 'mode',
    path: '/setup/mode',
    heading: 'Project mode',
    level: 2,
    content: '.project-mode',
    trail: 'Back · Setup / Project mode',
    parentHref: '/setup',
  },
  {
    name: 'your-service',
    path: '/setup/your-service',
    heading: 'Your service',
    level: 2,
    content: '.slist',
    trail: 'Back · Setup / Your service',
    parentHref: '/setup',
  },
  {
    name: 'your-service-endpoint',
    path: '/setup/your-service/endpoint',
    heading: 'Endpoint',
    level: 2,
    content: '.sect',
    trail: 'Back · Setup / Your service / Endpoint',
    parentHref: ['/setup', '/setup/your-service'],
    back: 'enabled',
  },
  {
    name: 'your-service-services',
    path: '/setup/your-service/services',
    heading: 'Services',
    level: 2,
    content: '.sect',
    trail: 'Back · Setup / Your service / Services',
    parentHref: ['/setup', '/setup/your-service'],
    back: 'enabled',
  },
  {
    name: 'your-service-guide',
    path: '/setup/your-service/guide',
    heading: 'Guide',
    level: 2,
    content: '.sect',
    trail: 'Back · Setup / Your service / Guide',
    parentHref: ['/setup', '/setup/your-service'],
    back: 'enabled',
  },
  {
    name: 'api-tokens',
    path: '/setup/api-tokens',
    heading: 'API tokens',
    level: 2,
    content: '.orow',
    trail: 'Back · Setup / API tokens',
    parentHref: '/setup',
  },
  {
    name: 'activity',
    path: '/setup/activity',
    heading: 'Activity',
    level: 2,
    content: '.orow',
    trail: 'Back · Setup / Activity',
    parentHref: '/setup',
  },
  {
    name: 'account',
    path: '/account',
    heading: 'Account',
    level: 2,
    content: '.srow',
    trail: 'Back · Account',
    screenshot: true,
  },
  {
    name: 'account-plan',
    path: '/account/plan',
    heading: 'Plan',
    level: 2,
    content: '.sect',
    trail: 'Back · Account / Plan',
    parentHref: '/account',
    back: 'enabled',
    screenshot: true,
  },
  {
    name: 'account-notifications',
    path: '/account/notifications',
    heading: 'Notifications',
    level: 2,
    content: '.sect',
    trail: 'Back · Account / Notifications',
    parentHref: '/account',
    back: 'enabled',
    screenshot: true,
  },
  {
    name: 'account-identity',
    path: '/account/identity',
    heading: 'Identity',
    level: 2,
    content: '.sect',
    trail: 'Back · Account / Identity',
    parentHref: '/account',
    back: 'enabled',
    screenshot: true,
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
  '.ttf': 'font/ttf',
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
    'No Chromium found. Install Chrome, run `bunx playwright install chromium`, or set DASHBOARD_TEST_CHROMIUM.',
  );
}

type PageOptions = {
  /** Replaces a global stub for one path; looked up on every request. */
  overrides?: Record<string, unknown>;
  /** Delays a path's answer, so a loading state can be read. */
  delays?: Record<string, number>;
  /** Delays a path's answer after its first request, to read a refresh. */
  delaysAfterFirst?: Record<string, number>;
  /** Delays a write reply, to read a button's busy state. */
  writeDelays?: Record<string, number>;
  /** Sets the browser's reduced-motion preference. */
  reducedMotion?: 'no-preference' | 'reduce';
  /** Paths that answer 404, to exercise an error state without a 5xx. */
  notFound?: string[];
  /** Every /v1 and /auth path the page requests, in order. */
  requests?: string[];
  /** Every write the page sends, so a test can read what it actually posted. */
  written?: { path: string; method: string; body: unknown }[];
  /** A non-GET answer, keyed by path. */
  replies?: Record<string, { status: number; body: unknown }>;
  /** A specific answer for a GET, so a page's signed-out state can render. */
  getReplies?: Record<string, { status: number; body: unknown }>;
  /** A GET body computed on each request, so a write can change the next read. */
  bodies?: Record<string, () => unknown>;
};

async function openPage(
  browser: Browser,
  width: number,
  origin: string,
  path: string,
  options: PageOptions = {},
): Promise<{ page: Page; failures: string[] }> {
  const context = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 900 },
    reducedMotion: options.reducedMotion ?? 'no-preference',
  });
  const requestCounts = new Map<string, number>();
  // The claim-code sheet copies the code; let the test prove the copy landed.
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
      const file = join(dashboardRoot, 'public/defaults', name);
      if (
        name.endsWith('.svg') &&
        existsSync(file) &&
        normalize(file).startsWith(
          normalize(join(dashboardRoot, 'public/defaults')) + sep,
        )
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
      const reply = options.replies?.[pathname];
      if (reply) {
        const writeDelay = options.writeDelays?.[pathname];
        if (writeDelay) {
          await new Promise((wait) => setTimeout(wait, writeDelay));
        }
        await route.fulfill({
          status: reply.status,
          contentType: 'application/json',
          body: JSON.stringify(reply.body),
        });
        return;
      }
      // An API token is issued once and shown once.
      if (pathname === '/v1/api-tokens' && method === 'POST') {
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            token_id: 'token_new_1',
            api_token: 'hb_creator_token_shown_once',
          }),
        });
        return;
      }
      if (pathname.startsWith('/v1/api-tokens/') && method === 'DELETE') {
        await route.fulfill({ status: 204 });
        return;
      }
    }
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
    const getReply = options.getReplies?.[pathname];
    if (getReply) {
      await route.fulfill({
        status: getReply.status,
        contentType: 'application/json',
        body: JSON.stringify(getReply.body),
      });
      return;
    }
    const bodyReply =
      options.bodies?.[`${pathname}${url.search}`] ??
      options.bodies?.[pathname];
    if (bodyReply) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(bodyReply()),
      });
      return;
    }
    const overridden = options.overrides;
    // A key may carry the query, so a project-scoped read can answer per
    // project; a plain path key still matches every request to that path.
    const qualified = `${pathname}${url.search}`;
    const body =
      overridden && qualified in overridden
        ? overridden[qualified]
        : overridden && pathname in overridden
          ? overridden[pathname]
          : (stubs[pathname] ??
            (/^\/v1\/items\/[^/]+\/integration-links$/.test(pathname)
              ? { integration_links: [] }
              : /^\/v1\/projects\/[^/]+\/offer-options$/.test(pathname)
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
    const seen = requestCounts.get(pathname) ?? 0;
    requestCounts.set(pathname, seen + 1);
    const laterDelay =
      seen > 0 ? options.delaysAfterFirst?.[pathname] : undefined;
    const delay = laterDelay ?? options.delays?.[pathname];
    if (delay) await new Promise((wait) => setTimeout(wait, delay));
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
  return { page, failures };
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

/** Wait until the entry has replaced its fallback link with the provider set. */
async function firstProviderHref(page: Page, href: string): Promise<void> {
  await page.waitForFunction(
    (expected) =>
      document.querySelector('.entry-acts a')?.getAttribute('href') ===
      expected,
    href,
  );
}

/** The rendered text, lowercased so the kit's uppercase styling does not matter. */
async function text(locator: ReturnType<Page['locator']>): Promise<string> {
  return (await locator.innerText()).toLowerCase();
}

async function expectTrail(
  page: Page,
  expected: string,
  label: string,
  options: {
    back?: 'disabled' | 'enabled';
    parentHref?: string | string[] | null;
  } = {},
): Promise<void> {
  expect(await page.locator('.trail').count(), `${label}: one trail`).toBe(1);
  const trail = page.locator('.head .trail.offer-trail');
  await visible(trail, `${label}: trail`);
  expect(
    (await trail.innerText()).replace(/\s+/g, ' ').trim().toLowerCase(),
    `${label}: trail "${expected}"`,
  ).toBe(expected.toLowerCase());
  const back = trail.getByRole('button', { name: 'Back', exact: true });
  expect(await back.count(), `${label}: one Back button`).toBe(1);
  if (options.back) {
    expect(await back.isDisabled(), `${label}: Back is ${options.back}`).toBe(
      options.back === 'disabled',
    );
  }
  if (options.parentHref !== undefined) {
    const parent = trail.locator('a');
    const expected =
      options.parentHref === null
        ? []
        : Array.isArray(options.parentHref)
          ? options.parentHref
          : [options.parentHref];
    expect(
      await parent.count(),
      `${label}: ${expected.length} parent links`,
    ).toBe(expected.length);
    for (let index = 0; index < expected.length; index += 1) {
      expect(
        await parent.nth(index).getAttribute('href'),
        `${label}: parent link ${index + 1}`,
      ).toBe(expected[index]);
    }
  }
}

/** Keep a review screenshot beside the run, and in docs/evidence when asked. */
async function capture(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(screenshotDir, name), fullPage: true });
  if (evidenceDir) {
    mkdirSync(evidenceDir, { recursive: true });
    await page.screenshot({
      path: join(evidenceDir, name),
      fullPage: true,
    });
  }
}

/** Keep one element whole, even when it sits below the viewport. */
async function captureLocator(
  locator: ReturnType<Page['locator']>,
  name: string,
): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  await locator.screenshot({ path: join(screenshotDir, name) });
  if (evidenceDir) {
    mkdirSync(evidenceDir, { recursive: true });
    await locator.screenshot({ path: join(evidenceDir, name) });
  }
}

describe('dashboard visual', () => {
  let browser: Browser | undefined;
  let server: Server | undefined;
  let origin = '';
  let output = '';

  beforeAll(async () => {
    output = await mkdtemp(join(tmpdir(), 'hummingbird-dashboard-'));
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
    'every place and Setup page renders at 390 and 1280 px without console error or 5xx',
    { timeout: 240_000 },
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
            const headPlacement = await page.evaluate(() => {
              const main = document.querySelector('.f-main')!;
              const view = main.firstElementChild;
              const head = view?.firstElementChild;
              const viewBox = view?.getBoundingClientRect();
              const headBox = head?.getBoundingClientRect();
              return {
                viewClass: view?.className ?? '',
                headClass: head?.className ?? '',
                gap: (headBox?.top ?? 0) - (viewBox?.top ?? 0),
                oldBanners: document.querySelectorAll(
                  '[data-project-header], .signin-notice, .notice, .splan-banner, [data-service-plan-notices]',
                ).length,
              };
            });
            expect(
              headPlacement.viewClass,
              `${label}: page view is first in main`,
            ).toBe('view');
            expect(
              headPlacement.headClass,
              `${label}: trail and title head starts the page`,
            ).toContain('head');
            expect(
              headPlacement.gap,
              `${label}: no gap above the page head`,
            ).toBeLessThanOrEqual(1);
            expect(
              headPlacement.oldBanners,
              `${label}: no notice, plan banner or project header on the page`,
            ).toBe(0);
            const viewSwitch = page.locator('[data-console-view-switch]');
            await visible(viewSwitch, `${label}: console view picker`);
            expect(
              await viewSwitch.getAttribute('data-console-view'),
              `${label}: default live view`,
            ).toBe('live');
            expect(
              await viewSwitch
                .locator('[data-view-option="live"]')
                .getAttribute('aria-checked'),
              `${label}: live view is checked`,
            ).toBe('true');
            await expectTrail(page, testCase.trail, label, {
              back: testCase.back ?? 'disabled',
              parentHref: testCase.parentHref ?? null,
            });
            if (testCase.path.startsWith('/account')) {
              expect(
                await page
                  .locator('.f-rail .on, .f-rail [aria-current]')
                  .count(),
                `${label}: rail has no current item on Account pages`,
              ).toBe(0);
              const chip = page.locator('a.f-who');
              expect(
                await chip.getAttribute('href'),
                `${label}: account chip links to the index`,
              ).toBe('/account');
              expect(
                await chip.getAttribute('aria-current'),
                `${label}: account chip is current`,
              ).toBe(testCase.path === '/account' ? 'page' : 'true');
            }
            expect(
              await page.locator('.f-rail button').count(),
              `${label}: rail has no Back button`,
            ).toBe(0);

            const overflow = await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            );
            expect(
              overflow,
              `${label}: page does not overflow horizontally`,
            ).toBeLessThanOrEqual(1);

            await page.waitForTimeout(250);
            if (testCase.screenshot) {
              await page.screenshot({
                path: join(screenshotDir, `${width}-${testCase.name}.png`),
                fullPage: true,
              });
            }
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
    'shows the route Back trail on loading and error heads of every page',
    { timeout: 240_000 },
    async () => {
      const states: {
        path: string;
        api: string;
        note: string;
        error: string;
        trail: string;
        parentHref: string | null;
      }[] = [
        {
          path: '/sales',
          api: '/v1/orders',
          note: 'Reading sales…',
          error: 'Could not read sales',
          trail: 'Back · Sales',
          parentHref: null,
        },
        {
          path: '/offers',
          api: '/v1/items',
          note: 'Reading offers…',
          error: 'Could not read offers',
          trail: 'Back · Offers',
          parentHref: null,
        },
        {
          path: '/offers/item_1',
          api: '/v1/items',
          note: 'Reading the offer…',
          error: 'Could not read the offer',
          trail: 'Back · Offers / item_1',
          parentHref: '/offers',
        },
        {
          path: '/offers/plans',
          api: '/v1/plans',
          note: 'Reading plans…',
          error: 'Could not read plans',
          trail: 'Back · Offers / Plans',
          parentHref: '/offers',
        },
        {
          path: '/setup',
          api: '/v1/audit',
          note: 'Reading setup…',
          error: 'Could not read setup',
          trail: 'Back · Setup',
          parentHref: null,
        },
        {
          path: '/setup/project',
          api: '/v1/connections',
          note: 'Reading the project…',
          error: 'Could not read the project',
          trail: 'Back · Setup / Project',
          parentHref: '/setup',
        },
        {
          path: '/setup/your-service',
          api: '/v1/connections',
          note: 'Reading your service…',
          error: 'Could not read your service',
          trail: 'Back · Setup / Your service',
          parentHref: '/setup',
        },
        {
          path: '/setup/api-tokens',
          api: '/v1/api-tokens',
          note: 'Reading API tokens…',
          error: 'Could not read API tokens',
          trail: 'Back · Setup / API tokens',
          parentHref: '/setup',
        },
        {
          path: '/setup/activity',
          api: '/v1/audit',
          note: 'Reading activity…',
          error: 'Could not read activity',
          trail: 'Back · Setup / Activity',
          parentHref: '/setup',
        },
      ];

      for (const width of widths) {
        for (const state of states) {
          const loadingLabel = `${state.path} loading at ${width}px`;
          const loading = await openPage(browser!, width, origin, state.path, {
            delays: { [state.api]: 5000 },
          });
          try {
            await visible(
              loading.page.getByText(state.note, { exact: true }),
              loadingLabel,
            );
            await expectTrail(loading.page, state.trail, loadingLabel, {
              back: 'disabled',
              parentHref: state.parentHref,
            });
            const overflow = await loading.page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            );
            expect(
              overflow,
              `${loadingLabel}: no horizontal overflow`,
            ).toBeLessThanOrEqual(1);
            expect(loading.failures, `${loadingLabel}: no failures`).toEqual(
              [],
            );
          } finally {
            await loading.page.context().close();
          }

          const errorLabel = `${state.path} error at ${width}px`;
          const failed = await openPage(browser!, width, origin, state.path, {
            notFound: [state.api],
          });
          try {
            const alert = failed.page.getByRole('alert');
            await visible(alert, `${errorLabel}: error note`);
            expect(await text(alert), `${errorLabel}: error label`).toContain(
              state.error.toLowerCase(),
            );
            await expectTrail(failed.page, state.trail, errorLabel, {
              back: 'disabled',
              parentHref: state.parentHref,
            });
            const overflow = await failed.page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            );
            expect(
              overflow,
              `${errorLabel}: no horizontal overflow`,
            ).toBeLessThanOrEqual(1);
            expect(
              withoutExpected404(failed.failures),
              `${errorLabel}: no failures`,
            ).toEqual([]);
          } finally {
            await failed.page.context().close();
          }
        }
      }
    },
  );

  it(
    'keeps the Back trail on the offer not-found head',
    { timeout: 120_000 },
    async () => {
      for (const width of widths) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/offers/missing',
          { overrides: { '/v1/items': [] } },
        );
        try {
          await visible(
            page.getByText('This offer does not exist in this project.'),
            `${width}px offer not found`,
          );
          await expectTrail(
            page,
            'Back · Offers / Not found',
            `${width}px offer not found`,
            { back: 'disabled', parentHref: '/offers' },
          );
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'shows the route Back trail on console loading, error and no-project heads',
    { timeout: 180_000 },
    async () => {
      for (const width of widths) {
        const session = await openPage(
          browser!,
          width,
          origin,
          '/offers/plans',
          {
            delays: { '/auth/me': 5000 },
          },
        );
        try {
          await visible(
            session.page.getByText('Reading the console…', { exact: true }),
            `${width}px session loading`,
          );
          await expectTrail(
            session.page,
            'Back · Offers / Plans',
            `${width}px session loading`,
            { back: 'disabled', parentHref: '/offers' },
          );
          expect(session.failures).toEqual([]);
        } finally {
          await session.page.context().close();
        }

        const projectLoading = await openPage(
          browser!,
          width,
          origin,
          '/setup/api-tokens',
          { delays: { '/v1/projects': 5000 } },
        );
        try {
          await visible(
            projectLoading.page.getByText('Reading your projects…', {
              exact: true,
            }),
            `${width}px project loading`,
          );
          await expectTrail(
            projectLoading.page,
            'Back · Setup / API tokens',
            `${width}px project loading`,
            { back: 'disabled', parentHref: '/setup' },
          );
          expect(projectLoading.failures).toEqual([]);
        } finally {
          await projectLoading.page.context().close();
        }

        const projectError = await openPage(
          browser!,
          width,
          origin,
          '/setup/activity',
          { notFound: ['/v1/projects'] },
        );
        try {
          const alert = projectError.page.getByRole('alert');
          await visible(alert, `${width}px project error`);
          expect(await text(alert), `${width}px project error label`).toContain(
            'could not read your projects',
          );
          await expectTrail(
            projectError.page,
            'Back · Setup / Activity',
            `${width}px project error`,
            { back: 'disabled', parentHref: '/setup' },
          );
          expect(withoutExpected404(projectError.failures)).toEqual([]);
        } finally {
          await projectError.page.context().close();
        }

        const noProject = await openPage(browser!, width, origin, '/sales', {
          overrides: { '/v1/projects': [] },
        });
        try {
          await visible(
            noProject.page.getByText('Name your project', { exact: true }),
            `${width}px no-project card`,
          );
          await visible(
            noProject.page.getByRole('heading', {
              level: 2,
              name: 'Sales',
              exact: true,
            }),
            `${width}px no-project Sales heading`,
          );
          await expectTrail(
            noProject.page,
            'Back · Sales',
            `${width}px no-project`,
            { back: 'disabled', parentHref: null },
          );
          const overflow = await noProject.page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          expect(
            overflow,
            `${width}px no-project: no horizontal overflow`,
          ).toBeLessThanOrEqual(1);
          expect(noProject.failures).toEqual([]);
        } finally {
          await noProject.page.context().close();
        }
      }
    },
  );

  it(
    'returns through history from the Back trail on every console page',
    { timeout: 180_000 },
    async () => {
      for (const width of widths as (390 | 1280)[]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/sales',
        );
        try {
          await visible(page.locator('.sale').first(), `${width}px sales`);
          await expectTrail(page, 'Back · Sales', `${width}px sales`, {
            back: 'disabled',
            parentHref: null,
          });

          await page.locator('.f-rail a[href="/offers"]').click();
          await visible(page.locator('.orow').first(), `${width}px offers`);
          await expectTrail(page, 'Back · Offers', `${width}px offers`, {
            back: 'enabled',
            parentHref: null,
          });
          await page.locator('.head .trail-back').click();
          await visible(
            page.locator('.sale').first(),
            `${width}px sales after Back`,
          );
          expect(new URL(page.url()).pathname).toBe('/sales');
          await expectTrail(
            page,
            'Back · Sales',
            `${width}px sales after Back`,
            { back: 'disabled', parentHref: null },
          );

          await page.locator('.f-rail a[href="/offers"]').click();
          await visible(
            page.locator('.orow').first(),
            `${width}px offers before plans`,
          );
          await page.locator('.deckctl a[href="/offers/plans"]').click();
          await visible(
            page.getByRole('heading', { level: 2, name: 'Plans', exact: true }),
            `${width}px plans`,
          );
          await expectTrail(page, 'Back · Offers / Plans', `${width}px plans`, {
            back: 'enabled',
            parentHref: '/offers',
          });
          await page.locator('.head .trail-back').click();
          await visible(
            page.getByRole('heading', {
              level: 2,
              name: 'Offers',
              exact: true,
            }),
            `${width}px offers after plans Back`,
          );
          await expectTrail(
            page,
            'Back · Offers',
            `${width}px offers after plans Back`,
            { back: 'enabled', parentHref: null },
          );
          await page.locator('.head .trail-back').click();
          await visible(
            page.locator('.sale').first(),
            `${width}px sales after two Backs`,
          );
          await expectTrail(
            page,
            'Back · Sales',
            `${width}px sales after two Backs`,
            { back: 'disabled', parentHref: null },
          );

          await page.locator('.f-rail a[href="/setup"]').click();
          await visible(page.locator('.srow').first(), `${width}px setup`);
          await expectTrail(page, 'Back · Setup', `${width}px setup`, {
            back: 'enabled',
            parentHref: null,
          });
          const modeRow = page.locator('a.srow[href="/setup/mode"]');
          await visible(modeRow, `${width}px setup mode row`);
          expect(await text(modeRow)).toContain('project mode');
          expect(await text(modeRow)).toContain('live');
          expect(await text(modeRow)).toContain('on sale');
          for (const [view, title] of [
            ['project', 'Project'],
            ['mode', 'Project mode'],
            ['your-service', 'Your service'],
            ['api-tokens', 'API tokens'],
            ['activity', 'Activity'],
          ] as const) {
            await page.locator(`a.srow[href="/setup/${view}"]`).click();
            await visible(
              page.getByRole('heading', { level: 2, name: title, exact: true }),
              `${width}px setup ${view}`,
            );
            await expectTrail(
              page,
              `Back · Setup / ${title}`,
              `${width}px setup ${view}`,
              { back: 'enabled', parentHref: '/setup' },
            );
            await page.locator('.head .trail-back').click();
            await visible(
              page.getByRole('heading', {
                level: 2,
                name: 'Setup',
                exact: true,
              }),
              `${width}px setup after ${view} Back`,
            );
            await expectTrail(
              page,
              'Back · Setup',
              `${width}px setup after ${view} Back`,
              { back: 'enabled', parentHref: null },
            );
          }
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'fills the viewport at short, loading and long content, and never crops a sheet',
    { timeout: 240_000 },
    async () => {
      const empty = {
        '/v1/orders': [],
        '/v1/claims': [],
        '/v1/entitlements': [],
      };
      const longOrders = Array.from({ length: 40 }, (_, index) => ({
        ...order,
        id: `order_${index + 10}`,
        created_at: new Date(
          Date.parse(fixtureTime) - index * 3_600_000,
        ).toISOString(),
      }));

      const measure = (page: Page) =>
        page.evaluate(() => {
          const rect = (selector: string) => {
            const element = document.querySelector(selector);
            if (!element) return null;
            const box = element.getBoundingClientRect();
            return { height: box.height };
          };
          return {
            document: document.documentElement.scrollHeight,
            frame: rect('.frame'),
            main: rect('.f-main'),
          };
        });

      for (const width of widths) {
        const height = width === 390 ? 844 : 900;

        const short = await openPage(browser!, width, origin, '/sales', {
          overrides: empty,
        });
        try {
          await visible(short.page.locator('.head'), 'short sales head');
          const box = await measure(short.page);
          expect(
            box.document,
            `${width}px short: no page below the viewport`,
          ).toBeLessThanOrEqual(height + 1);
          expect(
            box.frame!.height,
            `${width}px short: the frame fills the viewport`,
          ).toBeGreaterThanOrEqual(height - 100);
          expect(
            box.main!.height,
            `${width}px short: the main fills the frame`,
          ).toBeGreaterThanOrEqual(
            box.frame!.height - (width === 390 ? 180 : 120),
          );

          await short.page.getByText('Record a Direct sale').click();
          await visible(
            short.page.locator('.f-main .sheet'),
            'Direct sale sheet',
          );
          const sheet = await short.page.evaluate(() => {
            const layer = document
              .querySelector('.f-main .sheetlayer')!
              .getBoundingClientRect();
            const dialog = document
              .querySelector('.f-main .sheet')!
              .getBoundingClientRect();
            return {
              layerHeight: layer.height,
              sheetHeight: dialog.height,
              sheetBottom: dialog.bottom,
            };
          });
          expect(
            sheet.layerHeight,
            `${width}px short: the sheet scroll box covers the sheet`,
          ).toBeGreaterThanOrEqual(sheet.sheetHeight);
          expect(
            sheet.sheetBottom,
            `${width}px short: the sheet ends inside the viewport`,
          ).toBeLessThanOrEqual(height);
          expect(short.failures).toEqual([]);
        } finally {
          await short.page.context().close();
        }

        const loading = await openPage(browser!, width, origin, '/sales', {
          delays: { '/v1/projects': 5000 },
        });
        try {
          await visible(
            loading.page.getByText('Reading your projects…'),
            `${width}px loading note`,
          );
          await expectTrail(
            loading.page,
            'Back · Sales',
            `${width}px project loading`,
            { back: 'disabled', parentHref: null },
          );
          const loadingNote = loading.page.locator('.loading-note');
          expect(
            await loadingNote.locator('.loading-status').getAttribute('role'),
          ).toBe('status');
          expect(
            await loadingNote.locator('.sk-body').getAttribute('aria-hidden'),
          ).toBe('true');
          expect(await loadingNote.locator('.sk-bone').count()).toBeGreaterThan(
            0,
          );
          expect(await loading.page.locator('.sk-sale').count()).toBe(5);
          expect(
            await loading.page
              .locator('.loading-note')
              .evaluate((node) => getComputedStyle(node).animationName),
          ).toBe('hb-enter');
          const box = await measure(loading.page);
          expect(
            box.document,
            `${width}px loading: no page below the viewport`,
          ).toBeLessThanOrEqual(height + 1);
          expect(
            box.frame!.height,
            `${width}px loading: the frame keeps its place`,
          ).toBeGreaterThanOrEqual(height - 100);
        } finally {
          await loading.page.context().close();
        }

        const long = await openPage(browser!, width, origin, '/sales', {
          overrides: { ...empty, '/v1/orders': longOrders },
        });
        try {
          await visible(long.page.locator('.sale').first(), 'long sale list');
          const box = await measure(long.page);
          expect(
            box.document,
            `${width}px long: the document scrolls`,
          ).toBeGreaterThan(height);
          expect(
            box.frame!.height,
            `${width}px long: the frame grows with its content`,
          ).toBeGreaterThan(height);
          expect(long.failures).toEqual([]);
        } finally {
          await long.page.context().close();
        }
      }
    },
  );

  it(
    'keeps the session loading shell at the loaded Sales width at 390 and 1280 px',
    { timeout: 120_000 },
    async () => {
      for (const width of widths) {
        const loading = await openPage(browser!, width, origin, '/sales', {
          delays: { '/auth/me': 5000 },
        });
        let loadingWidths = { main: 0, head: 0, note: 0 };
        try {
          await visible(
            loading.page.getByText('Reading the console…'),
            `${width}px session loading note`,
          );
          await expectTrail(
            loading.page,
            'Back · Sales',
            `${width}px session loading`,
            { back: 'disabled', parentHref: null },
          );
          expect(
            await loading.page
              .locator('.f-body > *')
              .evaluateAll((nodes) =>
                nodes.map((node) => node.getAttribute('class')),
              ),
            `${width}px loading: rail sits beside main`,
          ).toEqual(['f-rail', 'f-main']);
          const rail = loading.page.locator('.f-rail');
          await visible(rail, `${width}px loading rail`);
          expect(await rail.locator('a.on').innerText()).toBe('SALES');
          expect(
            await rail.locator('button').count(),
            'rail has no Back button',
          ).toBe(0);
          expect(
            await rail.locator('button').count(),
            `${width}px loading rail has no Back button`,
          ).toBe(0);
          expect(
            await loading.page.locator('.loading-note .sk-sale').count(),
          ).toBe(5);
          loadingWidths = await loading.page.evaluate(() => {
            const widthOf = (selector: string) =>
              document.querySelector(selector)!.getBoundingClientRect().width;
            return {
              main: widthOf('.f-main'),
              head: widthOf('.head.band-sales'),
              note: widthOf('.loading-note'),
            };
          });
          expect(
            loadingWidths.head,
            `${width}px loading: the Sales band spans the content column`,
          ).toBeCloseTo(loadingWidths.main, 0);
          expect(loading.failures).toEqual([]);
        } finally {
          await loading.page.context().close();
        }

        const loaded = await openPage(browser!, width, origin, '/sales');
        try {
          await visible(
            loaded.page.locator('.sale').first(),
            `${width}px loaded sale row`,
          );
          const loadedWidths = await loaded.page.evaluate(() => {
            const widthOf = (selector: string) =>
              document.querySelector(selector)!.getBoundingClientRect().width;
            return {
              main: widthOf('.f-main'),
              head: widthOf('.head.band-sales'),
              view: widthOf('.view'),
            };
          });
          expect(
            loadingWidths.main,
            `${width}px: the loading main keeps the loaded width`,
          ).toBeCloseTo(loadedWidths.main, 0);
          expect(
            loadingWidths.head,
            `${width}px: the loading band keeps the loaded width`,
          ).toBeCloseTo(loadedWidths.head, 0);
          expect(
            loadingWidths.note,
            `${width}px: the loading skeleton keeps the loaded content width`,
          ).toBeCloseTo(loadedWidths.view, 0);
          expect(loaded.failures).toEqual([]);
        } finally {
          await loaded.page.context().close();
        }
      }
    },
  );

  it(
    'rests skeleton, status marks and enters when reduced motion is asked',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
        {
          delays: { '/v1/projects': 5000 },
          reducedMotion: 'reduce',
        },
      );
      try {
        await visible(
          page.getByText('Reading your projects…'),
          'loading status',
        );
        const motion = await page.evaluate(() => {
          const style = (selector: string) =>
            getComputedStyle(document.querySelector(selector)!);
          return {
            bone: style('.sk-bone').animationName,
            mark: style('.loading-mark').animationName,
            enter: style('.loading-note').animationName,
          };
        });
        expect(motion.bone).toBe('none');
        expect(motion.mark).toBe('none');
        expect(motion.enter).toBe('interruptible');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'keeps sale rows on screen while a refresh updates',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
        {
          replies: {
            [`/v1/claims/${issuedClaim.id}/reveal`]: {
              status: 200,
              body: { id: issuedClaim.id, claim_code: 'CLAIM-REVEALED' },
            },
          },
          delaysAfterFirst: { '/v1/orders': 1200 },
        },
      );
      try {
        const row = page.locator('.sale').first();
        await visible(row, 'sale row');
        await row.click();
        await page
          .locator('.f-main .pane')
          .getByRole('button', { name: 'Reveal code', exact: true })
          .click();
        const updating = page.locator('.updating');
        await visible(updating, 'the updating status');
        expect(await updating.getAttribute('role')).toBe('status');
        expect(await text(updating)).toContain('updating');
        expect(await page.locator('.sale').count()).toBeGreaterThan(0);
        expect(await page.locator('.sk-sale').count()).toBe(0);
        await visible(
          page.getByText('CLAIM-REVEALED', { exact: true }),
          'the revealed code',
        );
        await page.waitForFunction(() => !document.querySelector('.updating'));
        expect(await page.locator('.sale').count()).toBeGreaterThan(0);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'has three places in one rail, and the same three in a fixed bar at 390',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
      );
      try {
        const rail = page.locator('.f-rail');
        await visible(page.locator('.sale').first(), 'sale row');
        await visible(rail, 'rail');
        expect(await rail.locator('a').allInnerTexts()).toEqual([
          'SALES',
          'OFFERS',
          'SETUP',
        ]);
        expect(await rail.locator('a.on').innerText()).toBe('SALES');

        const brand = await page
          .locator('.f-brand b')
          .evaluate((element) => getComputedStyle(element).fontFamily);
        expect(brand).toContain('Anton');

        const body = await page
          .locator('.hb')
          .evaluate((element) => getComputedStyle(element).backgroundColor);
        expect(body).toBe('rgb(20, 22, 23)');

        const frame = await page
          .locator('.frame')
          .evaluate((element) => element.getBoundingClientRect().width);
        expect(frame).toBeLessThanOrEqual(1200);

        const time = await page
          .locator('.sale .tm')
          .first()
          .evaluate((element) => getComputedStyle(element).fontFamily);
        expect(time).toContain('IBM Plex Mono');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }

      const mobile = await openPage(browser!, 390, origin, '/sales');
      try {
        const rail = mobile.page.locator('.f-rail');
        await visible(mobile.page.locator('.sale').first(), 'sale row');
        await visible(rail, 'mobile rail');
        expect(
          await rail.evaluate((element) => getComputedStyle(element).position),
        ).toBe('static');
        expect(await rail.locator('a').allInnerTexts()).toEqual([
          'SALES',
          'OFFERS',
          'SETUP',
        ]);
        expect(mobile.failures).toEqual([]);
      } finally {
        await mobile.page.context().close();
      }
    },
  );

  it(
    'draws the header bird-and-word lockup with the Creator console subline at 390 and 1280 px',
    { timeout: 180_000 },
    async () => {
      const expected = {
        1280: { font: 26, box: 50, optical: 18, gap: 9 },
        390: { font: 20, box: 40, optical: 14, gap: 6 },
      } as const;
      const readMetrics = (page: Page) =>
        page.evaluate(() => {
          const top = document.querySelector('.f-top')!;
          const brand = top.querySelector('.f-brand')!;
          const word = brand.querySelector('b')!;
          const tagline = brand.querySelector('span')!;
          const topBefore = getComputedStyle(top, '::before');
          const before = getComputedStyle(brand, '::before');
          const wordStyle = getComputedStyle(word);
          const boxWidth = parseFloat(before.width);
          const boxHeight = parseFloat(before.height);
          const marginLeft = parseFloat(before.marginLeft);
          const marginRight = parseFloat(before.marginRight);
          const marginTop = parseFloat(before.marginTop);
          const opticalWidth = boxWidth + marginLeft + marginRight;
          const brandBox = brand.getBoundingClientRect();
          const wordBox = word.getBoundingClientRect();
          const tagBox = tagline.getBoundingClientRect();
          return {
            topBeforeContent: topBefore.content,
            brandBeforeContent: before.content,
            background: before.backgroundImage,
            fontSize: parseFloat(wordStyle.fontSize),
            fontFamily: wordStyle.fontFamily,
            maskImage: wordStyle.maskImage,
            boxWidth,
            boxHeight,
            opticalWidth,
            gap: wordBox.left - (brandBox.left + opticalWidth),
            marginTop,
            tagline: tagline.textContent ?? '',
            tagDeltaLeft: tagBox.left - wordBox.left,
            tagDeltaTop: tagBox.top - wordBox.bottom,
            columnGap: parseFloat(getComputedStyle(brand).columnGap),
          };
        });
      const check = async (
        page: Page,
        label: string,
        width: 390 | 1280,
      ): Promise<void> => {
        const want = expected[width];
        const mark = await readMetrics(page);
        expect(
          mark.topBeforeContent,
          `${label}: mark is not a flex sibling`,
        ).toBe('none');
        expect(
          mark.brandBeforeContent,
          `${label}: mark lives in .f-brand`,
        ).toBe('""');
        const inlined = /^url\("data:image\/svg\+xml,([^"]+)"\)$/.exec(
          mark.background,
        );
        const svg = inlined?.[1] ? decodeURIComponent(inlined[1]) : '';
        const usesAppIcon =
          mark.background.includes('app-icon') ||
          (svg.includes('hb-app-title') &&
            svg.includes('Hummingbird') &&
            svg.includes('M 344.28 801.50'));
        expect(usesAppIcon, `${label}: mark uses app-icon.svg`).toBe(true);
        expect(mark.fontSize, `${label}: wordmark size`).toBe(want.font);
        expect(mark.fontFamily, `${label}: wordmark face`).toContain('Anton');
        expect(mark.maskImage, `${label}: H notch`).toContain(
          'linear-gradient',
        );
        expect(mark.boxWidth, `${label}: mark box width`).toBe(want.box);
        expect(mark.boxHeight, `${label}: mark box height`).toBe(want.box);
        expect(mark.marginTop, `${label}: mark vertical trim`).toBeLessThan(0);
        expect(
          mark.opticalWidth,
          `${label}: bird optical width, canvas cancelled`,
        ).toBeCloseTo(want.optical, 0);
        expect(mark.gap, `${label}: gap to the wordmark`).toBeCloseTo(
          want.gap,
          0,
        );
        expect(mark.columnGap, `${label}: lockup column gap`).toBeCloseTo(
          want.gap,
          0,
        );
        expect(mark.tagline, `${label}: subline`).toBe('Creator console');
        expect(
          Math.abs(mark.tagDeltaLeft),
          `${label}: subline starts under the word`,
        ).toBeLessThan(0.5);
        expect(
          mark.tagDeltaTop,
          `${label}: subline sits below the word`,
        ).toBeGreaterThan(0);
      };

      for (const width of widths as (390 | 1280)[]) {
        const consolePage = await openPage(browser!, width, origin, '/sales');
        try {
          await visible(
            consolePage.page.locator('.sale').first(),
            `${width}px console sale row`,
          );
          await check(consolePage.page, `${width}px console header`, width);
          expect(consolePage.failures).toEqual([]);
        } finally {
          await consolePage.page.context().close();
        }

        const loadingPage = await openPage(browser!, width, origin, '/sales', {
          delays: { '/auth/me': 5000 },
        });
        try {
          await visible(
            loadingPage.page.getByText('Reading the console…'),
            `${width}px session loading note`,
          );
          await check(
            loadingPage.page,
            `${width}px session loading header`,
            width,
          );
          expect(loadingPage.failures).toEqual([]);
        } finally {
          await loadingPage.page.context().close();
        }

        const signInPage = await openPage(browser!, width, origin, '/', {
          ...signedOut,
          overrides: { '/auth/providers': { providers: signInProviders } },
        });
        try {
          await visible(
            signInPage.page.getByRole('heading', {
              level: 2,
              name: 'Sell a plan. We keep the books.',
            }),
            `${width}px sign-in heading`,
          );
          expect(await signInPage.page.locator('.trail').count()).toBe(0);
          expect(
            await signInPage.page.locator('.trail-back').count(),
            `${width}px sign-in has no Back trail`,
          ).toBe(0);
          expect(
            await signInPage.page
              .getByRole('button', { name: 'Back', exact: true })
              .count(),
            `${width}px sign-in has no Back button`,
          ).toBe(0);
          expect(
            await signInPage.page.locator('.head.band-login').count(),
            `${width}px sign-in has no band`,
          ).toBe(0);
          await check(signInPage.page, `${width}px sign-in header`, width);
          expect(withoutSignedOut401(signInPage.failures)).toEqual([]);
        } finally {
          await signInPage.page.context().close();
        }
      }
    },
  );

  it(
    'lists the sign-in notice and plan notices in the Messages menu at 390, 1280 and 1440 px',
    { timeout: 180_000 },
    async () => {
      const planWithNotice = {
        ...(stubs['/v1/service-plan'] as Record<string, unknown>),
        notices: [
          {
            code: 'launch_grace',
            message: 'Launch grace ends soon. Choose a plan.',
          },
        ],
      };
      for (const width of [390, 1280, 1440]) {
        const signedIn = await openPage(browser!, width, origin, '/sales', {
          overrides: { '/v1/service-plan': planWithNotice },
        });
        try {
          await visible(
            signedIn.page.locator('.sale').first(),
            `${width}px sale`,
          );
          expect(
            await signedIn.page
              .locator(
                '.signin-notice, .notice, .splan-banner, [data-service-plan-notices]',
              )
              .count(),
            `${width}px no notice or plan banner above the page`,
          ).toBe(0);
          const messages = signedIn.page.locator('[data-messages]');
          const button = messages.locator('[data-messages-button]');
          const menu = messages.locator('[data-messages-menu]');
          await visible(button, `${width}px messages button`);
          expect(await text(button)).toContain('messages');
          expect(await button.getAttribute('aria-haspopup')).toBe('dialog');
          expect(await button.getAttribute('aria-expanded')).toBe('false');
          expect(await menu.isVisible()).toBe(false);
          expect(
            await messages.locator('[data-message-count]').innerText(),
            `${width}px message count includes the plan notice`,
          ).toBe('2');

          await button.click();
          await visible(menu, `${width}px messages menu`);
          expect(await button.getAttribute('aria-expanded')).toBe('true');
          const signInNotice = menu.locator('[data-signin-notice]');
          await visible(signInNotice, `${width}px sign-in notice in messages`);
          expect(await signInNotice.getAttribute('data-notice')).toBe(
            'signin_notice',
          );
          expect(await text(signInNotice)).toContain(
            'sign-in is changing. if you signed in before this update, the next update will ask you to sign in once more.',
          );
          const planNotice = menu.locator('[data-notice="launch_grace"]');
          await visible(planNotice, `${width}px plan notice in messages`);
          expect(await text(planNotice)).toContain(
            'launch grace ends soon. choose a plan.',
          );
          const panel = await menu.boundingBox();
          expect(panel, `${width}px messages menu box`).not.toBeNull();
          expect(
            panel!.x,
            `${width}px messages menu left edge`,
          ).toBeGreaterThanOrEqual(16);
          expect(
            panel!.x + panel!.width,
            `${width}px messages menu right edge`,
          ).toBeLessThanOrEqual(width - 16 + 0.01);
          const frameBox = await signedIn.page.locator('.frame').boundingBox();
          expect(frameBox, `${width}px frame box`).not.toBeNull();
          if (width === 1440) {
            expect(
              frameBox!.width,
              '1440px frame is narrower than the window',
            ).toBeLessThan(width);
          }
          expect(
            panel!.x,
            `${width}px messages menu inside the frame on the left`,
          ).toBeGreaterThanOrEqual(frameBox!.x + 16 - 0.01);
          expect(
            panel!.x + panel!.width,
            `${width}px messages menu inside the frame on the right`,
          ).toBeLessThanOrEqual(frameBox!.x + frameBox!.width - 16 + 0.01);
          const clipping = await menu.evaluate((element) => {
            const items = [...element.querySelectorAll('.message-item')];
            return {
              panelOverflow: element.scrollWidth - element.clientWidth,
              textOverflow: items.some(
                (item) => item.scrollWidth > item.clientWidth + 0.01,
              ),
              textPastPanel: items.some(
                (item) =>
                  item.getBoundingClientRect().right >
                  element.getBoundingClientRect().right + 0.01,
              ),
            };
          });
          expect(
            clipping.panelOverflow,
            `${width}px messages menu has no horizontal overflow`,
          ).toBeLessThanOrEqual(0.01);
          expect(
            clipping.textOverflow,
            `${width}px messages text wraps inside the panel`,
          ).toBe(false);
          expect(
            clipping.textPastPanel,
            `${width}px messages text stays inside the panel`,
          ).toBe(false);

          await signedIn.page.keyboard.press('Escape');
          expect(await menu.isVisible()).toBe(false);
          expect(await button.getAttribute('aria-expanded')).toBe('false');
          expect(
            await signedIn.page.evaluate(() =>
              document.activeElement?.hasAttribute('data-messages-button'),
            ),
            `${width}px Escape returns focus to Messages`,
          ).toBe(true);

          await button.click();
          await visible(menu, `${width}px messages menu before outside click`);
          await signedIn.page.locator('.f-top .f-brand').click();
          expect(await menu.isVisible()).toBe(false);

          const switcher = signedIn.page.locator('[data-console-view-switch]');
          const envButton = switcher.locator('.env-button');
          const envMenu = switcher.locator('.env-menu');
          await button.click();
          await visible(menu, `${width}px messages before env menu`);
          await envButton.click();
          await visible(envMenu, `${width}px env menu beside messages`);
          expect(await menu.isVisible()).toBe(false);
          expect(await button.getAttribute('aria-expanded')).toBe('false');
          expect(await envButton.getAttribute('aria-expanded')).toBe('true');

          await signedIn.page.keyboard.press('Escape');
          expect(await envMenu.isVisible()).toBe(false);
          await button.click();
          await visible(menu, `${width}px messages after env menu`);
          expect(await envMenu.isVisible()).toBe(false);
          expect(await button.getAttribute('aria-expanded')).toBe('true');
          await signedIn.page.keyboard.press('Escape');

          expect(signedIn.failures).toEqual([]);
        } finally {
          await signedIn.page.context().close();
        }

        const signedOutPage = await openPage(
          browser!,
          width,
          origin,
          '/',
          signedOut,
        );
        try {
          await visible(
            signedOutPage.page.getByRole('heading', {
              level: 2,
              name: 'Sell a plan. We keep the books.',
            }),
            `${width}px signed-out sign-in heading`,
          );
          expect(
            await signedOutPage.page.locator('[data-messages-button]').count(),
            `${width}px signed-out has no Messages button`,
          ).toBe(0);
          expect(
            await signedOutPage.page.locator('[data-signin-notice]').count(),
            `${width}px signed-out has no sign-in notice`,
          ).toBe(0);
        } finally {
          await signedOutPage.page.context().close();
        }
      }
    },
  );

  it(
    'draws the sign-in entry, its handoff and a callback refusal at both widths',
    { timeout: 240_000 },
    async () => {
      for (const width of widths) {
        const two = await openPage(browser!, width, origin, '/', {
          ...signedOut,
          overrides: { '/auth/providers': { providers: signInProviders } },
        });
        try {
          await firstProviderHref(two.page, '/auth/login/oidc');
          await visible(
            two.page.getByRole('heading', {
              level: 2,
              name: 'Sell a plan. We keep the books.',
            }),
            `${width}px sign-in heading`,
          );
          const acts = two.page.locator('.entry-acts a');
          await visible(acts.first(), `${width}px provider actions`);
          expect(await acts.count()).toBe(2);
          expect(await text(acts.nth(0))).toBe('sign in with oidc');
          expect(await acts.nth(0).getAttribute('class')).toBe('btn');
          expect(await acts.nth(0).getAttribute('href')).toBe(
            '/auth/login/oidc',
          );
          expect(await text(acts.nth(1))).toBe('sign in with github');
          expect(await acts.nth(1).getAttribute('class')).toBe('btn quiet');
          expect(await acts.nth(1).getAttribute('href')).toBe(
            '/auth/login/github',
          );
          expect(await text(two.page.locator('.entry-card'))).not.toContain(
            'one creator may link several identities',
          );
          expect(await text(two.page.locator('.entry-card'))).not.toContain(
            'orders, claims and usage in one quiet place.',
          );
          expect(
            await two.page.locator('.signin-graphic svg').count(),
          ).toBeGreaterThan(0);
          expect(
            await two.page.locator('.entry-side').getAttribute('aria-hidden'),
          ).toBe('true');
          expect(
            await two.page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
            `${width}px: the entry does not overflow`,
          ).toBeLessThanOrEqual(1);
          await two.page.waitForTimeout(250);
          await capture(two.page, `${width}-entry-two-providers.png`);

          // Press the orange action. Cancel the link's navigation in the page
          // so the handoff stays on screen; React still sees the click and
          // marks the action busy.
          await two.page.evaluate(() => {
            document.addEventListener(
              'click',
              (event) => {
                const target = event.target;
                if (
                  target instanceof Element &&
                  target.closest('.entry-acts a')
                )
                  event.preventDefault();
              },
              { capture: true },
            );
          });
          await acts.nth(0).click();
          await visible(
            two.page.getByText('signing in…', { exact: true }),
            `${width}px provider handoff`,
          );
          expect(await acts.nth(0).getAttribute('aria-busy')).toBe('true');
          expect(await acts.nth(1).getAttribute('class')).toContain('off');
          expect(await acts.nth(1).getAttribute('aria-disabled')).toBe('true');
          expect(
            (await two.page.locator('.entry-stamp').innerText()).toLowerCase(),
          ).toBe('waiting for the provider');
          expect(
            await two.page.locator('.signin-graphic svg').count(),
          ).toBeGreaterThan(0);
          await capture(two.page, `${width}-handoff.png`);
          expect(withoutSignedOut401(two.failures)).toEqual([]);
        } finally {
          await two.page.context().close();
        }

        const one = await openPage(browser!, width, origin, '/', {
          ...signedOut,
          overrides: {
            '/auth/providers': { providers: [signInProviders[0]] },
          },
        });
        try {
          await firstProviderHref(one.page, '/auth/login/oidc');
          await visible(
            one.page.locator('.entry-acts a').first(),
            `${width}px one-provider action`,
          );
          expect(await one.page.locator('.entry-acts a').count()).toBe(1);
          expect(await text(one.page.locator('.entry-acts a'))).toBe(
            'sign in with oidc',
          );
          expect(
            await one.page.locator('.signin-graphic svg').count(),
          ).toBeGreaterThan(0);
          await one.page.waitForTimeout(250);
          await capture(one.page, `${width}-entry-one-provider.png`);
          expect(withoutSignedOut401(one.failures)).toEqual([]);
        } finally {
          await one.page.context().close();
        }

        const none = await openPage(browser!, width, origin, '/', {
          ...signedOut,
          overrides: { '/auth/providers': { providers: [] } },
        });
        try {
          await visible(
            none.page.locator('.entry-alert'),
            `${width}px no-provider alert`,
          );
          const card = await text(none.page.locator('.entry-card'));
          expect(card).toContain('no provider');
          expect(card).toContain(
            'sign-in is not configured. ask the platform operator.',
          );
          expect(await none.page.locator('.entry-acts a').count()).toBe(0);
          expect(card).toContain('/auth/providers');
          expect(
            await none.page.locator('.signin-graphic svg').count(),
          ).toBeGreaterThan(0);
          await none.page.waitForTimeout(250);
          await capture(none.page, `${width}-not-configured.png`);
          expect(withoutSignedOut401(none.failures)).toEqual([]);
        } finally {
          await none.page.context().close();
        }

        const refused = await openPage(
          browser!,
          width,
          origin,
          '/?error=signin_failed',
          {
            ...signedOut,
            overrides: { '/auth/providers': { providers: signInProviders } },
          },
        );
        try {
          await firstProviderHref(refused.page, '/auth/login/oidc');
          await visible(
            refused.page.locator('.entry-alert'),
            `${width}px callback refusal`,
          );
          const card = await text(refused.page.locator('.entry-card'));
          expect(card).toContain('sign-in error');
          expect(card).toContain('sign-in failed. please try again.');
          expect(card).toContain('signin_failed');
          const retry = refused.page.getByRole('link', { name: 'Retry' });
          expect(await retry.getAttribute('href')).toBe('/auth/login/oidc');
          expect(
            await refused.page
              .getByRole('link', { name: 'Back to sign in' })
              .getAttribute('href'),
          ).toBe('/');
          expect(
            await refused.page.locator('.signin-graphic svg').count(),
          ).toBeGreaterThan(0);
          await refused.page.waitForTimeout(250);
          await capture(refused.page, `${width}-callback-error.png`);
          expect(withoutSignedOut401(refused.failures)).toEqual([]);
        } finally {
          await refused.page.context().close();
        }

        const unverified = await openPage(
          browser!,
          width,
          origin,
          '/?error=email_unverified',
          {
            ...signedOut,
            overrides: { '/auth/providers': { providers: signInProviders } },
          },
        );
        try {
          await firstProviderHref(unverified.page, '/auth/login/oidc');
          await visible(
            unverified.page.locator('.entry-alert'),
            `${width}px email-unverified refusal`,
          );
          const card = await text(unverified.page.locator('.entry-card'));
          expect(card).toContain('sign-in error');
          expect(card).toContain(
            'the sign-in provider did not verify an email address.',
          );
          expect(card).toContain('email_unverified');
          expect(
            await unverified.page
              .getByRole('link', { name: 'Retry' })
              .getAttribute('href'),
          ).toBe('/auth/login/oidc');
          expect(
            await unverified.page
              .getByRole('link', { name: 'Back to sign in' })
              .getAttribute('href'),
          ).toBe('/');
          expect(
            await unverified.page.locator('.signin-graphic svg').count(),
          ).toBeGreaterThan(0);
          await unverified.page.waitForTimeout(250);
          await capture(
            unverified.page,
            `${width}-callback-email-unverified.png`,
          );
          expect(withoutSignedOut401(unverified.failures)).toEqual([]);
        } finally {
          await unverified.page.context().close();
        }
      }
    },
  );

  it(
    'animates the sign-in world map under reduced motion and by default',
    { timeout: 120_000 },
    async () => {
      for (const reducedMotion of ['reduce', 'no-preference'] as const) {
        const opened = await openPage(browser!, 1280, origin, '/', {
          ...signedOut,
          overrides: { '/auth/providers': { providers: signInProviders } },
          reducedMotion,
        });
        try {
          await firstProviderHref(opened.page, '/auth/login/oidc');
          const svg = opened.page.locator('.signin-graphic svg');
          await visible(svg, `${reducedMotion} sign-in graphic`);
          const frame = () => svg.evaluate((node) => node.innerHTML);
          const first = await frame();
          let changed = false;
          for (let attempt = 0; attempt < 20 && !changed; attempt++) {
            await opened.page.waitForTimeout(100);
            changed = (await frame()) !== first;
          }
          expect(changed).toBe(true);
          expect(withoutSignedOut401(opened.failures)).toEqual([]);
        } finally {
          await opened.page.context().close();
        }
      }
    },
  );

  it(
    'opens a sale pane with its facts and reveals the code once',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
        {
          written,
          replies: {
            [`/v1/claims/${issuedClaim.id}/reveal`]: {
              status: 200,
              body: { id: issuedClaim.id, claim_code: 'CLAIM-REVEALED' },
            },
          },
        },
      );
      try {
        const row = page.locator('.sale').first();
        await visible(row, 'sale row');
        expect((await row.innerText()).toLowerCase()).toContain('code issued');
        await row.click();

        const pane = page.locator('.f-main .pane').first();
        await visible(pane, 'sale pane');
        const facts = (await pane.innerText()).toLowerCase();
        for (const word of [
          'payment',
          'fulfilment',
          'claim',
          'access',
          'delivery',
          'source',
        ]) {
          expect(facts, `the pane names ${word}`).toContain(word);
        }
        expect(facts).toContain('not redeemed yet');
        expect(facts).toContain('issued');
        expect(facts).toContain('active · 60 left');

        await pane
          .getByRole('button', { name: 'Reveal code', exact: true })
          .click();
        await visible(
          page.getByText('CLAIM-REVEALED', { exact: true }),
          'the code',
        );
        expect(written).toEqual([
          {
            path: `/v1/claims/${issuedClaim.id}/reveal`,
            method: 'POST',
            body: null,
          },
        ]);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows the actual paid amount and currency when they differ from the order snapshot',
    { timeout: 120_000 },
    async () => {
      const converted = {
        ...order,
        id: 'order_converted',
        price_minor: 2000,
        currency: 'USD',
        paid_amount_minor: 1850,
        paid_currency: 'EUR',
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
        {
          overrides: {
            '/v1/orders': [converted],
            '/v1/claims': [],
            '/v1/entitlements': [],
          },
        },
      );
      try {
        const row = page.locator('.sale').first();
        await visible(row, 'converted sale row');
        const rowText = await row.innerText();
        expect(rowText).toContain('€');
        expect(rowText).toMatch(/18[.,]50/);
        await row.click();
        const pane = page.locator('.f-main .pane').first();
        await visible(pane, 'converted sale pane');
        const facts = await pane.innerText();
        expect(facts).toContain('paid');
        expect(facts).toContain('€');
        expect(facts).toMatch(/18[.,]50/);
        expect(facts).toContain('expected');
        expect(facts).toMatch(/\$20[.,]00/);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'opens the sale offer in the dashboard and its buy page in a new tab',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
        {
          overrides: {
            '/v1/public/config': { buyer_url: `${origin}/buyer/` },
          },
        },
      );
      try {
        const row = page.locator('.sale').first();
        await visible(row, 'sale row');
        await row.click();
        const pane = page.locator('.f-main .pane').first();
        await visible(pane, 'sale pane');

        const buy = pane.getByRole('link', { name: 'Open buy page' });
        await visible(buy, 'buy page shortcut');
        expect(await buy.getAttribute('href')).toBe(
          `${origin}/buyer/buy/demoLink1234`,
        );
        expect(await buy.getAttribute('target')).toBe('_blank');
        expect(await buy.getAttribute('rel')).toBe('noopener noreferrer');

        const opening = page.waitForEvent('popup');
        await buy.click();
        const buyer = await opening;
        await buyer.waitForLoadState('domcontentloaded');
        expect(new URL(buyer.url()).pathname).toBe('/buyer/buy/demoLink1234');
        await buyer.close();

        const offer = pane.getByRole('link', { name: 'Open offer' });
        await visible(offer, 'offer shortcut');
        expect(await offer.getAttribute('href')).toBe('/offers/item_1');
        await offer.click();
        await expect
          .poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
          .toBe('/offers/item_1');
        await visible(
          page.getByRole('heading', { level: 2, name: 'demo-item' }),
          'offer page heading',
        );
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'bands a waiting sale and a retrying sale in the needs line',
    { timeout: 120_000 },
    async () => {
      const awaiting = {
        ...order,
        id: 'order_awaiting',
        payment_status: 'pending',
        fulfillment_status: 'pending',
      };
      const retrying = {
        ...order,
        id: 'order_retrying',
        payment_status: 'paid',
        fulfillment_status: 'pending_confirmation',
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
        {
          overrides: {
            '/v1/orders': [awaiting, retrying],
            '/v1/claims': [],
            '/v1/entitlements': [],
          },
        },
      );
      try {
        const needs = page.locator('.needs');
        await visible(needs, 'needs band');
        const text = (await needs.innerText()).toLowerCase();
        expect(text).toContain('needs you');
        expect(text).toContain('we are retrying');
        expect(await needs.locator('.al .n').allInnerTexts()).toEqual([
          '1',
          '1',
        ]);
        expect(await page.locator('.sale .st').allInnerTexts()).toEqual([
          'AWAITING PAYMENT',
          'CONFIRMING',
        ]);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'creates an offer on an existing plan through the three-step sheet',
    { timeout: 120_000 },
    async () => {
      const created = {
        ...item,
        id: 'item_new',
        slug: 'demo-service',
        published_at: null,
        display_metadata: { ...item.display_metadata, name: 'Demo service' },
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers',
        {
          written,
          replies: {
            '/v1/items': { status: 201, body: created },
            '/v1/items/item_new/publish': {
              status: 200,
              body: { ...created, published_at: fixtureTime },
            },
          },
        },
      );
      try {
        await page.getByRole('link', { name: 'New offer' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Price' }),
          'price step',
        );
        const planSelect = page.locator('.sheet select').first();
        await expect
          .poll(() => planSelect.locator('option').count(), { timeout: 15_000 })
          .toBe(2);
        expect(await planSelect.locator('option').allTextContents()).toEqual([
          'Starter · v1 · $20.00',
          'New plan',
        ]);
        await page.getByRole('button', { name: 'Next' }).click();

        await visible(
          page.getByRole('heading', { level: 3, name: 'Service' }),
          'service step',
        );
        await page.getByLabel('Name', { exact: true }).fill('Demo service');
        const productRefField = page.getByLabel('Product reference', {
          exact: true,
        });
        expect(await productRefField.getAttribute('placeholder')).toBe(
          'Defaults to demo-service',
        );
        const wizardSheet = page.locator('.sheet');
        expect(
          await wizardSheet
            .getByText('Service endpoint', { exact: true })
            .count(),
        ).toBe(0);
        expect(
          await wizardSheet
            .getByText('Payment provider', { exact: true })
            .count(),
        ).toBe(0);
        const productHelp = wizardSheet.getByRole('button', {
          name: 'About Product reference',
        });
        expect(await productHelp.getAttribute('aria-expanded')).toBe('false');
        const productHelpId = await productHelp.getAttribute('aria-controls');
        expect(productHelpId).toBeTruthy();
        expect(await page.locator(`[id="${productHelpId}"]`).count()).toBe(0);
        await productHelp.click();
        expect(await productHelp.getAttribute('aria-expanded')).toBe('true');
        expect(
          await page.locator(`[id="${productHelpId}"]`).innerText(),
        ).toContain('Leave blank to use the offer slug.');
        const serviceSelect = page
          .locator('.sheet')
          .getByRole('combobox', { name: 'Service', exact: true });
        expect(await serviceSelect.getAttribute('aria-required')).toBe('true');
        expect(await serviceSelect.locator('option').allTextContents()).toEqual(
          ['Credit lookup · https://creator.example/use'],
        );
        await page.getByRole('button', { name: 'Next' }).click();

        await visible(
          page.getByRole('heading', { level: 3, name: 'Review' }),
          'review step',
        );
        const reviewText = await page.locator('.sheet').innerText();
        expect(reviewText).toContain('Starter · v1');
        expect(reviewText).toContain('Credit lookup');
        expect(reviewText).toContain('https://creator.example/use');
        expect(reviewText).not.toContain('Stripe');
        await page.getByRole('button', { name: 'Create & publish' }).click();

        await expect
          .poll(
            () =>
              written.find(
                (entry) =>
                  entry.path === '/v1/items' && entry.method === 'POST',
              )?.body,
            { timeout: 15_000 },
          )
          .toMatchObject({
            project_id: project.id,
            plan_version_id: plan.id,
            slug: 'demo-service',
            service_id: 'service_1',
          });
        const firstWrite = written.find(
          (entry) => entry.path === '/v1/items' && entry.method === 'POST',
        )?.body as {
          display_metadata?: { name?: string };
        };
        expect(firstWrite.display_metadata).not.toHaveProperty('name');
        await expect
          .poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
          .toBe('/offers/item_new');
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
    'picks the selected project service for the offer',
    { timeout: 120_000 },
    async () => {
      const otherService = {
        ...service,
        id: 'service_2',
        name: 'Image tool',
        path: '/use',
        normalized_path: '/use',
        service_url: 'https://tools.example/use',
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers',
        {
          written,
          overrides: { '/v1/services': [service, otherService] },
          replies: {
            '/v1/items': {
              status: 201,
              body: { ...item, id: 'item_2', slug: 'demo-service' },
            },
            '/v1/items/item_2/publish': {
              status: 200,
              body: { ...item, id: 'item_2', published_at: fixtureTime },
            },
          },
        },
      );
      try {
        await page.getByRole('link', { name: 'New offer' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Price' }),
          'price step',
        );
        await page.getByRole('button', { name: 'Next' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Service' }),
          'service step',
        );
        await page.getByLabel('Name', { exact: true }).fill('Demo service');
        await page
          .getByLabel('Product reference', { exact: true })
          .fill('prod_demo_new');
        await page
          .locator('.sheet')
          .getByRole('combobox', { name: 'Service', exact: true })
          .selectOption('service_2');
        await page.getByRole('button', { name: 'Next' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Review' }),
          'review step',
        );
        expect(await page.locator('.sheet').innerText()).toContain(
          'https://tools.example/use',
        );
        await page.getByRole('button', { name: 'Create & publish' }).click();
        await expect
          .poll(
            () => written.find((entry) => entry.path === '/v1/items')?.body,
            {
              timeout: 15_000,
            },
          )
          .toMatchObject({
            service_id: 'service_2',
          });
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'keeps the offer wizard values while adding a missing service and selects it',
    { timeout: 120_000 },
    async () => {
      const newService = {
        ...service,
        id: 'service_new',
        name: 'New lookup',
        path: '/new',
        normalized_path: '/new',
        service_url: 'https://creator.example/new',
        linked_offers: 0,
      };
      let currentServices: unknown[] = [];
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers',
        {
          written,
          bodies: { '/v1/services': () => currentServices },
          replies: {
            '/v1/services': { status: 201, body: newService },
            '/v1/offers': { status: 201, body: stubs['/v1/offers'] },
            '/v1/items/item_2/publish': {
              status: 200,
              body: { ...item, id: 'item_2', published_at: fixtureTime },
            },
          },
        },
      );
      page.on('request', (request) => {
        if (
          request.method() === 'POST' &&
          new URL(request.url()).pathname === '/v1/services'
        ) {
          currentServices = [newService];
        }
      });
      try {
        await page.getByRole('link', { name: 'New offer' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Price' }),
          'price step',
        );
        const planSelect = page.locator('.sheet select').first();
        await expect
          .poll(() => planSelect.locator('option').count(), { timeout: 15_000 })
          .toBe(2);
        await planSelect.selectOption('__new');
        await page.getByLabel('Plan name', { exact: true }).fill('Growth');
        await page.getByPlaceholder('12.00').fill('12.50');
        await page.getByLabel('Currency', { exact: true }).selectOption('EUR');
        await page.getByLabel('Quota', { exact: true }).fill('500');
        await page.getByLabel('Unit', { exact: true }).selectOption('requests');
        await page
          .getByLabel('Validity', { exact: true })
          .selectOption('7776000');
        await page.getByRole('button', { name: 'Next' }).click();

        await visible(
          page.getByRole('heading', { level: 3, name: 'Service' }),
          'service step',
        );
        await page.getByLabel('Name', { exact: true }).fill('Kept offer');
        await page
          .getByLabel('Description', { exact: true })
          .fill('Kept description');
        await page
          .getByLabel('Product reference', { exact: true })
          .fill('prod_kept');

        await page
          .getByRole('link', { name: 'Open Your service' })
          .first()
          .click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Add service' }),
          'add service sheet',
        );
        const setup = page.locator('.sheet').last();
        await setup.getByLabel('Name', { exact: true }).fill('New lookup');
        await setup.getByLabel('Path', { exact: true }).fill('/new');
        await setup.getByRole('button', { name: 'Add service' }).click();

        const serviceSelect = page
          .locator('.sheet')
          .getByRole('combobox', { name: 'Service', exact: true });
        await expect
          .poll(() => serviceSelect.locator('option').count(), {
            timeout: 15_000,
          })
          .toBe(1);
        await expect
          .poll(() => serviceSelect.inputValue(), { timeout: 15_000 })
          .toBe('service_new');
        expect(new URL(page.url()).pathname).toBe('/offers');
        expect(
          await page.getByLabel('Name', { exact: true }).inputValue(),
        ).toBe('Kept offer');
        expect(
          await page.getByLabel('Description', { exact: true }).inputValue(),
        ).toBe('Kept description');
        expect(
          await page
            .getByLabel('Product reference', { exact: true })
            .inputValue(),
        ).toBe('prod_kept');

        await page
          .locator('.sheet form')
          .getByRole('button', { name: 'Back' })
          .click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Price' }),
          'price step after add',
        );
        expect(
          await page.getByLabel('Plan name', { exact: true }).inputValue(),
        ).toBe('Growth');
        expect(await page.getByPlaceholder('12.00').inputValue()).toBe('12.50');
        expect(
          await page.getByLabel('Quota', { exact: true }).inputValue(),
        ).toBe('500');
        await page.getByRole('button', { name: 'Next' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Service' }),
          'service step again',
        );
        await page.getByRole('button', { name: 'Next' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Review' }),
          'review step',
        );
        const reviewText = await page.locator('.sheet').innerText();
        expect(reviewText).toContain('Kept offer');
        expect(reviewText).toContain('Growth · new plan');
        expect(reviewText).toContain('New lookup');
        expect(reviewText).toContain('https://creator.example/new');
        await page.getByRole('button', { name: 'Create & publish' }).click();

        await expect
          .poll(
            () =>
              written.find(
                (entry) =>
                  entry.path === '/v1/offers' && entry.method === 'POST',
              )?.body,
            { timeout: 15_000 },
          )
          .toMatchObject({
            project_id: project.id,
            plan: {
              name: 'Growth',
              price_minor: 1250,
              currency: 'EUR',
              quota: 500,
              quota_unit: 'requests',
              validity_seconds: 7_776_000,
            },
            item: {
              slug: 'kept-offer',
              product_ref: 'prod_kept',
              service_id: 'service_new',
              display_metadata: {
                description: 'Kept description',
              },
            },
          });
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'keeps the item edit values while adding a missing service and selects it',
    { timeout: 120_000 },
    async () => {
      const newService = {
        ...service,
        id: 'service_new',
        name: 'New lookup',
        path: '/new',
        normalized_path: '/new',
        service_url: 'https://creator.example/new',
        linked_offers: 0,
      };
      let currentServices: unknown[] = [];
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
        {
          written,
          bodies: { '/v1/services': () => currentServices },
          replies: {
            '/v1/services': { status: 201, body: newService },
            '/v1/items/item_1': {
              status: 200,
              body: {
                ...item,
                service_id: newService.id,
                service_name: newService.name,
                service_url: newService.service_url,
              },
            },
          },
        },
      );
      page.on('request', (request) => {
        if (
          request.method() === 'POST' &&
          new URL(request.url()).pathname === '/v1/services'
        ) {
          currentServices = [newService];
        }
      });
      try {
        await page.getByRole('link', { name: 'Edit' }).click();
        const editSheet = page.locator('.sheet.wide');
        await visible(editSheet, 'edit sheet');
        await editSheet
          .getByRole('textbox', { name: 'Name', exact: true })
          .fill('kept-offer');
        await editSheet
          .getByRole('textbox', { name: 'Display name', exact: true })
          .fill('Kept name');
        await editSheet
          .getByLabel('Description', { exact: true })
          .fill('Kept description');
        await editSheet
          .getByRole('link', { name: 'Open Your service' })
          .click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Add service' }),
          'add service sheet',
        );
        const setup = page.locator('.sheet').last();
        await setup.getByLabel('Name', { exact: true }).fill('New lookup');
        await setup.getByLabel('Path', { exact: true }).fill('/new');
        await setup.getByRole('button', { name: 'Add service' }).click();

        const serviceSelect = editSheet.getByRole('combobox', {
          name: 'Service',
          exact: true,
        });
        await expect
          .poll(() => serviceSelect.locator('option').count(), {
            timeout: 15_000,
          })
          .toBe(1);
        await expect
          .poll(() => serviceSelect.inputValue(), { timeout: 15_000 })
          .toBe('service_new');
        expect(new URL(page.url()).pathname).toBe('/offers/item_1');
        expect(
          await editSheet
            .getByRole('textbox', { name: 'Name', exact: true })
            .inputValue(),
        ).toBe('kept-offer');
        expect(
          await editSheet
            .getByRole('textbox', { name: 'Display name', exact: true })
            .inputValue(),
        ).toBe('Kept name');
        expect(
          await editSheet
            .getByLabel('Description', { exact: true })
            .inputValue(),
        ).toBe('Kept description');
        await editSheet.getByRole('button', { name: 'Save' }).click();

        await expect
          .poll(
            () =>
              written.find(
                (entry) =>
                  entry.path === '/v1/items/item_1' && entry.method === 'PATCH',
              )?.body,
            { timeout: 15_000 },
          )
          .toMatchObject({
            project_id: project.id,
            slug: 'kept-offer',
            service_id: 'service_new',
            display_metadata: {
              name: 'Kept name',
              description: 'Kept description',
            },
          });
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'lines up the quiet help marks on the offer edit sheet and shows a field message for a bad Name',
    { timeout: 120_000 },
    async () => {
      let currentItem = {
        ...item,
        service_id: service.id,
        service_name: service.name,
        service_url: service.service_url,
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
        {
          written,
          bodies: { '/v1/items': () => [currentItem] },
          replies: {
            '/v1/items/item_1': { status: 200, body: currentItem },
          },
        },
      );
      page.on('request', (request) => {
        if (
          request.method() === 'PATCH' &&
          new URL(request.url()).pathname === '/v1/items/item_1'
        ) {
          currentItem = { ...currentItem, slug: 'spring-sale' };
        }
      });
      try {
        await page.getByRole('link', { name: 'Edit', exact: true }).click();
        const editSheet = page.locator('.sheet.wide');
        await visible(editSheet, 'edit sheet');

        const helpGeometry = await editSheet.evaluate((sheet) =>
          [...sheet.querySelectorAll('button.quiet-help')].map((button) => {
            const name = button.getAttribute('aria-label') ?? '?';
            const mark = button.querySelector('.quiet-help-mark');
            const row = button.parentElement;
            const label = row?.querySelector('label') ?? null;
            if (!mark || !row) {
              return {
                name,
                broken: true,
                raised: true,
                centerDelta: 999,
                sideBySide: false,
                insideRow: false,
                hitWidth: 0,
                hitHeight: 0,
                buttonHeight: 0,
              };
            }
            let textRect: DOMRect;
            if (label) {
              textRect = label.getBoundingClientRect();
            } else {
              const textNode = [...row.childNodes].find(
                (node) =>
                  node.nodeType === Node.TEXT_NODE &&
                  Boolean(node.textContent?.trim()),
              );
              if (!textNode) {
                return {
                  name,
                  broken: true,
                  raised: true,
                  centerDelta: 999,
                  sideBySide: false,
                  insideRow: false,
                  hitWidth: 0,
                  hitHeight: 0,
                  buttonHeight: 0,
                };
              }
              const range = document.createRange();
              range.selectNodeContents(textNode);
              textRect = range.getBoundingClientRect();
            }
            const style = getComputedStyle(button, '::after');
            const buttonRect = button.getBoundingClientRect();
            const markRect = mark.getBoundingClientRect();
            const rowRect = row.getBoundingClientRect();
            return {
              name,
              broken: false,
              raised: markRect.top < buttonRect.top - 0.5,
              centerDelta: Math.abs(
                markRect.top +
                  markRect.height / 2 -
                  (textRect.top + textRect.height / 2),
              ),
              sideBySide: markRect.left >= textRect.right - 1,
              insideRow:
                buttonRect.top >= rowRect.top - 1 &&
                buttonRect.bottom <= rowRect.bottom + 1,
              hitWidth: Number.parseFloat(style.width),
              hitHeight: Number.parseFloat(style.height),
              buttonHeight: buttonRect.height,
            };
          }),
        );
        expect(helpGeometry).toHaveLength(9);
        for (const geometry of helpGeometry) {
          expect(geometry.broken, geometry.name).toBe(false);
          expect(geometry.raised, geometry.name).toBe(false);
          expect(geometry.centerDelta, geometry.name).toBeLessThanOrEqual(2);
          expect(geometry.sideBySide, geometry.name).toBe(true);
          expect(geometry.insideRow, geometry.name).toBe(true);
          expect(geometry.hitWidth, geometry.name).toBe(44);
          expect(geometry.hitHeight, geometry.name).toBeLessThanOrEqual(
            geometry.buttonHeight + 0.5,
          );
        }

        const nameHelp = editSheet.getByRole('button', {
          name: 'About Name',
          exact: true,
        });
        const nameGeometry = await nameHelp.evaluate((node) => {
          const mark = node.querySelector('.quiet-help-mark');
          const row = node.parentElement;
          const field = node.closest('.field');
          const label = row?.querySelector('label');
          const input = field?.querySelector('input');
          if (!mark || !row || !field || !label || !input) return null;
          const markRect = mark.getBoundingClientRect();
          const rowRect = row.getBoundingClientRect();
          const labelRect = label.getBoundingClientRect();
          const inputRect = input.getBoundingClientRect();
          return {
            gap: inputRect.top - rowRect.bottom,
            centerDelta: Math.abs(
              markRect.top +
                markRect.height / 2 -
                (labelRect.top + labelRect.height / 2),
            ),
          };
        });
        if (!nameGeometry) throw new Error('Name field geometry is missing');
        expect(nameGeometry.centerDelta).toBeLessThanOrEqual(2);
        expect(nameGeometry.gap).toBeGreaterThanOrEqual(0);
        expect(nameGeometry.gap).toBeLessThanOrEqual(7);

        const nameInput = editSheet.getByRole('textbox', {
          name: 'Name',
          exact: true,
        });
        await nameInput.fill('Spring Sale');
        await editSheet.getByRole('button', { name: 'Save' }).click();
        const nameError = editSheet.locator('.field .note.err');
        await visible(nameError, 'Name field error');
        expect(await nameError.innerText()).toContain(
          'lowercase letters, digits, and hyphens',
        );
        expect(await nameError.getAttribute('role')).toBe('alert');
        expect(await nameInput.getAttribute('aria-invalid')).toBe('true');
        expect(await editSheet.locator('.error-note').count()).toBe(0);
        expect(
          written.filter((entry) => entry.path === '/v1/items/item_1'),
        ).toEqual([]);

        await nameInput.fill('spring-sale');
        expect(await editSheet.locator('.field .note.err').count()).toBe(0);
        await editSheet.getByRole('button', { name: 'Save' }).click();
        await expect
          .poll(
            () =>
              written.find(
                (entry) =>
                  entry.path === '/v1/items/item_1' && entry.method === 'PATCH',
              )?.body,
            { timeout: 15_000 },
          )
          .toMatchObject({
            project_id: project.id,
            slug: 'spring-sale',
            service_id: service.id,
            display_metadata: {
              name: 'Demo item',
              description: item.display_metadata.description,
              image_url: item.display_metadata.image_url,
            },
          });
        await editSheet.waitFor({ state: 'detached' });
        await expect
          .poll(() => page.locator('.o-name').textContent(), {
            timeout: 15_000,
          })
          .toBe('spring-sale');
        expect(await page.locator('.error-note').count()).toBe(0);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'keeps the offer wizard values while adding a missing endpoint and service',
    { timeout: 120_000 },
    async () => {
      const endpointUrl = 'https://new.example/meta';
      const newConnection = {
        id: 'connection_new',
        project_id: project.id,
        endpoint_url: endpointUrl,
        created_at: fixtureTime,
        updated_at: fixtureTime,
      };
      const newService = {
        ...service,
        id: 'service_new',
        name: 'Endpoint service',
        path: '/use',
        normalized_path: '/use',
        service_url: 'https://new.example/use',
        linked_offers: 0,
      };
      let currentServices: unknown[] = [];
      let currentConnections: unknown[] = [];
      const written: { path: string; method: string; body: unknown }[] = [];
      const created = {
        ...item,
        id: 'item_new',
        slug: 'endpoint-offer',
        service_id: newService.id,
        service_name: newService.name,
        service_url: newService.service_url,
        creator_connection_id: newConnection.id,
        endpoint_url: endpointUrl,
        display_metadata: {
          ...item.display_metadata,
          name: 'Endpoint offer',
          description: 'Kept description',
        },
        published_at: null,
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers',
        {
          written,
          bodies: {
            '/v1/services': () => currentServices,
            '/v1/connections': () => ({
              display_name: null,
              creator_connections: currentConnections,
            }),
          },
          replies: {
            '/v1/connections': {
              status: 201,
              body: {
                connection_id: newConnection.id,
                service_secret: 'hb_service_secret_new',
              },
            },
            '/v1/services': { status: 201, body: newService },
            '/v1/items': { status: 201, body: created },
            '/v1/items/item_new/publish': {
              status: 200,
              body: { ...created, published_at: fixtureTime },
            },
          },
        },
      );
      page.on('request', (request) => {
        const pathname = new URL(request.url()).pathname;
        if (request.method() === 'POST' && pathname === '/v1/connections') {
          currentConnections = [newConnection];
        }
        if (request.method() === 'POST' && pathname === '/v1/services') {
          currentServices = [newService];
        }
      });
      try {
        await page.getByRole('link', { name: 'New offer' }).click();
        await page.getByRole('button', { name: 'Next' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Service' }),
          'service step',
        );
        await page.getByLabel('Name', { exact: true }).fill('Endpoint offer');
        await page
          .getByLabel('Description', { exact: true })
          .fill('Kept description');
        await page
          .getByLabel('Product reference', { exact: true })
          .fill('prod_endpoint');

        await page
          .getByRole('link', { name: 'Open Your service' })
          .last()
          .click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Add endpoint' }),
          'add endpoint sheet',
        );
        let setup = page.locator('.sheet').last();
        await setup.getByLabel('URL', { exact: true }).fill(endpointUrl);
        await setup.getByRole('button', { name: 'Generate' }).click();
        await visible(
          setup.getByText('hb_service_secret_new', { exact: true }),
          'generated service secret',
        );
        await setup.getByRole('button', { name: 'Close' }).first().click();

        await visible(
          page.getByRole('heading', { level: 3, name: 'Add service' }),
          'add service sheet after endpoint',
        );
        setup = page.locator('.sheet').last();
        await setup
          .getByLabel('Name', { exact: true })
          .fill('Endpoint service');
        await setup.getByLabel('Path', { exact: true }).fill('/use');
        await setup.getByRole('button', { name: 'Add service' }).click();

        const serviceSelect = page
          .locator('.sheet')
          .getByRole('combobox', { name: 'Service', exact: true });
        await expect
          .poll(() => serviceSelect.inputValue(), { timeout: 15_000 })
          .toBe('service_new');
        expect(await serviceSelect.locator('option').allTextContents()).toEqual(
          ['Endpoint service · https://new.example/use'],
        );
        expect(new URL(page.url()).pathname).toBe('/offers');
        expect(
          await page.getByLabel('Name', { exact: true }).inputValue(),
        ).toBe('Endpoint offer');
        expect(
          await page.getByLabel('Description', { exact: true }).inputValue(),
        ).toBe('Kept description');
        expect(
          await page
            .getByLabel('Product reference', { exact: true })
            .inputValue(),
        ).toBe('prod_endpoint');

        expect(written).toContainEqual({
          path: '/v1/connections',
          method: 'POST',
          body: {
            project_id: project.id,
            endpoint_url: endpointUrl,
          },
        });
        expect(written).toContainEqual({
          path: '/v1/services',
          method: 'POST',
          body: {
            project_id: project.id,
            name: 'Endpoint service',
            path: '/use',
          },
        });

        await page.getByRole('button', { name: 'Next' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Review' }),
          'review step',
        );
        const reviewText = await page.locator('.sheet').innerText();
        expect(reviewText).toContain('Endpoint service');
        expect(reviewText).toContain('https://new.example/use');
        await page.getByRole('button', { name: 'Create & publish' }).click();

        await expect
          .poll(
            () =>
              written.find(
                (entry) =>
                  entry.path === '/v1/items' && entry.method === 'POST',
              )?.body,
            { timeout: 15_000 },
          )
          .toMatchObject({
            project_id: project.id,
            plan_version_id: plan.id,
            slug: 'endpoint-offer',
            product_ref: 'prod_endpoint',
            service_id: 'service_new',
            display_metadata: {
              description: 'Kept description',
            },
          });
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'blocks an offer when the project has no services and links to Your service',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers',
        { written, overrides: { '/v1/services': [] } },
      );
      try {
        await page.getByRole('link', { name: 'New offer' }).click();
        await page.getByRole('button', { name: 'Next' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Service' }),
          'service step',
        );
        await visible(page.getByText('No services yet.'), 'no services note');
        expect(
          await page.getByRole('button', { name: 'Next' }).isDisabled(),
        ).toBe(true);
        await visible(
          page.getByRole('link', { name: 'Open Your service' }).first(),
          'Your service link',
        );
        expect(written).toEqual([]);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'prompts for a service on an offer that has none and refuses publish',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
      );
      try {
        const notice = page.locator('[data-service-url-required]');
        await visible(notice, 'legacy Service URL prompt');
        expect(await notice.innerText()).toContain('Service required.');
        expect(await notice.innerText()).toContain('no linked service yet');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }

      const draft = await openPage(browser!, 1280, origin, '/offers/item_1', {
        overrides: {
          '/v1/items': [
            {
              ...item,
              stage: 'draft',
              on_sale: {
                on_sale: false,
                reason_code: 'offer_draft',
                reason: 'This offer is a draft. Publish it before it can sell.',
                fix_url: '/offers',
              },
              published_at: null,
              service_url: null,
            },
          ],
        },
      });
      try {
        const notice = draft.page.locator('[data-service-url-required]');
        await visible(notice, 'draft Service URL prompt');
        expect(await notice.innerText()).toContain('before publishing');
        await draft.page.getByRole('button', { name: 'Publish' }).click();
        const alert = draft.page.locator('.error-note');
        await visible(alert, 'publish Service URL refusal');
        expect(await alert.innerText()).toContain(
          'Choose a service before publishing.',
        );
        expect(draft.failures).toEqual([]);
      } finally {
        await draft.page.context().close();
      }
    },
  );

  it(
    'requires a service in the offer edit sheet and saves the picked service',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
        {
          written,
          replies: {
            '/v1/items/item_1': {
              status: 200,
              body: {
                ...item,
                service_id: service.id,
                service_name: service.name,
                service_url: service.service_url,
              },
            },
          },
        },
      );
      try {
        await page.getByRole('link', { name: 'Edit' }).click();
        const sheet = page.locator('.sheet.wide');
        await visible(sheet, 'edit sheet');
        expect(
          await sheet.getByText('Service endpoint', { exact: true }).count(),
        ).toBe(0);
        expect(
          await sheet.getByText('Payment provider', { exact: true }).count(),
        ).toBe(0);
        const editProductRef = sheet.getByLabel('Product reference', {
          exact: true,
        });
        expect(await editProductRef.getAttribute('placeholder')).toBe(
          'Defaults to demo-item',
        );
        expect(await editProductRef.inputValue()).toBe('prod_demo_1');
        expect(await sheet.locator('.help-mark').count()).toBe(0);
        expect(await sheet.locator('.help-text').count()).toBe(0);
        expect(await sheet.locator('button.quiet-help').count()).toBe(9);
        const videoHelp = sheet.getByRole('button', {
          name: 'About Video link',
          exact: true,
        });
        expect(await videoHelp.getAttribute('aria-expanded')).toBe('false');
        await videoHelp.click();
        expect(await videoHelp.getAttribute('aria-expanded')).toBe('true');
        const videoPop = page.getByRole('dialog', {
          name: 'Video link',
          exact: true,
        });
        await visible(videoPop, 'video popover');
        expect(await text(videoPop)).toContain('.mp4 or .webm');
        const serviceHelp = sheet.getByRole('button', {
          name: 'About Service',
        });
        expect(await serviceHelp.getAttribute('aria-expanded')).toBe('false');
        expect(await page.locator('.qhelp-pop').count()).toBe(1);
        await serviceHelp.click();
        expect(await serviceHelp.getAttribute('aria-expanded')).toBe('true');
        expect(await videoHelp.getAttribute('aria-expanded')).toBe('false');
        expect(await page.locator('.qhelp-pop').count()).toBe(1);
        const servicePop = page.getByRole('dialog', {
          name: 'Service',
          exact: true,
        });
        await visible(servicePop, 'service popover');
        expect(await text(servicePop)).toContain('picks the service url');
        await page.keyboard.press('Escape');
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);
        const field = sheet.getByLabel('Service', { exact: true });
        expect(await field.getAttribute('aria-required')).toBe('true');
        expect(await field.inputValue()).toBe('');
        await sheet.getByRole('button', { name: 'Save' }).click();
        const alert = sheet.locator('.error-note');
        await visible(alert, 'edit service refusal');
        expect(await alert.innerText()).toContain('Choose a service.');
        expect(written).toEqual([]);
        await field.selectOption(service.id);
        await sheet.getByRole('button', { name: 'Save' }).click();
        await expect
          .poll(() => written.at(-1)?.body, { timeout: 15_000 })
          .toMatchObject({ service_id: service.id });
        expect(written.at(-1)?.body).not.toHaveProperty('plan_version_id');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'edits the offer name slug and shows the slug when display name is blank',
    { timeout: 120_000 },
    async () => {
      let currentItem: unknown = item;
      const renamed = {
        ...item,
        slug: 'renamed-offer',
        service_id: service.id,
        service_name: service.name,
        service_url: service.service_url,
        display_metadata: {
          description: item.display_metadata.description,
          image_url: item.display_metadata.image_url,
        },
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
        {
          written,
          bodies: { '/v1/items': () => [currentItem] },
          replies: {
            '/v1/items/item_1': { status: 200, body: renamed },
          },
        },
      );
      page.on('request', (request) => {
        if (
          request.method() === 'PATCH' &&
          new URL(request.url()).pathname === '/v1/items/item_1'
        ) {
          currentItem = renamed;
        }
      });
      try {
        await page.getByRole('link', { name: 'Edit' }).click();
        const sheet = page.locator('.sheet.wide');
        await visible(sheet, 'edit sheet');
        const nameField = sheet.getByRole('textbox', {
          name: 'Name',
          exact: true,
        });
        const displayField = sheet.getByRole('textbox', {
          name: 'Display name',
          exact: true,
        });
        expect(await nameField.inputValue()).toBe('demo-item');
        expect(await displayField.inputValue()).toBe('Demo item');
        await nameField.fill('renamed-offer');
        await displayField.fill('');
        await sheet
          .getByLabel('Service', { exact: true })
          .selectOption(service.id);
        await sheet.getByRole('button', { name: 'Save' }).click();
        await expect
          .poll(() => written.at(-1)?.body, { timeout: 15_000 })
          .toMatchObject({
            slug: 'renamed-offer',
            service_id: service.id,
            display_metadata: {
              description: item.display_metadata.description,
              image_url: item.display_metadata.image_url,
            },
          });
        const body = written.at(-1)?.body as {
          display_metadata: Record<string, unknown>;
        };
        expect(body.display_metadata).not.toHaveProperty('name');
        await sheet.waitFor({ state: 'detached' });
        await expect
          .poll(() => page.locator('.o-name').textContent(), {
            timeout: 15_000,
          })
          .toBe('renamed-offer');
        const savedDisplay = page.locator('.kv .v', {
          hasText: 'saved on this offer',
        });
        expect(await savedDisplay.textContent()).toContain('renamed-offer');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows an offer rename refusal from the API in the edit sheet save alert',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const reason = 'an item with this name already exists in this project';
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
        {
          written,
          replies: {
            '/v1/items/item_1': {
              status: 409,
              body: {
                code: 'conflict',
                message: reason,
                request_id: 'req-edit-1',
              },
            },
          },
        },
      );
      try {
        await page.getByRole('link', { name: 'Edit' }).click();
        const sheet = page.locator('.sheet.wide');
        await visible(sheet, 'edit sheet');
        await sheet
          .getByRole('textbox', { name: 'Name', exact: true })
          .fill('spring-sale');
        await sheet
          .getByLabel('Service', { exact: true })
          .selectOption(service.id);
        await sheet.getByRole('button', { name: 'Save' }).click();
        const alert = sheet.locator('.error-note');
        await visible(alert, 'offer rename refusal alert');
        expect(await alert.getAttribute('role')).toBe('alert');
        const alertText = await alert.innerText();
        expect(alertText.toLowerCase()).toContain('could not save');
        expect(alertText).toContain(`${reason} (request req-edit-1)`);
        expect(alertText).not.toContain('Invalid request');
        expect(written.at(-1)).toMatchObject({
          path: '/v1/items/item_1',
          method: 'PATCH',
          body: { slug: 'spring-sale' },
        });
        expect(failures.filter((failure) => !failure.includes('409'))).toEqual(
          [],
        );
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'keeps one option for the current plan using the offer version',
    { timeout: 120_000 },
    async () => {
      const starterOlder = {
        ...plan,
        id: 'plan_version_1',
        version: 1,
        price_minor: 2000,
        quota: 100,
        current: false,
      };
      const starterCurrent = {
        ...plan,
        id: 'plan_version_2',
        version: 2,
        price_minor: 3500,
        quota: 250,
        current: true,
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
        {
          written,
          overrides: {
            '/v1/plans': [starterCurrent, starterOlder],
            '/v1/items?project_id=project_1': [
              {
                ...item,
                plan_version_id: starterOlder.id,
              },
            ],
          },
          replies: {
            '/v1/items/item_1': {
              status: 200,
              body: { ...item, plan_version_id: starterOlder.id },
            },
          },
        },
      );
      try {
        await page.getByRole('link', { name: 'Edit' }).click();
        const sheet = page.locator('.sheet.wide');
        await visible(sheet, 'edit sheet');
        await sheet
          .getByLabel('Service', { exact: true })
          .selectOption(service.id);
        const planSelect = sheet.getByLabel('Plan', { exact: true });
        expect(await planSelect.inputValue()).toBe('plan_version_1');
        expect(await planSelect.locator('optgroup').count()).toBe(0);
        expect(await planSelect.locator('option').allTextContents()).toEqual([
          'Starter v1 · 20.00 USD · 100 requests',
        ]);
        const planHelp = sheet.getByRole('button', { name: 'About Plan' });
        expect(await planHelp.getAttribute('aria-expanded')).toBe('false');
        await planHelp.click();
        expect(await planHelp.getAttribute('aria-expanded')).toBe('true');
        const planPop = page.getByRole('dialog', {
          name: 'Plan',
          exact: true,
        });
        await visible(planPop, 'plan popover');
        const help = await text(planPop);
        expect(help).toContain('price and quota for new buyers');
        expect(help).toContain(
          'open checkouts and existing orders keep what they bought',
        );
        await page.keyboard.press('Escape');
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);
        await sheet.getByRole('button', { name: 'Save' }).click();
        await expect.poll(() => written.length, { timeout: 15_000 }).toBe(1);
        expect(written[0]).toMatchObject({
          path: '/v1/items/item_1',
          method: 'PATCH',
          body: {
            project_id: project.id,
            slug: 'demo-item',
            service_id: service.id,
          },
        });
        expect(written[0]!.body).not.toHaveProperty('plan_version_id');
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
      const starterV1 = {
        ...plan,
        id: 'plan_version_1',
        version: 1,
        price_minor: 2000,
        quota: 100,
        current: false,
      };
      const starterV2 = {
        ...plan,
        id: 'plan_version_2',
        version: 2,
        price_minor: 3000,
        quota: 200,
        current: false,
      };
      const starterV3 = {
        ...plan,
        id: 'plan_version_3',
        version: 3,
        price_minor: 3500,
        quota: 250,
        current: true,
      };
      const growthV1 = {
        ...plan,
        id: 'growth_version_1',
        name: 'Growth',
        version: 1,
        price_minor: 4000,
        quota: 400,
        current: false,
      };
      const growthV2 = {
        ...plan,
        id: 'growth_version_2',
        name: 'Growth',
        version: 2,
        price_minor: 5000,
        quota: 500,
        current: true,
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
        {
          written,
          overrides: {
            '/v1/plans': [starterV1, growthV1, starterV3, growthV2, starterV2],
            '/v1/items?project_id=project_1': [
              {
                ...item,
                plan_version_id: growthV1.id,
              },
            ],
          },
          replies: {
            '/v1/items/item_1': {
              status: 200,
              body: { ...item, plan_version_id: 'plan_version_3' },
            },
          },
        },
      );
      try {
        await page.getByRole('link', { name: 'Edit' }).click();
        const sheet = page.locator('.sheet.wide');
        await visible(sheet, 'edit sheet');
        await sheet
          .getByLabel('Service', { exact: true })
          .selectOption(service.id);
        const planSelect = sheet.getByLabel('Plan', { exact: true });
        expect(await planSelect.inputValue()).toBe('growth_version_1');
        expect(await planSelect.locator('optgroup').count()).toBe(0);
        expect(await planSelect.locator('option').allTextContents()).toEqual([
          'Growth v1 · 40.00 USD · 400 requests',
          'Starter v3 · 35.00 USD · 250 requests · current',
        ]);
        await planSelect.selectOption('plan_version_3');
        await sheet.getByRole('button', { name: 'Save' }).click();
        const confirm = sheet.locator('.confirm');
        await visible(confirm, 'plan switch confirm');
        const confirmText = (await confirm.innerText()).toLowerCase();
        expect(confirmText).toContain('change to starter v3');
        expect(confirmText).toContain('40.00 usd -> 35.00 usd');
        expect(confirmText).toContain('400 -> 250');
        expect(confirmText).toContain('open checkouts keep their price');
        expect(written).toEqual([]);
        await confirm.getByRole('button', { name: 'Cancel' }).click();
        await confirm.waitFor({ state: 'detached' });
        expect(await planSelect.inputValue()).toBe('plan_version_3');
        await sheet.getByRole('button', { name: 'Save' }).click();
        const confirmAgain = sheet.locator('.confirm');
        await visible(confirmAgain, 'plan switch confirm again');
        await confirmAgain
          .getByRole('button', { name: 'Confirm plan change' })
          .click();
        await expect
          .poll(() => written.at(-1), { timeout: 15_000 })
          .toMatchObject({
            path: '/v1/items/item_1',
            method: 'PATCH',
            body: {
              project_id: project.id,
              plan_version_id: 'plan_version_3',
            },
          });
        expect(written).toHaveLength(1);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows a failed save as a loud alert at the top of the offer sheet',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers',
        {
          replies: {
            '/v1/items': {
              status: 409,
              body: {
                code: 'item_name_taken',
                message:
                  'an item with this name already exists in this project',
              },
            },
          },
        },
      );
      try {
        await page.getByRole('link', { name: 'New offer' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Price' }),
          'price step',
        );
        await page.getByRole('button', { name: 'Next' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Service' }),
          'service step',
        );
        await page.getByLabel('Name', { exact: true }).fill('Demo item');
        await page
          .getByLabel('Product reference', { exact: true })
          .fill('prod_demo_new');
        await page.getByRole('button', { name: 'Next' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Review' }),
          'review step',
        );
        await page.getByRole('button', { name: 'Create & publish' }).click();

        const alert = page.locator('.sheet .error-note');
        await visible(alert, 'failed-save alert');
        expect(await alert.getAttribute('role')).toBe('alert');
        const alertText = await text(alert);
        expect(alertText).toContain('could not save');
        expect(alertText).toContain(
          'an item with this name already exists in this project',
        );
        expect(
          await alert.evaluate(
            (node) => getComputedStyle(node).backgroundColor,
          ),
        ).toBe('rgb(242, 107, 33)');
        const alertBox = await alert.boundingBox();
        const firstSectionBox = await page
          .locator('.sheet .sect.first')
          .boundingBox();
        expect(alertBox!.y).toBeLessThan(firstSectionBox!.y);
        await captureLocator(alert, 'offer-wizard-save-error.png');
        expect(failures.filter((failure) => !failure.includes('409'))).toEqual(
          [],
        );
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'opens an offer from the list by its item id',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers',
      );
      try {
        await page.locator('.orow', { hasText: 'demo-item' }).first().click();
        await expect
          .poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
          .toBe('/offers/item_1');
        await visible(
          page.getByRole('heading', { level: 2, name: 'demo-item' }),
          'offer heading',
        );
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'resolves an old slug link inside the selected project only',
    { timeout: 120_000 },
    async () => {
      const secondProject = {
        ...project,
        id: 'project_2',
        name: 'Second',
      };
      const secondItem = {
        ...item,
        id: 'item_2',
        project_id: secondProject.id,
        link_id: 'secondLink12',
        display_metadata: {
          ...item.display_metadata,
          name: 'Second item',
        },
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/demo-item',
        {
          overrides: {
            '/v1/projects': [project, secondProject],
            '/v1/items?project_id=project_1': [item],
            '/v1/items?project_id=project_2': [secondItem],
          },
        },
      );
      try {
        const buyLink = page.locator('.pane.buy .url');
        await visible(buyLink, 'first project buy link');
        expect(await buyLink.innerText()).toContain(item.link_id);

        await page.locator('.f-chip').click();
        await visible(page.locator('.sheet'), 'project sheet');
        await page
          .locator('.sheet .orow', { hasText: 'Second' })
          .first()
          .click();

        await expect
          .poll(() => buyLink.innerText(), { timeout: 15_000 })
          .toContain(secondItem.link_id);
        expect(new URL(page.url()).pathname).toBe('/offers/demo-item');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'opens an item-id offer from another project and selects its project',
    { timeout: 120_000 },
    async () => {
      const secondProject = {
        ...project,
        id: 'project_2',
        name: 'Second',
      };
      const secondPlan = {
        ...plan,
        id: 'plan_version_2',
        project_id: secondProject.id,
      };
      const offerId = 'b26f3b1a-f981-41da-b5b3-2c1a4b24e048';
      const secondItem = {
        ...item,
        id: offerId,
        project_id: secondProject.id,
        slug: 'second-item',
        link_id: 'secondLink12',
        plan_version_id: secondPlan.id,
        display_metadata: {
          ...item.display_metadata,
          name: 'Second item',
        },
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        `/offers/${offerId}`,
        {
          overrides: {
            '/v1/projects': [project, secondProject],
            '/v1/items?project_id=project_1': [],
            '/v1/items?project_id=project_2': [secondItem],
            [`/v1/items/${offerId}`]: {
              item: secondItem,
              plan_version: secondPlan,
            },
            '/v1/plans?project_id=project_2': [secondPlan],
            '/v1/orders?project_id=project_2&limit=100': [],
            '/v1/claims?project_id=project_2&limit=100': [],
            '/v1/entitlements?project_id=project_2&limit=100': [],
            '/v1/connections?project_id=project_2': {
              display_name: 'Second',
              creator_connections: [],
            },
            '/v1/services?project_id=project_2': [],
          },
        },
      );
      try {
        await visible(
          page.getByRole('heading', { level: 2, name: 'second-item' }),
          'offer heading',
        );
        expect(await text(page.locator('.f-chip'))).toContain('second');
        expect(
          await page.evaluate(() => localStorage.getItem('hb.project')),
        ).toBe('project_2');
        expect(new URL(page.url()).pathname).toBe(`/offers/${offerId}`);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows each plan once and rolls back to an older version after a confirm',
    { timeout: 120_000 },
    async () => {
      const older = {
        ...plan,
        id: 'plan_version_0',
        version: 0,
        current: false,
      };
      const current = { ...plan, version: 2, price_minor: 3500, items: 1 };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/plans',
        {
          written,
          overrides: {
            '/v1/plans': [current, older],
            '/v1/items': [item, { ...item, id: 'item_2', slug: 'second-item' }],
          },
          replies: {
            '/v1/plans/Starter/rollback': {
              status: 200,
              body: { ...older, current: true },
            },
          },
        },
      );
      try {
        const rows = page.locator('.olist .orow');
        await visible(rows.first(), 'plan rows');
        expect(await rows.count()).toBe(1);
        expect((await rows.first().innerText()).toLowerCase()).toContain('v2');
        await rows.first().click();

        await visible(
          page.getByRole('heading', { level: 3, name: 'Starter' }),
          'plan sheet',
        );
        const versions = page.locator('.ver');
        expect(await versions.count()).toBe(2);
        await versions
          .nth(1)
          .getByRole('button', { name: 'Roll back' })
          .click();

        const confirm = page.locator('.confirm');
        await visible(confirm, 'rollback confirm');
        const confirmText = (await confirm.innerText()).toLowerCase();
        expect(confirmText).toContain('Roll back to v0'.toLowerCase());
        expect(confirmText).toContain('2 offers move');
        expect(confirmText).toContain('affected offers');
        expect(confirmText).toContain('demo-item');
        expect(confirmText).toContain('second-item');
        expect(confirmText).toContain(
          'existing orders keep the version they bought',
        );
        await page
          .getByRole('button', { name: 'Confirm rollback to v0' })
          .click();
        await expect
          .poll(() => written.at(-1)?.body, { timeout: 15_000 })
          .toEqual({ project_id: project.id, version: 0 });
        expect(written.at(-1)?.path).toBe('/v1/plans/Starter/rollback');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'adds a plan version after a confirm naming the offers that move',
    { timeout: 120_000 },
    async () => {
      const offers = Array.from({ length: 7 }, (_entry, index) => ({
        ...item,
        id: `item_${index + 1}`,
        slug: `offer-${index + 1}`,
      }));
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/plans',
        {
          written,
          overrides: { '/v1/items': offers },
          replies: {
            '/v1/plans/Starter/versions': {
              status: 201,
              body: {
                ...plan,
                id: 'plan_version_2',
                version: 2,
                price_minor: 3500,
                quota: 250,
                current: true,
                items: 7,
              },
            },
          },
        },
      );
      try {
        const rows = page.locator('.olist .orow');
        await visible(rows.first(), 'plan rows');
        await rows.first().click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Starter' }),
          'plan sheet',
        );
        const note = (
          await page.locator('.sheet .note').innerText()
        ).toLowerCase();
        expect(note).toContain('this plan is used by 7 offers');
        expect(note).toContain('offer-1');
        expect(note).toContain('offer-5');
        expect(note).toContain('+2 more');
        await page.getByRole('button', { name: 'Add version' }).click();
        const form = page.locator('.sheet .sect.first');
        await visible(form, 'add version form');
        await form.getByLabel('Price').fill('35');
        await form.getByLabel('Quota').fill('250');
        await form.getByRole('button', { name: 'Review change' }).click();
        const confirm = form.locator('.confirm');
        await visible(confirm, 'add version confirm');
        const confirmText = (await confirm.innerText()).toLowerCase();
        expect(confirmText).toContain('confirm version');
        expect(confirmText).toContain('add v2');
        expect(confirmText).toContain('7 offers move');
        expect(confirmText).toContain('affected offers');
        expect(confirmText).toContain('offer-1');
        expect(confirmText).toContain('offer-5');
        expect(confirmText).toContain('+2 more');
        expect(confirmText).toContain(
          'existing orders keep the version they bought',
        );
        expect(written).toEqual([]);
        await confirm.getByRole('button', { name: 'Confirm v2' }).click();
        await expect
          .poll(() => written.at(-1), { timeout: 15_000 })
          .toMatchObject({
            method: 'POST',
            path: '/v1/plans/Starter/versions',
            body: {
              project_id: project.id,
              price_minor: 3500,
              currency: 'USD',
              quota: 250,
            },
          });
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'renames a plan from the sheet and keeps versions and rollback working',
    { timeout: 120_000 },
    async () => {
      const older = {
        ...plan,
        id: 'plan_version_0',
        version: 0,
        current: false,
      };
      const current = { ...plan, version: 2, price_minor: 3500, items: 1 };
      const renamed = { ...current, name: 'Growth' };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/plans',
        {
          written,
          bodies: {
            '/v1/plans': () =>
              written.some((entry) => entry.method === 'PATCH')
                ? [renamed, { ...older, name: 'Growth' }]
                : [current, older],
          },
          replies: {
            '/v1/plans/Starter': { status: 200, body: renamed },
          },
        },
      );
      try {
        const rows = page.locator('.olist .orow');
        await visible(rows.first(), 'plan rows');
        await rows.first().click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Starter' }),
          'plan sheet',
        );
        await page.getByRole('button', { name: 'Rename' }).click();
        const form = page.locator('.sheet form.sect');
        await visible(form, 'rename form');
        await form.getByLabel('Name', { exact: true }).fill('  Growth  ');
        await form.getByRole('button', { name: 'Save' }).click();

        await expect
          .poll(() => written.at(-1), { timeout: 15_000 })
          .toMatchObject({
            method: 'PATCH',
            path: '/v1/plans/Starter',
            body: { project_id: project.id, name: 'Growth' },
          });
        await visible(
          page.getByRole('heading', { level: 3, name: 'Growth' }),
          'renamed plan sheet',
        );
        expect(new URL(page.url()).searchParams.get('plan')).toBe('Growth');
        await expect
          .poll(() => page.locator('.ver').count(), { timeout: 15_000 })
          .toBe(2);
        expect(
          await page.getByRole('button', { name: 'Roll back' }).count(),
        ).toBe(1);
        await expect
          .poll(async () => (await rows.first().innerText()).toLowerCase(), {
            timeout: 15_000,
          })
          .toContain('growth');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows a rename collision refusal in the plan sheet',
    { timeout: 120_000 },
    async () => {
      const growth = { ...plan, id: 'plan_version_2', name: 'Growth' };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/plans',
        {
          written,
          overrides: { '/v1/plans': [plan, growth] },
          replies: {
            '/v1/plans/Starter': {
              status: 409,
              body: {
                code: 'conflict',
                message: 'a plan named "Growth" already exists in this project',
              },
            },
          },
        },
      );
      try {
        const rows = page.locator('.olist .orow');
        await visible(rows.first(), 'plan rows');
        await rows.filter({ hasText: 'Starter' }).first().click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Starter' }),
          'plan sheet',
        );
        await page.getByRole('button', { name: 'Rename' }).click();
        const form = page.locator('.sheet form.sect');
        await visible(form, 'rename form');
        await form.getByLabel('Name', { exact: true }).fill('Growth');
        await form.getByRole('button', { name: 'Save' }).click();

        const alert = page.locator('.sheet .error-note');
        await visible(alert, 'rename refusal');
        expect(await alert.innerText()).toContain(
          'a plan named "Growth" already exists in this project',
        );
        expect(new URL(page.url()).searchParams.get('plan')).toBe('Starter');
        expect(failures.filter((failure) => !failure.includes('409'))).toEqual(
          [],
        );
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'deletes an unreferenced plan after a confirm naming the plan and versions',
    { timeout: 120_000 },
    async () => {
      const older = {
        ...plan,
        id: 'plan_version_0',
        version: 0,
        current: false,
      };
      const current = { ...plan, version: 2, price_minor: 3500, items: 0 };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/plans',
        {
          written,
          overrides: { '/v1/items': [] },
          bodies: {
            '/v1/plans': () =>
              written.some((entry) => entry.method === 'DELETE')
                ? []
                : [current, older],
          },
          replies: {
            '/v1/plans/Starter': {
              status: 200,
              body: { name: 'Starter', versions: 2 },
            },
          },
        },
      );
      try {
        const rows = page.locator('.olist .orow');
        await visible(rows.first(), 'plan rows');
        await rows.first().click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Starter' }),
          'plan sheet',
        );
        await page.getByRole('button', { name: 'Delete' }).click();
        const confirm = page.locator('.sheet .confirm');
        await visible(confirm, 'delete confirm');
        const confirmText = (await confirm.innerText()).toLowerCase();
        expect(confirmText).toContain('confirm delete');
        expect(confirmText).toContain('delete');
        expect(confirmText).toContain('starter');
        expect(confirmText).toContain('all 2 versions');
        expect(confirmText).toContain(
          'this removes the plan and every version. offers that use it must be changed first.',
        );
        await confirm.getByRole('button', { name: 'Delete plan' }).click();

        await expect
          .poll(() => written.at(-1), { timeout: 15_000 })
          .toMatchObject({ method: 'DELETE', path: '/v1/plans/Starter' });
        await page.locator('.sheet').waitFor({
          state: 'detached',
          timeout: 15_000,
        });
        expect(new URL(page.url()).searchParams.get('plan')).toBeNull();
        await visible(page.locator('.olist .empty'), 'empty plan list');
        expect(await page.locator('.olist').innerText()).toContain(
          'No plans yet.',
        );
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows which offers block a plan delete and keeps the plan',
    { timeout: 120_000 },
    async () => {
      const older = {
        ...plan,
        id: 'plan_version_0',
        version: 0,
        current: false,
      };
      const current = { ...plan, version: 2, price_minor: 3500, items: 1 };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/plans',
        {
          written,
          overrides: { '/v1/plans': [current, older] },
          replies: {
            '/v1/plans/Starter': {
              status: 409,
              body: {
                code: 'conflict',
                message: 'an offer still names this plan: demo-item',
                item_slugs: ['demo-item'],
              },
            },
          },
        },
      );
      try {
        const rows = page.locator('.olist .orow');
        await visible(rows.first(), 'plan rows');
        await rows.first().click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Starter' }),
          'plan sheet',
        );
        await page.getByRole('button', { name: 'Delete' }).click();
        const confirm = page.locator('.sheet .confirm');
        await visible(confirm, 'delete confirm');
        await confirm.getByRole('button', { name: 'Delete plan' }).click();

        const alert = page.locator('.sheet .error-note');
        await visible(alert, 'delete refusal');
        expect(await alert.innerText()).toContain(
          'an offer still names this plan: demo-item',
        );
        await visible(
          page.getByRole('heading', { level: 3, name: 'Starter' }),
          'plan sheet kept open',
        );
        await confirm.getByRole('button', { name: 'Cancel' }).click();
        expect(await page.locator('.ver').count()).toBe(2);
        expect(failures.filter((failure) => !failure.includes('409'))).toEqual(
          [],
        );
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'saves per-mode payment config on the Project Payment topic page',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/project/payment',
        {
          written,
          replies: {
            [`/v1/projects/${project.id}/config/sandbox`]: {
              status: 200,
              body: project,
            },
            [`/v1/projects/${project.id}/config/live`]: {
              status: 200,
              body: project,
            },
          },
        },
      );
      try {
        expect(
          await page.getByText('x-hummingbird-mode', { exact: false }).count(),
        ).toBe(0);
        const paymentHelp = page.getByRole('button', {
          name: 'About Payment paths',
          exact: true,
        });
        await visible(paymentHelp, 'payment paths help mark');
        await paymentHelp.click();
        const paymentPop = page.getByRole('dialog', { name: 'Payment paths' });
        await visible(paymentPop, 'payment paths popover');
        const noteText = await text(paymentPop);
        expect(noteText).toContain('x-hummingbird-mode');
        expect(noteText).toContain('x-hummingbird-params');
        await page.keyboard.press('Escape');
        await expect
          .poll(() => page.locator('.qhelp-pop').count(), { timeout: 15_000 })
          .toBe(0);

        const sandboxSection = page.locator('[data-mode-config="sandbox"]');
        await visible(sandboxSection, 'sandbox config row');
        const sandboxText = await text(sandboxSection);
        expect(sandboxText).toContain('direct sale');
        expect(sandboxText).not.toContain('service url');
        expect(sandboxText).not.toContain('params:');
        await sandboxSection
          .getByRole('button', { name: 'Edit sandbox config' })
          .click();
        expect(await page.locator('.sheet').count()).toBe(0);
        expect(await sandboxSection.getByLabel('Service URL').count()).toBe(0);
        expect(await sandboxSection.getByLabel('Params').count()).toBe(0);
        expect(await text(sandboxSection)).not.toContain('x-hummingbird-mode');
        await sandboxSection
          .getByRole('button', { name: 'About Sandbox', exact: true })
          .click();
        const modePop = page.getByRole('dialog', {
          name: 'Sandbox',
          exact: true,
        });
        await visible(modePop, 'sandbox mode delivery popover');
        expect(await text(modePop)).toContain('x-hummingbird-mode');
        await page.keyboard.press('Escape');
        expect(
          await sandboxSection
            .getByLabel('Provider checkout', { exact: true })
            .isChecked(),
        ).toBe(false);
        expect(
          await sandboxSection
            .getByLabel('Direct sale', { exact: true })
            .isChecked(),
        ).toBe(true);
        await sandboxSection
          .getByLabel('Provider checkout', { exact: true })
          .check();
        await sandboxSection
          .getByLabel('Checkout URL', { exact: true })
          .fill('https://pay.example.com/sandbox');
        await sandboxSection
          .getByRole('button', { name: 'Save sandbox config' })
          .click();
        await expect
          .poll(() => written.at(-1), { timeout: 15_000 })
          .toMatchObject({
            path: `/v1/projects/${project.id}/config/sandbox`,
            method: 'PUT',
            body: {
              service_url: 'https://creator.example/sandbox',
              payment_paths: ['provider_checkout', 'direct_sale'],
              checkout_url: 'https://pay.example.com/sandbox',
              params: { env: 'sandbox' },
            },
          });
        await visible(
          sandboxSection.getByText('Saved.', { exact: true }),
          'sandbox saved note',
        );

        const liveSection = page.locator('[data-mode-config="live"]');
        await visible(liveSection, 'live config row');
        const liveText = await text(liveSection);
        expect(liveText).toContain('provider checkout');
        expect(liveText).toContain('https://creator.example/checkout');
        await liveSection
          .getByRole('button', { name: 'Edit live config' })
          .click();
        expect(await page.locator('.sheet').count()).toBe(0);
        expect(
          await liveSection
            .getByLabel('Checkout URL', { exact: true })
            .inputValue(),
        ).toBe('https://creator.example/checkout');
        await liveSection
          .getByLabel('Provider checkout', { exact: true })
          .uncheck();
        expect(
          await liveSection.getByLabel('Checkout URL', { exact: true }).count(),
        ).toBe(0);
        await liveSection.getByLabel('Direct sale', { exact: true }).check();
        await liveSection
          .getByRole('button', { name: 'Save live config' })
          .click();
        await expect
          .poll(() => written.at(-1), { timeout: 15_000 })
          .toMatchObject({
            path: `/v1/projects/${project.id}/config/live`,
            method: 'PUT',
            body: {
              service_url: 'https://creator.example/use',
              payment_paths: ['direct_sale'],
              checkout_url: null,
              params: { tenant: 'acme' },
            },
          });
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows one project status badge, the status switch and the on-sale line on the Setup Project mode page',
    { timeout: 120_000 },
    async () => {
      const offSale = {
        ...project,
        status: 'sandbox',
        on_sale: {
          on_sale: false,
          reason_code: 'project_sandbox',
          reason:
            'This project is in Sandbox, so it cannot sell. Go live before selling.',
          fix_url: '/setup/project',
        },
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/mode',
        { overrides: { '/v1/projects': [offSale] } },
      );
      try {
        await visible(
          page.getByRole('heading', {
            level: 2,
            name: 'Project mode',
            exact: true,
          }),
          'Project mode heading',
        );
        await expectTrail(
          page,
          'Back · Setup / Project mode',
          'Project mode page',
          { back: 'disabled', parentHref: '/setup' },
        );
        const body = page.locator('[data-project-mode]');
        await visible(body, 'Project mode page');
        expect(await page.locator('[data-status-badge]').count()).toBe(1);
        const badge = body.locator('[data-status-badge]');
        await visible(badge, 'status badge');
        expect(await badge.getAttribute('data-status')).toBe('sandbox');
        expect(await badge.innerText()).toBe('Sandbox');
        expect(await body.locator('[data-stage-badge]').count()).toBe(0);
        const goLive = body.getByRole('button', { name: 'Go live' });
        await visible(goLive, 'Go live control');
        await expect
          .poll(() => goLive.isEnabled(), { timeout: 15_000 })
          .toBe(true);
        const onSale = body.locator('[data-on-sale]');
        await visible(onSale, 'on-sale line');
        expect(await onSale.getAttribute('data-on-sale')).toBe('false');
        expect(await onSale.innerText()).toContain('Not selling');
        expect(await onSale.innerText()).toContain('Sandbox');
        expect(await onSale.innerText()).toContain('Go live before selling');
        const settings = body.getByRole('link', { name: 'Settings' });
        await visible(settings, 'Settings link');
        expect(await settings.getAttribute('href')).toBe('/setup/project');
        await settings.click();
        await expect
          .poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
          .toBe('/setup/project');
        await visible(
          page.getByRole('heading', {
            level: 2,
            name: 'Project',
            exact: true,
          }),
          'Project page after Settings',
        );
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'lists selling offers and requires two confirmations before switching to sandbox from the Setup Project mode page',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const sandboxed = {
        ...project,
        status: 'sandbox',
        on_sale: {
          on_sale: false,
          reason_code: 'project_sandbox',
          reason:
            'This project is in Sandbox, so it cannot sell. Go live before selling.',
          fix_url: '/setup/project',
        },
      };
      let currentProject = project;
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/mode',
        {
          written,
          bodies: { '/v1/projects': () => [currentProject] },
          replies: {
            [`/v1/projects/${project.id}/demote`]: {
              status: 200,
              body: sandboxed,
            },
          },
          writeDelays: { [`/v1/projects/${project.id}/demote`]: 1200 },
          overrides: {
            '/v1/public/config': { buyer_url: 'https://buyer.example' },
          },
        },
      );
      try {
        const body = page.locator('[data-project-mode]');
        await visible(body, 'Project mode page');
        const chip = body.locator('[data-status-badge]');
        expect(await chip.getAttribute('data-status')).toBe('live');
        await body.getByRole('button', { name: 'Switch to sandbox' }).click();

        const dialog = page.locator('.sheet[role="dialog"]');
        await visible(dialog, 'switch to sandbox dialog');
        const alarm = dialog.locator('[data-mode-alarm]');
        await visible(alarm, 'demote alarm');
        const alarmText = await text(alarm);
        expect(alarmText).toContain('warning: live sales stop now');
        expect(alarmText).toContain('does not change the console view');
        expect(alarmText).toContain('other projects keep their own statuses');
        const offers = dialog.locator('[data-selling-offers]');
        await visible(offers, 'selling offers list');
        expect(await text(dialog)).toContain('offers selling now (1)');
        const offer = offers.locator('li').first();
        const offerText = await text(offer);
        expect(offerText).toContain('demo item');
        expect(offerText).toContain('$20.00');
        expect(offerText).toContain('demo-item');
        const buyLink = offer.locator('[data-offer-buy-link]');
        await visible(buyLink, 'buy link');
        expect(await buyLink.getAttribute('href')).toBe(
          'https://buyer.example/buy/demoLink1234',
        );
        const consequences = await text(
          dialog.locator('[data-switch-consequences]'),
        );
        expect(consequences).toContain('stop selling immediately');
        expect(consequences).toContain('live service slots are freed');
        expect(consequences).toContain(
          'past live sales will not show in sales while the project is in sandbox',
        );
        expect(consequences).toContain('the console view stays as it is');

        const confirm = dialog.locator('[data-mode-confirm]');
        expect(await confirm.isDisabled()).toBe(true);
        expect(written).toEqual([]);
        await dialog.locator('[data-mode-ack]').check();
        await expect
          .poll(() => confirm.isEnabled(), { timeout: 15_000 })
          .toBe(true);
        await confirm.click();
        await expect
          .poll(
            () =>
              written.find(
                (entry) => entry.path === `/v1/projects/${project.id}/demote`,
              ),
            { timeout: 15_000 },
          )
          .toMatchObject({ method: 'POST' });
        currentProject = sandboxed;
        await expect
          .poll(() => chip.getAttribute('data-status'), { timeout: 15_000 })
          .toBe('sandbox');
        await visible(
          body.getByRole('button', { name: 'Go live' }),
          'Go live control after demote',
        );
        expect(await dialog.count()).toBe(0);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows the sandbox limit refusal and plan path in the switch dialog',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/mode',
        {
          written,
          replies: {
            [`/v1/projects/${project.id}/demote`]: {
              status: 409,
              body: {
                code: 'sandbox_limit',
                reason_code: 'sandbox_limit',
                message:
                  'The sandbox project limit (1) is reached. Choose a larger plan for another sandbox project.',
                fix_url: '/setup',
              },
            },
          },
        },
      );
      try {
        const body = page.locator('[data-project-mode]');
        await visible(body, 'Project mode page');
        await body.getByRole('button', { name: 'Switch to sandbox' }).click();
        const dialog = page.locator('.sheet[role="dialog"]');
        await visible(dialog, 'switch to sandbox dialog');
        await visible(dialog.locator('[data-selling-offers]'), 'offers list');
        await dialog.locator('[data-mode-ack]').check();
        const confirm = dialog.locator('[data-mode-confirm]');
        await expect
          .poll(() => confirm.isEnabled(), { timeout: 15_000 })
          .toBe(true);
        await confirm.click();
        const alert = dialog.locator('[role="alert"]');
        await visible(alert, 'sandbox limit refusal');
        expect(await text(alert)).toContain(
          'sandbox project limit (1) is reached',
        );
        const fix = dialog.locator('[data-fix-url="/setup"]');
        await visible(fix, 'plan fix link');
        expect(await fix.getAttribute('href')).toBe('/setup');
        expect(await text(fix)).toBe('choose a plan');
        expect(
          await body.locator('[data-status-badge]').getAttribute('data-status'),
        ).toBe('live');
        expect(written.at(-1)).toMatchObject({
          path: `/v1/projects/${project.id}/demote`,
          method: 'POST',
        });
        expect(failures.filter((failure) => !failure.includes('409'))).toEqual(
          [],
        );
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows the go-live disabled reason and plan path on the Setup Project mode page',
    { timeout: 120_000 },
    async () => {
      const sandbox = {
        ...project,
        status: 'sandbox',
        on_sale: {
          on_sale: false,
          reason_code: 'project_sandbox',
          reason:
            'This project is in Sandbox, so it cannot sell. Go live before selling.',
          fix_url: '/setup/project',
        },
      };
      const limitedPlan = {
        ...(stubs['/v1/service-plan'] as Record<string, unknown>),
        tier: 'free',
        live_service_limit: 0,
        live_services: 0,
        available_live_services: 0,
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/mode',
        {
          overrides: {
            '/v1/projects': [sandbox],
            '/v1/service-plan': limitedPlan,
            '/v1/services': [service],
          },
        },
      );
      try {
        await visible(
          page.getByRole('heading', {
            level: 2,
            name: 'Project mode',
            exact: true,
          }),
          'Project mode heading',
        );
        const body = page.locator('[data-project-mode]');
        await visible(body, 'Project mode page');
        const goLive = body.locator('[data-mode-switch-button]');
        await visible(goLive, 'Go live control');
        await expect
          .poll(() => goLive.isDisabled(), { timeout: 15_000 })
          .toBe(true);
        const reason = body.locator('[data-mode-reason]');
        await visible(reason, 'go-live reason');
        expect(await text(reason)).toContain(
          'this project has 1 live service(s), but your plan has 0 available',
        );
        const upgrade = body.locator('[data-upgrade-link]');
        await visible(upgrade, 'plan path');
        expect(await upgrade.getAttribute('href')).toBe('/setup');
        expect(await text(upgrade)).toBe('choose a plan');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'switches a sandbox project to live from the Setup Project mode page without a warning dialog',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const sandbox = {
        ...project,
        status: 'sandbox',
        on_sale: {
          on_sale: false,
          reason_code: 'project_sandbox',
          reason:
            'This project is in Sandbox, so it cannot sell. Go live before selling.',
          fix_url: '/setup/project',
        },
      };
      const live = { ...project };
      let currentProject = sandbox;
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/mode',
        {
          written,
          bodies: { '/v1/projects': () => [currentProject] },
          overrides: { '/v1/services': [] },
          replies: {
            [`/v1/projects/${project.id}/promote`]: {
              status: 200,
              body: live,
            },
          },
          writeDelays: { [`/v1/projects/${project.id}/promote`]: 1200 },
        },
      );
      try {
        const body = page.locator('[data-project-mode]');
        await visible(body, 'Project mode page');
        const goLive = body.locator('[data-mode-switch-button]');
        await visible(goLive, 'Go live control');
        await expect
          .poll(() => goLive.isEnabled(), { timeout: 15_000 })
          .toBe(true);
        await goLive.click();
        await expect
          .poll(
            () =>
              written.find(
                (entry) => entry.path === `/v1/projects/${project.id}/promote`,
              ),
            { timeout: 15_000 },
          )
          .toMatchObject({ method: 'POST' });
        currentProject = live;
        await expect
          .poll(
            () =>
              body.locator('[data-status-badge]').getAttribute('data-status'),
            { timeout: 15_000 },
          )
          .toBe('live');
        expect(await page.locator('.sheet[role="dialog"]').count()).toBe(0);
        await visible(
          body.getByRole('button', { name: 'Switch to sandbox' }),
          'Switch to sandbox control after Go live',
        );
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'switches the console view between sandbox and live projects and orders without writes',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const sandboxProject = {
        ...project,
        id: 'project_2',
        name: 'Lab',
        status: 'sandbox',
        on_sale: {
          on_sale: false,
          reason_code: 'project_sandbox',
          reason:
            'This project is in Sandbox, so it cannot sell. Go live before selling.',
          fix_url: '/setup/project',
        },
      };
      const staleSandboxOrder = {
        ...order,
        id: 'order_stale_sandbox',
        slug: 'stale-sandbox',
        mode: 'sandbox',
      };
      const sandboxOrder = {
        ...order,
        id: 'order_sandbox_1',
        project_id: 'project_2',
        slug: 'sandbox-order',
        mode: 'sandbox',
      };
      const staleLiveOrder = {
        ...order,
        id: 'order_stale_live',
        project_id: 'project_2',
        slug: 'stale-live',
        mode: 'live',
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
        {
          written,
          overrides: {
            '/v1/projects': [project, sandboxProject],
            '/v1/orders?project_id=project_1&limit=100': [
              order,
              staleSandboxOrder,
            ],
            '/v1/orders?project_id=project_2&limit=100': [
              sandboxOrder,
              staleLiveOrder,
            ],
            '/v1/claims?project_id=project_2&limit=100': [],
            '/v1/entitlements?project_id=project_2&limit=100': [],
            '/v1/items?project_id=project_2': [],
            '/v1/connections?project_id=project_2': {
              display_name: 'Lab',
              creator_connections: [],
            },
            '/v1/services?project_id=project_2': [],
          },
        },
      );
      try {
        const switcher = page.locator('[data-console-view-switch]');
        await visible(page.locator('.sale'), 'live sale');
        const button = switcher.locator('.env-button');
        const menu = switcher.locator('.env-menu');
        await visible(button, 'console env picker button');
        expect(await switcher.getAttribute('data-console-view')).toBe('live');
        const liveOption = switcher.locator('[data-view-option="live"]');
        const sandboxOption = switcher.locator('[data-view-option="sandbox"]');
        expect(await liveOption.getAttribute('aria-checked')).toBe('true');
        expect(await liveOption.getAttribute('data-active')).toBe('true');
        expect(await sandboxOption.getAttribute('aria-checked')).toBe('false');
        expect(await sandboxOption.getAttribute('data-active')).toBe('false');
        expect(await button.getAttribute('aria-haspopup')).toBe('menu');
        expect(await button.getAttribute('aria-expanded')).toBe('false');
        expect(await menu.isVisible()).toBe(false);
        expect(await button.innerText()).toContain('LIVE');
        expect(await button.locator('.env-swatch').getAttribute('class')).toBe(
          'env-swatch live',
        );
        expect(
          await button
            .locator('.env-swatch')
            .evaluate((element) => getComputedStyle(element).backgroundColor),
        ).toBe('rgb(25, 26, 27)');
        const logoStyle = () =>
          page.locator('.f-top .f-brand').evaluate((brand) => {
            const style = getComputedStyle(brand, '::before');
            return {
              background: style.backgroundImage,
              width: style.width,
              height: style.height,
            };
          });
        const logoBefore = await logoStyle();

        await button.focus();
        await page.keyboard.press('Enter');
        await visible(menu, 'env menu from keyboard');
        expect(await button.getAttribute('aria-expanded')).toBe('true');
        expect(
          await page.evaluate(() =>
            document.activeElement?.getAttribute('data-view-option'),
          ),
        ).toBe('live');
        await page.keyboard.press('Escape');
        expect(await menu.isVisible()).toBe(false);
        expect(await button.getAttribute('aria-expanded')).toBe('false');
        expect(
          await page.evaluate(() =>
            document.activeElement?.classList.contains('env-button'),
          ),
        ).toBe(true);

        await button.click();
        await visible(menu, 'env menu');
        expect(await text(menu)).toContain('sandbox');
        expect(await text(menu)).toContain(
          'draft and test projects. new projects start here.',
        );
        expect(await text(menu)).toContain('live');
        expect(await text(menu)).toContain(
          'projects and orders that are on sale.',
        );
        expect(await menu.locator('.env-option-desc').allInnerTexts()).toEqual([
          'Draft and test projects. New projects start here.',
          'Projects and orders that are on sale.',
        ]);
        expect(await menu.locator('.env-current').count()).toBe(1);
        expect(await liveOption.locator('.env-current').innerText()).toBe(
          'CURRENT',
        );
        expect(
          await menu
            .locator('.env-option .env-swatch')
            .evaluateAll((elements) =>
              elements.map(
                (element) => getComputedStyle(element).backgroundColor,
              ),
            ),
        ).toEqual(['rgb(242, 107, 33)', 'rgb(25, 26, 27)']);
        await liveOption.click();
        expect(await menu.isVisible()).toBe(false);
        expect(await button.getAttribute('aria-expanded')).toBe('false');
        expect(await switcher.getAttribute('data-console-view')).toBe('live');
        await button.click();
        await visible(menu, 'env menu before outside click');
        await page.locator('.f-top .f-brand').click();
        expect(await menu.isVisible()).toBe(false);

        expect(await text(page.locator('.sale').first())).toContain(
          'demo-item',
        );
        expect(
          await page.locator('.sale', { hasText: 'stale-sandbox' }).count(),
        ).toBe(0);
        expect(await text(page.locator('.f-chip'))).toContain('default');
        expect(await page.locator('[data-project-header]').count()).toBe(0);

        await page.locator('.f-chip').click();
        let sheet = page.locator('.sheet');
        await visible(sheet, 'live project sheet');
        expect(await text(sheet)).toContain('showing live projects only');
        expect(await sheet.getByText('Default', { exact: true }).count()).toBe(
          1,
        );
        expect(await sheet.getByText('Lab', { exact: true }).count()).toBe(0);
        await page.keyboard.press('Escape');
        await expect
          .poll(() => page.locator('.sheet').count(), { timeout: 15_000 })
          .toBe(0);

        await button.click();
        await visible(menu, 'env menu before sandbox');
        await sandboxOption.click();
        await expect
          .poll(() => switcher.getAttribute('data-console-view'), {
            timeout: 15_000,
          })
          .toBe('sandbox');
        expect(await menu.isVisible()).toBe(false);
        expect(await button.getAttribute('aria-expanded')).toBe('false');
        expect(await button.innerText()).toContain('SANDBOX');
        expect(await button.locator('.env-swatch').getAttribute('class')).toBe(
          'env-swatch sandbox',
        );
        expect(
          await button
            .locator('.env-swatch')
            .evaluate((element) => getComputedStyle(element).backgroundColor),
        ).toBe('rgb(242, 107, 33)');
        expect(await logoStyle()).toEqual(logoBefore);
        expect(await sandboxOption.getAttribute('aria-checked')).toBe('true');
        expect(await sandboxOption.getAttribute('data-active')).toBe('true');
        expect(await liveOption.getAttribute('aria-checked')).toBe('false');
        await expect
          .poll(() => text(page.locator('.f-chip')), { timeout: 15_000 })
          .toContain('lab');
        await expect
          .poll(
            () => page.locator('.sale', { hasText: 'sandbox-order' }).count(),
            { timeout: 15_000 },
          )
          .toBe(1);
        expect(
          await page.locator('.sale', { hasText: 'stale-live' }).count(),
        ).toBe(0);
        expect(
          await page.locator('.sale', { hasText: 'demo-item' }).count(),
        ).toBe(0);

        await page.locator('.f-chip').click();
        sheet = page.locator('.sheet');
        await visible(sheet, 'sandbox project sheet');
        expect(await text(sheet)).toContain('showing sandbox projects only');
        expect(await sheet.getByText('Lab', { exact: true }).count()).toBe(1);
        expect(await sheet.getByText('Default', { exact: true }).count()).toBe(
          0,
        );
        await page.keyboard.press('Escape');
        await expect
          .poll(() => page.locator('.sheet').count(), { timeout: 15_000 })
          .toBe(0);

        await button.click();
        await visible(menu, 'env menu before live');
        expect(await sandboxOption.locator('.env-current').innerText()).toBe(
          'CURRENT',
        );
        await liveOption.click();
        await expect
          .poll(() => text(page.locator('.f-chip')), { timeout: 15_000 })
          .toContain('default');
        await expect
          .poll(() => page.locator('.sale', { hasText: 'demo-item' }).count(), {
            timeout: 15_000,
          })
          .toBe(1);
        expect(
          await page.locator('.sale', { hasText: 'sandbox-order' }).count(),
        ).toBe(0);
        expect(
          await page.locator('.sale', { hasText: 'stale-sandbox' }).count(),
        ).toBe(0);
        expect(written).toEqual([]);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'keeps the env picker menu inside the frame in Live and Sandbox views',
    { timeout: 180_000 },
    async () => {
      for (const width of [1440, 760, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/sales',
        );
        try {
          await visible(page.locator('.sale').first(), `${width}px live sale`);
          const switcher = page.locator('[data-console-view-switch]');
          const button = switcher.locator('.env-button');
          const menu = switcher.locator('.env-menu');
          const frameBox = await page.locator('.frame').boundingBox();
          expect(frameBox, `${width}px frame box`).not.toBeNull();
          if (width === 1440) {
            expect(
              frameBox!.width,
              '1440px frame is narrower than the window',
            ).toBeLessThan(width);
          }
          const checkMenuInside = async (view: 'live' | 'sandbox') => {
            await button.click();
            await visible(menu, `${width}px ${view} env menu`);
            const box = await menu.boundingBox();
            expect(box, `${width}px ${view} menu box`).not.toBeNull();
            expect(
              box!.x,
              `${width}px ${view} menu left edge`,
            ).toBeGreaterThanOrEqual(16);
            expect(
              box!.x + box!.width,
              `${width}px ${view} menu right edge`,
            ).toBeLessThanOrEqual(width - 16 + 0.01);
            expect(
              box!.x,
              `${width}px ${view} menu inside the frame on the left`,
            ).toBeGreaterThanOrEqual(frameBox!.x + 16 - 0.01);
            expect(
              box!.x + box!.width,
              `${width}px ${view} menu inside the frame on the right`,
            ).toBeLessThanOrEqual(frameBox!.x + frameBox!.width - 16 + 0.01);
            const current = menu.locator('.env-option.on');
            const rowBox = await current.boundingBox();
            expect(rowBox, `${width}px ${view} current row box`).not.toBeNull();
            expect(
              rowBox!.x,
              `${width}px ${view} current row left edge`,
            ).toBeGreaterThanOrEqual(16);
            expect(
              await current.evaluate(
                (element) => getComputedStyle(element).borderLeftColor,
              ),
              `${width}px ${view} current row orange edge`,
            ).toBe('rgb(242, 107, 33)');
            await button.click();
            expect(await menu.isVisible()).toBe(false);
          };

          await checkMenuInside('live');
          await button.click();
          await visible(menu, `${width}px env menu before sandbox`);
          await switcher.locator('[data-view-option="sandbox"]').click();
          await expect
            .poll(() => switcher.getAttribute('data-console-view'), {
              timeout: 15_000,
            })
            .toBe('sandbox');
          await checkMenuInside('sandbox');
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'reconciles the selected project on view switch and shows the empty view',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const sandboxProject = {
        ...project,
        status: 'sandbox',
        on_sale: {
          on_sale: false,
          reason_code: 'project_sandbox',
          reason:
            'This project is in Sandbox, so it cannot sell. Go live before selling.',
          fix_url: '/setup/project',
        },
      };
      for (const width of [1280, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/offers',
          {
            written,
            overrides: {
              '/v1/projects': [sandboxProject],
              '/v1/services': [],
            },
          },
        );
        try {
          const switcher = page.locator('[data-console-view-switch]');
          const button = switcher.locator('.env-button');
          await visible(switcher, `${width}px console env picker`);
          expect(await switcher.getAttribute('data-console-view')).toBe(
            'sandbox',
          );
          expect(
            await switcher
              .locator('[data-view-option="sandbox"]')
              .getAttribute('aria-checked'),
          ).toBe('true');
          expect(await button.innerText()).toContain('SANDBOX');
          await visible(page.locator('.orow').first(), `${width}px offers`);
          expect(await text(page.locator('.f-chip'))).toContain('default');

          await button.click();
          await switcher.locator('[data-view-option="live"]').click();
          const emptyLive = page.locator('[data-view-empty="live"]');
          await visible(emptyLive, `${width}px live empty view`);
          expect(await text(emptyLive)).toContain('no live projects');
          await expectTrail(
            page,
            'Back · Offers',
            `${width}px live empty view`,
            {
              back: 'disabled',
              parentHref: null,
            },
          );
          expect(
            await switcher
              .locator('[data-view-option="live"]')
              .getAttribute('aria-checked'),
          ).toBe('true');
          expect(await button.innerText()).toContain('LIVE');
          expect(await page.locator('.f-main .orow').count()).toBe(0);
          expect(await text(page.locator('.f-chip'))).toContain('no project');
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          expect(
            overflow,
            `${width}px empty view does not overflow horizontally`,
          ).toBeLessThanOrEqual(1);

          await emptyLive.locator('[data-switch-view="sandbox"]').click();
          await expect
            .poll(() => switcher.getAttribute('data-console-view'), {
              timeout: 15_000,
            })
            .toBe('sandbox');
          await expect
            .poll(() => text(page.locator('.f-chip')), { timeout: 15_000 })
            .toContain('default');
          await visible(
            page.locator('.f-main .orow').first(),
            `${width}px offers after returning`,
          );
          expect(written).toEqual([]);
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }

      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
        {
          written,
          overrides: { '/v1/projects': [project] },
        },
      );
      try {
        const switcher = page.locator('[data-console-view-switch]');
        const button = switcher.locator('.env-button');
        await visible(page.locator('.sale').first(), 'live sale');
        await visible(button, 'live console env picker');
        expect(await switcher.getAttribute('data-console-view')).toBe('live');
        await button.click();
        await switcher.locator('[data-view-option="sandbox"]').click();
        const emptySandbox = page.locator('[data-view-empty="sandbox"]');
        await visible(emptySandbox, 'sandbox empty view');
        expect(await text(emptySandbox)).toContain('no sandbox projects');
        await expectTrail(page, 'Back · Sales', 'sandbox empty view', {
          back: 'disabled',
          parentHref: null,
        });
        expect(await page.locator('.sale').count()).toBe(0);
        expect(await text(page.locator('.f-chip'))).toContain('no project');
        await emptySandbox.locator('[data-switch-view="live"]').click();
        await expect
          .poll(() => text(page.locator('.f-chip')), { timeout: 15_000 })
          .toContain('default');
        await visible(page.locator('.sale').first(), 'live sale after return');
        expect(written).toEqual([]);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'switches the console view when an item-id offer belongs to a sandbox project',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const secondProject = {
        ...project,
        id: 'project_2',
        name: 'Second',
        status: 'sandbox',
        on_sale: {
          on_sale: false,
          reason_code: 'project_sandbox',
          reason:
            'This project is in Sandbox, so it cannot sell. Go live before selling.',
          fix_url: '/setup/project',
        },
      };
      const secondPlan = {
        ...plan,
        id: 'plan_version_2',
        project_id: secondProject.id,
      };
      const offerId = 'b26f3b1a-f981-41da-b5b3-2c1a4b24e048';
      const secondItem = {
        ...item,
        id: offerId,
        project_id: secondProject.id,
        slug: 'second-item',
        link_id: 'secondLink12',
        plan_version_id: secondPlan.id,
        display_metadata: {
          ...item.display_metadata,
          name: 'Second item',
        },
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        `/offers/${offerId}`,
        {
          written,
          overrides: {
            '/v1/projects': [project, secondProject],
            '/v1/items?project_id=project_1': [],
            '/v1/items?project_id=project_2': [secondItem],
            [`/v1/items/${offerId}`]: {
              item: secondItem,
              plan_version: secondPlan,
            },
            '/v1/plans?project_id=project_2': [secondPlan],
            '/v1/orders?project_id=project_2&limit=100': [],
            '/v1/claims?project_id=project_2&limit=100': [],
            '/v1/entitlements?project_id=project_2&limit=100': [],
            '/v1/connections?project_id=project_2': {
              display_name: 'Second',
              creator_connections: [],
            },
            '/v1/services?project_id=project_2': [],
          },
        },
      );
      try {
        await visible(
          page.getByRole('heading', { level: 2, name: 'second-item' }),
          'offer heading',
        );
        const switcher = page.locator('[data-console-view-switch]');
        expect(await switcher.getAttribute('data-console-view')).toBe(
          'sandbox',
        );
        expect(
          await switcher
            .locator('[data-view-option="sandbox"]')
            .getAttribute('aria-checked'),
        ).toBe('true');
        expect(await text(page.locator('.f-chip'))).toContain('second');
        expect(await page.locator('[data-project-header]').count()).toBe(0);
        expect(await page.evaluate(() => localStorage.getItem('hb.view'))).toBe(
          'sandbox',
        );
        expect(
          await page.evaluate(() => localStorage.getItem('hb.project')),
        ).toBe('project_2');
        expect(new URL(page.url()).pathname).toBe(`/offers/${offerId}`);
        expect(written).toEqual([]);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'edits offer options as structured lists with validation and empty states',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const updatedOptions = {
        currencies: ['GBP'],
        quota_units: ['credits', 'requests'],
        validity_presets: [86_400, 7_776_000],
        operation_names: ['generate'],
        updated_at: fixtureTime,
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/project/offer-options',
        {
          written,
          replies: {
            [`/v1/projects/${project.id}/offer-options`]: {
              status: 200,
              body: updatedOptions,
            },
          },
        },
      );
      try {
        await visible(page.getByText('Validity presets'), 'validity presets');
        expect(
          await page
            .locator('.sect')
            .filter({ hasText: 'Validity presets' })
            .locator('.orow .n')
            .allInnerTexts()
            .then((values) => values.map((value) => value.toLowerCase())),
        ).toEqual(['30 days', '90 days']);
        await page.getByRole('button', { name: 'Edit offer options' }).click();
        expect(await page.locator('.sheet').count()).toBe(0);
        await visible(
          page.getByRole('button', { name: 'Save offer options' }),
          'offer options editor',
        );

        await page.getByRole('button', { name: 'Remove Currencies 1' }).click();
        await page.getByRole('button', { name: 'Remove Currencies 1' }).click();
        await visible(
          page.getByText(
            'No currencies yet. Add one to let plans and offers use it.',
          ),
          'currencies empty state',
        );
        await page.getByRole('button', { name: 'Save offer options' }).click();
        await visible(
          page.getByText('Add at least one currency.'),
          'empty currencies error',
        );
        await page.getByRole('button', { name: 'Add currency' }).click();
        await page
          .getByRole('textbox', { name: 'Currencies 1', exact: true })
          .fill('gbp');
        await page.getByRole('button', { name: 'Save offer options' }).click();
        await visible(
          page.getByText(
            'Use three uppercase letters for each currency, like USD.',
          ),
          'currency format error',
        );
        await page
          .getByRole('textbox', { name: 'Currencies 1', exact: true })
          .fill('GBP');

        await page
          .getByRole('button', { name: 'Remove Validity presets 1' })
          .click();
        await page.getByRole('button', { name: 'Add validity preset' }).click();
        await page
          .getByRole('textbox', { name: 'Validity presets 2', exact: true })
          .fill('0');
        await page.getByRole('button', { name: 'Save offer options' }).click();
        await visible(
          page.getByText('Enter a whole number of seconds above zero.'),
          'validity preset error',
        );
        await page
          .getByRole('textbox', { name: 'Validity presets 2', exact: true })
          .fill('86400');
        await visible(
          page.locator('.opt-preview').filter({ hasText: '1 day' }),
          'validity preview',
        );

        await page
          .getByRole('button', { name: 'Remove Operation names 2' })
          .click();
        await page.getByRole('button', { name: 'Save offer options' }).click();
        await expect
          .poll(() => written.at(-1)?.body, { timeout: 15_000 })
          .toEqual({
            currencies: ['GBP'],
            quota_units: ['credits', 'requests'],
            validity_presets: [7_776_000, 86_400],
            operation_names: ['generate'],
          });
        expect(written.at(-1)).toMatchObject({
          path: `/v1/projects/${project.id}/offer-options`,
          method: 'PUT',
        });
        await visible(
          page.getByText('Saved.', { exact: true }),
          'offer options saved note',
        );
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows endpoint wording and manages project services on the Your service topics',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const added = {
        ...service,
        id: 'service_2',
        name: 'Image tool',
        path: '/tools/use?plan=pro',
        normalized_path: '/tools/use?plan=pro',
        service_url: 'https://creator.example/tools/use?plan=pro',
      };
      const edited = {
        ...service,
        name: 'Credit lookup v2',
        path: '/lookup?plan=pro',
        normalized_path: '/lookup?plan=pro',
        service_url: 'https://creator.example/lookup?plan=pro',
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/your-service/endpoint',
        {
          written,
          replies: {
            '/v1/services': { status: 201, body: added },
            '/v1/services/service_1': { status: 200, body: edited },
          },
        },
      );
      try {
        await visible(
          page.locator('.sect').first().locator('.k'),
          'creator endpoint label',
        );
        expect(
          await page
            .getByText(
              'This is the creator service endpoint URL the platform calls to check offer availability.',
              { exact: false },
            )
            .count(),
        ).toBe(0);
        const endpointHelp = page.getByRole('button', {
          name: 'About Creator endpoint URL',
          exact: true,
        });
        await visible(endpointHelp, 'endpoint help mark');
        await endpointHelp.click();
        const endpointPop = page.getByRole('dialog', {
          name: 'Creator endpoint URL',
        });
        await visible(endpointPop, 'endpoint explanation popover');
        const endpointText = await text(endpointPop);
        expect(endpointText).toContain(
          'this is the creator service endpoint url the platform calls to check offer availability.',
        );
        expect(endpointText).toContain('every offer in this project uses it.');
        expect(endpointText).toContain(
          "each offer also picks one service for the buyer's use link.",
        );
        await page.keyboard.press('Escape');

        await page.locator('.trail a[href="/setup/your-service"]').click();
        await visible(
          page.getByRole('heading', { level: 2, name: 'Your service' }),
          'your service index',
        );
        await page
          .locator('a.srow[href="/setup/your-service/services"]')
          .click();
        await visible(
          page.getByRole('heading', { level: 2, name: 'Services' }),
          'services topic',
        );
        const row = page.locator('.sect').filter({ hasText: 'Credit lookup' });
        await visible(row, 'service row');
        expect(await text(row)).toContain('https://creator.example/use');
        expect(await text(row)).toContain('1 linked offer');
        const addRow = page.locator('.sect').filter({ hasText: 'Add service' });
        expect(await text(addRow)).toContain(
          'removal is blocked while offers use a service.',
        );

        await page.getByRole('button', { name: 'Add service' }).click();
        const newRow = page.locator('.sect').filter({ hasText: 'New service' });
        await visible(newRow, 'new service row');
        expect(await page.locator('.sheet').count()).toBe(0);
        expect(await newRow.locator('.path-base').innerText()).toBe(
          'https://creator.example',
        );
        expect(await newRow.locator('.path-preview').innerText()).toContain(
          'https://creator.example/…',
        );
        await newRow.getByLabel('Name', { exact: true }).fill('Image tool');
        await newRow
          .getByLabel('Path', { exact: true })
          .fill('https://tools.example/use');
        await newRow.getByRole('button', { name: 'Add service' }).click();
        await visible(
          newRow.getByText('Path must start with /.'),
          'path start error',
        );
        await newRow
          .getByLabel('Path', { exact: true })
          .fill('//tools.example/use');
        await newRow.getByRole('button', { name: 'Add service' }).click();
        await visible(
          newRow.getByText('Path must not include a host.'),
          'path host error',
        );
        await newRow
          .getByLabel('Path', { exact: true })
          .fill('/tools/use?plan=pro');
        await visible(
          newRow.getByText('https://creator.example/tools/use?plan=pro', {
            exact: true,
          }),
          'composed service URL preview',
        );
        await newRow.getByRole('button', { name: 'Add service' }).click();
        await expect
          .poll(() => written.at(-1)?.body, { timeout: 15_000 })
          .toEqual({
            project_id: project.id,
            name: 'Image tool',
            path: '/tools/use?plan=pro',
          });
        expect(written.at(-1)).toMatchObject({
          path: '/v1/services',
          method: 'POST',
        });
        await visible(
          page.locator('.sect').filter({ hasText: 'Image tool' }),
          'added service row',
        );

        await row.getByRole('button', { name: 'Edit' }).click();
        await visible(
          row.getByRole('button', { name: 'Save service' }),
          'edit service row',
        );
        expect(await row.getByLabel('Name', { exact: true }).inputValue()).toBe(
          'Credit lookup',
        );
        expect(await row.getByLabel('Path', { exact: true }).inputValue()).toBe(
          '/use',
        );
        await row.getByLabel('Name', { exact: true }).fill('Credit lookup v2');
        await row.getByLabel('Path', { exact: true }).fill('/lookup?plan=pro');
        await visible(
          row.getByText('https://creator.example/lookup?plan=pro', {
            exact: true,
          }),
          'edited composed service URL preview',
        );
        await row.getByRole('button', { name: 'Save service' }).click();
        await expect
          .poll(() => written.at(-1)?.body, { timeout: 15_000 })
          .toEqual({
            project_id: project.id,
            name: 'Credit lookup v2',
            path: '/lookup?plan=pro',
          });
        expect(written.at(-1)).toMatchObject({
          path: '/v1/services/service_1',
          method: 'PUT',
        });
        const editedRow = page
          .locator('.sect')
          .filter({ hasText: 'Credit lookup v2' });
        await visible(editedRow, 'edited service row');
        await visible(
          editedRow.getByText('Saved.', { exact: true }),
          'service saved note',
        );

        await editedRow.getByRole('button', { name: 'Remove' }).click();
        expect(await page.locator('.sheet').count()).toBe(0);
        const confirm = editedRow.locator('.confirmq');
        await visible(confirm, 'remove service confirm');
        expect(await text(confirm)).toContain(
          'remove credit lookup v2 from default?',
        );
        await editedRow.getByRole('button', { name: 'Remove service' }).click();
        await expect
          .poll(() => written.at(-1)?.method, { timeout: 15_000 })
          .toBe('DELETE');
        expect(written.at(-1)).toMatchObject({
          path: '/v1/services/service_1',
          body: null,
        });
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'refuses to add or edit a project service without a Creator endpoint',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/your-service/services',
        {
          written,
          overrides: {
            '/v1/connections': {
              display_name: 'Acme Studio',
              creator_connections: [],
            },
          },
        },
      );
      try {
        const row = page.locator('.sect').filter({ hasText: 'Credit lookup' });
        await visible(row, 'existing service row');
        await page.getByRole('button', { name: 'Add service' }).click();
        await visible(
          page.getByText(
            'Set the Creator endpoint URL first, then add a service.',
          ),
          'add service endpoint refusal',
        );
        expect(await page.locator('.sheet').count()).toBe(0);
        await row.getByRole('button', { name: 'Edit' }).click();
        await visible(
          page.getByText(
            'Set the Creator endpoint URL first, then edit this service.',
          ),
          'edit service endpoint refusal',
        );
        expect(await page.locator('.sheet').count()).toBe(0);
        expect(written).toEqual([]);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'renames the project, then archives it behind a two-step confirm',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/project',
        {
          written,
          replies: {
            [`/v1/projects/${project.id}`]: {
              status: 200,
              body: { ...project, name: 'Northline' },
            },
            [`/v1/projects/${project.id}/archive`]: {
              status: 200,
              body: {
                ...project,
                status: 'archived',
                on_sale: {
                  on_sale: false,
                  reason_code: 'project_archived',
                  reason: 'This project is archived, so it cannot sell.',
                  fix_url: '/setup/project',
                },
              },
            },
          },
        },
      );
      try {
        await visible(
          page.locator('a.srow[href="/setup/project/name"]'),
          'project index name row',
        );
        const liveArchiveRow = page.locator(
          'a.srow[href="/setup/project/archive"]',
        );
        expect(await text(liveArchiveRow)).toContain('live');
        await page.locator('a.srow[href="/setup/project/name"]').click();
        await visible(
          page.getByText('Acme Studio', { exact: true }),
          'buyer-facing name',
        );
        await page.getByRole('button', { name: 'Rename' }).click();
        expect(await page.locator('.sheet').count()).toBe(0);
        await page
          .getByLabel('Project name', { exact: true })
          .fill('Northline');
        await page.getByRole('button', { name: 'Save name' }).click();
        await expect
          .poll(() => written.at(-1)?.body, { timeout: 15_000 })
          .toEqual({ name: 'Northline' });
        expect(written.at(-1)).toMatchObject({
          path: `/v1/projects/${project.id}`,
          method: 'PATCH',
        });
        await visible(
          page.getByText('Saved.', { exact: true }),
          'name saved note',
        );
        await visible(
          page.locator('.projval').filter({ hasText: 'Northline' }),
          'renamed project value',
        );

        await page.locator('.trail a[href="/setup/project"]').click();
        await visible(
          page.getByRole('heading', { level: 2, name: 'Project' }),
          'project index again',
        );
        await page.locator('a.srow[href="/setup/project/archive"]').click();
        await visible(
          page.getByRole('heading', { level: 2, name: 'Archive' }),
          'archive topic',
        );
        await page.getByRole('button', { name: 'Archive project' }).click();
        await visible(
          page.getByRole('button', { name: 'Archive Northline' }),
          'archive confirmation',
        );
        await page.getByRole('button', { name: 'Archive Northline' }).click();
        await expect
          .poll(() => written.at(-1)?.path, { timeout: 15_000 })
          .toBe(`/v1/projects/${project.id}/archive`);
        await visible(
          page.getByText('Unarchive project', { exact: true }).first(),
          'unarchive after archive',
        );
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'keeps the topic page fields, checkboxes, path row and danger actions at the kit styles',
    { timeout: 180_000 },
    async () => {
      const namePage = await openPage(
        browser!,
        1280,
        origin,
        '/setup/project/name',
      );
      try {
        await namePage.page.getByRole('button', { name: 'Rename' }).click();
        const field = namePage.page.locator('form .field').first();
        await visible(field.locator('input'), 'project name field');
        const fieldStyles = await field.evaluate((element) => {
          const label = element.querySelector('span label');
          const input = element.querySelector('input');
          if (!label || !input) throw new Error('field parts missing');
          const labelStyle = getComputedStyle(label);
          const inputStyle = getComputedStyle(input);
          return {
            labelFamily: labelStyle.fontFamily,
            labelSize: labelStyle.fontSize,
            labelWeight: labelStyle.fontWeight,
            labelColor: labelStyle.color,
            labelTransform: labelStyle.textTransform,
            inputMinHeight: inputStyle.minHeight,
            inputHeight: input.getBoundingClientRect().height,
          };
        });
        expect(fieldStyles.labelFamily).toContain('IBM Plex Mono');
        expect(fieldStyles.labelSize).toBe('13px');
        expect(fieldStyles.labelWeight).toBe('400');
        expect(fieldStyles.labelColor).toBe('rgb(99, 92, 78)');
        expect(fieldStyles.labelTransform).toBe('uppercase');
        expect(fieldStyles.inputMinHeight).toBe('42px');
        expect(fieldStyles.inputHeight).toBeGreaterThanOrEqual(42);
        expect(namePage.failures).toEqual([]);
      } finally {
        await namePage.page.context().close();
      }

      const paymentPage = await openPage(
        browser!,
        390,
        origin,
        '/setup/project/payment',
      );
      try {
        const liveSection = paymentPage.page.locator(
          '[data-mode-config="live"]',
        );
        await visible(liveSection, 'live config row');
        await liveSection
          .getByRole('button', { name: 'Edit live config' })
          .click();
        const modeAck = liveSection.locator('.mode-ack').first();
        await visible(modeAck, 'mode ack row');
        const ackStyles = await modeAck.evaluate((element) => {
          const box = element.querySelector('input[type="checkbox"]');
          if (!box) throw new Error('checkbox missing');
          const style = getComputedStyle(element);
          const boxStyle = getComputedStyle(box);
          const row = element.getBoundingClientRect();
          const rect = box.getBoundingClientRect();
          return {
            direction: style.flexDirection,
            transform: style.textTransform,
            spacing: style.letterSpacing,
            weight: style.fontWeight,
            rowHeight: row.height,
            boxWidth: rect.width,
            boxHeight: rect.height,
            boxCenter: rect.top + rect.height / 2,
            rowCenter: row.top + row.height / 2,
            boxAppearance: boxStyle.appearance,
          };
        });
        expect(ackStyles.direction).toBe('row');
        expect(ackStyles.transform).toBe('none');
        expect(ackStyles.spacing).toBe('normal');
        expect(ackStyles.weight).toBe('400');
        expect(ackStyles.rowHeight).toBeCloseTo(40, 0);
        expect(ackStyles.boxWidth).toBe(20);
        expect(ackStyles.boxHeight).toBe(20);
        expect(
          Math.abs(ackStyles.boxCenter - ackStyles.rowCenter),
        ).toBeLessThanOrEqual(2);
        expect(ackStyles.boxAppearance).toBe('auto');

        const checkoutInput = liveSection.locator('.field input').first();
        await visible(checkoutInput, 'checkout url field');
        const checkoutStyles = await checkoutInput.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            minHeight: style.minHeight,
            height: element.getBoundingClientRect().height,
          };
        });
        expect(checkoutStyles.minHeight).toBe('44px');
        expect(checkoutStyles.height).toBeGreaterThanOrEqual(44);
        expect(paymentPage.failures).toEqual([]);
      } finally {
        await paymentPage.page.context().close();
      }

      const servicesPage = await openPage(
        browser!,
        390,
        origin,
        '/setup/your-service/services',
      );
      try {
        const row = servicesPage.page
          .locator('.sect')
          .filter({ hasText: 'Credit lookup' });
        await visible(row, 'service row');
        await row.getByRole('button', { name: 'Edit' }).click();
        const pathRow = row.locator('.path-row');
        await visible(pathRow, 'service path row');
        const pathStyles = await pathRow.evaluate((element) => {
          const base = element.querySelector('.path-base');
          const input = element.querySelector('input');
          if (!base || !input) throw new Error('path row parts missing');
          const baseRect = base.getBoundingClientRect();
          const rowRect = element.getBoundingClientRect();
          const baseStyle = getComputedStyle(base);
          const inputStyle = getComputedStyle(input);
          return {
            baseWidth: baseRect.width,
            rowWidth: rowRect.width,
            baseMaxWidth: baseStyle.maxWidth,
            baseBorderRight: baseStyle.borderRightWidth,
            baseBottom: baseRect.bottom,
            inputMinHeight: inputStyle.minHeight,
            inputHeight: input.getBoundingClientRect().height,
            inputTop: input.getBoundingClientRect().top,
          };
        });
        expect(
          Math.abs(pathStyles.baseWidth - pathStyles.rowWidth),
        ).toBeLessThanOrEqual(1);
        expect(pathStyles.baseMaxWidth).toBe('100%');
        expect(pathStyles.baseBorderRight).toBe('1px');
        expect(pathStyles.inputMinHeight).toBe('44px');
        expect(pathStyles.inputHeight).toBeGreaterThanOrEqual(44);
        expect(pathStyles.inputTop).toBeGreaterThanOrEqual(
          pathStyles.baseBottom - 0.5,
        );
        expect(servicesPage.failures).toEqual([]);
      } finally {
        await servicesPage.page.context().close();
      }

      const archivePage = await openPage(
        browser!,
        1280,
        origin,
        '/setup/project/archive',
        {
          replies: {
            [`/v1/projects/${project.id}/archive`]: {
              status: 200,
              body: {
                ...project,
                status: 'archived',
                on_sale: {
                  on_sale: false,
                  reason_code: 'project_archived',
                  reason: 'This project is archived, so it cannot sell.',
                  fix_url: '/setup/project',
                },
              },
            },
          },
        },
      );
      try {
        const archiveButton = archivePage.page.getByRole('button', {
          name: 'Archive project',
        });
        await visible(archiveButton, 'archive action');
        const underline = (element: Element) =>
          getComputedStyle(element).borderBottomColor;
        expect(await archiveButton.evaluate(underline)).toBe('rgb(163, 58, 8)');
        await archiveButton.click();
        const confirmArchive = archivePage.page.getByRole('button', {
          name: 'Archive Default',
        });
        await visible(confirmArchive, 'archive confirmation');
        expect(await confirmArchive.evaluate(underline)).toBe(
          'rgb(163, 58, 8)',
        );
        const keepProject = archivePage.page.getByRole('button', {
          name: 'Keep project',
        });
        expect(await keepProject.evaluate(underline)).toBe(
          'rgba(25, 26, 27, 0.45)',
        );
        await confirmArchive.click();
        const unarchiveButton = archivePage.page.getByRole('button', {
          name: 'Unarchive project',
        });
        await visible(unarchiveButton, 'unarchive action');
        expect(await unarchiveButton.evaluate(underline)).toBe(
          'rgb(163, 58, 8)',
        );
        await archivePage.page
          .locator('.trail a[href="/setup/project"]')
          .click();
        const archiveRow = archivePage.page.locator(
          'a.srow[href="/setup/project/archive"]',
        );
        await visible(archiveRow, 'project index archive row');
        expect(await text(archiveRow)).toContain('archived');
        expect(archivePage.failures).toEqual([]);
      } finally {
        await archivePage.page.context().close();
      }
    },
  );

  it(
    'shows Sandbox on the Archive row for a sandbox project and singular summaries',
    { timeout: 120_000 },
    async () => {
      const sandboxProject = { ...project, status: 'sandbox' };
      const indexPage = await openPage(
        browser!,
        1280,
        origin,
        '/setup/project',
        {
          overrides: {
            '/v1/projects': [sandboxProject],
            [`/v1/projects/${project.id}/offer-options`]: {
              currencies: ['USD'],
              quota_units: ['credits'],
              validity_presets: [2_592_000],
              operation_names: ['generate'],
              updated_at: fixtureTime,
            },
          },
        },
      );
      try {
        const archiveRow = indexPage.page.locator(
          'a.srow[href="/setup/project/archive"]',
        );
        await visible(archiveRow, 'project index archive row');
        expect(await text(archiveRow)).toContain('sandbox');
        expect(await text(archiveRow)).not.toContain('live');
        const optionsRow = indexPage.page.locator(
          'a.srow[href="/setup/project/offer-options"]',
        );
        await visible(optionsRow, 'project index offer options row');
        expect(await text(optionsRow)).toContain('1 currency · 1 unit ·');
        expect(indexPage.failures).toEqual([]);
      } finally {
        await indexPage.page.context().close();
      }

      const serviceIndex = await openPage(
        browser!,
        1280,
        origin,
        '/setup/your-service',
      );
      try {
        const endpointRow = serviceIndex.page.locator(
          'a.srow[href="/setup/your-service/endpoint"]',
        );
        await visible(endpointRow, 'your service endpoint row');
        expect(await text(endpointRow)).toContain('1 offer uses it');
        expect(serviceIndex.failures).toEqual([]);
      } finally {
        await serviceIndex.page.context().close();
      }
    },
  );

  it(
    'shows a service remove refusal note only on the row that failed',
    { timeout: 120_000 },
    async () => {
      const secondService = {
        ...service,
        id: 'service_2',
        name: 'Image tool',
        path: '/tools/use',
        normalized_path: '/tools/use',
        service_url: 'https://creator.example/tools/use',
        linked_offers: 0,
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/your-service/services',
        {
          overrides: {
            '/v1/services': [service, secondService],
          },
          replies: {
            [`/v1/services/${service.id}`]: {
              status: 422,
              body: {
                code: 'service_in_use',
                message: 'an offer still names this service',
              },
            },
          },
        },
      );
      try {
        const firstRow = page
          .locator('.sect')
          .filter({ hasText: 'Credit lookup' });
        const secondRow = page
          .locator('.sect')
          .filter({ hasText: 'Image tool' });
        await visible(firstRow, 'first service row');
        await visible(secondRow, 'second service row');
        await firstRow.getByRole('button', { name: 'Remove' }).click();
        await firstRow.getByRole('button', { name: 'Remove service' }).click();
        const note = firstRow.locator('.error-note');
        await visible(note, 'service remove refusal note');
        expect(await text(note)).toContain('could not remove the service');
        expect(await page.locator('.error-note').count()).toBe(1);
        expect(await secondRow.locator('.error-note').count()).toBe(0);
        expect(failures.filter((failure) => !failure.includes('422'))).toEqual(
          [],
        );
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'replaces the endpoint URL, keeps the stored secret, and regenerates it once',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/your-service/endpoint',
        {
          written,
          replies: {
            '/v1/connections/connection_1': {
              status: 200,
              body: { connection_id: 'connection_1' },
            },
            '/v1/connections/connection_1/secret': {
              status: 200,
              body: {
                connection_id: 'connection_1',
                service_secret: 'hb_service_secret_rotated',
              },
            },
          },
          writeDelays: { '/v1/connections/connection_1/secret': 800 },
        },
      );
      try {
        await visible(
          page.getByText('creator.example/metadata', { exact: false }).first(),
          'the endpoint',
        );
        const urlHelp = page.getByRole('button', {
          name: 'About Creator endpoint URL',
          exact: true,
        });
        await urlHelp.click();
        const urlPop = page.getByRole('dialog', {
          name: 'Creator endpoint URL',
        });
        await visible(urlPop, 'endpoint url popover');
        expect(await text(urlPop)).toContain(
          "each offer also picks one service for the buyer's use link.",
        );
        await page.keyboard.press('Escape');

        await page.getByRole('button', { name: 'Replace' }).click();
        expect(await page.locator('.sheet').count()).toBe(0);
        let form = page.locator('form.sect.first');
        await visible(form, 'inline endpoint form');
        expect(await form.getByLabel('API token').count()).toBe(0);
        expect(
          await form.getByLabel('Service secret', { exact: true }).count(),
        ).toBe(0);
        expect(await form.innerText()).toContain('Secret stored — write-only');
        expect(await form.innerText()).not.toContain(
          'Hummingbird sends this secret as',
        );
        const secretHelp = form.getByRole('button', {
          name: 'About Service secret',
          exact: true,
        });
        await secretHelp.click();
        const secretPop = page.getByRole('dialog', {
          name: 'Service secret',
        });
        await visible(secretPop, 'service secret popover');
        const secretNote = await text(secretPop);
        expect(secretNote).toContain(
          'hummingbird sends this secret as authorization: bearer when it calls your service.',
        );
        expect(secretNote).toContain('your service checks it.');
        expect(secretNote).toContain('it is not your api token.');
        await page.keyboard.press('Escape');
        expect(await form.innerText()).toContain(
          'Saving a new URL keeps the stored service secret.',
        );
        expect(await form.innerText()).not.toContain(
          'HUMMINGBIRD_SERVICE_SECRET',
        );
        expect(
          await form.getByRole('button', { name: 'Go to API tokens' }).count(),
        ).toBe(0);
        expect(await form.innerText()).not.toContain('Go to API tokens');
        const url = form.getByLabel('URL', { exact: true });
        expect(await url.inputValue()).toBe('https://creator.example/metadata');
        await url.fill('https://moved.example/api');
        await form.getByRole('button', { name: 'Save endpoint' }).click();

        await expect
          .poll(() => written.at(-1)?.body, { timeout: 15_000 })
          .toEqual({
            project_id: project.id,
            endpoint_url: 'https://moved.example/api',
          });
        expect(written.at(-1)).toMatchObject({
          path: '/v1/connections/connection_1',
          method: 'PUT',
        });
        await expect
          .poll(() => page.locator('form.sect.first').count(), {
            timeout: 15_000,
          })
          .toBe(0);
        await visible(
          page
            .locator('.projval')
            .filter({ hasText: 'https://moved.example/api' }),
          'saved endpoint URL',
        );
        await visible(
          page.getByText('Saved.', { exact: true }),
          'endpoint saved note',
        );

        await page.getByRole('button', { name: 'Regenerate' }).click();
        const confirm = page
          .locator('.sect')
          .filter({ hasText: 'Service secret' })
          .locator('.confirmq');
        await visible(confirm, 'regenerate confirm');
        expect(await text(confirm)).toBe('regenerate the service secret?');
        const regenerate = page.getByRole('button', {
          name: 'Regenerate secret',
        });
        await regenerate.click();
        await expect
          .poll(() => regenerate.getAttribute('aria-busy'), { timeout: 15_000 })
          .toBe('true');
        const pane = page
          .locator('.sect')
          .filter({ hasText: 'Service secret' })
          .locator('.pane');
        await visible(pane, 'the regenerated service secret pane');
        expect(await page.locator('.sheet').count()).toBe(0);
        expect(await pane.innerText()).toContain('hb_service_secret_rotated');
        expect(written.at(-1)).toMatchObject({
          path: '/v1/connections/connection_1/secret',
          method: 'POST',
          body: null,
        });
        expect(written.at(-1)?.path).not.toBe('/v1/connections/connection_1');
        const paneText = await pane.innerText();
        expect(paneText).toContain('Secret stored — write-only.');
        expect(paneText).toContain('Copy it now — it will not be shown again.');
        expect(paneText).toContain(
          'Set it in your service as HUMMINGBIRD_SERVICE_SECRET.',
        );
        expect(paneText).toContain(
          'Hummingbird sends this secret as Authorization: Bearer when it calls your service. Your service checks it. It is not your API token.',
        );
        expect(
          await page
            .locator('.sect')
            .filter({ hasText: 'Service secret' })
            .getByRole('button', { name: 'Regenerate' })
            .count(),
        ).toBe(0);
        await pane.getByRole('button', { name: 'Copy', exact: true }).click();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
          'hb_service_secret_rotated',
        );
        await visible(
          pane.getByRole('button', { name: 'Copied' }),
          'copied service secret',
        );
        await pane.getByRole('button', { name: 'Copy env line' }).click();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
          'HUMMINGBIRD_SERVICE_SECRET=hb_service_secret_rotated',
        );
        await pane.getByRole('button', { name: 'Close' }).click();
        await expect
          .poll(() => page.locator('.pane').count(), { timeout: 15_000 })
          .toBe(0);
        expect(
          await page
            .getByText('hb_service_secret_rotated', { exact: true })
            .count(),
        ).toBe(0);
        await visible(
          page.locator('.projval').filter({ hasText: 'Stored — write-only' }),
          'stored secret restores after close',
        );
        await page.getByRole('button', { name: 'Replace' }).click();
        form = page.locator('form.sect.first');
        await visible(form, 'replace form after close');
        expect(await form.innerText()).not.toContain(
          'hb_service_secret_rotated',
        );
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows the Service secret rejected error when a save is refused',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/your-service/endpoint',
        {
          written,
          replies: {
            '/v1/connections/connection_1': {
              status: 422,
              body: {
                code: 'service_secret_rejected',
                message: 'service secret rejected',
              },
            },
          },
        },
      );
      try {
        await visible(
          page.getByText('creator.example/metadata', { exact: false }).first(),
          'the endpoint',
        );
        await page.getByRole('button', { name: 'Replace' }).click();
        const form = page.locator('form.sect.first');
        await visible(form, 'inline endpoint form');
        const url = form.getByLabel('URL', { exact: true });
        await url.fill('https://moved.example/api');
        await form.getByRole('button', { name: 'Save endpoint' }).click();
        const alert = form.locator('.error-note');
        await visible(alert, 'save error');
        const alertText = await text(alert);
        expect(alertText).toContain('could not save');
        expect(alertText).toContain('service secret rejected');
        expect(await page.locator('.sheet').count()).toBe(0);
        expect(failures.filter((failure) => !failure.includes('422'))).toEqual(
          [],
        );
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'tests every platform call and shows each check as passed or failed',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const answered = await openPage(
        browser!,
        1280,
        origin,
        '/setup/your-service/endpoint',
        {
          written,
          replies: {
            '/v1/connections/connection_1/test': {
              status: 200,
              body: {
                checks: [
                  {
                    kind: 'availability',
                    mode: 'live',
                    passed: true,
                    outcome: 'available',
                    message: 'The service answered available.',
                  },
                  {
                    kind: 'checkout',
                    mode: 'sandbox',
                    passed: true,
                    outcome: 'answered',
                    status: 200,
                    message:
                      'The sandbox checkout page accepted the handoff parameters and opened checkout for a test order.',
                  },
                  {
                    kind: 'checkout',
                    mode: 'live',
                    passed: false,
                    outcome: 'wrong_status',
                    status: 404,
                    message: 'The live checkout URL returned status 404.',
                    diagnosis:
                      "No checkout page exists at this URL. Check the checkout URL in the project's mode settings.",
                    serviceMessage: 'checkout page missing',
                  },
                ],
              },
            },
          },
          writeDelays: { '/v1/connections/connection_1/test': 800 },
        },
      );
      try {
        await visible(
          answered.page
            .getByText('creator.example/metadata', { exact: false })
            .first(),
          'the endpoint',
        );
        await answered.page
          .getByRole('button', { name: 'Test', exact: true })
          .click();
        const testing = answered.page.getByRole('button', {
          name: 'Test',
          exact: true,
        });
        await visible(testing, 'the testing button');
        expect(await testing.getAttribute('aria-busy')).toBe('true');
        expect(
          await testing.evaluate(
            (node) => getComputedStyle(node, '::before').animationName,
          ),
        ).toBe('hb-spin');
        await visible(
          answered.page.getByText('The service answered available.', {
            exact: true,
          }),
          'the availability check',
        );
        const done = answered.page.locator('.done-note');
        await visible(done.first(), 'the endpoint test done note');
        expect(await done.count()).toBe(2);
        expect(await done.first().getAttribute('role')).toBe('status');
        const doneText = (await done.allInnerTexts()).map((value) =>
          value.toLowerCase(),
        );
        expect(doneText[0]).toContain('availability · live · passed');
        expect(doneText[1]).toContain('sandbox checkout url · passed');
        const alerts = answered.page.locator('.error-note');
        await visible(alerts.first(), 'the failed checkout check');
        expect(await alerts.count()).toBe(1);
        expect(await alerts.first().getAttribute('role')).toBe('alert');
        const alertText = await text(alerts.first());
        expect(alertText).toContain('live checkout url · failed');
        expect(alertText).toContain(
          'the live checkout url returned status 404.',
        );
        expect(alertText).toContain('no checkout page exists at this url.');
        expect(alertText).toContain('service said: “checkout page missing”');
        expect(await answered.page.content()).not.toContain('Answered · 200');
        expect(
          await answered.page
            .getByRole('button', { name: 'Test', exact: true })
            .getAttribute('aria-busy'),
        ).toBeNull();
        expect(written).toEqual([
          {
            path: '/v1/connections/connection_1/test',
            method: 'POST',
            body: null,
          },
        ]);
        expect(answered.failures).toEqual([]);
      } finally {
        await answered.page.context().close();
      }

      const failed = await openPage(
        browser!,
        1280,
        origin,
        '/setup/your-service/endpoint',
        {
          replies: {
            '/v1/connections/connection_1/test': {
              status: 503,
              body: {
                code: 'unavailable',
                message: 'Service unavailable',
              },
            },
          },
        },
      );
      try {
        await visible(
          failed.page
            .getByText('creator.example/metadata', { exact: false })
            .first(),
          'the endpoint',
        );
        await failed.page
          .getByRole('button', { name: 'Test', exact: true })
          .click();
        await visible(
          failed.page.getByText('Failed · 503 · Service unavailable', {
            exact: true,
          }),
          'the test failure',
        );
        const testAlert = failed.page.locator('.error-note');
        await visible(testAlert, 'the test failure alert');
        expect(await testAlert.getAttribute('role')).toBe('alert');
        expect(await text(testAlert)).toContain(
          'failed · 503 · service unavailable',
        );
        expect(
          failed.failures.filter((failure) => !failure.includes('503')),
        ).toEqual([]);
      } finally {
        await failed.page.context().close();
      }
    },
  );

  it(
    'shows diagnosis and the service words for endpoint test checks',
    { timeout: 120_000 },
    async () => {
      const { page } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/your-service/endpoint',
        {
          replies: {
            '/v1/connections/connection_1/test': {
              status: 200,
              body: {
                checks: [
                  {
                    kind: 'availability',
                    mode: 'live',
                    passed: false,
                    outcome: 'service_secret_rejected',
                    status: 401,
                    message: 'Service secret rejected (401).',
                    diagnosis:
                      "The creator service rejected the service secret. Its HUMMINGBIRD_SERVICE_SECRET is unset or different from the secret saved on this connection. Make them match: set the service's env var to the saved secret, or regenerate the service secret in the console and update the service.",
                    serviceMessage: 'invalid service secret',
                  },
                  {
                    kind: 'checkout',
                    mode: 'sandbox',
                    passed: true,
                    outcome: 'answered',
                    status: 400,
                    message:
                      'The sandbox checkout page read the handoff parameters and rejected only the fake test order.',
                    diagnosis:
                      'The page answered status 400 because the fixed test order does not exist. That is expected: the page received and read the handoff parameters, and a real buyer checkout uses a real order.',
                    serviceMessage: 'Order not found',
                  },
                  {
                    kind: 'checkout',
                    mode: 'sandbox',
                    passed: false,
                    outcome: 'wrong_status',
                    status: 400,
                    message:
                      'The sandbox checkout page did not accept the handoff parameters (status 400).',
                    diagnosis:
                      'The page asked for order details or complained about parameters. It did not receive or does not read the handoff parameters Hummingbird sends. Check how the checkout page reads the query parameters (order_id, checkout_key, params and the other handoff fields).',
                    serviceMessage: 'Missing order details',
                  },
                  {
                    kind: 'checkout',
                    mode: 'live',
                    passed: false,
                    outcome: 'wrong_status',
                    status: 500,
                    message: 'The live checkout URL returned status 500.',
                    diagnosis:
                      'The checkout service answered with a server error (500). Check the checkout page or creator service logs, then try again.',
                  },
                ],
              },
            },
          },
        },
      );
      try {
        await visible(
          page.getByText('creator.example/metadata', { exact: false }).first(),
          'the endpoint',
        );
        await page.getByRole('button', { name: 'Test', exact: true }).click();
        await visible(
          page.getByText('Service secret rejected (401).', { exact: true }),
          'the availability check',
        );
        const alertText = await text(page.locator('.error-note').first());
        expect(alertText).toContain('availability · live · failed');
        expect(await page.locator('.error-note').first().innerText()).toContain(
          'HUMMINGBIRD_SERVICE_SECRET',
        );
        expect(alertText).toContain('service said: “invalid service secret”');

        const done = page.locator('.done-note');
        await visible(done, 'the passed checkout note');
        const doneText = await text(done);
        expect(doneText).toContain('sandbox checkout url · passed');
        expect(doneText).toContain('rejected only the fake test order');
        expect(doneText).toContain('service said: “order not found”');

        const paramsAlert = page.locator('.error-note').nth(1);
        const paramsText = await text(paramsAlert);
        expect(paramsText).toContain('sandbox checkout url · failed');
        expect(paramsText).toContain(
          'did not receive or does not read the handoff parameters',
        );
        expect(paramsText).toContain('service said: “missing order details”');

        const liveAlert = page.locator('.error-note').nth(2);
        const liveText = await text(liveAlert);
        expect(liveText).toContain('live checkout url · failed');
        expect(liveText).toContain('server error (500)');
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'adds an endpoint, generates the service secret once and never shows it again',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/your-service/endpoint',
        {
          written,
          overrides: {
            '/v1/connections': {
              display_name: 'Acme Studio',
              creator_connections: [],
            },
          },
          replies: {
            '/v1/connections': {
              status: 201,
              body: {
                connection_id: 'connection_new',
                service_secret: 'hb_service_secret_new',
              },
            },
          },
          writeDelays: { '/v1/connections': 800 },
        },
      );
      try {
        await visible(
          page.getByText('No endpoint yet', { exact: false }),
          'the empty host',
        );
        await page.getByRole('button', { name: 'Add endpoint' }).click();
        expect(await page.locator('.sheet').count()).toBe(0);
        const form = page.locator('form.sect.first');
        await visible(form, 'inline add endpoint form');
        const generate = form.getByRole('button', { name: 'Generate' });
        const url = form.getByLabel('URL', { exact: true });
        expect(await form.getByLabel('API token').count()).toBe(0);
        expect(
          await form.getByLabel('Service secret', { exact: true }).count(),
        ).toBe(0);
        expect(await form.innerText()).toContain(
          'Generated by Hummingbird · stored write-only',
        );
        expect(await form.innerText()).not.toContain(
          'Hummingbird sends this secret as',
        );
        await form
          .getByRole('button', {
            name: 'About Service secret',
            exact: true,
          })
          .click();
        const secretPop = page.getByRole('dialog', {
          name: 'Service secret',
        });
        await visible(secretPop, 'service secret popover');
        const secretNote = await text(secretPop);
        expect(secretNote).toContain(
          'hummingbird sends this secret as authorization: bearer when it calls your service.',
        );
        expect(secretNote).toContain('your service checks it.');
        expect(secretNote).toContain('it is not your api token.');
        await page.keyboard.press('Escape');
        expect(await form.innerText()).not.toContain(
          'HUMMINGBIRD_SERVICE_SECRET',
        );
        expect(
          await form.getByRole('button', { name: 'Go to API tokens' }).count(),
        ).toBe(0);
        await generate.click();
        await visible(
          form.getByText('Enter an endpoint URL.', { exact: true }),
          'empty endpoint URL error',
        );
        expect(await url.getAttribute('aria-invalid')).toBe('true');
        expect(written).toEqual([]);
        await url.fill('http://northline.dev/meta');
        await generate.click();
        await visible(
          form.getByText(
            'Creator endpoint must be HTTPS without credentials.',
            {
              exact: true,
            },
          ),
          'non-HTTPS endpoint URL error',
        );
        expect(written).toEqual([]);
        await url.fill('https://northline.dev/meta');
        await generate.click();
        await expect
          .poll(() => generate.getAttribute('aria-busy'), { timeout: 15_000 })
          .toBe('true');

        await expect
          .poll(() => written.at(-1)?.body, { timeout: 15_000 })
          .toEqual({
            project_id: project.id,
            endpoint_url: 'https://northline.dev/meta',
          });
        expect(written.at(-1)).toMatchObject({
          path: '/v1/connections',
          method: 'POST',
        });
        const secretPane = page.locator('.pane');
        await visible(secretPane, 'the generated service secret pane');
        expect(await page.locator('.sheet').count()).toBe(0);
        const secretText = secretPane.getByText('hb_service_secret_new', {
          exact: true,
        });
        await visible(secretText, 'the generated service secret once');
        const paneText = await secretPane.innerText();
        expect(paneText).toContain('Secret stored — write-only.');
        expect(paneText).toContain('Copy it now — it will not be shown again.');
        expect(paneText).toContain(
          'Set it in your service as HUMMINGBIRD_SERVICE_SECRET.',
        );
        expect(paneText).toContain(
          'Hummingbird sends this secret as Authorization: Bearer when it calls your service. Your service checks it. It is not your API token.',
        );
        await secretPane
          .getByRole('button', { name: 'Copy', exact: true })
          .click();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
          'hb_service_secret_new',
        );
        await visible(
          secretPane.getByRole('button', { name: 'Copied' }),
          'copied generated service secret',
        );
        await secretPane.getByRole('button', { name: 'Copy env line' }).click();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
          'HUMMINGBIRD_SERVICE_SECRET=hb_service_secret_new',
        );
        await secretPane.getByRole('button', { name: 'Close' }).click();
        await expect
          .poll(() => page.locator('.pane').count(), { timeout: 15_000 })
          .toBe(0);
        expect(
          await page
            .getByText('hb_service_secret_new', { exact: true })
            .count(),
        ).toBe(0);
        await visible(
          page.locator('.projval').filter({ hasText: 'Stored — write-only' }),
          'stored secret after close',
        );

        // Reopening the replace form starts again without the old secret.
        await page.getByRole('button', { name: 'Replace' }).click();
        const reopened = page.locator('form.sect.first');
        await visible(reopened, 'a fresh replace form');
        expect(
          await reopened
            .getByText('hb_service_secret_new', { exact: true })
            .count(),
        ).toBe(0);
        expect(await reopened.innerText()).toContain(
          'Secret stored — write-only',
        );
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'deactivates a coupon only after the second confirm step',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
        {
          written,
          replies: {
            '/v1/coupons/coupon_1/deactivate': { status: 200, body: coupon },
          },
        },
      );
      try {
        const row = page.locator('.coupons .orow', { hasText: 'SAVE10' });
        await visible(row, 'coupon row');
        await row.click();
        const sheet = page.locator('.sheet');
        await visible(sheet, 'coupon sheet');

        await sheet
          .getByRole('button', { name: 'Deactivate', exact: true })
          .click();
        await visible(
          sheet.getByText('Buyers can no longer use SAVE10 after this.', {
            exact: false,
          }),
          'the consequence',
        );
        expect(
          written.filter((entry) => entry.path.endsWith('/deactivate')),
        ).toEqual([]);

        await sheet.getByRole('button', { name: 'Deactivate coupon' }).click();
        await expect
          .poll(() => written.at(-1)?.path, { timeout: 15_000 })
          .toBe('/v1/coupons/coupon_1/deactivate');
        expect(written.at(-1)).toMatchObject({ method: 'POST' });
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'creates a coupon without a provider discount reference and reveals help on click',
    { timeout: 120_000 },
    async () => {
      const created = {
        ...coupon,
        id: 'coupon_new',
        code: 'NEW25',
        percent: 25,
        max_redemptions: null,
        reserved_count: 0,
        redeemed_count: 0,
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
        {
          written,
          replies: { '/v1/coupons': { status: 201, body: created } },
        },
      );
      try {
        await page.getByRole('link', { name: 'New coupon' }).click();
        const sheet = page.locator('.sheet');
        await visible(sheet, 'new coupon sheet');
        expect(
          await sheet
            .getByText('Provider discount reference', { exact: true })
            .count(),
        ).toBe(0);
        expect(await sheet.locator('.help-mark').count()).toBe(0);
        expect(await sheet.locator('.help-text').count()).toBe(0);
        expect(await sheet.locator('button.quiet-help').count()).toBe(4);
        const codeHelp = sheet.getByRole('button', { name: 'About Code' });
        expect(await codeHelp.getAttribute('aria-expanded')).toBe('false');
        const codeHelpId = await codeHelp.getAttribute('aria-controls');
        expect(codeHelpId).toBeTruthy();
        expect(await page.locator(`[id="${codeHelpId}"]`).count()).toBe(0);
        await codeHelp.click();
        expect(await codeHelp.getAttribute('aria-expanded')).toBe('true');
        const helpText = page.locator(`[id="${codeHelpId}"]`);
        await visible(helpText, 'coupon code help');
        expect(await helpText.innerText()).toContain('not case sensitive');
        await page.keyboard.press('Escape');
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);
        await sheet.getByLabel('Code', { exact: true }).fill('new25');
        await sheet.getByLabel('Percent', { exact: true }).fill('25');
        await sheet.getByRole('button', { name: 'Create coupon' }).click();
        await expect
          .poll(() => written.at(-1), { timeout: 15_000 })
          .toMatchObject({
            path: '/v1/coupons',
            method: 'POST',
            body: {
              sellable_item_id: item.id,
              code: 'NEW25',
              discount_type: 'percent',
              percent: 25,
            },
          });
        expect(written.at(-1)?.body).not.toHaveProperty(
          'provider_discount_ref',
        );
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'issues an API token once, then revokes it by token id and never reads it back',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/api-tokens',
        { written },
      );
      try {
        const active = page.locator('.orow', { hasText: 'active' });
        const revoked = page.locator('.orow', { hasText: 'revoked' });
        await visible(active, 'active token row');
        await visible(revoked, 'revoked token row');
        expect(
          await revoked.getByRole('button', { name: 'Revoke' }).count(),
        ).toBe(0);

        await page.getByRole('button', { name: 'Issue token' }).click();
        const sheet = page.locator('.sheet');
        await visible(sheet, 'issue sheet');
        await sheet.getByRole('button', { name: 'Issue token' }).click();
        await visible(
          sheet.getByText('hb_creator_token_shown_once', { exact: true }),
          'the one-time token',
        );
        expect(await sheet.innerText()).toContain(
          'This is the only time the console shows it.',
        );
        expect(await sheet.innerText()).toContain('HUMMINGBIRD_API_TOKEN');
        expect(await sheet.innerText()).toContain(
          'It is not the service secret.',
        );
        await sheet.getByRole('button', { name: 'Copy env line' }).click();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
          'HUMMINGBIRD_API_TOKEN=hb_creator_token_shown_once',
        );
        await sheet.getByRole('button', { name: 'Close' }).first().click();
        await expect
          .poll(() => page.locator('.sheet').count(), {
            message: 'the sheet is dismissed',
          })
          .toBe(0);
        expect(await page.locator('.f-main').innerText()).not.toContain(
          'hb_creator_token_shown_once',
        );

        await active.getByRole('button', { name: 'Revoke' }).click();
        const confirm = page.locator('.sheet');
        await visible(confirm, 'revoke confirm');
        await confirm.getByRole('button', { name: 'Revoke token' }).click();
        await expect
          .poll(() => written.at(-1)?.method, { timeout: 15_000 })
          .toBe('DELETE');
        expect(written.at(-1)).toMatchObject({
          path: '/v1/api-tokens/token_active_1',
        });
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'lists activity and switches between today and the last seven days',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/activity',
      );
      try {
        await visible(page.locator('.orow').first(), 'activity rows');
        expect(await page.locator('.orow').count()).toBe(1);
        expect(await page.locator('.f-main').innerText()).toContain(
          'plan created',
        );

        await page.locator('.orow').first().click();
        const entry = page.locator('.sheet');
        await visible(entry, 'activity entry sheet');
        const entryText = (await entry.innerText()).toLowerCase();
        expect(entryText).toContain('plan created');
        expect(entryText).toContain('you');
        expect(await page.locator('.olist').getAttribute('aria-hidden')).toBe(
          'true',
        );
        await entry.getByRole('button', { name: 'Close' }).first().click();
        await expect
          .poll(() => page.locator('.sheet').count(), {
            message: 'the entry sheet is dismissed',
          })
          .toBe(0);
        expect(await page.locator('.olist').getAttribute('aria-hidden')).toBe(
          null,
        );

        const toggle = page.getByRole('button', { name: 'Show last 7 days' });
        await toggle.click();
        await visible(
          page.getByRole('button', { name: 'Show today' }),
          'range toggle back',
        );
        expect(await page.locator('.orow').count()).toBe(2);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'renders the six draft buyer themes at both widths',
    { timeout: 240_000 },
    async () => {
      const draft = {
        ...item,
        display_metadata: {
          ...item.display_metadata,
          name: 'Demo item draft',
        },
        cover_url: 'https://img.example/aurora.svg',
        video_url: null,
        gallery_urls: [
          'https://img.example/tide.svg',
          'https://img.example/grove.svg',
        ],
        stage: 'draft',
        on_sale: {
          on_sale: false,
          reason_code: 'offer_draft',
          reason: 'This offer is a draft. Publish it before it can sell.',
          fix_url: '/offers',
        },
        published_at: null,
      };
      const themes = [
        { theme: 'slip', accent: 'rust' },
        { theme: 'exhibit', accent: 'amber' },
        { theme: 'index', accent: 'cobalt' },
        { theme: 'pillow', accent: 'bubblegum' },
        { theme: 'prompt', accent: 'phosphor' },
        { theme: 'stamp', accent: 'tomato' },
      ] as const;
      for (const width of [1440, 390]) {
        const previewDigests = new Set<string>();
        for (const { theme, accent } of themes) {
          const { page, failures } = await openPage(
            browser!,
            width,
            origin,
            '/offers/item_1',
            {
              overrides: {
                '/v1/projects': [{ ...project, theme, accent }],
                '/v1/items': [draft],
              },
            },
          );
          try {
            await page
              .locator('.pane.buy')
              .getByRole('button', { name: 'Preview' })
              .click();
            const sheet = page.locator('.sheet.wide');
            await visible(sheet, 'wide buyer page sheet');
            const preview = page.frameLocator('[data-offer-preview] iframe');
            await visible(
              preview.locator(`body.t-${theme}.acc-${accent}`),
              `${theme} draft preview`,
            );
            await visible(
              sheet.getByText('This offer is a draft', { exact: false }),
              'draft notice',
            );
            await preview.locator('body').evaluate(async (body) => {
              await Promise.all(
                Array.from(body.querySelectorAll('img'), (image) =>
                  image.complete
                    ? Promise.resolve()
                    : new Promise<void>((resolve) => {
                        image.addEventListener('load', () => resolve(), {
                          once: true,
                        });
                        image.addEventListener('error', () => resolve(), {
                          once: true,
                        });
                      }),
                ),
              );
            });
            const buyer = page.locator('[data-offer-preview] iframe');
            await expect
              .poll(async () => (await buyer.boundingBox())?.height ?? 0)
              .toBeGreaterThan(480);
            const box = await buyer.boundingBox();
            expect(
              box,
              `${theme} preview at ${width}px has a box`,
            ).not.toBeNull();
            if (width === 1440) {
              expect(
                box!.width,
                `${theme} preview is not squeezed at desktop width`,
              ).toBeGreaterThanOrEqual(540);
            } else {
              expect(
                box!.width,
                `${theme} preview fits the phone sheet`,
              ).toBeLessThanOrEqual(340);
              const overflow = await page.evaluate(
                () => document.documentElement.scrollWidth - window.innerWidth,
              );
              expect(
                overflow,
                `${theme} phone preview does not overflow`,
              ).toBeLessThanOrEqual(1);
            }
            expect(failures).toEqual([]);
            await page.setViewportSize({
              width,
              height: width === 1440 ? 2000 : 2400,
            });
            const screenshot = `buyer-preview-${theme}-${width}.png`;
            await captureLocator(
              page.locator('[data-offer-preview]'),
              screenshot,
            );
            previewDigests.add(
              createHash('sha256')
                .update(readFileSync(join(screenshotDir, screenshot)))
                .digest('hex'),
            );
          } finally {
            await page.context().close();
          }
        }
        expect(previewDigests.size, `the six themes differ at ${width}px`).toBe(
          6,
        );
      }
    },
  );

  it(
    'gives the item editor a wide sheet and drops the read-only provider row',
    { timeout: 120_000 },
    async () => {
      for (const width of [1440, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/offers/item_1',
        );
        try {
          await visible(
            page.getByRole('heading', { level: 2, name: 'demo-item' }),
            `${width}px item detail`,
          );
          const labels = (await page.locator('.kv .k').allInnerTexts()).map(
            (entry) => entry.toLowerCase(),
          );
          expect(labels, `${width}px detail has no provider row`).not.toContain(
            'provider',
          );
          await capture(page, `offer-detail-${width}.png`);

          await page.getByRole('link', { name: 'Edit' }).click();
          const sheet = page.locator('.sheet.wide');
          await visible(sheet, `${width}px edit sheet`);
          const box = await sheet.boundingBox();
          expect(box, `${width}px edit sheet has a box`).not.toBeNull();
          expect(
            box!.width,
            `${width}px edit sheet is wide at desktop`,
          ).toBeGreaterThan(width === 1440 ? 700 : 300);
          expect(box!.width).toBeLessThanOrEqual(width - 16);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          expect(overflow, `${width}px edit sheet fits`).toBeLessThanOrEqual(1);
          expect(failures).toEqual([]);
          await page.setViewportSize({
            width,
            height: width === 1440 ? 1600 : 1800,
          });
          await captureLocator(sheet, `edit-sheet-${width}.png`);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'adds one Back control that returns the offer at its old scroll position',
    { timeout: 120_000 },
    async () => {
      const manyCoupons = Array.from({ length: 24 }, (_, index) => ({
        ...coupon,
        id: `coupon_${index}`,
        code: `SAVE${index}`,
      }));
      for (const width of [1440, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/offers/item_1',
          { overrides: { '/v1/coupons': { coupons: manyCoupons } } },
        );
        try {
          await visible(
            page.getByRole('heading', { level: 2, name: 'demo-item' }),
            `${width}px item detail`,
          );
          const back = page.getByRole('button', { name: 'Back' });
          await visible(back, `${width}px Back control`);
          expect(
            await back.isDisabled(),
            `${width}px Back is disabled on the first page`,
          ).toBe(true);

          const planLink = page.locator('.kv a').first();
          await planLink.evaluate((element) => {
            const top =
              element.getBoundingClientRect().top + window.scrollY - 200;
            window.scrollTo(0, Math.max(0, top));
          });
          await planLink.scrollIntoViewIfNeeded();
          const before = await page.evaluate(() => window.scrollY);
          expect(before, `${width}px detail scrolls`).toBeGreaterThan(0);
          await planLink.click();
          await expect
            .poll(() => page.evaluate(() => window.location.pathname))
            .toBe('/offers/plans');
          // The plan sheet opens over the list and keeps the page behind it
          // out of the accessibility tree, so read the heading by style.
          const plansHeading = page.locator('.head h2');
          await visible(plansHeading, `${width}px plans page`);
          expect((await plansHeading.innerText()).toLowerCase()).toBe('plans');
          const planSheet = page.locator('.sheet');
          await visible(planSheet, `${width}px plan sheet`);
          const sheetBack = planSheet.getByRole('button', { name: 'Back' });
          expect(
            await sheetBack.isEnabled(),
            `${width}px sheet Back is enabled after navigation`,
          ).toBe(true);

          await sheetBack.click();
          await visible(
            page.getByRole('heading', { level: 2, name: 'demo-item' }),
            `${width}px offer returned`,
          );
          await expect
            .poll(() => page.evaluate(() => window.scrollY), {
              timeout: 5000,
            })
            .toBeGreaterThanOrEqual(before - 2);
          expect(failures).toEqual([]);
          await captureLocator(page.locator('.f-rail'), `back-${width}.png`);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'issues a claim code from the item detail once, then forgets it',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
        {
          written,
          replies: {
            '/v1/items/item_1/claim-code': {
              status: 200,
              body: { claim_code: 'HB-9F2C-4471' },
            },
          },
        },
      );
      try {
        const action = page.getByRole('button', { name: 'Issue claim code' });
        await visible(action, 'issue claim code action');
        expect(await action.isDisabled()).toBe(false);
        await action.click();

        const sheet = page.locator('.sheet');
        await visible(sheet, 'claim code sheet');
        const first = (await sheet.innerText()).toLowerCase();
        expect(first).toContain('payment code');
        expect(first).toContain('where did you sell it?');
        expect(first).toContain('amount paid (usd)');
        expect(
          await sheet.getByLabel(/^Amount paid \(USD\)$/i).inputValue(),
        ).toBe('20');
        await sheet.getByLabel(/^Payment code$/i).fill('WX-2026-000123');
        await sheet.getByLabel(/^Where did you sell it\?$/i).fill('WeChat');
        await sheet.getByRole('button', { name: 'Generate code' }).click();

        await visible(
          sheet.getByText('HB-9F2C-4471', { exact: true }),
          'the claim code',
        );
        const issued = (await sheet.innerText()).toLowerCase();
        expect(issued).toContain('single-use');
        expect(issued).toContain('shown only once');
        expect(issued).toContain("buy page's claim form");
        expect(issued).toContain('payment code');
        expect(issued).toContain('wx-2026-000123');

        expect(written).toHaveLength(1);
        expect(written[0]).toMatchObject({
          path: '/v1/items/item_1/claim-code',
          method: 'POST',
        });
        const body = written[0]!.body as Record<string, unknown>;
        expect(body).toMatchObject({
          project_id: project.id,
          payment_code: 'WX-2026-000123',
          channel: 'WeChat',
          amount_minor: 2000,
        });
        expect(String(body.idempotency_key)).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        );
        await capture(page, 'issue-claim-code.png');

        await sheet.getByRole('button', { name: 'Copy code' }).click();
        await expect
          .poll(() => page.evaluate(() => navigator.clipboard.readText()))
          .toBe('HB-9F2C-4471');
        await visible(
          sheet.getByRole('button', { name: 'Copied' }),
          'copy confirmation',
        );

        await sheet.getByRole('button', { name: 'Close', exact: true }).click();
        await expect
          .poll(() => page.locator('.sheet').count(), {
            message: 'the claim-code sheet is dismissed',
          })
          .toBe(0);
        expect(await page.locator('.f-main').innerText()).not.toContain(
          'HB-9F2C-4471',
        );

        // Reopening starts a fresh sale and never restores the old code.
        await action.click();
        const again = page.locator('.sheet');
        await visible(again, 'reopened claim code sheet');
        expect(await again.innerText()).not.toContain('HB-9F2C-4471');
        expect(await again.innerText()).not.toContain('WX-2026-000123');
        expect(await again.getByLabel(/^Payment code$/i).inputValue()).toBe('');
        expect(
          await again.getByLabel(/^Where did you sell it\?$/i).inputValue(),
        ).toBe('');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows per-item API use and manages one item-scoped integration link',
    { timeout: 120_000 },
    async () => {
      const token = 'Abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
      const linkId = '9f2c0000-1111-4222-8333-444444444444';
      const link = `https://api.example/v1/public/integrations/${token}/claim-code`;
      const written: { path: string; method: string; body: unknown }[] = [];
      let listed: {
        id: string;
        created_at: string;
        revoked_at: string | null;
      }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
        {
          written,
          bodies: {
            '/v1/items/item_1/integration-links': () => ({
              integration_links: listed,
            }),
          },
          replies: {
            '/v1/items/item_1/integration-links': {
              status: 201,
              body: { id: linkId, link, created_at: fixtureTime },
            },
            [`/v1/integration-links/${linkId}`]: {
              status: 204,
              body: {},
            },
          },
        },
      );
      try {
        const api = page.locator('.coupons.api');
        await visible(api, 'item API section');
        const info = (await api.innerText()).toLowerCase();
        for (const text of [
          'API',
          'Item ID',
          item.id,
          'Project ID',
          project.id,
          `POST /v1/items/${item.id}/claim-code`,
          'payment_code',
          `GET /v1/public/items/${item.link_id}`,
          'No integration links for this offer.',
        ])
          expect(info, `the API section names ${text}`).toContain(
            text.toLowerCase(),
          );

        await api.getByRole('button', { name: 'New integration link' }).click();
        const sheet = page.locator('.sheet');
        await visible(sheet, 'integration link sheet');
        const confirm = (await sheet.innerText()).toLowerCase();
        expect(confirm).toContain('create a link for this item');
        expect(confirm).toContain('shown once');
        expect(confirm).toContain('revoked');
        expect(confirm).toContain(item.slug);

        listed = [{ id: linkId, created_at: fixtureTime, revoked_at: null }];
        await sheet.getByRole('button', { name: 'Create link' }).click();
        await visible(
          sheet.getByText(link, { exact: true }),
          'the integration link',
        );
        const created = (await sheet.innerText()).toLowerCase();
        expect(created).toContain('method');
        expect(created).toContain('post');
        expect(created).toContain(link.toLowerCase());
        expect(created).toContain('content-type: application/json');
        expect(created).toContain('no api token or authorization header');
        expect(created).toContain('the link is the capability');
        expect(created).toContain('shown only once');
        expect(created).toContain('carries no api token');
        expect(created).toContain('revoked');
        expect(created).toContain('optional — omit if not needed');
        expect(created).toContain('payment_code');
        expect(created).toContain('channel');
        expect(created).toContain('reusing it retries the same sale');
        expect(created).toContain('a new key is a new sale');
        expect(created).toContain('returns 200');
        expect(written).toEqual([
          {
            path: '/v1/items/item_1/integration-links',
            method: 'POST',
            body: { project_id: project.id },
          },
        ]);

        const body = integrationClaimCodeRequest.parse(
          JSON.parse(await sheet.locator('pre.request-code').innerText()),
        );
        expect(Object.keys(body)).toEqual(['idempotency_key', 'amount_minor']);
        expect(body.amount_minor).toBe(plan.price_minor);
        expect(body.idempotency_key).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
        );
        expect(created).toContain(String(plan.price_minor));

        await sheet.getByRole('button', { name: 'Copy curl' }).click();
        const curlPrefix = `curl -X POST '${link}' -H 'Content-Type: application/json' -d '`;
        await expect
          .poll(() => page.evaluate(() => navigator.clipboard.readText()))
          .toContain(curlPrefix);
        const curl = await page.evaluate(() => navigator.clipboard.readText());
        expect(curl.slice(0, curlPrefix.length)).toBe(curlPrefix);
        expect(curl.endsWith("'")).toBe(true);
        expect(curl).not.toContain('Authorization');
        expect(curl).not.toContain('payment_code');
        expect(curl).not.toContain('channel');
        expect(
          integrationClaimCodeRequest.parse(
            JSON.parse(curl.slice(curlPrefix.length, -1)),
          ),
        ).toEqual(body);
        await visible(
          sheet.getByRole('button', { name: 'Copied' }),
          'curl copy confirmation',
        );

        await sheet.getByRole('button', { name: 'Copy link' }).click();
        await expect
          .poll(() => page.evaluate(() => navigator.clipboard.readText()))
          .toBe(link);
        await visible(
          sheet.getByRole('button', { name: 'Copied' }),
          'copy confirmation',
        );
        await capture(page, 'integration-link.png');
        await sheet.getByRole('button', { name: 'Close', exact: true }).click();
        await expect.poll(() => page.locator('.sheet').count()).toBe(0);
        expect(await page.locator('.f-main').innerText()).not.toContain(token);

        const row = api.locator('.orow').first();
        await visible(row, 'integration link row');
        const rowText = (await row.innerText()).toLowerCase();
        expect(rowText).toContain('9f2c0000');
        expect(rowText).toContain('created');
        expect(rowText).toContain('revoke');

        listed = [
          {
            id: linkId,
            created_at: fixtureTime,
            revoked_at: fixtureTime,
          },
        ];
        await row.getByRole('button', { name: 'Revoke' }).click();
        await expect.poll(() => text(row)).toContain('revoked');
        expect(await api.locator('.orow').first().innerText()).not.toContain(
          token,
        );
        expect(written[1]).toEqual({
          path: `/v1/integration-links/${linkId}`,
          method: 'DELETE',
          body: null,
        });

        // A closed sheet forgets the link; it is never shown a second time.
        await api.getByRole('button', { name: 'New integration link' }).click();
        const again = page.locator('.sheet');
        await visible(again, 'reopened integration link sheet');
        expect(await again.innerText()).not.toContain(token);
        expect(
          await again.getByRole('button', { name: 'Create link' }).count(),
        ).toBe(1);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'shows the external payment code on a direct sale',
    { timeout: 120_000 },
    async () => {
      const directSale = {
        ...order,
        id: 'order_direct_sale',
        source: 'direct_sale',
        channel: 'WeChat',
        payment_code: 'WX-2026-000123',
        ticket_state: 'spent',
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
        {
          overrides: {
            '/v1/orders': [directSale],
            '/v1/claims': [],
            '/v1/entitlements': [],
          },
        },
      );
      try {
        const row = page.locator('.sale').first();
        await visible(row, 'Direct sale row');
        await row.click();
        const pane = page.locator('.f-main .pane').first();
        await visible(pane, 'Direct sale pane');
        const facts = (await pane.innerText()).toLowerCase();
        expect(facts).toContain('paid directly to you');
        expect(facts).toContain('wechat');
        expect(facts).toContain('payment code wx-2026-000123');
        expect(facts).toContain('direct sale');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'refuses the claim action up front, then shows an API refusal plainly',
    { timeout: 120_000 },
    async () => {
      const refused: [string, Record<string, unknown>][] = [
        [
          'The project is archived.',
          {
            '/v1/projects': [
              {
                ...project,
                status: 'archived',
                on_sale: {
                  on_sale: false,
                  reason_code: 'project_archived',
                  reason: 'This project is archived, so it cannot sell.',
                  fix_url: '/setup/project',
                },
              },
            ],
          },
        ],
        [
          'Publish this offer first.',
          {
            '/v1/items': [
              {
                ...item,
                stage: 'draft',
                on_sale: {
                  on_sale: false,
                  reason_code: 'offer_draft',
                  reason:
                    'This offer is a draft. Publish it before it can sell.',
                  fix_url: '/offers',
                },
                published_at: null,
              },
            ],
          },
        ],
      ];
      for (const [reason, overrides] of refused) {
        const { page, failures } = await openPage(
          browser!,
          1280,
          origin,
          '/offers/item_1',
          { overrides },
        );
        try {
          const action = page.getByRole('button', { name: 'Issue claim code' });
          await visible(action, `disabled action for "${reason}"`);
          expect(await action.isDisabled(), reason).toBe(true);
          await visible(
            page.getByText(reason, { exact: false }),
            `reason "${reason}"`,
          );
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }

      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
        {
          replies: {
            '/v1/items/item_1/claim-code': {
              status: 400,
              body: {
                code: 'invalid_request',
                message: 'item has no known display metadata',
              },
            },
          },
        },
      );
      try {
        await page.getByRole('button', { name: 'Issue claim code' }).click();
        const sheet = page.locator('.sheet');
        await visible(sheet, 'claim code sheet');
        await sheet.getByRole('button', { name: 'Generate code' }).click();
        await visible(
          sheet.getByText('item has no known display metadata', {
            exact: false,
          }),
          'the API refusal',
        );
        expect(
          await sheet
            .getByText('Could not issue a claim code', { exact: false })
            .count(),
        ).toBe(1);
        expect(failures.filter((failure) => !failure.includes('400'))).toEqual(
          [],
        );
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'switches projects and reloads on the new project without old content',
    { timeout: 120_000 },
    async () => {
      const secondProject = { ...project, id: 'project_2', name: 'Second' };
      const secondOrder = {
        ...order,
        id: 'order_2',
        project_id: secondProject.id,
        slug: 'second-offer',
      };
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
        {
          overrides: {
            '/v1/projects': [project, secondProject],
            '/v1/orders?project_id=project_2&limit=100': [secondOrder],
            '/v1/claims?project_id=project_2&limit=100': [],
            '/v1/entitlements?project_id=project_2&limit=100': [],
            '/v1/items?project_id=project_2': [],
            '/v1/connections?project_id=project_2': {
              display_name: 'Acme Studio',
              creator_connections: [],
              provider_connections: connections.provider_connections,
            },
            '/v1/audit?project_id=project_2&limit=100': [],
          },
          delaysAfterFirst: { '/v1/orders': 2000 },
        },
      );
      try {
        const chip = page.locator('.f-chip');
        const firstSale = page.locator('.sale').first();
        await visible(firstSale, 'first project sale');
        expect(await text(firstSale)).toContain('demo-item');
        expect(await text(chip)).toContain('default');

        await chip.click();
        const sheet = page.locator('.sheet');
        await visible(sheet, 'project sheet');
        expect(await sheet.locator('.orow').count()).toBe(2);
        await sheet.locator('.orow', { hasText: 'Second' }).first().click();

        await expect
          .poll(() => text(chip), { timeout: 15_000 })
          .toContain('second');
        await expect
          .poll(() => page.evaluate(() => localStorage.getItem('hb.project')), {
            timeout: 15_000,
          })
          .toBe('project_2');
        expect(
          await page.locator('.sale', { hasText: 'demo-item' }).count(),
        ).toBe(0);
        await visible(page.getByText('Reading sales…'), 'new project loading');
        await expect
          .poll(() => text(page.locator('.sale').first()), { timeout: 15_000 })
          .toContain('second-offer');
        expect(
          await page.locator('.sale', { hasText: 'demo-item' }).count(),
        ).toBe(0);

        await page.reload({ waitUntil: 'load' });
        await expect
          .poll(() => text(page.locator('.f-chip')), { timeout: 15_000 })
          .toContain('second');
        await expect
          .poll(() => text(page.locator('.sale').first()), { timeout: 15_000 })
          .toContain('second-offer');
        expect(
          await page.evaluate(() => localStorage.getItem('hb.project')),
        ).toBe('project_2');
        expect(
          await page.locator('.sale', { hasText: 'demo-item' }).count(),
        ).toBe(0);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'creates a new project, shows it, and keeps it after reload',
    { timeout: 120_000 },
    async () => {
      const createdProject = {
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
        '/sales',
        {
          written,
          bodies: {
            '/v1/projects': () =>
              written.some(
                (entry) =>
                  entry.method === 'POST' && entry.path === '/v1/projects',
              )
                ? [project, createdProject]
                : [project],
          },
          replies: {
            '/v1/projects': { status: 201, body: createdProject },
          },
          overrides: {
            '/v1/orders?project_id=project_2&limit=100': [],
            '/v1/claims?project_id=project_2&limit=100': [],
            '/v1/entitlements?project_id=project_2&limit=100': [],
            '/v1/items?project_id=project_2': [],
            '/v1/connections?project_id=project_2': {
              display_name: 'Acme Studio',
              creator_connections: [],
              provider_connections: connections.provider_connections,
            },
          },
        },
      );
      try {
        await visible(page.locator('.sale').first(), 'first project sale');
        expect(await text(page.locator('.sale').first())).toContain(
          'demo-item',
        );
        await page.locator('.f-chip').click();
        const sheet = page.locator('.sheet');
        await visible(sheet, 'project sheet');
        await sheet.getByLabel('Name', { exact: true }).fill('Second');
        await sheet.getByRole('button', { name: 'Create project' }).click();
        await expect
          .poll(() => written.at(-1), { timeout: 15_000 })
          .toMatchObject({
            path: '/v1/projects',
            method: 'POST',
            body: { name: 'Second' },
          });
        await expect
          .poll(() => text(page.locator('.f-chip')), { timeout: 15_000 })
          .toContain('second');
        await expect
          .poll(() => page.evaluate(() => localStorage.getItem('hb.project')), {
            timeout: 15_000,
          })
          .toBe('project_2');
        const empty = page.locator('.empty');
        await visible(empty, 'new project empty sales');
        expect(await text(empty)).toContain('no sales yet');
        expect(await page.locator('.sale').count()).toBe(0);

        await page.reload({ waitUntil: 'load' });
        await expect
          .poll(() => text(page.locator('.f-chip')), { timeout: 15_000 })
          .toContain('second');
        await visible(page.locator('.empty'), 'empty sales after reload');
        expect(await text(page.locator('.empty'))).toContain('no sales yet');
        expect(await page.locator('.sale').count()).toBe(0);
        expect(
          await page.evaluate(() => localStorage.getItem('hb.project')),
        ).toBe('project_2');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'folds archived projects and confirms unarchive from the project list',
    { timeout: 120_000 },
    async () => {
      const archivedProject = {
        ...project,
        id: 'project_old',
        name: 'Old',
        status: 'archived',
        on_sale: {
          on_sale: false,
          reason_code: 'project_archived',
          reason: 'This project is archived, so it cannot sell.',
          fix_url: '/setup/project',
        },
      };
      const unarchived = {
        ...archivedProject,
        status: 'sandbox',
        on_sale: {
          on_sale: false,
          reason_code: 'project_sandbox',
          reason:
            'This project is in Sandbox, so it cannot sell. Go live before selling.',
          fix_url: '/setup/project',
        },
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/sales',
        {
          written,
          bodies: {
            '/v1/projects': () =>
              written.some(
                (entry) =>
                  entry.method === 'POST' &&
                  entry.path === '/v1/projects/project_old/unarchive',
              )
                ? [project, unarchived]
                : [project, archivedProject],
          },
          replies: {
            '/v1/projects/project_old/unarchive': {
              status: 200,
              body: unarchived,
            },
          },
        },
      );
      try {
        await visible(page.locator('.sale').first(), 'live project sale');
        await page.locator('.f-chip').click();
        const sheet = page.locator('.sheet');
        await visible(sheet, 'project sheet');
        expect(await sheet.getByText('Default', { exact: true }).count()).toBe(
          1,
        );
        expect(await sheet.getByText('Old', { exact: true }).count()).toBe(0);

        const toggle = sheet.locator('.arch-toggle');
        await visible(toggle, 'archived group toggle');
        expect(await toggle.getAttribute('aria-expanded')).toBe('false');
        expect(await text(toggle)).toContain('archived');
        await toggle.click();
        expect(await toggle.getAttribute('aria-expanded')).toBe('true');

        const row = sheet.locator('.orow.archived');
        await visible(row, 'archived project row');
        expect(await text(row)).toContain('old');
        expect(await text(row)).toContain('archived ·');
        expect(await text(row)).toContain('unarchive');
        await page.mouse.move(0, 0);
        expect(
          await row.evaluate((node) => Number(getComputedStyle(node).opacity)),
        ).toBeLessThan(1);

        await row.getByRole('button', { name: 'Unarchive' }).click();
        const confirm = sheet.locator('.confirm');
        await visible(confirm, 'unarchive confirmation');
        expect(await text(confirm)).toContain('unarchive old?');
        expect(written.some((entry) => entry.path.endsWith('/unarchive'))).toBe(
          false,
        );
        await confirm.getByRole('button', { name: 'Cancel' }).click();
        await expect.poll(() => sheet.locator('.confirm').count()).toBe(0);
        expect(written.some((entry) => entry.path.endsWith('/unarchive'))).toBe(
          false,
        );

        await row.getByRole('button', { name: 'Unarchive' }).click();
        await visible(sheet.locator('.confirm'), 'unarchive confirmation');
        await sheet
          .locator('.confirm')
          .getByRole('button', { name: 'Unarchive Old' })
          .click();
        await expect
          .poll(() => written.at(-1), { timeout: 15_000 })
          .toMatchObject({
            path: '/v1/projects/project_old/unarchive',
            method: 'POST',
          });
        await expect
          .poll(() => sheet.locator('.orow.archived').count(), {
            timeout: 15_000,
          })
          .toBe(0);
        await expect
          .poll(
            () =>
              page
                .locator('[data-project-sheet-view]')
                .getAttribute('data-project-sheet-view'),
            { timeout: 15_000 },
          )
          .toBe('sandbox');
        expect(
          await page
            .locator('[data-console-view-switch]')
            .getAttribute('data-console-view'),
        ).toBe('sandbox');
        const restoredOld = sheet.locator('.orow', { hasText: 'Old' }).first();
        await visible(restoredOld, 'unarchived project row');
        expect(
          await restoredOld.getByRole('button', { name: 'Unarchive' }).count(),
        ).toBe(0);
        expect(await text(restoredOld)).toContain('sandbox');
        expect(await text(restoredOld)).toContain('open');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'serves the public guide page and raw files without sign-in or API calls',
    { timeout: 120_000 },
    async () => {
      for (const width of [390, 1280]) {
        const requests: string[] = [];
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/guide',
          { requests },
        );
        try {
          await visible(page.locator('h1'), 'guide title');
          expect(await text(page.locator('h1'))).toBe('guide');
          expect(await text(page.locator('.guide-human .doc'))).toContain(
            'post /v1/availability',
          );
          expect(await text(page.locator('.guide-human .doc'))).toContain(
            'api tokens and service secrets',
          );
          expect(
            await page.locator('.guide-human .top a[href="/guide.md"]').count(),
          ).toBe(1);
          expect(
            await page.locator('.guide-human .top a[href="/llms.txt"]').count(),
          ).toBe(1);
          expect(
            await page.locator('.guide-human .top a[href="/"]').count(),
          ).toBe(1);
          expect(requests).toEqual([]);
          expect(failures).toEqual([]);
          if (width === 1280) {
            const stickyTop = await page.evaluate(async () => {
              window.scrollTo(0, 1500);
              await new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve)),
              );
              return (
                document
                  .querySelector('.guide-human .toc')
                  ?.getBoundingClientRect().top ?? null
              );
            });
            expect(stickyTop).not.toBeNull();
            expect(stickyTop!).toBeGreaterThanOrEqual(0);
            expect(stickyTop!).toBeLessThanOrEqual(32);
          }
        } finally {
          await page.context().close();
        }
      }

      const markdown = await fetch(`${origin}/guide.md`);
      expect(markdown.status).toBe(200);
      expect(await markdown.text()).toContain('# Hummingbird guide');
      const llms = await fetch(`${origin}/llms.txt`);
      expect(llms.status).toBe(200);
      const llmsText = await llms.text();
      expect(llmsText).toContain('## For agents');
      expect(llmsText).toContain('/guide.md');
    },
  );

  it(
    'keeps sheet labels at 13px and uses the ink focus ring',
    { timeout: 120_000 },
    async () => {
      for (const width of [1280, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/sales',
        );
        try {
          await visible(page.locator('.sale').first(), 'a sale');
          if (width === 1280) {
            const ring = async (selector: string) => {
              const target = page.locator(selector).first();
              return target.evaluate((node) => {
                if (node instanceof HTMLElement)
                  node.focus({ focusVisible: true });
                const style = getComputedStyle(node);
                return {
                  visible: node.matches(':focus-visible'),
                  color: style.outlineColor,
                  width: style.outlineWidth,
                  offset: style.outlineOffset,
                };
              });
            };
            for (const selector of [
              '.f-guide',
              '.env-button',
              '.f-chip',
              '.f-messages',
              '.f-who',
              '.sale',
            ]) {
              const outline = await ring(selector);
              expect(outline, selector).toEqual({
                visible: true,
                color: 'rgb(25, 26, 27)',
                width: '2px',
                offset: '3px',
              });
            }
            for (const selector of ['.f-rail a', '.filters a']) {
              const outline = await ring(selector);
              expect(outline, selector).toEqual({
                visible: true,
                color: 'rgb(233, 225, 205)',
                width: '2px',
                offset: '3px',
              });
            }
          }
          await page
            .getByRole('link', { name: 'Account', exact: true })
            .click();
          await visible(page.locator('.srow').first(), 'account index row');
          await page.getByRole('link', { name: /^Plan/ }).click();
          const slots = page.locator('label', {
            hasText: 'Extra blocks',
          });
          await visible(slots, 'extra blocks');
          const slotsSize = await slots.evaluate((node) =>
            parseFloat(getComputedStyle(node).fontSize),
          );
          expect(slotsSize).toBeGreaterThanOrEqual(13);
          const slotsInput = page.getByLabel('Extra blocks', { exact: true });
          await visible(slotsInput, 'extra blocks input');
          const slotsInputSize = await slotsInput.evaluate((node) =>
            parseFloat(getComputedStyle(node).fontSize),
          );
          expect(slotsInputSize).toBeGreaterThanOrEqual(13);
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }

        const offer = await openPage(browser!, width, origin, '/offers/item_1');
        try {
          await visible(
            offer.page.locator('.o-name, .head h2').first(),
            'offer',
          );
          // Wait for the loaded offer: the loading head's trail is swapped
          // out, and reading the old link gives empty outline styles.
          await visible(offer.page.locator('.counts'), 'offer counts');
          if (width === 1280) {
            const trailTarget = offer.page.locator('.trail a').first();
            const trail = await trailTarget.evaluate((node) => {
              if (node instanceof HTMLElement)
                node.focus({ focusVisible: true });
              const style = getComputedStyle(node);
              return {
                color: style.outlineColor,
                width: style.outlineWidth,
                offset: style.outlineOffset,
              };
            });
            expect(trail).toEqual({
              color: 'rgb(25, 26, 27)',
              width: '2px',
              offset: '3px',
            });
            const countsTarget = offer.page.locator('.counts');
            const counts = await countsTarget.evaluate((node) => {
              if (node instanceof HTMLElement)
                node.focus({ focusVisible: true });
              const style = getComputedStyle(node);
              return {
                color: style.outlineColor,
                width: style.outlineWidth,
                offset: style.outlineOffset,
              };
            });
            expect(counts).toEqual({
              color: 'rgb(233, 225, 205)',
              width: '2px',
              offset: '3px',
            });
          }
          await offer.page
            .getByRole('link', { name: 'Edit', exact: true })
            .click();
          const mediaLabel = offer.page.locator('.field label', {
            hasText: 'Cover image link',
          });
          await visible(mediaLabel, 'media label');
          const labelSize = await mediaLabel.evaluate((node) =>
            parseFloat(getComputedStyle(node).fontSize),
          );
          expect(labelSize).toBeGreaterThanOrEqual(13);
          await offer.page
            .getByRole('button', {
              name: 'About Cover image link',
              exact: true,
            })
            .click();
          const hint = offer.page.getByRole('dialog', {
            name: 'Cover image link',
            exact: true,
          });
          await visible(hint, 'media help');
          const hintSize = await hint.evaluate((node) =>
            parseFloat(getComputedStyle(node).fontSize),
          );
          expect(hintSize).toBeGreaterThanOrEqual(13);
          expect(offer.failures).toEqual([]);
        } finally {
          await offer.page.context().close();
        }
      }
    },
  );

  it(
    'uses the 3px ink focus ring on marketplace theme cards and accent chips',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/project/marketplace',
      );
      try {
        for (const selector of ['.mk-theme-card', '.mk-accent-chip']) {
          const control = page.locator(selector).first();
          await visible(control, selector);
          const ring = await control.evaluate((label) => {
            const input = label.querySelector('input');
            if (input instanceof HTMLInputElement)
              input.focus({ focusVisible: true });
            const style = getComputedStyle(label);
            return {
              focusVisible: input?.matches(':focus-visible') ?? false,
              within: label.matches(':focus-within'),
              style: style.outlineStyle,
              color: style.outlineColor,
              width: style.outlineWidth,
              offset: style.outlineOffset,
            };
          });
          expect(ring, selector).toEqual({
            focusVisible: true,
            within: true,
            style: 'solid',
            color: 'rgb(25, 26, 27)',
            width: '2px',
            offset: '3px',
          });
        }
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'lays out the Setup Project mode page with edge padding, spaced badges and a paused notice',
    { timeout: 120_000 },
    async () => {
      const paused = {
        ...project,
        on_sale: {
          on_sale: false,
          reason_code: 'plan_unpaid',
          reason: 'The plan is unpaid.',
          fix_url: '/setup/project',
        },
      };
      for (const width of [1280, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/setup/mode',
          { overrides: { '/v1/projects': [paused] } },
        );
        try {
          const section = page.locator('[data-project-mode]');
          await visible(section, `${width}px Project mode page`);
          await expectTrail(
            page,
            'Back · Setup / Project mode',
            `${width}px Project mode`,
            { back: 'disabled', parentHref: '/setup' },
          );
          const pausedNotice = section.locator('[data-paused-notice]');
          await visible(pausedNotice, `${width}px paused notice`);
          expect(
            (await text(section.locator('.project-mode-top')))
              .replace(/\s+/g, ' ')
              .trim(),
          ).toBe('live switch to sandbox');
          const onSaleText = await text(section.locator('[data-on-sale]'));
          expect(onSaleText).toContain('not selling — the plan is unpaid.');
          expect(await text(pausedNotice)).toContain(
            'selling is paused — the plan is unpaid.',
          );
          const layout = await section.evaluate((node) => {
            const box = (selector: string) => {
              const element = node.querySelector(selector);
              if (!element) return null;
              const rect = element.getBoundingClientRect();
              return {
                left: rect.left,
                right: rect.right,
                top: rect.top,
                bottom: rect.bottom,
              };
            };
            const rect = node.getBoundingClientRect();
            const parent = node.parentElement!.getBoundingClientRect();
            return {
              paddingLeft: parseFloat(getComputedStyle(node).paddingLeft),
              left: rect.left,
              right: rect.right,
              mainLeft: parent.left,
              value: box('.v')!,
              badge: box('[data-status-badge]')!,
              switchControl: box('[data-mode-switch-button]')!,
              onSale: box('[data-on-sale]')!,
              paused: box('[data-paused-notice]')!,
            };
          });
          const pad = width === 1280 ? 32 : 16;
          expect(layout.paddingLeft, `${width}px section padding`).toBe(pad);
          expect(layout.left, `${width}px section fills main`).toBeCloseTo(
            layout.mainLeft,
            1,
          );
          expect(layout.badge.left, `${width}px badge inset`).toBeCloseTo(
            layout.value.left,
            1,
          );
          expect(layout.onSale.left, `${width}px on-sale inset`).toBeCloseTo(
            layout.value.left,
            1,
          );
          expect(layout.paused.left, `${width}px paused inset`).toBeCloseTo(
            layout.value.left,
            1,
          );
          expect(
            layout.switchControl.left - layout.badge.right,
            `${width}px status badge and switch have a gap`,
          ).toBeGreaterThanOrEqual(8);
          expect(
            Math.abs(layout.switchControl.top - layout.badge.top),
            `${width}px status badge and switch share a row`,
          ).toBeLessThanOrEqual(8);
          expect(
            layout.onSale.top,
            `${width}px on-sale line sits below the badges`,
          ).toBeGreaterThan(layout.badge.bottom);
          expect(
            layout.paused.top,
            `${width}px paused notice sits below the on-sale line`,
          ).toBeGreaterThan(layout.onSale.bottom);
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
          ).toBeLessThanOrEqual(1);
          await captureLocator(section, `project-mode-${width}.png`);
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'keeps the gallery Remove button on one line in the offer editor',
    { timeout: 120_000 },
    async () => {
      const galleryItem = {
        ...item,
        gallery_urls: [
          'https://img.example/tide.svg',
          'https://img.example/grove.svg',
        ],
      };
      for (const width of [1280, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/offers/item_1',
          { overrides: { '/v1/items': [galleryItem] } },
        );
        try {
          await visible(
            page.getByRole('heading', { level: 2, name: 'demo-item' }),
            `${width}px offer heading`,
          );
          await page.getByRole('link', { name: 'Edit', exact: true }).click();
          const sheet = page.locator('.sheet.wide');
          await visible(sheet, `${width}px edit sheet`);
          const rows = sheet.locator('.gallery-row');
          expect(await rows.count(), `${width}px gallery rows`).toBe(2);
          for (let index = 0; index < 2; index += 1) {
            const row = rows.nth(index);
            await visible(row, `${width}px gallery row ${index + 1}`);
            const metrics = await row.evaluate((node) => {
              const input = node.querySelector('input')!;
              const button = node.querySelector('button')!;
              const inputRect = input.getBoundingClientRect();
              const buttonRect = button.getBoundingClientRect();
              const rowRect = node.getBoundingClientRect();
              const range = document.createRange();
              range.selectNodeContents(button);
              const lines = Array.from(range.getClientRects()).filter(
                (rect) => rect.width > 0 && rect.height > 0,
              );
              const style = getComputedStyle(button);
              return {
                inputRight: inputRect.right,
                inputMid: inputRect.top + inputRect.height / 2,
                buttonLeft: buttonRect.left,
                buttonRight: buttonRect.right,
                buttonMid: buttonRect.top + buttonRect.height / 2,
                buttonHeight: buttonRect.height,
                rowRight: rowRect.right,
                lines: lines.length,
                lineHeight: Math.max(...lines.map((rect) => rect.height)),
                whiteSpace: style.whiteSpace,
                overflowWrap: style.overflowWrap,
              };
            });
            expect(metrics.whiteSpace, `${width}px Remove is nowrap`).toBe(
              'nowrap',
            );
            expect(
              metrics.overflowWrap,
              `${width}px Remove can break nowhere`,
            ).toBe('normal');
            expect(metrics.lines, `${width}px Remove stays on one line`).toBe(
              1,
            );
            expect(
              metrics.lineHeight,
              `${width}px Remove text is one line tall`,
            ).toBeLessThan(30);
            expect(
              metrics.buttonHeight,
              `${width}px Remove button contains its line`,
            ).toBeGreaterThanOrEqual(metrics.lineHeight);
            expect(
              metrics.buttonLeft,
              `${width}px Remove follows the input`,
            ).toBeGreaterThanOrEqual(metrics.inputRight);
            expect(
              Math.abs(metrics.inputMid - metrics.buttonMid),
              `${width}px Remove aligns with the input`,
            ).toBeLessThanOrEqual(2);
            expect(
              metrics.buttonRight,
              `${width}px Remove stays inside the row`,
            ).toBeLessThanOrEqual(metrics.rowRight + 1);
          }
          await captureLocator(sheet, `edit-gallery-${width}.png`);
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'centres open page-level sheets in the viewport on a long page',
    { timeout: 120_000 },
    async () => {
      const manyCoupons = Array.from({ length: 30 }, (_, index) => ({
        ...coupon,
        id: `coupon_${index}`,
        code: `SAVE${index}`,
      }));
      const longOrders = Array.from({ length: 40 }, (_, index) => ({
        ...order,
        id: `order_${index + 10}`,
        created_at: new Date(
          Date.parse(fixtureTime) - index * 3_600_000,
        ).toISOString(),
      }));
      for (const width of [1280, 390]) {
        const height = width === 390 ? 844 : 900;
        const cases: {
          name: string;
          path: string;
          overrides: Record<string, unknown>;
          ready: (page: Page) => Promise<void>;
          arrange?: (page: Page) => Promise<void>;
          scrolled?: boolean;
          open: (page: Page) => Promise<void>;
          sheet: (page: Page) => Locator;
        }[] = [
          {
            name: 'offer edit',
            path: '/offers/item_1',
            overrides: { '/v1/coupons': { coupons: manyCoupons } },
            ready: (page) =>
              visible(
                page.getByRole('heading', { level: 2, name: 'demo-item' }),
                `${width}px offer heading`,
              ),
            open: (page) =>
              page.getByRole('link', { name: 'Edit', exact: true }).click(),
            sheet: (page) => page.locator('.sheet.wide'),
          },
          {
            name: 'direct sale',
            path: '/offers/item_1',
            overrides: { '/v1/orders': longOrders },
            ready: async (page) => {
              await visible(
                page.getByRole('heading', { level: 2, name: 'demo-item' }),
                `${width}px offer heading`,
              );
              await page.locator('.f-rail a', { hasText: 'Sales' }).click();
              await visible(page.locator('.sale').first(), `${width}px sales`);
            },
            arrange: async (page) => {
              await page.evaluate(() =>
                window.scrollTo(0, document.documentElement.scrollHeight),
              );
            },
            scrolled: true,
            open: (page) =>
              page
                .getByText('Record a Direct sale')
                .evaluate((node) => (node as HTMLElement).click()),
            sheet: (page) => page.locator('.sheet'),
          },
        ];
        for (const entry of cases) {
          const label = `${width}px ${entry.name}`;
          const { page, failures } = await openPage(
            browser!,
            width,
            origin,
            entry.path,
            { overrides: entry.overrides },
          );
          try {
            await entry.ready(page);
            await entry.arrange?.(page);
            expect(
              await page.evaluate(() => document.documentElement.scrollHeight),
              `${label}: page is longer than the viewport`,
            ).toBeGreaterThan(height);
            await entry.open(page);
            const sheet = entry.sheet(page);
            await visible(sheet, `${label} sheet`);
            if (entry.scrolled) {
              expect(
                await page.evaluate(() => window.scrollY),
                `${label}: sheet opens over a scrolled page`,
              ).toBeGreaterThan(0);
            }
            const geometry = await page.evaluate(() => {
              const layerNode = document.querySelector('.sheetlayer')!;
              const layer = layerNode.getBoundingClientRect();
              const dialog = document
                .querySelector('.sheet')!
                .getBoundingClientRect();
              return {
                layer: {
                  left: layer.left,
                  right: layer.right,
                  top: layer.top,
                  bottom: layer.bottom,
                  scrollHeight: layerNode.scrollHeight,
                  clientHeight: layerNode.clientHeight,
                },
                sheet: {
                  left: dialog.left,
                  right: dialog.right,
                  top: dialog.top,
                  bottom: dialog.bottom,
                  height: dialog.height,
                },
                height: innerHeight,
                width: innerWidth,
              };
            });
            expect(geometry.layer.left, `${label}: layer covers left`).toBe(0);
            expect(geometry.layer.top, `${label}: layer covers top`).toBe(0);
            expect(geometry.layer.right, `${label}: layer covers right`).toBe(
              geometry.width,
            );
            expect(geometry.layer.bottom, `${label}: layer covers bottom`).toBe(
              geometry.height,
            );
            expect(
              geometry.sheet.left,
              `${label}: sheet stays inside the left edge`,
            ).toBeGreaterThanOrEqual(0);
            expect(
              geometry.sheet.right,
              `${label}: sheet stays inside the right edge`,
            ).toBeLessThanOrEqual(geometry.width + 1);
            expect(
              geometry.sheet.top,
              `${label}: sheet top is in the viewport`,
            ).toBeGreaterThanOrEqual(0);
            expect(
              geometry.sheet.top,
              `${label}: sheet starts near the viewport top when tall`,
            ).toBeLessThan(geometry.height / 2);
            const centerX = (geometry.sheet.left + geometry.sheet.right) / 2;
            expect(
              Math.abs(centerX - geometry.width / 2),
              `${label}: sheet is centred across the viewport`,
            ).toBeLessThanOrEqual(2);
            if (geometry.sheet.height <= geometry.height) {
              expect(
                geometry.sheet.bottom,
                `${label}: sheet bottom is in the viewport`,
              ).toBeLessThanOrEqual(geometry.height + 1);
              const centerY = (geometry.sheet.top + geometry.sheet.bottom) / 2;
              expect(
                Math.abs(centerY - geometry.height / 2),
                `${label}: sheet is centred down the viewport`,
              ).toBeLessThanOrEqual(2);
            } else {
              expect(
                geometry.layer.clientHeight,
                `${label}: layer matches the viewport height`,
              ).toBe(geometry.height);
              expect(
                geometry.layer.scrollHeight,
                `${label}: tall sheet stays scrollable inside the layer`,
              ).toBeGreaterThanOrEqual(
                geometry.sheet.bottom - geometry.layer.top,
              );
            }
            const coverage = await page.evaluate(() => {
              const sheetNode = document.querySelector('.sheet')!;
              const sheetRect = sheetNode.getBoundingClientRect();
              const rail = document.querySelector('.f-rail')!;
              const railHits: string[] = [];
              for (const item of Array.from(
                rail.querySelectorAll('button, a'),
              )) {
                const rect = item.getBoundingClientRect();
                const left = Math.max(rect.left, sheetRect.left);
                const right = Math.min(rect.right, sheetRect.right);
                const top = Math.max(rect.top, sheetRect.top);
                const bottom = Math.min(rect.bottom, sheetRect.bottom);
                if (right <= left || bottom <= top) continue;
                const probes = [
                  [(left + right) / 2, (top + bottom) / 2],
                  [left + 1, top + 1],
                  [right - 1, bottom - 1],
                ];
                for (const [x, y] of probes) {
                  const hit = document.elementFromPoint(x!, y!);
                  if (hit?.closest('.f-rail')) {
                    railHits.push(
                      `${item.textContent?.trim() ?? ''} at ${x},${y}`,
                    );
                  }
                }
              }
              const title = sheetNode.querySelector('.sname')!;
              const titleRect = title.getBoundingClientRect();
              const titleHit = document.elementFromPoint(
                titleRect.left + 2,
                titleRect.top + Math.min(titleRect.height / 2, 10),
              );
              return {
                railVisibility: getComputedStyle(rail).visibility,
                railHits,
                titleInsideSheet: titleHit?.closest('.sheet') === sheetNode,
              };
            });
            expect(
              coverage.railHits,
              `${label}: rail never paints over the sheet`,
            ).toEqual([]);
            expect(
              coverage.railVisibility,
              `${label}: rail stays visible under a page sheet`,
            ).toBe('visible');
            expect(
              coverage.titleInsideSheet,
              `${label}: sheet content receives hits inside the sheet`,
            ).toBe(true);
            const back = sheet.getByRole('button', { name: 'Back' });
            await visible(back, `${label} Back control`);
            const backBox = await back.boundingBox();
            expect(backBox, `${label}: Back has a box`).not.toBeNull();
            expect(
              backBox!.y,
              `${label}: Back stays inside the viewport top`,
            ).toBeGreaterThanOrEqual(0);
            expect(
              backBox!.y + backBox!.height,
              `${label}: Back stays inside the viewport bottom`,
            ).toBeLessThanOrEqual(height + 1);
            expect(
              backBox!.x,
              `${label}: Back stays inside the viewport left`,
            ).toBeGreaterThanOrEqual(0);
            expect(
              backBox!.x + backBox!.width,
              `${label}: Back stays inside the viewport right`,
            ).toBeLessThanOrEqual(width + 1);
            const backHit = await back.evaluate((node) => {
              const rect = node.getBoundingClientRect();
              const hit = document.elementFromPoint(
                rect.left + rect.width / 2,
                rect.top + rect.height / 2,
              );
              return hit === node || Boolean(hit && node.contains(hit));
            });
            expect(backHit, `${label}: Back receives clicks in view`).toBe(
              true,
            );
            if (entry.name === 'direct sale') {
              expect(
                await back.isEnabled(),
                `${label}: Back is enabled after navigating to Sales`,
              ).toBe(true);
              await back.click();
              await expect
                .poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
                .toBe('/offers/item_1');
              await visible(
                page.getByRole('heading', { level: 2, name: 'demo-item' }),
                `${label}: Back returns to the offer`,
              );
            }
            expect(failures).toEqual([]);
          } finally {
            await page.context().close();
          }
        }
      }
    },
  );

  it(
    'keeps the rail visible while Edit service opens in place',
    { timeout: 120_000 },
    async () => {
      for (const width of [1280, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/setup/your-service/services',
        );
        try {
          const row = page
            .locator('.sect')
            .filter({ hasText: 'Credit lookup' });
          await visible(row, `${width}px service row`);
          await row.getByRole('button', { name: 'Edit' }).click();
          expect(
            await page.locator('.sheet').count(),
            `${width}px no edit service sheet`,
          ).toBe(0);
          const form = page
            .locator('form.sect')
            .filter({ hasText: 'Credit lookup' });
          await visible(form, `${width}px inline edit service form`);
          await visible(
            form.getByLabel('Name', { exact: true }),
            `${width}px edit service Name field`,
          );

          await page.evaluate(() => window.scrollTo(0, 0));
          const rail = await page.evaluate(() => {
            const nav = document.querySelector('.f-rail')!;
            const navStyle = getComputedStyle(nav);
            const navBox = nav.getBoundingClientRect();
            const links = Array.from(nav.querySelectorAll('a')).map((link) => {
              const style = getComputedStyle(link);
              const box = link.getBoundingClientRect();
              return {
                visibility: style.visibility,
                width: box.width,
                height: box.height,
              };
            });
            const first = nav.querySelector('a')!.getBoundingClientRect();
            const hit = document.elementFromPoint(
              first.left + first.width / 2,
              first.top + first.height / 2,
            );
            return {
              visibility: navStyle.visibility,
              width: navBox.width,
              height: navBox.height,
              links,
              hitInRail: Boolean(hit?.closest('.f-rail')),
              hitInLayer: Boolean(hit?.closest('.sheetlayer')),
            };
          });
          expect(rail.visibility, `${width}px rail is visible`).toBe('visible');
          expect(rail.width, `${width}px rail keeps its width`).toBeGreaterThan(
            0,
          );
          expect(
            rail.height,
            `${width}px rail keeps its height`,
          ).toBeGreaterThan(0);
          expect(
            rail.links.every(
              (link) =>
                link.visibility === 'visible' &&
                link.width > 0 &&
                link.height > 0,
            ),
            `${width}px rail links are visible`,
          ).toBe(true);
          expect(rail.hitInRail, `${width}px rail stays hit-testable`).toBe(
            true,
          );
          expect(
            rail.hitInLayer,
            `${width}px no sheet layer covers the rail`,
          ).toBe(false);
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'centres the Switch project sheet in the viewport with room for long names',
    { timeout: 120_000 },
    async () => {
      const longName = 'STG-FIXTURE-MXLUQBHK';
      const longProject = {
        ...project,
        id: 'project_2',
        name: longName,
      };
      for (const width of [1440, 390]) {
        const height = width === 390 ? 844 : 900;
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/sales',
          { overrides: { '/v1/projects': [project, longProject] } },
        );
        try {
          await visible(page.locator('.sale').first(), `${width}px sales`);
          await page.locator('.f-chip').click();
          const sheet = page.locator('.sheet');
          await visible(sheet, `${width}px project sheet`);
          expect(
            await sheet.evaluate((node) => node.classList.contains('wide')),
            `${width}px project sheet is wide`,
          ).toBe(true);
          const geometry = await page.evaluate(() => {
            const layer = document
              .querySelector('.sheetlayer')!
              .getBoundingClientRect();
            const dialog = document
              .querySelector('.sheet')!
              .getBoundingClientRect();
            return {
              layer: {
                left: layer.left,
                right: layer.right,
                top: layer.top,
                bottom: layer.bottom,
              },
              sheet: {
                left: dialog.left,
                right: dialog.right,
                top: dialog.top,
                bottom: dialog.bottom,
                width: dialog.width,
              },
              viewport: { width: innerWidth, height: innerHeight },
            };
          });
          const sheetCenterX = (geometry.sheet.left + geometry.sheet.right) / 2;
          const sheetCenterY = (geometry.sheet.top + geometry.sheet.bottom) / 2;
          expect(
            Math.abs(
              sheetCenterX - (geometry.layer.left + geometry.layer.right) / 2,
            ),
            `${width}px sheet is centred across the viewport`,
          ).toBeLessThanOrEqual(2);
          expect(
            Math.abs(
              sheetCenterY - (geometry.layer.top + geometry.layer.bottom) / 2,
            ),
            `${width}px sheet is centred down the viewport`,
          ).toBeLessThanOrEqual(2);
          expect(
            geometry.layer.left,
            `${width}px layer covers the viewport from the left`,
          ).toBe(0);
          expect(
            geometry.layer.top,
            `${width}px layer covers the viewport from the top`,
          ).toBe(0);
          expect(geometry.layer.right).toBe(geometry.viewport.width);
          expect(geometry.layer.bottom).toBe(geometry.viewport.height);
          expect(
            geometry.sheet.width,
            `${width}px sheet is wide enough`,
          ).toBeGreaterThan(width === 1440 ? 700 : 300);
          expect(geometry.sheet.width).toBeLessThanOrEqual(width);
          expect(geometry.sheet.left).toBeGreaterThanOrEqual(0);
          expect(geometry.sheet.right).toBeLessThanOrEqual(width + 1);
          expect(geometry.sheet.top).toBeGreaterThanOrEqual(0);
          expect(geometry.sheet.bottom).toBeLessThanOrEqual(height + 1);

          const name = sheet
            .locator('.orow', { hasText: longName })
            .first()
            .locator('.n')
            .first();
          await visible(name, `${width}px long project name`);
          expect(await text(name)).toBe(longName.toLowerCase());
          const nameLines = await name.evaluate((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return Array.from(range.getClientRects()).filter(
              (rect) => rect.width > 0 && rect.height > 0,
            ).length;
          });
          expect(
            nameLines,
            `${width}px long project name stays on one line`,
          ).toBe(1);
          await captureLocator(sheet, `switch-project-${width}.png`);
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'returns from an offer to the list through the trail Back, breadcrumb and Offers rail',
    { timeout: 120_000 },
    async () => {
      for (const width of [1280, 390]) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/offers/item_1',
        );
        try {
          await visible(
            page.getByRole('heading', { level: 2, name: 'demo-item' }),
            `${width}px offer heading`,
          );
          const trail = page.locator('.trail.offer-trail');
          await visible(trail, `${width}px offer trail`);
          expect(
            (await trail.innerText()).replace(/\s+/g, ' ').trim().toLowerCase(),
            `${width}px trail strings`,
          ).toBe('back · offers / demo-item');
          expect(
            await trail.locator('button').count(),
            `${width}px trail has one Back button`,
          ).toBe(1);
          expect(
            await trail.locator('button svg').count(),
            `${width}px Back has a back arrow`,
          ).toBe(1);
          expect(
            (await trail.locator('a').innerText()).toLowerCase(),
            `${width}px trail Offers link`,
          ).toBe('offers');
          expect(
            await page.locator('.f-rail button').count(),
            `${width}px rail has no Back button`,
          ).toBe(0);

          const back = trail.getByRole('button', { name: 'Back' });
          await visible(back, `${width}px trail Back`);
          expect(
            await back.isDisabled(),
            `${width}px Back is disabled on the first page`,
          ).toBe(true);
          const backDisabled = await back.evaluate((node) => {
            const style = getComputedStyle(node);
            return {
              color: style.color,
              cursor: style.cursor,
              decoration: style.textDecorationLine,
              background: style.backgroundColor,
              border: style.borderTopWidth,
            };
          });
          expect(backDisabled.color, `${width}px disabled Back tone`).toBe(
            'rgba(25, 26, 27, 0.55)',
          );
          expect(backDisabled.cursor, `${width}px disabled Back cursor`).toBe(
            'not-allowed',
          );
          expect(
            backDisabled.decoration,
            `${width}px Back has no permanent underline`,
          ).toBe('none');
          expect(
            backDisabled.background,
            `${width}px Back has no background`,
          ).toBe('rgba(0, 0, 0, 0)');
          expect(backDisabled.border, `${width}px Back has no border`).toBe(
            '0px',
          );

          const look = async (selector: string) =>
            page.locator(selector).evaluate((node) => {
              const style = getComputedStyle(node);
              return {
                color: style.color,
                weight: style.fontWeight,
                size: style.fontSize,
                lineHeight: style.lineHeight,
                spacing: style.letterSpacing,
                decoration: style.textDecorationLine,
                family: style.fontFamily,
              };
            });
          const offers = trail.locator('a').first();
          const offersLook = await offers.evaluate((node) => {
            const rect = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            const hits = (y: number) =>
              document.elementFromPoint(rect.left + rect.width / 2, y) === node;
            return {
              color: style.color,
              weight: style.fontWeight,
              size: style.fontSize,
              decoration: style.textDecorationLine,
              cursor: style.cursor,
              center: hits(rect.top + rect.height / 2),
              lower: hits(rect.bottom - 1),
            };
          });
          expect(offersLook.color, `${width}px clickable Offers ink`).toBe(
            'rgb(25, 26, 27)',
          );
          expect(offersLook.weight, `${width}px Offers weight`).toBe('600');
          expect(offersLook.size, `${width}px Offers size`).toBe('13px');
          expect(
            offersLook.decoration,
            `${width}px trail link has no permanent underline`,
          ).toBe('none');
          expect(offersLook.cursor, `${width}px trail link cursor`).toBe(
            'pointer',
          );
          expect(
            offersLook.center,
            `${width}px trail link receives the click`,
          ).toBe(true);
          expect(
            offersLook.lower,
            `${width}px trail link bottom receives the click`,
          ).toBe(true);
          const slugLook = await look('.trail.offer-trail .now');
          expect(slugLook.color, `${width}px current slug tone`).toBe(
            'rgb(25, 26, 27)',
          );
          expect(slugLook.weight, `${width}px current slug weight`).toBe('600');
          expect(slugLook.size, `${width}px current slug size`).toBe('13px');
          expect(slugLook.spacing, `${width}px current slug spacing`).toBe(
            '1.3px',
          );
          for (const selector of [
            '.trail.offer-trail .dot',
            '.trail.offer-trail .sep',
          ]) {
            expect(
              (await look(selector)).color,
              `${width}px ${selector} tone`,
            ).toBe('rgba(25, 26, 27, 0.42)');
          }
          const layout = await trail.evaluate((node) => {
            const style = getComputedStyle(node);
            return {
              gap: style.gap,
              alignItems: style.alignItems,
              height: node.getBoundingClientRect().height,
              titleTop: node
                .parentElement!.querySelector('h2')!
                .getBoundingClientRect().top,
              trailBottom: node.getBoundingClientRect().bottom,
            };
          });
          expect(layout.gap, `${width}px trail gap`).toBe('8px');
          expect(layout.alignItems, `${width}px trail align`).toBe('center');
          expect(
            layout.titleTop,
            `${width}px trail sits above the title`,
          ).toBeGreaterThanOrEqual(layout.trailBottom);

          await offers.hover();
          await expect
            .poll(() =>
              offers.evaluate(
                (node) => getComputedStyle(node).textDecorationLine,
              ),
            )
            .toContain('underline');
          await captureLocator(
            page.locator('.head'),
            `offer-trail-${width}.png`,
          );
          await offers.click();
          await expect
            .poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
            .toBe('/offers');
          await visible(
            page.getByRole('heading', { level: 2, name: 'Offers' }),
            `${width}px offers list`,
          );

          await page.locator('.orow').first().click();
          await visible(
            page.getByRole('heading', { level: 2, name: 'demo-item' }),
            `${width}px offer from list`,
          );
          const trailBack = page
            .locator('.trail.offer-trail')
            .getByRole('button', { name: 'Back' });
          await visible(trailBack, `${width}px enabled Back`);
          expect(
            await trailBack.isEnabled(),
            `${width}px Back is enabled after navigation`,
          ).toBe(true);
          const backEnabled = await trailBack.evaluate((node) => {
            if (node instanceof HTMLElement) node.focus({ focusVisible: true });
            const style = getComputedStyle(node);
            return {
              color: style.color,
              weight: style.fontWeight,
              decoration: style.textDecorationLine,
              cursor: style.cursor,
              outlineColor: style.outlineColor,
              outlineWidth: style.outlineWidth,
            };
          });
          expect(backEnabled.color, `${width}px enabled Back ink`).toBe(
            'rgb(25, 26, 27)',
          );
          expect(backEnabled.weight, `${width}px enabled Back weight`).toBe(
            '600',
          );
          expect(
            backEnabled.decoration,
            `${width}px enabled Back has no permanent underline`,
          ).toBe('none');
          expect(backEnabled.cursor, `${width}px enabled Back cursor`).toBe(
            'pointer',
          );
          expect(backEnabled.outlineColor, `${width}px Back focus ring`).toBe(
            'rgb(25, 26, 27)',
          );
          expect(backEnabled.outlineWidth, `${width}px Back focus ring`).toBe(
            '2px',
          );
          await trailBack.click();
          await expect
            .poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
            .toBe('/offers');
          await visible(
            page.getByRole('heading', { level: 2, name: 'Offers' }),
            `${width}px offers list from Back`,
          );

          await page.locator('.orow').first().click();
          await visible(
            page.getByRole('heading', { level: 2, name: 'demo-item' }),
            `${width}px offer from list again`,
          );
          const railOffers = page.locator('.f-rail a', { hasText: 'Offers' });
          await visible(railOffers, `${width}px Offers rail link`);
          expect(await railOffers.getAttribute('class')).toContain('on');
          expect(await railOffers.getAttribute('href')).toBe('/offers');
          await captureLocator(
            page.locator('.f-rail'),
            `offer-rail-${width}.png`,
          );
          expect(
            await railOffers.evaluate((node) => getComputedStyle(node).cursor),
          ).toBe('pointer');
          const rest = await railOffers.evaluate(
            (node) => getComputedStyle(node).backgroundColor,
          );
          await railOffers.hover();
          await expect
            .poll(() =>
              railOffers.evaluate(
                (node) => getComputedStyle(node).backgroundColor,
              ),
            )
            .not.toBe(rest);
          await railOffers.click();
          await expect
            .poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
            .toBe('/offers');
          await visible(
            page.getByRole('heading', { level: 2, name: 'Offers' }),
            `${width}px offers list from rail`,
          );
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'quiet explanations stay closed until asked, stay in the frame, and open one at a time',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/setup/your-service/endpoint',
      );
      try {
        await page.setViewportSize({ width: 1280, height: 1100 });
        const urlHelp = page.getByRole('button', {
          name: 'About Creator endpoint URL',
          exact: true,
        });
        await visible(urlHelp, 'Creator endpoint URL quiet help mark');
        expect(await page.locator('.qhelp-pop').count()).toBe(0);
        expect(
          await page
            .getByText('Each offer also picks one service for the buyer', {
              exact: false,
            })
            .count(),
        ).toBe(0);
        expect(
          await page
            .getByText('Hummingbird sends this secret as', { exact: false })
            .count(),
        ).toBe(0);
        expect(
          await page
            .getByText('Saving asks your service for availability first', {
              exact: false,
            })
            .count(),
        ).toBeGreaterThan(0);
        const secretHelp = page.getByRole('button', {
          name: 'About Service secret',
          exact: true,
        });
        await visible(secretHelp, 'Service secret quiet help mark');

        const closed = await urlHelp.evaluate((node) => {
          const button = node.getBoundingClientRect();
          const markNode = node.querySelector('.quiet-help-mark')!;
          const markRect = markNode.getBoundingClientRect();
          const style = getComputedStyle(markNode);
          const after = getComputedStyle(node, '::after');
          return {
            color: style.color,
            background: style.backgroundColor,
            border: style.borderTopWidth,
            raised: markRect.top < button.top,
            markCenter: markRect.top + markRect.height / 2,
            buttonCenter: button.top + button.height / 2,
            hitWidth: after.width,
            hitTop: after.top,
          };
        });
        expect(closed.color).toBe('rgb(242, 107, 33)');
        expect(closed.background).toBe('rgba(0, 0, 0, 0)');
        expect(closed.border).toBe('0px');
        expect(closed.raised).toBe(false);
        expect(
          Math.abs(closed.markCenter - closed.buttonCenter),
        ).toBeLessThanOrEqual(2);
        expect(closed.hitWidth).toBe('44px');
        expect(closed.hitTop).toBe('0px');

        const buttonBox = await urlHelp.boundingBox();
        expect(buttonBox).not.toBeNull();
        await page.mouse.click(
          buttonBox!.x + buttonBox!.width + 18,
          buttonBox!.y + buttonBox!.height / 2,
        );
        const pop = page.getByRole('dialog', {
          name: 'Creator endpoint URL',
          exact: true,
        });
        await visible(pop, 'Creator endpoint URL popover');
        expect(await urlHelp.getAttribute('aria-expanded')).toBe('true');
        expect(await page.locator('.qhelp-pop').count()).toBe(1);
        expect(await text(pop)).toContain(
          "every offer in this project uses it. each offer also picks one service for the buyer's use link.",
        );
        const popMetrics = await pop.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          const style = getComputedStyle(node);
          const titleNode = node.querySelector('.qhelp-title')!;
          const titleStyle = getComputedStyle(titleNode);
          const markNode = document.querySelector(
            '[aria-label="About Creator endpoint URL"] .quiet-help-mark',
          )!;
          const arrowNode = node.querySelector('.qhelp-arrow')!;
          const markRect = markNode.getBoundingClientRect();
          const arrowRect = arrowNode.getBoundingClientRect();
          return {
            top: rect.top,
            left: rect.left,
            right: rect.right,
            bottom: rect.bottom,
            background: style.backgroundColor,
            border: style.borderTopWidth + ' ' + style.borderTopColor,
            radius: style.borderTopLeftRadius,
            shadow: style.boxShadow,
            fontSize: parseFloat(style.fontSize),
            titleSize: parseFloat(titleStyle.fontSize),
            titleTransform: titleStyle.textTransform,
            markBackground: getComputedStyle(markNode).backgroundColor,
            markColor: getComputedStyle(markNode).color,
            arrowCenter: arrowRect.left + arrowRect.width / 2,
            markCenter: markRect.left + markRect.width / 2,
            viewportWidth: document.documentElement.clientWidth,
            viewportHeight: document.documentElement.clientHeight,
          };
        });
        expect(popMetrics.background).toBe('rgb(241, 234, 216)');
        expect(popMetrics.border).toBe('1px rgb(25, 26, 27)');
        expect(popMetrics.radius).toBe('0px');
        expect(popMetrics.shadow).toContain('rgb(25, 26, 27) 4px 4px 0px 0px');
        expect(popMetrics.fontSize).toBeGreaterThanOrEqual(13);
        expect(popMetrics.titleSize).toBeGreaterThanOrEqual(13);
        expect(popMetrics.titleTransform).toBe('uppercase');
        expect(popMetrics.markBackground).toBe('rgb(242, 107, 33)');
        expect(popMetrics.markColor).toBe('rgb(25, 26, 27)');
        expect(
          Math.abs(popMetrics.arrowCenter - popMetrics.markCenter),
        ).toBeLessThanOrEqual(1.5);
        expect(popMetrics.left).toBeGreaterThanOrEqual(16);
        expect(popMetrics.right).toBeLessThanOrEqual(
          popMetrics.viewportWidth - 16,
        );
        expect(popMetrics.bottom).toBeLessThanOrEqual(
          popMetrics.viewportHeight - 16,
        );

        await urlHelp.click();
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);
        expect(await urlHelp.getAttribute('aria-expanded')).toBe('false');

        await urlHelp.click();
        await visible(
          page.getByRole('dialog', {
            name: 'Creator endpoint URL',
            exact: true,
          }),
          'Creator endpoint URL popover reopened',
        );
        await page.locator('.f-main').click({ position: { x: 4, y: 4 } });
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);

        await secretHelp.click();
        const secretPop = page.getByRole('dialog', {
          name: 'Service secret',
          exact: true,
        });
        await visible(secretPop, 'Service secret popover');
        expect(await page.locator('.qhelp-pop').count()).toBe(1);
        expect(
          await page
            .getByRole('dialog', {
              name: 'Creator endpoint URL',
              exact: true,
            })
            .count(),
        ).toBe(0);
        expect(await text(secretPop)).toContain(
          'hummingbird sends this secret as authorization: bearer when it calls your service.',
        );
        expect(await secretPop.isVisible()).toBe(true);
        await page.keyboard.press('Escape');
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);
        expect(
          await page.evaluate(() =>
            document.activeElement?.getAttribute('aria-label'),
          ),
        ).toBe('About Service secret');

        const ring = await page
          .locator('[aria-label="About Service secret"] .quiet-help-mark')
          .evaluate((node) => {
            const style = getComputedStyle(node);
            return {
              width: style.outlineWidth,
              style: style.outlineStyle,
              color: style.outlineColor,
              offset: style.outlineOffset,
            };
          });
        expect(ring.width).toBe('2px');
        expect(ring.style).toBe('solid');
        expect(ring.color).toBe('rgb(25, 26, 27)');
        expect(ring.offset).toBe('2px');
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'keeps the quiet tap area inside the label row and clear of inputs at 390',
    { timeout: 120_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        390,
        origin,
        '/setup/your-service/services',
      );
      try {
        await page.getByRole('button', { name: 'Add service' }).click();
        expect(await page.locator('.sheet').count()).toBe(0);
        const form = page
          .locator('form.sect')
          .filter({ hasText: 'New service' });
        await visible(form, 'inline New service form');
        const nameHelp = form.getByRole('button', {
          name: 'About Name',
          exact: true,
        });
        const pathHelp = form.getByRole('button', {
          name: 'About Path',
          exact: true,
        });
        await visible(nameHelp, 'Name quiet help');
        await visible(pathHelp, 'Path quiet help');
        const formText = (await form.innerText()).toLowerCase();
        expect(formText).not.toContain('shown in the offer service picker');
        expect(formText).not.toContain('required · starts with /');

        const geometry = await nameHelp.evaluate((node) => {
          const mark = node.querySelector('.quiet-help-mark')!;
          const field = node.closest('.field')!;
          const span = node.parentElement!;
          const label = span.querySelector('label')!;
          const input = field.querySelector('input')!;
          const button = node.getBoundingClientRect();
          const markRect = mark.getBoundingClientRect();
          const labelRect = label.getBoundingClientRect();
          const spanRect = span.getBoundingClientRect();
          const inputRect = input.getBoundingClientRect();
          const after = getComputedStyle(node, '::after');
          return {
            button,
            markTop: markRect.top,
            markCenter: markRect.top + markRect.height / 2,
            labelCenter: labelRect.top + labelRect.height / 2,
            buttonHeight: button.height,
            hitWidth: after.width,
            hitHeight: after.height,
            hitTop: after.top,
            gap: inputRect.top - spanRect.bottom,
          };
        });
        expect(geometry.markTop).toBeGreaterThanOrEqual(
          geometry.button.top - 1,
        );
        expect(
          Math.abs(geometry.markCenter - geometry.labelCenter),
        ).toBeLessThanOrEqual(2);
        expect(parseFloat(geometry.hitWidth)).toBe(44);
        expect(parseFloat(geometry.hitHeight)).toBeLessThanOrEqual(
          geometry.buttonHeight + 0.5,
        );
        expect(geometry.hitTop).toBe('0px');
        expect(geometry.gap).toBeGreaterThanOrEqual(0);
        expect(geometry.gap).toBeLessThanOrEqual(7);

        const tapX = geometry.button.x + geometry.button.width + 10;
        const tapY = geometry.button.y + geometry.button.height / 2;
        const hit = await page.evaluate(
          ([x, y]) =>
            document
              .elementFromPoint(x, y)
              ?.closest('button')
              ?.getAttribute('aria-label') ?? null,
          [tapX, tapY],
        );
        expect(hit).toBe('About Name');
        await page.mouse.click(tapX, tapY);
        const namePop = page.getByRole('dialog', { name: 'Name', exact: true });
        await visible(namePop, 'Name popover');
        expect(await text(namePop)).toContain(
          'shown in the offer service picker',
        );
        const popBox = await namePop.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          const center = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
          return {
            top: rect.top,
            bottom: rect.bottom,
            left: rect.left,
            right: rect.right,
            hit: node.contains(center),
            insideForm: Boolean(node.closest('form')),
            viewportWidth: document.documentElement.clientWidth,
            viewportHeight: document.documentElement.clientHeight,
          };
        });
        expect(popBox.hit).toBe(true);
        expect(popBox.insideForm).toBe(false);
        expect(popBox.left).toBeGreaterThanOrEqual(0);
        expect(popBox.right).toBeLessThanOrEqual(popBox.viewportWidth);
        expect(popBox.top).toBeGreaterThanOrEqual(0);
        expect(popBox.bottom).toBeLessThanOrEqual(popBox.viewportHeight);

        await page.keyboard.press('Escape');
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);
        await visible(form, 'inline form stays open after Escape');

        const labelBox = await form
          .locator('.field label', { hasText: 'Name' })
          .boundingBox();
        expect(labelBox).not.toBeNull();
        await page.mouse.click(
          labelBox!.x + 8,
          labelBox!.y + labelBox!.height / 2,
        );
        expect(
          await page.getByRole('dialog', { name: 'Name', exact: true }).count(),
        ).toBe(0);

        const inputTop = await form
          .getByLabel('Name', { exact: true })
          .evaluate((node) => {
            const rect = node.getBoundingClientRect();
            const above = document.elementFromPoint(
              rect.left + rect.width / 2,
              rect.top + 2,
            );
            return {
              control: above?.closest('.quiet-help') !== null,
              name: above?.tagName ?? '',
            };
          });
        expect(inputTop.control).toBe(false);
        expect(inputTop.name).toBe('INPUT');

        const pathGeom = await pathHelp.evaluate((node) => {
          const mark = node.querySelector('.quiet-help-mark')!;
          const label = node.parentElement!.querySelector('label')!;
          const button = node.getBoundingClientRect();
          const markRect = mark.getBoundingClientRect();
          const labelRect = label.getBoundingClientRect();
          return {
            raised: markRect.top < button.top,
            markCenter: markRect.top + markRect.height / 2,
            labelCenter: labelRect.top + labelRect.height / 2,
            hitWidth: getComputedStyle(node, '::after').width,
            hitHeight: parseFloat(getComputedStyle(node, '::after').height),
            buttonHeight: button.height,
          };
        });
        expect(pathGeom.raised).toBe(false);
        expect(
          Math.abs(pathGeom.markCenter - pathGeom.labelCenter),
        ).toBeLessThanOrEqual(2);
        expect(parseFloat(pathGeom.hitWidth)).toBe(44);
        expect(pathGeom.hitHeight).toBeLessThanOrEqual(
          pathGeom.buttonHeight + 0.5,
        );
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'uses quiet help on the offer edit, new offer wizard, and coupon sheets',
    { timeout: 180_000 },
    async () => {
      const { page, failures } = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
      );
      try {
        await page.getByRole('link', { name: 'Edit', exact: true }).click();
        const editSheet = page.locator('.sheet.wide');
        await visible(editSheet, 'edit sheet');
        expect(await editSheet.locator('.help-mark').count()).toBe(0);
        expect(await editSheet.locator('.help-text').count()).toBe(0);
        expect(await editSheet.locator('button.quiet-help').count()).toBe(9);
        const nameHint =
          'the offer title in the console and part of the link. use lowercase letters, digits, and hyphens.';
        const displayHint =
          'optional. the buyer sees this name on the offer page. leave blank to show the name.';
        const editText = await editSheet.innerText();
        expect(editText).not.toContain(nameHint);
        expect(editText).not.toContain(displayHint);
        expect(editText).not.toContain('A square image shown beside the name.');
        expect(editText).not.toContain(
          'Up to 5 more images for the offer page.',
        );

        const nameHelp = editSheet.getByRole('button', {
          name: 'About Name',
          exact: true,
        });
        await visible(nameHelp, 'edit Name quiet help');
        await nameHelp.click();
        const namePop = page.getByRole('dialog', {
          name: 'Name',
          exact: true,
        });
        await visible(namePop, 'edit Name popover');
        expect(await text(namePop)).toContain(nameHint);

        const displayHelp = editSheet.getByRole('button', {
          name: 'About Display name',
          exact: true,
        });
        await displayHelp.click();
        expect(await page.locator('.qhelp-pop').count()).toBe(1);
        expect(await namePop.count()).toBe(0);
        const displayPop = page.getByRole('dialog', {
          name: 'Display name',
          exact: true,
        });
        await visible(displayPop, 'edit Display name popover');
        expect(await text(displayPop)).toContain(displayHint);

        await editSheet
          .getByRole('button', { name: 'About Video link', exact: true })
          .click();
        expect(await page.locator('.qhelp-pop').count()).toBe(1);
        expect(await namePop.count()).toBe(0);
        const videoPop = page.getByRole('dialog', {
          name: 'Video link',
          exact: true,
        });
        await visible(videoPop, 'edit Video link popover');
        expect(await text(videoPop)).toContain('.mp4 or .webm');
        await page.keyboard.press('Escape');
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);

        await editSheet
          .getByRole('button', { name: 'About Image', exact: true })
          .click();
        await visible(
          page.getByRole('dialog', { name: 'Image', exact: true }),
          'edit Image popover',
        );
        await editSheet.locator('.sname').click();
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);
        await visible(editSheet, 'edit sheet after outside tap');
        await editSheet.getByRole('button', { name: 'Close' }).click();
        await editSheet.waitFor({ state: 'detached' });

        await page.goto(`${origin}/offers`, { waitUntil: 'load' });
        await visible(
          page.getByRole('heading', { level: 2, name: 'Offers' }),
          'offers list',
        );
        await page.getByRole('link', { name: 'New offer' }).click();
        const wizard = page.locator('.sheet');
        await visible(wizard, 'new offer sheet');
        await visible(
          page.getByRole('heading', { level: 3, name: 'Price' }),
          'price step',
        );
        expect(await wizard.locator('.help-mark').count()).toBe(0);
        expect(await wizard.locator('.help-text').count()).toBe(0);
        expect(await wizard.locator('button.quiet-help').count()).toBe(1);
        await wizard
          .getByRole('button', { name: 'About Plan', exact: true })
          .click();
        const planPop = page.getByRole('dialog', {
          name: 'Plan',
          exact: true,
        });
        await visible(planPop, 'wizard Plan popover');
        expect(await text(planPop)).toContain(
          'choose a plan the buyer pays for',
        );
        await page.keyboard.press('Escape');
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);

        const planSelect = wizard.locator('select').first();
        await planSelect.selectOption('__new');
        expect(await wizard.locator('button.quiet-help').count()).toBe(7);
        const priceHelp = wizard.getByRole('button', {
          name: 'About Price',
          exact: true,
        });
        await visible(priceHelp, 'wizard Price quiet help');
        await priceHelp.click();
        const pricePop = page.locator('.qhelp-pop[aria-label="Price"]');
        await visible(pricePop, 'wizard Price popover');
        expect(await text(pricePop)).toContain(
          'what the buyer pays for one purchase.',
        );
        await wizard
          .getByRole('button', { name: 'About Validity', exact: true })
          .click();
        expect(await page.locator('.qhelp-pop').count()).toBe(1);
        expect(await pricePop.count()).toBe(0);
        await visible(
          page.getByRole('dialog', { name: 'Validity', exact: true }),
          'wizard Validity popover',
        );
        await page.keyboard.press('Escape');
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);

        await planSelect.selectOption('Starter');
        await wizard.getByRole('button', { name: 'Next' }).click();
        await visible(
          page.getByRole('heading', { level: 3, name: 'Service' }),
          'service step',
        );
        expect(await wizard.locator('button.quiet-help').count()).toBe(6);
        expect(await wizard.locator('.help-mark').count()).toBe(0);
        expect(await wizard.locator('.help-text').count()).toBe(0);
        const wizardDisplayHelp = wizard.getByRole('button', {
          name: 'About Display name',
          exact: true,
        });
        await wizardDisplayHelp.click();
        const wizardDisplayPop = page.getByRole('dialog', {
          name: 'Display name',
          exact: true,
        });
        await visible(wizardDisplayPop, 'wizard Display name popover');
        expect(await text(wizardDisplayPop)).toContain(
          'optional. the buyer sees this name on the offer page. leave blank to show the name.',
        );
        await page.keyboard.press('Escape');
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);
        await wizard.getByRole('button', { name: 'Close' }).click();
        await wizard.waitFor({ state: 'detached' });

        await page.goto(`${origin}/offers/item_1`, { waitUntil: 'load' });
        await visible(
          page.getByRole('link', { name: 'New coupon' }),
          'offer page',
        );
        await page.getByRole('link', { name: 'New coupon' }).click();
        const couponSheet = page.locator('.sheet');
        await visible(couponSheet, 'new coupon sheet');
        expect(await couponSheet.locator('.help-mark').count()).toBe(0);
        expect(await couponSheet.locator('.help-text').count()).toBe(0);
        expect(await couponSheet.locator('button.quiet-help').count()).toBe(4);
        const couponText = await couponSheet.innerText();
        expect(couponText).not.toContain('The code a buyer types at checkout.');
        expect(couponText).not.toContain(
          'The most times buyers can use this code.',
        );
        const codeHelp = couponSheet.getByRole('button', {
          name: 'About Code',
          exact: true,
        });
        await codeHelp.click();
        const codePop = page.getByRole('dialog', {
          name: 'Code',
          exact: true,
        });
        await visible(codePop, 'coupon Code popover');
        expect(await text(codePop)).toContain('not case sensitive');
        // The open popover now sits over the Type help mark, because the label
        // rows are a single line. Escape closes it before the next help.
        await page.keyboard.press('Escape');
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);
        await couponSheet
          .getByRole('button', { name: 'About Type', exact: true })
          .click();
        expect(await page.locator('.qhelp-pop').count()).toBe(1);
        expect(await codePop.count()).toBe(0);
        const typePop = page.getByRole('dialog', {
          name: 'Type',
          exact: true,
        });
        await visible(typePop, 'coupon Type popover');
        expect(await text(typePop)).toContain('percent takes a share');
        await page.keyboard.press('Escape');
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);

        await couponSheet
          .getByRole('button', { name: 'About Max redemptions', exact: true })
          .click();
        await visible(
          page.getByRole('dialog', { name: 'Max redemptions', exact: true }),
          'coupon Max redemptions popover',
        );
        await couponSheet.locator('.sname').click();
        await expect.poll(() => page.locator('.qhelp-pop').count()).toBe(0);
        expect(failures).toEqual([]);
      } finally {
        await page.context().close();
      }
    },
  );

  it(
    'keeps status notes and consequence text visible while quiet help hides only explanations',
    { timeout: 180_000 },
    async () => {
      const projectPage = await openPage(
        browser!,
        1280,
        origin,
        '/setup/project',
      );
      try {
        await visible(
          projectPage.page.locator('a.srow[href="/setup/project/payment"]'),
          'project index payment row',
        );
        expect(await projectPage.page.locator('.quiet-help').count()).toBe(0);
        const indexText = await projectPage.page.locator('.f-main').innerText();
        expect(indexText).toContain(
          'Sandbox: Direct sale · Live: Provider checkout',
        );
        expect(indexText).not.toContain('only you see this');
        expect(indexText).not.toContain('shown on the buy page');
        await projectPage.page
          .locator('a.srow[href="/setup/project/payment"]')
          .click();
        await visible(
          projectPage.page.getByRole('heading', {
            level: 2,
            name: 'Payment',
            exact: true,
          }),
          'payment topic page',
        );
        const paymentHelp = projectPage.page.getByRole('button', {
          name: 'About Payment paths',
          exact: true,
        });
        await visible(paymentHelp, 'payment paths quiet help');
        const paymentText = await projectPage.page
          .locator('.f-main')
          .innerText();
        expect(paymentText).toContain('Provider checkout · Direct sale');
        expect(paymentText).toContain('Payment paths: Direct sale');
        expect(paymentText).toContain(
          'Checkout URL: https://creator.example/checkout',
        );
        expect(paymentText).not.toContain('x-hummingbird-mode');
        await paymentHelp.click();
        const paymentPop = projectPage.page.getByRole('dialog', {
          name: 'Payment paths',
          exact: true,
        });
        await visible(paymentPop, 'payment paths popover');
        expect(await text(paymentPop)).toContain('x-hummingbird-mode');
        await projectPage.page.keyboard.press('Escape');
        await projectPage.page
          .locator('a[href="/setup/project"]')
          .first()
          .click();
        await projectPage.page
          .locator('a.srow[href="/setup/project/name"]')
          .click();
        await visible(
          projectPage.page.getByRole('heading', {
            level: 2,
            name: 'Name',
            exact: true,
          }),
          'name topic page',
        );
        expect(
          await projectPage.page
            .getByText('only you see this', { exact: false })
            .count(),
        ).toBe(0);
        const nameHelp = projectPage.page.getByRole('button', {
          name: 'About Name',
          exact: true,
        });
        await visible(nameHelp, 'project name quiet help');
        expect(projectPage.failures).toEqual([]);
      } finally {
        await projectPage.page.context().close();
      }

      const offerPage = await openPage(
        browser!,
        1280,
        origin,
        '/offers/item_1',
      );
      try {
        await visible(
          offerPage.page.getByText('Publish appears on a draft.', {
            exact: true,
          }),
          'visible publish note',
        );
        expect(
          await offerPage.page
            .getByText('Valid from the day the buyer redeems the code.', {
              exact: false,
            })
            .count(),
        ).toBe(0);
        expect(
          await offerPage.page
            .getByText('same link for every buyer', { exact: false })
            .count(),
        ).toBe(0);
        expect(
          await offerPage.page
            .getByText('Each call records one Direct sale', { exact: false })
            .count(),
        ).toBe(0);
        const validity = offerPage.page.getByRole('button', {
          name: 'About Validity',
          exact: true,
        });
        await visible(validity, 'validity quiet help');
        await validity.click();
        const validityPop = offerPage.page.getByRole('dialog', {
          name: 'Validity',
          exact: true,
        });
        await visible(validityPop, 'validity popover');
        expect(await text(validityPop)).toContain(
          'valid from the day the buyer redeems the code.',
        );
        await offerPage.page.keyboard.press('Escape');
        const buyHelp = offerPage.page.getByRole('button', {
          name: 'About Buy link',
          exact: true,
        });
        await buyHelp.click();
        const buyPop = offerPage.page.getByRole('dialog', {
          name: 'Buy link',
          exact: true,
        });
        await visible(buyPop, 'buy link popover');
        expect(await text(buyPop)).toContain('same link for every buyer');
        await offerPage.page.keyboard.press('Escape');
        const apiHelp = offerPage.page.getByRole('button', {
          name: 'About API',
          exact: true,
        });
        await apiHelp.click();
        const apiPop = offerPage.page.getByRole('dialog', {
          name: 'API',
          exact: true,
        });
        await visible(apiPop, 'API popover');
        expect(await text(apiPop)).toContain(
          'each call records one direct sale and returns one claim code.',
        );
        expect(offerPage.failures).toEqual([]);
      } finally {
        await offerPage.page.context().close();
      }

      const keysPage = await openPage(
        browser!,
        1280,
        origin,
        '/setup/api-tokens',
      );
      try {
        const keyNote = keysPage.page.getByText(
          'A token is shown once, when it is issued.',
          { exact: false },
        );
        await visible(keyNote, 'visible API token consequence note');
        expect(
          await keysPage.page
            .getByText('set it in your service', { exact: false })
            .count(),
        ).toBe(0);
        const whereHelp = keysPage.page.getByRole('button', {
          name: 'About Where it goes',
          exact: true,
        });
        await whereHelp.click();
        const wherePop = keysPage.page.getByRole('dialog', {
          name: 'Where it goes',
          exact: true,
        });
        await visible(wherePop, 'where it goes popover');
        expect(await text(wherePop)).toContain(
          'set it in your service; your service sends it to the platform. it is not the service secret.',
        );
        await visible(keyNote, 'API token note after opening help');
        expect(keysPage.failures).toEqual([]);
      } finally {
        await keysPage.page.context().close();
      }

      const salesPage = await openPage(browser!, 1280, origin, '/sales');
      try {
        const sale = salesPage.page.locator('.sale').first();
        await visible(sale, 'sale row');
        await sale.click();
        const revealHelp = salesPage.page.getByRole('button', {
          name: 'About Reveal code',
          exact: true,
        });
        await visible(revealHelp, 'Reveal code quiet help');
        expect(
          await salesPage.page
            .getByText(
              'Resend paid notice shows only on a sale awaiting your notice',
              {
                exact: false,
              },
            )
            .count(),
        ).toBe(0);
        await revealHelp.scrollIntoViewIfNeeded();
        const dark = await revealHelp.evaluate((node) => {
          const mark = node.querySelector('.quiet-help-mark')!;
          const style = getComputedStyle(mark);
          const button = node.getBoundingClientRect();
          const after = getComputedStyle(node, '::after');
          const history = Array.from(
            document.querySelectorAll('.pane .pacts button'),
          ).find((item) => item.textContent?.trim() === 'History')!;
          const historyRect = history.getBoundingClientRect();
          const point = document.elementFromPoint(
            historyRect.left + historyRect.width / 2,
            historyRect.top + historyRect.height / 2,
          );
          return {
            color: style.color,
            background: style.backgroundColor,
            hitWidth: parseFloat(after.width),
            hitEnd: button.left + parseFloat(after.width),
            historyLeft: historyRect.left,
            historyHit: point?.closest('button') === history,
          };
        });
        expect(dark.color).toBe('rgb(255, 125, 46)');
        expect(dark.background).toBe('rgba(0, 0, 0, 0)');
        expect(dark.hitEnd).toBeLessThanOrEqual(dark.historyLeft);
        expect(dark.historyHit).toBe(true);
        const revealBox = await revealHelp.boundingBox();
        await salesPage.page.mouse.click(
          revealBox!.x + revealBox!.width + 8,
          revealBox!.y + revealBox!.height / 2,
        );
        const revealPop = salesPage.page.getByRole('dialog', {
          name: 'Reveal code',
          exact: true,
        });
        await visible(revealPop, 'Reveal code popover');
        expect(await text(revealPop)).toContain(
          'resend paid notice shows only on a sale awaiting your notice',
        );
        const active = await revealHelp.evaluate((node) => {
          const mark = node.querySelector('.quiet-help-mark')!;
          const style = getComputedStyle(mark);
          return {
            background: style.backgroundColor,
            color: style.color,
          };
        });
        expect(active.background).toBe('rgb(255, 125, 46)');
        expect(active.color).toBe('rgb(25, 26, 27)');
        expect(salesPage.failures).toEqual([]);
      } finally {
        await salesPage.page.context().close();
      }

      const noClaim = await openPage(browser!, 1280, origin, '/sales', {
        overrides: { '/v1/claims': [] },
      });
      try {
        const sale = noClaim.page.locator('.sale').first();
        await visible(sale, 'sale row without a claim');
        await sale.click();
        await visible(
          noClaim.page.getByText(
            'No reissue, no revoke; the claim rules are final',
            { exact: false },
          ),
          'visible final consequence note',
        );
        expect(
          await noClaim.page
            .getByRole('button', { name: 'About Reveal code', exact: true })
            .count(),
        ).toBe(0);
        expect(noClaim.failures).toEqual([]);
      } finally {
        await noClaim.page.context().close();
      }

      const plansPage = await openPage(browser!, 1280, origin, '/offers/plans');
      try {
        await visible(
          plansPage.page.getByRole('button', {
            name: 'About Plans',
            exact: true,
          }),
          'plans quiet help',
        );
        const hiddenPlansCopy = plansPage.page.getByText(
          'Each plan has one active version.',
          { exact: false },
        );
        expect(await hiddenPlansCopy.count()).toBe(1);
        expect(await hiddenPlansCopy.first().isVisible()).toBe(false);
        const placement = await plansPage.page.evaluate(() => {
          const button =
            document.querySelector<HTMLButtonElement>('button.quiet-help')!;
          const hint = button.closest<HTMLElement>('.planhint')!;
          const ghost = hint.querySelector<HTMLElement>('.planhint-line')!;
          const versionLabel =
            document.querySelector<HTMLElement>('.planshead .r')!;
          const versionRange = document.createRange();
          versionRange.selectNodeContents(versionLabel);
          const versionLabelRect = versionRange.getBoundingClientRect();
          const versionPill = document
            .querySelector<HTMLElement>('.orow .s')!
            .getBoundingClientRect();
          const hintRect = hint.getBoundingClientRect();
          const buttonRect = button.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(ghost);
          const lines = Array.from(range.getClientRects());
          const lastLine = lines[lines.length - 1];
          const after = getComputedStyle(button, '::after');
          return {
            inHint: Boolean(button.closest('.planhint')),
            inHead: Boolean(button.closest('.planshead')),
            inRow: Boolean(button.closest('.orow')),
            textAlign: getComputedStyle(hint).textAlign,
            ghostVisibility: getComputedStyle(ghost).visibility,
            lastLineRight: lastLine.right,
            lastLineTop: lastLine.top,
            hintLeft: hintRect.left,
            buttonLeft: buttonRect.left,
            buttonRight: buttonRect.right,
            buttonTop: buttonRect.top,
            buttonHeight: buttonRect.height,
            versionContentLeft: Math.min(
              versionLabelRect.left,
              versionPill.left,
            ),
            hitTop: parseFloat(after.top),
            hitWidth: parseFloat(after.width),
            hitHeight: parseFloat(after.height),
          };
        });
        expect(placement.inHint).toBe(true);
        expect(placement.inHead).toBe(false);
        expect(placement.inRow).toBe(false);
        expect(placement.textAlign).not.toBe('right');
        expect(placement.ghostVisibility).toBe('hidden');
        expect(placement.buttonLeft).toBeGreaterThan(placement.hintLeft);
        expect(placement.buttonLeft).toBeGreaterThanOrEqual(
          placement.lastLineRight - 1,
        );
        expect(placement.buttonLeft).toBeLessThanOrEqual(
          placement.lastLineRight + 14,
        );
        expect(
          Math.abs(placement.buttonTop - placement.lastLineTop),
        ).toBeLessThan(4);
        expect(placement.buttonRight).toBeLessThan(
          placement.versionContentLeft,
        );
        expect(placement.buttonLeft + placement.hitWidth).toBeLessThan(
          placement.versionContentLeft,
        );
        expect(placement.hitTop).toBe(0);
        expect(placement.hitHeight).toBeLessThanOrEqual(
          placement.buttonHeight + 0.5,
        );
        const plansHelp = plansPage.page.getByRole('button', {
          name: 'About Plans',
          exact: true,
        });
        await plansHelp.click();
        const plansPop = plansPage.page.getByRole('dialog', {
          name: 'Plans',
          exact: true,
        });
        await visible(plansPop, 'plans popover');
        expect(await text(plansPop)).toContain(
          'each plan has one active version. adding a version or rolling back moves every offer using the plan. no offer pins its own version.',
        );
        expect(plansPage.failures).toEqual([]);
      } finally {
        await plansPage.page.context().close();
      }
    },
  );

  it(
    'renders the four Account pages at 320 px without overflow',
    { timeout: 120_000 },
    async () => {
      const pages = [
        ['/account', 'Account'],
        ['/account/plan', 'Plan'],
        ['/account/notifications', 'Notifications'],
        ['/account/identity', 'Identity'],
      ] as const;
      for (const [path, title] of pages) {
        const { page, failures } = await openPage(browser!, 320, origin, path);
        try {
          await visible(
            page.getByRole('heading', {
              level: 2,
              name: title,
              exact: true,
            }),
            `${path} heading at 320px`,
          );
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          expect(
            overflow,
            `${path} at 320px does not overflow`,
          ).toBeLessThanOrEqual(1);
          expect(failures, `${path} at 320px has no failures`).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'opens Account pages from the chip and sends Back to the Account index',
    { timeout: 120_000 },
    async () => {
      for (const width of widths) {
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/sales',
        );
        try {
          await visible(page.locator('.sale').first(), `${width}px sale`);
          const chip = page.locator('a.f-who');
          const chipColors = () =>
            chip.evaluate((node) => {
              const style = getComputedStyle(node);
              return { color: style.color, background: style.backgroundColor };
            });
          expect(await chip.getAttribute('href')).toBe('/account');
          expect(await chipColors(), `${width}px account chip colors`).toEqual({
            color: 'rgb(233, 225, 205)',
            background: 'rgb(36, 39, 40)',
          });
          await chip.hover();
          expect(
            await chipColors(),
            `${width}px account chip hover colors`,
          ).toEqual({
            color: 'rgb(233, 225, 205)',
            background: 'rgb(27, 29, 30)',
          });
          await page.mouse.move(0, 0);
          await chip.click();
          await visible(
            page.getByRole('heading', {
              level: 2,
              name: 'Account',
              exact: true,
            }),
            `${width}px account index`,
          );
          await page.mouse.move(0, 0);
          expect(new URL(page.url()).pathname).toBe('/account');
          expect(await chip.getAttribute('aria-current')).toBe('page');
          expect(
            await chipColors(),
            `${width}px current account chip colors`,
          ).toEqual({
            color: 'rgb(25, 26, 27)',
            background: 'rgb(242, 107, 33)',
          });
          expect(
            await page.locator('.f-rail .on, .f-rail [aria-current]').count(),
          ).toBe(0);
          await page.locator('.slist a[href="/account/plan"]').click();
          await visible(
            page.getByRole('heading', {
              level: 2,
              name: 'Plan',
              exact: true,
            }),
            `${width}px plan page`,
          );
          await page.mouse.move(0, 0);
          expect(new URL(page.url()).pathname).toBe('/account/plan');
          expect(await chip.getAttribute('aria-current')).toBe('true');
          expect(
            await chipColors(),
            `${width}px current account topic chip colors`,
          ).toEqual({
            color: 'rgb(25, 26, 27)',
            background: 'rgb(242, 107, 33)',
          });
          expect(
            (await page.locator('.trail').innerText())
              .replace(/\s+/g, ' ')
              .trim()
              .toLowerCase(),
          ).toBe('back · account / plan');
          expect(await page.locator('.trail a').getAttribute('href')).toBe(
            '/account',
          );
          await page.locator('.trail-back').click();
          await visible(
            page.getByRole('heading', {
              level: 2,
              name: 'Account',
              exact: true,
            }),
            `${width}px back at account index`,
          );
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }

      for (const [path, title] of [
        ['/account/plan', 'Plan'],
        ['/account/notifications', 'Notifications'],
        ['/account/identity', 'Identity'],
      ] as const) {
        const { page, failures } = await openPage(browser!, 1280, origin, path);
        try {
          await visible(
            page.getByRole('heading', {
              level: 2,
              name: title,
              exact: true,
            }),
            `${path} direct heading`,
          );
          const back = page.getByRole('button', { name: 'Back', exact: true });
          expect(await back.isDisabled(), `${path} Back is enabled`).toBe(
            false,
          );
          await back.click();
          await visible(
            page.getByRole('heading', {
              level: 2,
              name: 'Account',
              exact: true,
            }),
            `${path} Back returns to the Account index`,
          );
          expect(new URL(page.url()).pathname).toBe('/account');
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'changes the plan, edits Studio extra blocks and checks block counts',
    { timeout: 120_000 },
    async () => {
      for (const width of widths) {
        const written: { path: string; method: string; body: unknown }[] = [];
        const { page, failures } = await openPage(
          browser!,
          width,
          origin,
          '/account/plan',
          {
            written,
            replies: {
              '/v1/service-plan/change': {
                status: 200,
                body: { checkout_url: null },
              },
            },
          },
        );
        try {
          await visible(
            page.getByRole('heading', {
              level: 2,
              name: 'Plan',
              exact: true,
            }),
            `${width}px plan`,
          );
          const planText = page.locator('.f-main');
          const footer = page.locator('.pf-sum');
          const sumText = async () =>
            (await footer.innerText())
              .replace(/\s+/g, ' ')
              .trim()
              .toLowerCase();
          const studio = page
            .locator('.planopt')
            .filter({ has: page.locator('#plan-studio') });
          await visible(studio, `${width}px studio option`);
          expect(
            (await planText.innerText()).replace(/\s+/g, ' ').toLowerCase(),
            `${width}px current plan facts`,
          ).toContain(
            'current plan studio · $25.00/month active renews 1 january 2027',
          );
          expect(await text(planText)).toContain('1 of 15 used · 14 available');
          expect(await text(studio)).toContain('current plan');
          expect(await studio.locator('.pprice [data-amt]').innerText()).toBe(
            '$25',
          );
          expect(await sumText()).toBe(
            'selected studio with 1 extra block · $25.00/month',
          );
          const current = page.getByRole('button', {
            name: 'Current plan',
            exact: true,
          });
          expect(await current.isDisabled()).toBe(true);
          expect(await page.locator('.pf-note').count()).toBe(0);

          await page
            .getByRole('button', { name: 'Remove one extra block' })
            .click();
          expect(await studio.locator('.pprice [data-amt]').innerText()).toBe(
            '$20',
          );
          expect(await sumText()).toBe(
            'selected studio · $20.00/month · $5.00 less per month',
          );
          expect(await text(page.locator('.pf-note'))).toBe(
            'extra blocks are removed 1 january 2027. you keep the block until then.',
          );
          expect(
            await page
              .getByRole('button', {
                name: 'Remove 1 extra block',
                exact: true,
              })
              .isDisabled(),
          ).toBe(false);

          await page
            .getByRole('button', { name: 'Add one extra block' })
            .click();
          expect(await sumText()).toBe(
            'selected studio with 1 extra block · $25.00/month',
          );
          await page
            .getByRole('button', { name: 'Add one extra block' })
            .click();
          expect(await studio.locator('.pprice [data-amt]').innerText()).toBe(
            '$30',
          );
          expect(await sumText()).toBe(
            'selected studio with 2 extra blocks · $30.00/month · $5.00 more per month',
          );
          expect(await text(page.locator('.pf-note'))).toBe(
            'adding a studio extra block opens a hosted payment page. your current plan stays active until it is confirmed.',
          );
          expect(
            await page
              .getByRole('button', { name: 'Add 1 extra block', exact: true })
              .isDisabled(),
          ).toBe(false);

          const blocks = page.getByLabel('Extra blocks', { exact: true });
          await blocks.fill('21');
          await visible(
            page.getByText('Change one Studio extra block at a time.', {
              exact: true,
            }),
            `${width}px block error`,
          );
          expect(await blocks.inputValue()).toBe('2');
          expect(await sumText()).toBe(
            'selected studio with 2 extra blocks · $30.00/month · $5.00 more per month',
          );
          await blocks.fill('3');
          expect(
            await page
              .getByText('Change one Studio extra block at a time.', {
                exact: true,
              })
              .isVisible(),
          ).toBe(true);
          expect(await blocks.inputValue()).toBe('2');
          await blocks.fill('1');
          expect(
            await page
              .getByText('Change one Studio extra block at a time.', {
                exact: true,
              })
              .isVisible(),
          ).toBe(false);
          expect(await blocks.inputValue()).toBe('1');
          expect(await sumText()).toBe(
            'selected studio with 1 extra block · $25.00/month',
          );

          await page
            .locator('.planopt')
            .filter({ has: page.locator('#plan-starter') })
            .locator('label.ptext')
            .click();
          expect(await sumText()).toBe(
            'selected starter · $5.00/month · $20.00 less per month',
          );
          expect(await text(page.locator('.pf-note'))).toBe(
            'remove studio extra blocks before changing to another plan.',
          );
          expect(
            await page
              .getByRole('button', {
                name: 'Remove extra blocks first',
                exact: true,
              })
              .isDisabled(),
          ).toBe(true);

          await page
            .locator('.planopt')
            .filter({ has: page.locator('#plan-studio') })
            .locator('label.ptext')
            .click();
          await page
            .getByRole('button', { name: 'Remove one extra block' })
            .click();
          await page
            .locator('.planopt')
            .filter({ has: page.locator('#plan-starter') })
            .locator('label.ptext')
            .click();
          expect(await text(page.locator('.pf-note'))).toBe(
            'remove studio extra blocks before changing to another plan.',
          );
          await page
            .locator('.planopt')
            .filter({ has: page.locator('#plan-studio') })
            .locator('label.ptext')
            .click();
          await page
            .getByRole('button', { name: 'Add one extra block' })
            .click();
          await page
            .getByRole('button', { name: 'Add one extra block' })
            .click();
          expect(await sumText()).toBe(
            'selected studio with 2 extra blocks · $30.00/month · $5.00 more per month',
          );
          await page
            .getByRole('button', { name: 'Add 1 extra block', exact: true })
            .click();
          await expect
            .poll(() => written.at(-1)?.body, { timeout: 15_000 })
            .toEqual({ tier: 'studio', studio_extra_blocks: 2 });
          expect(written.at(-1)?.path).toBe('/v1/service-plan/change');
          expect(failures).toEqual([]);
        } finally {
          await page.context().close();
        }
      }
    },
  );

  it(
    'shows plan states for an upgrade, restricted plan, grace, pending change and no subscription',
    { timeout: 120_000 },
    async () => {
      const studioPlan = stubs['/v1/service-plan'] as Record<string, unknown>;
      const starterPlan = {
        ...studioPlan,
        tier: 'starter',
        studio_extra_blocks: 0,
        price_minor: 500,
        live_service_limit: 1,
        live_services: 0,
        available_live_services: 1,
        sandbox_limit: 2,
        sandbox_projects: 0,
      };
      const written: { path: string; method: string; body: unknown }[] = [];
      const upgrade = await openPage(browser!, 1280, origin, '/account/plan', {
        overrides: { '/v1/service-plan': starterPlan },
        written,
        replies: {
          '/v1/service-plan/change': {
            status: 200,
            body: { checkout_url: null },
          },
        },
      });
      try {
        await visible(upgrade.page.locator('.pf-sum'), 'starter plan footer');
        await upgrade.page
          .locator('.planopt')
          .filter({ has: upgrade.page.locator('#plan-builder') })
          .locator('label.ptext')
          .click();
        expect(
          (await upgrade.page.locator('.pf-sum').innerText())
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase(),
        ).toBe('selected builder · $10.00/month · $5.00 more per month');
        expect(await text(upgrade.page.locator('.pf-note'))).toContain(
          'changing plans opens a hosted payment page',
        );
        await upgrade.page
          .getByRole('button', { name: 'Upgrade to Builder', exact: true })
          .click();
        await expect
          .poll(() => written.at(-1)?.body, { timeout: 15_000 })
          .toEqual({ tier: 'builder', studio_extra_blocks: 0 });
        expect(upgrade.failures).toEqual([]);
      } finally {
        await upgrade.page.context().close();
      }

      const restricted = await openPage(
        browser!,
        1280,
        origin,
        '/account/plan',
        {
          overrides: {
            '/v1/service-plan': {
              ...studioPlan,
              status: 'restricted',
              restricted_service_count: 2,
              restricted_services: [
                {
                  id: 's1',
                  name: 'Alpha',
                  project_id: 'p1',
                  project_name: 'One',
                },
                {
                  id: 's2',
                  name: 'Beta',
                  project_id: 'p2',
                  project_name: 'Two',
                },
              ],
            },
          },
        },
      );
      try {
        const body = restricted.page.locator('.f-main');
        await visible(body.locator('.planpick'), 'restricted plan picker');
        expect((await body.innerText()).toLowerCase()).toContain('restricted');
        expect(
          (await body.innerText()).replace(/\s+/g, ' ').toLowerCase(),
        ).toContain(
          'paused services 2 live services: alpha (one), beta (two) · they return when the plan covers them',
        );
        expect(
          await restricted.page
            .getByRole('button', { name: 'Current plan', exact: true })
            .isDisabled(),
        ).toBe(true);
        for (const id of ['#plan-starter', '#plan-builder', '#plan-studio']) {
          expect(await restricted.page.locator(id).isDisabled()).toBe(true);
        }
        expect(await text(restricted.page.locator('.pf-note'))).toBe(
          'the service plan is restricted. the plan cannot be changed right now.',
        );
        expect(restricted.failures).toEqual([]);
      } finally {
        await restricted.page.context().close();
      }

      const pastDue = await openPage(browser!, 1280, origin, '/account/plan', {
        overrides: {
          '/v1/service-plan': {
            ...studioPlan,
            status: 'past_due',
            grace_ends_at: '2027-01-08T00:00:00.000Z',
            pending_change: {
              tier: 'builder',
              studio_extra_blocks: 0,
              effective_at: '2027-02-01T00:00:00.000Z',
            },
          },
        },
      });
      try {
        const body = pastDue.page.locator('.f-main');
        await visible(body.locator('.planpick'), 'past due plan picker');
        const flat = (await body.innerText())
          .replace(/\s+/g, ' ')
          .toLowerCase();
        expect(flat).toContain('past due');
        expect(flat).toContain(
          'grace ends 8 january 2027 · live services keep running until then',
        );
        expect(flat).not.toContain('renews 1 january 2027');
        expect(pastDue.failures).toEqual([]);
      } finally {
        await pastDue.page.context().close();
      }

      const pending = await openPage(browser!, 1280, origin, '/account/plan', {
        overrides: {
          '/v1/service-plan': {
            ...studioPlan,
            pending_change: {
              tier: 'builder',
              studio_extra_blocks: 0,
              effective_at: '2027-02-01T00:00:00.000Z',
            },
          },
        },
      });
      try {
        const body = pending.page.locator('.f-main');
        await visible(body.locator('.planpick'), 'pending change plan picker');
        expect(
          (await body.innerText()).replace(/\s+/g, ' ').toLowerCase(),
        ).toContain('renews 1 january 2027 · then builder · $10.00/month');
        expect(pending.failures).toEqual([]);
      } finally {
        await pending.page.context().close();
      }

      const free = await openPage(browser!, 1280, origin, '/account/plan', {
        overrides: {
          '/v1/service-plan': {
            ...studioPlan,
            status: 'active',
            tier: 'free',
            studio_extra_blocks: 0,
            price_minor: 0,
            waffo_order_id: null,
            current_period_end: null,
            live_service_limit: 0,
            live_services: 0,
            available_live_services: 0,
            sandbox_limit: 1,
            sandbox_projects: 0,
          },
        },
      });
      try {
        const body = free.page.locator('.f-main');
        await visible(body.locator('.planpick'), 'no subscription plan picker');
        const flat = (await body.innerText())
          .replace(/\s+/g, ' ')
          .toLowerCase();
        expect(flat).toContain('no subscription free');
        expect(flat).toContain(
          'choose a plan to publish live services and sandbox projects.',
        );
        expect(flat).not.toContain('what it covers');
        expect(flat).toContain('choose a plan');
        expect(
          (await free.page.locator('.pf-sum').innerText())
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase(),
        ).toBe('selected starter · $5.00/month');
        expect(
          await free.page
            .getByRole('button', { name: 'Start Starter', exact: true })
            .isDisabled(),
        ).toBe(false);
        expect(await text(free.page.locator('.pf-note'))).toBe(
          'you will go to a hosted payment page to start the plan. nothing is charged until you pay there.',
        );
        expect(free.failures).toEqual([]);
      } finally {
        await free.page.context().close();
      }
    },
  );

  it(
    'changes, saves and removes the notification email and signs out',
    { timeout: 120_000 },
    async () => {
      const written: { path: string; method: string; body: unknown }[] = [];
      const edit = await openPage(
        browser!,
        1280,
        origin,
        '/account/notifications',
        {
          written,
          replies: {
            '/v1/notifications': {
              status: 200,
              body: { email: 'n***@example.com' },
            },
          },
        },
      );
      try {
        const body = edit.page.locator('.f-main');
        await visible(body.locator('.emailnow'), 'saved notification email');
        expect(await body.locator('.emailnow').innerText()).toBe(
          'y***@northline.dev',
        );
        expect(await body.innerText()).toContain(
          'Platform alerts for this account go here. Buyers never see this address.',
        );
        await edit.page.getByRole('button', { name: 'Change email' }).click();
        const field = edit.page.getByLabel('New notification email');
        await visible(field, 'new notification email field');
        await field.fill('not-an-email');
        await edit.page.getByRole('button', { name: 'Save email' }).click();
        await visible(
          edit.page.getByText('Enter a valid email address.', { exact: true }),
          'invalid email error',
        );
        expect(written).toEqual([]);
        await field.fill('new@example.com');
        await edit.page.getByRole('button', { name: 'Save email' }).click();
        await visible(
          edit.page.getByText('Saved as n***@example.com.', { exact: true }),
          'saved notification email notice',
        );
        expect(await body.locator('.emailnow').innerText()).toBe(
          'n***@example.com',
        );
        expect(written).toEqual([
          {
            path: '/v1/notifications',
            method: 'PUT',
            body: { email: 'new@example.com' },
          },
        ]);
        await edit.page.getByRole('button', { name: 'Remove email' }).click();
        await visible(
          edit.page.getByText('Platform alerts will stop.', { exact: true }),
          'remove confirmation',
        );
        await edit.page.getByRole('button', { name: 'Keep email' }).click();
        expect(await body.locator('.emailnow').innerText()).toBe(
          'n***@example.com',
        );
        expect(written).toHaveLength(1);
        await edit.page.getByRole('button', { name: 'Change email' }).click();
        await visible(field, 'edit field before cancel');
        await edit.page.getByRole('button', { name: 'Cancel' }).click();
        expect(await body.locator('.emailnow').innerText()).toBe(
          'n***@example.com',
        );
        expect(written).toHaveLength(1);
        expect(edit.failures).toEqual([]);
      } finally {
        await edit.page.context().close();
      }

      const removeWritten: { path: string; method: string; body: unknown }[] =
        [];
      const remove = await openPage(
        browser!,
        390,
        origin,
        '/account/notifications',
        {
          written: removeWritten,
          replies: {
            '/v1/notifications': { status: 200, body: { email: null } },
          },
        },
      );
      try {
        await visible(remove.page.locator('.emailnow'), 'email before remove');
        await remove.page.getByRole('button', { name: 'Remove email' }).click();
        await visible(
          remove.page.getByText('Platform alerts will stop.', { exact: true }),
          'remove confirmation at 390px',
        );
        await remove.page
          .getByRole('button', { name: 'Remove email', exact: true })
          .last()
          .click();
        await visible(
          remove.page.getByText('No email set', { exact: true }),
          'no email state',
        );
        expect(await remove.page.locator('.f-main').innerText()).toContain(
          'Platform alerts are off. Add an email to receive them.',
        );
        expect(
          await remove.page
            .getByRole('button', { name: 'Add email', exact: true })
            .isVisible(),
        ).toBe(true);
        expect(removeWritten).toEqual([
          {
            path: '/v1/notifications',
            method: 'PUT',
            body: { email: null },
          },
        ]);
        expect(remove.failures).toEqual([]);
      } finally {
        await remove.page.context().close();
      }

      const noEmailWritten: {
        path: string;
        method: string;
        body: unknown;
      }[] = [];
      const noEmail = await openPage(
        browser!,
        1280,
        origin,
        '/account/notifications',
        {
          overrides: { '/v1/notifications': { email: null } },
          written: noEmailWritten,
        },
      );
      try {
        await visible(
          noEmail.page.getByText('No email set', { exact: true }),
          'no email initial state',
        );
        await noEmail.page.getByRole('button', { name: 'Add email' }).click();
        const field = noEmail.page.getByLabel('New notification email');
        await visible(field, 'add email field');
        await noEmail.page.getByRole('button', { name: 'Cancel' }).click();
        expect(
          await noEmail.page
            .getByRole('button', { name: 'Add email', exact: true })
            .isVisible(),
        ).toBe(true);
        expect(noEmailWritten).toEqual([]);
        expect(noEmail.failures).toEqual([]);
      } finally {
        await noEmail.page.context().close();
      }

      const identityWritten: {
        path: string;
        method: string;
        body: unknown;
      }[] = [];
      const identity = await openPage(
        browser!,
        1280,
        origin,
        '/account/identity',
        {
          overrides: { '/auth/providers': { providers: signInProviders } },
          written: identityWritten,
          replies: { '/auth/logout': { status: 200, body: {} } },
        },
      );
      try {
        const body = identity.page.locator('.f-main');
        await visible(body.locator('.sect.first'), 'identity section');
        const flat = (await body.innerText()).replace(/\s+/g, ' ');
        expect(flat).toContain(
          'The platform operator uses this ID for your account.',
        );
        expect(flat).toContain('Managed by the platform operator.');
        expect(flat).toContain(
          'The console does not list your sign-in methods.',
        );
        expect(flat).toContain(
          'Sign out of the creator console. You will need to sign in again.',
        );
        await identity.page
          .getByRole('button', { name: 'Sign out', exact: true })
          .click();
        await expect
          .poll(() => identityWritten, { timeout: 15_000 })
          .toEqual([{ path: '/auth/logout', method: 'POST', body: null }]);
        await visible(identity.page.locator('.entry-card'), 'sign-in page');
        expect(identity.failures).toEqual([]);
      } finally {
        await identity.page.context().close();
      }
    },
  );
});
