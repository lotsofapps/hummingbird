import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import guideMarkdown from '../../../../docs/guide/hummingbird-guide.md?raw';
import { SignInOptions } from '../App';
import { BuyerShell } from '@hummingbird/buyer-ui';
import { GuidePage } from './GuidePage';
import { buildLlmsTxt } from './llms';

describe('public Hummingbird guide', () => {
  it('renders the public human guide with no session or API calls', () => {
    const html = renderToStaticMarkup(<GuidePage />);
    expect(html).toContain('class="guide-human"');
    expect(html).toContain('<h1>Guide</h1>');
    expect(html).toContain('How it fits together');
    expect(html).toContain('Set up an offer');
    expect(html).toContain('A buyer gets access');
    expect(html).toContain('Meter usage');
    expect(html).toContain('Direct sale');
    expect(html).toContain('Recover a purchase');
    expect(html).toContain('API tokens and Service secrets');
    expect(html).toContain('Endpoints');
    expect(html).toContain('Errors');
    expect(html).toContain('flea-market-dashboard.onrender.com');
    expect(html).toContain('http://127.0.0.1:8080');
    expect(html).toContain('POST /v1/availability');
    expect(html).toContain('hb_use');
    expect(html).toContain('href="/guide.md"');
    expect(html).toContain('href="/llms.txt"');
    expect(html).toContain('href="/"');
    expect(html).toContain('aria-label="Guide contents"');
    expect(html).toContain('id="creator-api-base-url-and-auth"');
    expect(html).toContain('id="your-service-endpoint-contract"');
    expect(html).toContain('id="paid-notice"');
  });

  it('builds a contents menu that targets every guide chapter', () => {
    const html = renderToStaticMarkup(<GuidePage />);
    const menuMatch = /<nav class="toc"[^>]*>[\s\S]*?<\/nav>/.exec(html);
    expect(menuMatch).not.toBeNull();
    const menuHrefs = [...menuMatch![0].matchAll(/href="#([^"]+)"/g)].map(
      (match) => match[1]!,
    );
    const chapterIds = [
      ...html.matchAll(/<section class="chapter" id="([^"]+)"/g),
    ].map((match) => match[1]!);
    expect(menuHrefs).toEqual([
      'start',
      'setup',
      'buy',
      'use',
      'off',
      'rec',
      'credentials',
      'end',
      'err',
    ]);
    expect(menuHrefs).toEqual(chapterIds);
    expect(new Set(menuHrefs).size).toBe(menuHrefs.length);
  });

  it('keeps the canonical guide complete across every user-facing area', () => {
    const expected = [
      '## For agents',
      '### Base URLs',
      '### Endpoint index',
      '## Main workflows',
      '### Workflow 1: Set up a creator and publish a card offer',
      '### Workflow 2: Buyer purchase, claim, use link, and usage',
      '### Workflow 3: Recover a purchase',
      '### Workflow 4: Direct sale',
      '## Buyer journey',
      '## Creator and service setup',
      '### Creator API base URL and auth',
      "### Serve the buyer's use link",
      '### Project services',
      '## Your service endpoint contract',
      '## Paid notice',
      '## Usage API and budget ledger',
      '## Direct sales and claim codes',
      '## Orders, entitlements, and claims API',
      '### Orders',
      '### Entitlements',
      '### Claims',
      '### Audit, alerts, and notifications',
      '## API reference',
      '## Limits and timeouts',
      '## Security and logging',
      '## Testing on staging',
      '## Troubleshooting',
      'GET /v1/public/items/:linkId',
      'GET /v1/public/config',
      'POST /v1/public/checkouts',
      'POST /v1/public/claims/preview',
      'POST /v1/public/claims/redeem',
      '/redeem',
      'GET /v1/orders?project_id=',
      'GET /v1/orders/:id?project_id=',
      'GET /v1/entitlements?project_id=',
      'GET /v1/claims?project_id=',
      'POST /v1/claims/:id/reveal?project_id=',
      'PUT /v1/notifications',
      'GET /v1/audit?project_id=',
      'GET /v1/alerts?project_id=',
      'POST /v1/projects/:id/unarchive',
      'POST /v1/projects/:id/demote',
      'POST /v1/usage/hold',
      'POST /v1/usage/settle',
      'POST /v1/usage/release',
      'POST /v1/tickets',
      'POST /v1/items/:id/claim-code',
      'POST /v1/items/:id/integration-links',
      'GET /v1/items/:id/integration-links?project_id=',
      'DELETE /v1/integration-links/:id?project_id=',
      'POST /v1/public/integrations/:token/claim-code',
      'payment_code',
      'integration link not found',
      'POST /v1/orders/:id/paid-notice',
      'GET /v1/services?project_id=',
      'POST /v1/services',
      'POST /v1/public/purchase-recovery',
      '<service_url>?hb_use=<secret>',
      'hb_use',
      'hb_purchase',
      'fm_purchase',
    ];
    for (const item of expected) {
      expect(guideMarkdown).toContain(item);
    }
    expect(guideMarkdown).not.toMatch(/provider[ _-]?connection/i);
    expect(guideMarkdown).not.toMatch(
      /provider_discount_ref|provider_price_id|provider-fees|provider\/catalog|provider-price|payment provider/i,
    );
  });

  it('builds the agent index from the same Markdown with structured facts', () => {
    const llms = buildLlmsTxt(guideMarkdown);
    expect(llms).toContain('# Hummingbird');
    expect(llms).toContain('- Canonical raw Markdown: /guide.md');
    expect(llms).toContain(
      'It is built from the canonical Markdown at /guide.md. The human guide is at /guide.',
    );
    expect(llms).toContain('## For agents');
    expect(llms).toContain(
      '[Errors and remedies](/guide.md#errors-and-remedies)',
    );
    expect(llms).toContain('https://flea-market-dashboard.onrender.com');
    expect(llms).toContain('http://127.0.0.1:8080');
    expect(llms).toContain('hb_use');
    expect(llms).toContain('**Use link:**');
    expect(llms).toContain('## Guide sections');
    expect(llms).toContain(
      '[Usage API and budget ledger](/guide.md#usage-api-and-budget-ledger)',
    );
    expect(llms).toContain(
      '[Orders, entitlements, and claims API](/guide.md#orders-entitlements-and-claims-api)',
    );
    expect(llms).not.toMatch(/provider[ _-]?connection/i);

    const factsMatch = /## Structured facts\n\n```json\n([\s\S]*?)\n```/.exec(
      llms,
    );
    expect(factsMatch).not.toBeNull();
    const facts = JSON.parse(factsMatch![1]!) as {
      name: string;
      canonicalMarkdown: string;
      baseUrls: { environment: string; baseUrl: string; notes: string }[];
      endpoints: { area: string; routes: string[] }[];
    };
    expect(facts.name).toBe('Hummingbird');
    expect(facts.canonicalMarkdown).toBe('/guide.md');
    expect(facts.baseUrls).toHaveLength(3);
    expect(
      facts.baseUrls.find((entry) => entry.environment === 'Production')
        ?.baseUrl,
    ).toBe('https://flea-market-dashboard.onrender.com');
    const offPlatform = facts.endpoints.find(
      (entry) => entry.area === 'Direct sale',
    );
    expect(offPlatform?.routes).toContain('POST /v1/tickets');
    expect(offPlatform?.routes).toContain('POST /v1/items/:id/claim-code');
    expect(offPlatform?.routes).toContain(
      'POST /v1/items/:id/integration-links',
    );
    expect(offPlatform?.routes).toContain(
      'GET /v1/items/:id/integration-links?project_id=',
    );
    expect(offPlatform?.routes).toContain(
      'DELETE /v1/integration-links/:id?project_id=',
    );
    const usage = facts.endpoints.find((entry) => entry.area === 'Usage API');
    expect(usage?.routes).toContain('POST /v1/usage/hold');
    const orders = facts.endpoints.find(
      (entry) => entry.area === 'Orders and creator reads',
    );
    expect(orders?.routes).toContain('GET /v1/orders?project_id=&limit=');
    expect(orders?.routes).toContain('POST /v1/claims/:id/reveal?project_id=');
    const buyer = facts.endpoints.find(
      (entry) => entry.area === 'Public buyer',
    );
    expect(buyer?.routes).toContain('GET /v1/public/config');
    expect(buyer?.routes).toContain(
      'POST /v1/public/integrations/:token/claim-code',
    );
  });

  it('links purchases from the public buyer frame and the guide from sign-in', () => {
    const buyerFrame = renderToStaticMarkup(
      <BuyerShell>
        <p>Offer</p>
      </BuyerShell>,
    );
    expect(buyerFrame).toContain(
      '<a class="buyer-nav-link" href="/purchases">Your purchases</a>',
    );
    expect(buyerFrame).not.toContain('href="/guide"');
    expect(
      renderToStaticMarkup(
        <SignInOptions
          providers={[
            { id: 'oidc', label: 'OIDC', login_path: '/auth/login/oidc' },
          ]}
        />,
      ),
    ).toContain('href="/guide"');
  });
});
