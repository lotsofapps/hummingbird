import { describe, expect, it } from 'vitest';
import {
  assertLogLine,
  createHttpMetrics,
  createMetricsRegistry,
  createRunLog,
  createServiceLog,
  logEventNames,
  LogLineRefused,
  serviceLoggerOptions,
  serviceSink,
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

  it('reuses a metric registered twice with the same type', () => {
    const metrics = createMetricsRegistry();
    metrics.counter('requests_total', 'Requests.').inc();
    metrics.counter('requests_total', 'Requests.').inc();
    metrics.histogram('latency_seconds', 'Latency.', [1]).observe({}, 0.5);
    metrics.histogram('latency_seconds', 'Latency.', [1]).observe({}, 0.5);
    const rendered = metrics.render();
    expect(rendered).toContain('requests_total 2');
    expect(rendered).toContain('latency_seconds_count 2');
  });

  it('refuses invalid metric names and labels', () => {
    const metrics = createMetricsRegistry();
    expect(() => metrics.counter('bad name', 'Bad.')).toThrow(
      'Invalid metric name: bad name',
    );
    expect(() =>
      metrics.counter('ok_total', 'Ok.').inc({ 'bad label': 'x' }),
    ).toThrow('Invalid label name: bad label');
  });

  it('refuses an empty histogram and a non-finite observation', () => {
    const metrics = createMetricsRegistry();
    expect(() => metrics.histogram('empty_seconds', 'Empty.', [])).toThrow(
      'Histogram empty_seconds needs at least one bucket',
    );
    expect(() =>
      metrics.histogram('ok_seconds', 'Ok.', [1]).observe({}, Number.NaN),
    ).toThrow('Histogram ok_seconds observed a non-finite value');
  });

  it('renders an empty registry as an empty string', () => {
    expect(createMetricsRegistry().render()).toBe('');
  });

  it('treats label sets with a different key order as one series', () => {
    const metrics = createMetricsRegistry();
    const counter = metrics.counter('sorted_total', 'Sorted.');
    counter.inc({ b: '2', a: '1' });
    counter.inc({ a: '1', b: '2' });
    expect(metrics.render()).toContain('sorted_total{a="1",b="2"} 2');
  });
});

describe('http metrics', () => {
  it('records routed requests with the route pattern', () => {
    const metrics = createMetricsRegistry();
    const http = createHttpMetrics(metrics);
    const request = {
      method: 'POST',
      url: '/v1/usage/hold',
      routeOptions: { url: '/v1/usage/hold' },
    };
    http.onRequest(request);
    http.onResponse(request, { statusCode: 200 });

    const rendered = metrics.render();
    expect(rendered).toContain(
      'http_requests_total{method="POST",route="/v1/usage/hold",status="200"} 1',
    );
    expect(rendered).toMatch(
      /http_request_duration_seconds_count\{method="POST",route="\/v1\/usage\/hold",status="200"\} 1/,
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
      service: 'creator-api',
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
        ts: '2026-02-01T00:00:00.000Z',
        level: 'info',
        service: 'creator-api',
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
      service: 'usage-api',
      write: (line) => lines.push(line),
    });
    const forbidden = {
      claim_code: 'ABC-123',
      access_secret: 'secret-value',
      api_token: 'hb_live_token',
      api_key: 'pdl_live_key',
      client_secret: 'client-secret-value',
      oidc_secret: 'oidc-value',
      buyer_email: 'buyer@example.com',
      integration_link:
        'https://buyer.example/v1/public/integrations/token/claim-code',
      order_id: 'buyer@example.com',
      cause: 'ok',
    } as unknown as RunEventFields;

    run.event('claim.redeemed', forbidden);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual({
      ts: expect.any(String),
      level: 'info',
      service: 'usage-api',
      event: 'claim.redeemed',
      run_id: 'run-1',
      cause: 'ok',
    });
  });

  it('drops empty or missing run fields', () => {
    const lines: Record<string, unknown>[] = [];
    const run = createRunLog({
      runId: 'run-1',
      service: 'usage-api',
      now: () => new Date('2026-02-01T00:00:00Z'),
      write: (line) => lines.push(line),
    });
    run.event('order.paid', { order_id: null, outcome: '', cause: 'ok' });

    expect(lines[0]).toMatchObject({ cause: 'ok' });
    expect(lines[0]).not.toHaveProperty('order_id');
    expect(lines[0]).not.toHaveProperty('outcome');
  });
});

function validLine(): Record<string, unknown> {
  return {
    ts: '2026-11-19T16:16:01.296Z',
    level: 'info',
    service: 'creator-api',
    event: 'order.paid',
    req_id: 'req-e',
    run_id: 'fb-run-1',
    order_id: '02235166-159d-4c68-8254-da80e142429c',
    outcome: 'paid',
  };
}

describe('pino wiring', () => {
  it('sends a line through its level without repeating level or service', () => {
    const calls: [string, object][] = [];
    const logger = {
      debug: (line: object) => calls.push(['debug', line]),
      info: (line: object) => calls.push(['info', line]),
      warn: (line: object) => calls.push(['warn', line]),
      error: (line: object) => calls.push(['error', line]),
    };
    const sink = serviceSink(logger);
    sink(validLine());
    sink({
      ts: '2026-11-19T16:16:01.296Z',
      level: 'warn',
      service: 'usage-api',
      event: 'request.failed',
    });

    expect(calls).toEqual([
      [
        'info',
        {
          ts: '2026-11-19T16:16:01.296Z',
          event: 'order.paid',
          req_id: 'req-e',
          run_id: 'fb-run-1',
          order_id: '02235166-159d-4c68-8254-da80e142429c',
          outcome: 'paid',
        },
      ],
      ['warn', { ts: '2026-11-19T16:16:01.296Z', event: 'request.failed' }],
    ]);
  });

  it('builds logger options with the service and the default level', () => {
    const options = serviceLoggerOptions('creator-api');
    expect(options.level).toBe('info');
    expect(options.base).toEqual({ service: 'creator-api' });
    expect(options.timestamp).toBe(false);
    expect(options.formatters.level('warn')).toEqual({ level: 'warn' });
    expect(serviceLoggerOptions('edge', 'debug').level).toBe('debug');
  });
});

describe('observability log standard', () => {
  it('refuses a line that is missing a required field or invents an event', () => {
    expect(() => assertLogLine(validLine())).not.toThrow();

    const missingService = validLine();
    delete missingService.service;
    expect(() => assertLogLine(missingService)).toThrow(
      'log line refused: missing_field: service',
    );

    expect(() =>
      assertLogLine({ ...validLine(), event: 'order.piad' }),
    ).toThrow('log line refused: unknown_event: order.piad');

    const withClaimCode = { ...validLine(), claim_code: 'FM-CODE-1234' };
    expect(() => assertLogLine(withClaimCode)).toThrow(
      'log line refused: secret_field: claim_code',
    );
    // The reason names the field; the value it refused is never printed.
    try {
      assertLogLine(withClaimCode);
    } catch (error) {
      expect(error).toBeInstanceOf(LogLineRefused);
      expect(String(error)).not.toContain('FM-CODE-1234');
    }
  });

  it('drops and refuses a use-link code in a field or value', () => {
    const lines: Record<string, unknown>[] = [];
    const log = createServiceLog({
      service: 'fake-creator',
      now: () => new Date('2026-02-01T00:00:00Z'),
      write: (line) => lines.push(line),
    });

    log.write({
      event: 'creator.use.held',
      outcome: 'allowed',
      route: '/use?hb_use=secret-value',
      hb_use: 'secret-value',
      use_link: 'https://creator.example/use?hb_use=secret-value',
    });

    expect(lines).toEqual([
      {
        ts: '2026-02-01T00:00:00.000Z',
        level: 'info',
        service: 'fake-creator',
        event: 'creator.use.held',
        outcome: 'allowed',
      },
    ]);
    expect(() =>
      assertLogLine({ ...validLine(), hb_use: 'secret-value' }),
    ).toThrow('log line refused: secret_field: hb_use');
    expect(() =>
      assertLogLine({
        ...validLine(),
        route: '/use?hb_use=secret-value',
      }),
    ).toThrow('log line refused: use_code_value: route');
  });

  it('refuses an email value and an unknown level with a named reason', () => {
    expect(() =>
      assertLogLine({ ...validLine(), cause: 'sent to buyer@example.com' }),
    ).toThrow('log line refused: email_value: cause');
    expect(() => assertLogLine({ ...validLine(), level: 'verbose' })).toThrow(
      'log line refused: invalid_field: level',
    );
  });

  it('refuses a non-object line, an unknown service and a bad timestamp', () => {
    expect(() => assertLogLine(null)).toThrow(
      'log line refused: not_an_object: a line is one JSON object',
    );
    expect(() => assertLogLine([])).toThrow('not_an_object');
    expect(() => assertLogLine({ ...validLine(), service: 'other' })).toThrow(
      'log line refused: invalid_field: service',
    );
    expect(() => assertLogLine({ ...validLine(), ts: 'not-a-date' })).toThrow(
      'log line refused: invalid_field: ts',
    );
  });

  it('drops empty fields and stamps the current time when none is given', () => {
    const lines: Record<string, unknown>[] = [];
    const log = createServiceLog({
      service: 'jobs',
      write: (line) => lines.push(line),
    });
    log.write({
      event: 'holds.expired',
      expired: 0,
      batches: undefined,
      cause: '',
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 'info',
      service: 'jobs',
      event: 'holds.expired',
      expired: 0,
    });
    expect(lines[0]).not.toHaveProperty('batches');
    expect(lines[0]).not.toHaveProperty('cause');
    expect(lines[0]!.ts).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('holds one catalogue with no repeated name', () => {
    expect(new Set(logEventNames).size).toBe(logEventNames.length);
    for (const name of logEventNames)
      expect(name).toMatch(/^[a-z][a-z_]*(\.[a-z_]+)+$/);
  });

  it('writes a service line with every required field and the service', () => {
    const lines: Record<string, unknown>[] = [];
    const log = createServiceLog({
      service: 'jobs',
      now: () => new Date('2026-02-01T00:00:00Z'),
      write: (line) => lines.push(line),
    });

    log.write({
      event: 'holds.expired',
      expired: 3,
      batches: 2,
      capped: false,
      buyer_email: 'buyer@example.com',
      cause: 'sent to buyer@example.com',
    });

    expect(lines).toEqual([
      {
        ts: '2026-02-01T00:00:00.000Z',
        level: 'info',
        service: 'jobs',
        event: 'holds.expired',
        expired: 3,
        batches: 2,
        capped: false,
      },
    ]);
  });
});
