import type { IntegrationClaimCodeRequest } from '@hummingbird/contracts';

type IntegrationRequest = {
  body: IntegrationClaimCodeRequest;
  /** Indented JSON shown in the console. */
  pretty: string;
  curl: string;
};

/** Quote one shell argument with POSIX single quotes. */
function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/**
 * Build the strict claim-code request an outside system sends to an item
 * integration link. Only the required key and a positive offer price are
 * included, so the displayed body and copied curl stay valid JSON.
 */
export function buildIntegrationRequest(
  link: string,
  idempotencyKey: string,
  amountMinor?: number,
): IntegrationRequest {
  const body: IntegrationClaimCodeRequest = {
    idempotency_key: idempotencyKey,
    ...(typeof amountMinor === 'number' &&
    Number.isInteger(amountMinor) &&
    amountMinor > 0
      ? { amount_minor: amountMinor }
      : {}),
  };
  return {
    body,
    pretty: JSON.stringify(body, null, 2),
    curl: `curl -X POST ${shellQuote(link)} -H 'Content-Type: application/json' -d ${shellQuote(JSON.stringify(body))}`,
  };
}
