import { describe, expect, it } from 'vitest';
import {
  createHttpMetrics,
  createMetricsRegistry,
  createRunLog,
  type Gauge,
  type RunEventFields,
} from './index.js';

describe('metrics registry', () => {
  it('accumulates counters per label set', () => {
    const metrics = createMetricsRegistry();
    const counter = metrics.counter('orders_total', 'Orders by state.');
    counter.inc({ state: 'paid' });
    counter.inc({ state: 'paid' }, 2);
    counter.inc({ state: 'pending' });

    expect(metrics.render()).toBe(
      [
        '# HELP orders_total Orders by state.',
        '# TYPE orders_total counter',
        'orders_total{state="paid"} 3',
        'orders_total{state="pending"} 1',
        '',
      ].join('\n'),
    );
  });

  it('escapes label values and help text', () => {
    const metrics = createMetricsRegistry();
    metrics
      .counter('events_total', 'Events.\nAll of them.')
      .inc({ route: 'a"b\\c\nd' });
    expect(metrics.render()).toContain(
      'events_total{route="a\\"b\\\\c\\nd"} 1',
    );
    expect(metrics.render()).toContain(
      '# HELP events_total Events.\\nAll of them.',
    );
  });

  it('renders cumulative histogram buckets with sum and count', () => {
    const metrics = createMetricsRegistry();
    const histogram = metrics.histogram(
      'latency_seconds',
      'Latency.',
      [0.1, 0.5],
    );
    histogram.observe({ route: '/a' }, 0.05);
    histogram.observe({ route: '/a' }, 0.3);
    histogram.observe({ route: '/a' }, 2);

    const rendered = metrics.render();
    expect(rendered).toContain('latency_seconds_bucket{le="0.1",route="/a"} 1');
    expect(rendered).toContain('latency_seconds_bucket{le="0.5",route="/a"} 2');
    expect(rendered).toContain(
      'latency_seconds_bucket{le="+Inf",route="/a"} 3',
    );
    expect(rendered).toContain('latency_seconds_count{route="/a"} 3');
    expect(rendered).toContain('latency_seconds_sum{route="/a"} 2.35');
  });

  it('renders gauges after registered metrics', () => {
    const metrics = createMetricsRegistry();
    metrics.counter('requests_total', 'Requests.').inc();
    const gauges: Gauge[] = [
      { name: 'orders_pending', help: 'Pending orders.', value: 2 },
    ];
    expect(metrics.render(gauges)).toContain('orders_pending 2');
  });

  it('refuses one name registered as two metric types', () => {
    const metrics = createMetricsRegistry();
    metrics.counter('mixed', 'Counter.');
    expect(() => metrics.histogram('mixed', 'Histogram.', [1])).toThrow(
      'already registered as counter',
    );
  });
});

describe('http metrics', () => {
  it('records routed requests with the route pattern', () => {
    const metrics = createMetricsRegistry();
    const http = createHttpMetrics(metrics);
    const request = {
      method: 'POST',
      url: '/v1/usage/authorize',
      routeOptions: { url: '/v1/usage/authorize' },
    };
    http.onRequest(request);
    http.onResponse(request, { statusCode: 200 });

    const rendered = metrics.render();
    expect(rendered).toContain(
      'http_requests_total{method="POST",route="/v1/usage/authorize",status="200"} 1',
    );
    expect(rendered).toMatch(
      /http_request_duration_seconds_count\{method="POST",route="\/v1\/usage\/authorize",status="200"\} 1/,
    );
  });

  it('labels unrouted requests and skips health endpoints', () => {
    const metrics = createMetricsRegistry();
    const http = createHttpMetrics(metrics);
    const missing = { method: 'GET', url: '/v1/missing' };
    http.onRequest(missing);
    http.onResponse(missing, { statusCode: 404 });

    const health = { method: 'GET', url: '/healthz' };
    http.onRequest(health);
    http.onResponse(health, { statusCode: 200 });

    const rendered = metrics.render();
    expect(rendered).toContain('route="unmatched",status="404"} 1');
    expect(rendered).not.toContain('/healthz');
  });
});

describe('run log', () => {
  it('writes one structured line with the event name and the run id', () => {
    const lines: Record<string, unknown>[] = [];
    const run = createRunLog({
      runId: 'run-1',
      now: () => new Date('2026-02-01T00:00:00Z'),
      write: (line) => lines.push(line),
    });

    run.event('checkout.started', {
      order_id: 'order-1',
      item_id: 'item-1',
      connection_id: 'connection-1',
    });

    expect(lines).toEqual([
      {
        time: '2026-02-01T00:00:00.000Z',
        event: 'checkout.started',
        run_id: 'run-1',
        order_id: 'order-1',
        item_id: 'item-1',
        connection_id: 'connection-1',
      },
    ]);
  });

  it('drops secret-shaped fields and email-shaped values', () => {
    const lines: Record<string, unknown>[] = [];
    const run = createRunLog({
      runId: 'run-1',
      write: (line) => lines.push(line),
    });
    const forbidden = {
      claim_code: 'ABC-123',
      access_secret: 'secret-value',
      creator_key: 'fm_live_key',
      api_key: 'pdl_live_key',
      webhook_secret: 'webhook-value',
      oidc_secret: 'oidc-value',
      buyer_email: 'buyer@example.com',
      order_id: 'buyer@example.com',
      cause: 'ok',
    } as unknown as RunEventFields;

    run.event('claim.redeemed', forbidden);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual({
      time: expect.any(String),
      event: 'claim.redeemed',
      run_id: 'run-1',
      cause: 'ok',
    });
  });
});
