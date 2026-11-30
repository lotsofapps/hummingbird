export type AlertFetch = (url: URL, init: RequestInit) => Promise<Response>;

export type AlertEvent = {
  type:
    | 'confirmation_pending'
    | 'replacement_unavailable'
    | 'resolution_required'
    | 'payment_amount_mismatch';
  creatorId: string;
  orderId: string;
};

export function createWebhookAlerter(
  url: string,
  fetchImpl: AlertFetch = (target, init) => fetch(target, init),
): (event: AlertEvent) => Promise<void> {
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:')
    throw new Error('ALERT_WEBHOOK_URL must use HTTPS');
  if (endpoint.username || endpoint.password)
    throw new Error('ALERT_WEBHOOK_URL must not contain credentials');
  return async (event) => {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(event),
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok)
      throw new Error(`alert webhook returned ${response.status}`);
  };
}
