import { describe, expect, it, vi } from 'vitest';
import { createWebhookAlerter, type AlertFetch } from './alerts.js';

const respond = (status: number) => new Response(null, { status });

describe('confirmation alert webhook', () => {
  it('posts the alert as JSON to the configured URL', async () => {
    const fetchImpl = vi.fn<AlertFetch>(async () => respond(204));
    const alert = createWebhookAlerter('https://ops.example/alerts', fetchImpl);

    await alert({
      type: 'confirmation_pending',
      creatorId: 'creator-1',
      orderId: 'order-1',
    });

    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url.toString()).toBe('https://ops.example/alerts');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({
      type: 'confirmation_pending',
      creatorId: 'creator-1',
      orderId: 'order-1',
    });
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('rejects a non-2xx response', async () => {
    const alert = createWebhookAlerter('https://ops.example/alerts', async () =>
      respond(500),
    );
    await expect(
      alert({
        type: 'replacement_unavailable',
        creatorId: 'creator-1',
        orderId: 'order-1',
      }),
    ).rejects.toThrow('alert webhook returned 500');
  });

  it('rejects a URL that is not HTTPS', () => {
    expect(() => createWebhookAlerter('http://ops.example/alerts')).toThrow(
      'ALERT_WEBHOOK_URL must use HTTPS',
    );
  });
});
