import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import guideMarkdown from '../../../../docs/guide/hummingbird-guide.md?raw';
import { SignInOptions } from '../App';
import { BuyerShell } from '@hummingbird/buyer-ui';
import { GuidePage } from './GuidePage';
import { buildLlmsTxt } from './llms';
import { renderMarkdown } from './markdown';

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
  });

  it('keeps the canonical guide complete across every user-facing area', () => {
    const expected = [
      '## For agents',
      '### Base URLs',
      '### Endpoint index',
      "### Serve the buyer's use link",
      '## Buyer journey',
      '## Creator and service setup',
      '## Your service endpoint contract',
      '## Paid notice',
      '## Usage API and budget ledger',
      '## Off-platform sales and claim codes',
      '## Creator reads and activity',
      '## SDK reference',
      '## API reference',
      '## Limits and timeouts',
      '## Security and logging',
      '## Testing on staging',
      '## Troubleshooting',
      'GET /v1/public/items/:linkId',
      'POST /v1/public/checkouts',
      'POST /v1/public/claims/redeem',
      '<service_url>?hb_use=<secret>',
      'POST /v1/usage/authorize',
      'POST /v1/usage/settle',
      'POST /v1/usage/release',
      'POST /v1/tickets',
      'POST /v1/items/:id/claim-code',
      'POST /v1/orders/:id/paid-notice',
      'POST /v1/public/purchase-recovery',
      'verifyPaddleWebhook',
      'convertPaddleWebhook',
      'postPaidNotice',
      'issueClaimCode',
    ];
    for (const item of expected) {
      expect(guideMarkdown).toContain(item);
    }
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
    const usage = facts.endpoints.find((entry) => entry.area === 'Usage API');
    expect(usage?.routes).toContain('POST /v1/usage/authorize');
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
