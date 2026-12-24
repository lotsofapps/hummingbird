import { describe, expect, it } from 'vitest';
import { integrationClaimCodeRequest } from '@hummingbird/contracts';
import { buildIntegrationRequest } from './integrationRequest';

const link =
  'https://api.example/v1/public/integrations/abcdef123456/claim-code';
const key = '11111111-1111-4111-8111-111111111111';

describe('integration link request', () => {
  it('builds the strict JSON body and a runnable curl with the actual price', () => {
    const request = buildIntegrationRequest(link, key, 2000);
    expect(request.body).toEqual({
      idempotency_key: key,
      amount_minor: 2000,
    });
    expect(integrationClaimCodeRequest.parse(request.body)).toEqual(
      request.body,
    );
    expect(JSON.parse(request.pretty)).toEqual(request.body);
    expect(request.curl).toBe(
      `curl -X POST '${link}' -H 'Content-Type: application/json' -d '${JSON.stringify(request.body)}'`,
    );
    expect(request.curl).not.toContain('Authorization');
    expect(request.curl).not.toContain('payment_code');
    expect(request.curl).not.toContain('channel');
  });

  it('omits amount_minor when no positive integer price is known', () => {
    for (const price of [undefined, 0, -100, 20.5]) {
      const request = buildIntegrationRequest(link, key, price);
      expect(request.body).toEqual({ idempotency_key: key });
      expect(JSON.parse(request.pretty)).toEqual({ idempotency_key: key });
      expect(integrationClaimCodeRequest.parse(request.body)).toEqual(
        request.body,
      );
      expect(request.curl).toContain(`-d '{"idempotency_key":"${key}"}'`);
    }
  });

  it('quotes a single quote inside shell arguments', () => {
    const tricky = "https://api.example/v1/public/integrations/ab'c/claim-code";
    const request = buildIntegrationRequest(tricky, key, 500);
    expect(request.curl).toContain(
      "-X POST 'https://api.example/v1/public/integrations/ab'\\''c/claim-code'",
    );
  });
});
