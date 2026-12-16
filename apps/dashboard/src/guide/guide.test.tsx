import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import guideMarkdown from '../../../../docs/guide/hummingbird-guide.md?raw';
import { SignInOptions } from '../App';
import { BuyerShell } from '@hummingbird/buyer-ui';
import { GuidePage } from './GuidePage';
import { buildLlmsTxt } from './llms';
import { extractGuideHeadings, renderMarkdown } from './markdown';

describe('public Hummingbird guide', () => {
  it('renders the canonical guide publicly with no session or API calls', () => {
    const html = renderToStaticMarkup(<GuidePage />);
    expect(html).toContain('<h1 id="hummingbird-guide"');
    expect(html).toContain('Hummingbird guide');
    expect(html).toContain('<h2 id="for-agents">');
    expect(html).toContain('https://flea-market-dashboard.onrender.com');
    expect(html).toContain('POST /v1/usage/authorize');
    expect(html).toContain('POST /v1/items/:id/claim-code');
    expect(html).toContain('POST /v1/orders/:id/paid-notice');
    expect(html).toContain('href="/guide.md"');
    expect(html).toContain('href="/llms.txt"');
    expect(html).toContain('href="#errors-and-remedies"');
    expect(html).toContain('issueClaimCode');
    expect(html).toContain('hb_use');
    expect(html).toContain('id="serve-the-buyers-use-link"');
    expect(html).toContain('aria-label="Guide contents"');
    expect(html).toContain('href="#main-workflows"');
    expect(html).toContain('href="#orders-entitlements-and-claims-api"');
    expect(html).toContain('href="#serve-the-buyers-use-link"');
  });

  it('builds a contents menu whose links match the real heading ids', () => {
    const html = renderToStaticMarkup(<GuidePage />);
    const menuMatch = /<nav class="guide-toc[^"]*"[^>]*>[\s\S]*?<\/nav>/.exec(
      html,
    );
    expect(menuMatch).not.toBeNull();
    const menuHrefs = [...menuMatch![0].matchAll(/href="#([^"]+)"/g)].map(
      (match) => match[1]!,
    );
    const headingIds = [...html.matchAll(/<h[23] id="([^"]+)"/g)].map(
      (match) => match[1]!,
    );
    const expectedIds = extractGuideHeadings(guideMarkdown).map(
      (heading) => heading.id,
    );
    expect(menuHrefs.length).toBeGreaterThan(20);
    expect(menuHrefs).toEqual(expectedIds);
    expect(menuHrefs).toEqual(headingIds);
    expect(new Set(menuHrefs).size).toBe(menuHrefs.length);
    expect(html).toContain('aria-controls="guide-toc-list"');
    expect(html).toContain('aria-expanded="true"');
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
      '### Workflow 4: Off-platform sale',
      '## Buyer journey',
      '## Creator and service setup',
      '### Creator API base URL and auth',
      "### Serve the buyer's use link",
      '### Project services',
      '## Your service endpoint contract',
      '## Paid notice',
      '## Usage API and budget ledger',
      '## Off-platform sales and claim codes',
      '## Orders, entitlements, and claims API',
      '### Orders',
      '### Entitlements',
      '### Claims',
      '### Audit, alerts, and notifications',
      '### Provider fees',
      '## SDK reference',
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
      'GET /v1/provider-fees',
      'POST /v1/projects/:id/unarchive',
      'POST /v1/usage/authorize',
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
      'verifyPaddleWebhook',
      'convertPaddleWebhook',
      'postPaidNotice',
      'issueClaimCode',
      'authorizeUsage',
    ];
    for (const item of expected) {
      expect(guideMarkdown).toContain(item);
    }
    expect(guideMarkdown).not.toMatch(/provider[ _-]?connection/i);
  });

  it('builds the agent index from the same Markdown with structured facts', () => {
    const llms = buildLlmsTxt(guideMarkdown);
    expect(llms).toContain('# Hummingbird');
    expect(llms).toContain('- Canonical raw Markdown: /guide.md');
    expect(llms).toContain('## For agents');
    expect(llms).toContain('[Errors and remedies](/guide#errors-and-remedies)');
    expect(llms).toContain('https://flea-market-dashboard.onrender.com');
    expect(llms).toContain('http://127.0.0.1:8080');
    expect(llms).toContain('hb_use');
    expect(llms).toContain('**Use link:**');
    expect(llms).toContain('## Guide sections');
    expect(llms).toContain(
      '[Usage API and budget ledger](/guide#usage-api-and-budget-ledger)',
    );
    expect(llms).toContain(
      '[Orders, entitlements, and claims API](/guide#orders-entitlements-and-claims-api)',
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
      (entry) => entry.area === 'Off-platform',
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
    expect(usage?.routes).toContain('POST /v1/usage/authorize');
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

  it('links the guide from the public buyer frame and sign-in landing', () => {
    expect(
      renderToStaticMarkup(
        <BuyerShell provider="paddle">
          <p>Offer</p>
        </BuyerShell>,
      ),
    ).toContain('href="/guide"');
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

  it('renders Markdown safely, including pipes in code cells and multiline code spans', () => {
    const nodes = renderMarkdown(
      [
        '# Title',
        '',
        'Inline `one\ntwo` and **bold** and [link](#title) and [bad](javascript:alert(1)).',
        '',
        '| Name | Body |',
        '| --- | --- |',
        '| key | `{"kind":"a"|"b"}` |',
        '',
        '1. First',
        '   continued',
        '2. Second',
        '',
        '```json',
        '{"ok":true}',
        '```',
      ].join('\n'),
    );
    const html = renderToStaticMarkup(<>{nodes}</>);
    expect(html).toContain('<h1 id="title" class="guide-md-title">Title</h1>');
    expect(html).toContain('<code>one two</code>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('href="#title"');
    expect(html).not.toContain('javascript:');
    expect(html).toContain(
      '<code>{&quot;kind&quot;:&quot;a&quot;|&quot;b&quot;}</code>',
    );
    expect(html).toContain('<li>First continued</li>');
    expect(html).toContain(
      '<code class="language-json">{&quot;ok&quot;:true}</code>',
    );
  });
});
