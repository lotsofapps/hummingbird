export type MetricLabels = Readonly<Record<string, string>>;

/** The four levels `docs/logging.md` allows, from quietest to loudest. */
export const logLevels = ['debug', 'info', 'warn', 'error'] as const;

export type LogLevel = (typeof logLevels)[number];

/** Every process that writes a line names itself from this list. */
export const logServices = [
  'creator-api',
  'usage-api',
  'edge',
  'jobs',
  'fake-creator',
  'fake-buyer',
] as const;

export type LogService = (typeof logServices)[number];

/**
 * The one catalogue of event names. A name is added here once and used
 * everywhere, so a misspelling cannot invent a second, quieter vocabulary: a
 * line carrying a name this list does not hold is refused. Names are
 * `subject.past_participle` for something that happened and `subject.verb` only
 * for a request the platform makes.
 */
export const logEventNames = [
  // A buyer's money path, in the order a healthy run meets it.
  'checkout.started',
  'checkout.coupon',
  'checkout.handed_off',
  'reservation.created',
  'order.paid',
  'claim.issued',
  'claim.redeemed',
  'entitlement.created',
  'usage.authorized',
  'usage.settled',
  'usage.released',
  'run.failed',
  // The platform's outbound request to a creator service.
  'creator.request',
  // The fake creator's use page: verification and hold outcomes, no secret.
  'creator.use.held',
  'creator.use.settled',
  'creator.use.released',
  // A fake buyer's run steps. The journal and the service log share them.
  'creator.provisioned',
  'project.promoted',
  'project.checkout_url.saved',
  'creator.endpoint.attached',
  'plan.created',
  'plan.version.created',
  'item.created',
  'item.published',
  'buyer.item.read',
  'buyer.checkout.started',
  'creator.paid_notice.sent',
  'buyer.purchase.paid',
  'creator.paid_notice.duplicate',
  'claim.redeem.refused',
  // One line per inbound request, and the ways it ends badly.
  'request.completed',
  'request.failed',
  'readiness.failed',
  'metrics.scrape.refused',
  'forwarded_for.ignored',
  'signin.failed',
  'signin.refused',
  // Degraded but served, and work that runs outside a request.
  'availability.check.failed',
  'metadata.refresh.failed',
  'metadata.fetch.failed',
  'purchase_handle.ensure.failed',
  'purchase_handle.ensure.mismatch',
  'gauges.failed',
  'commerce.sweep.failed',
  'service_plan.sweep.failed',
  'config.disabled',
  'holds.expired',
  'holds.sweep.failed',
  'run.event.failed',
  'run.events.purged',
  'run.events.purge.failed',
  'service.start.failed',
] as const;

export type LogEventName = (typeof logEventNames)[number];

const catalogue: ReadonlySet<string> = new Set(logEventNames);

/**
 * The money path has one story per run. Every step writes exactly one of these
 * events, and every line carries the run id that ties the steps together. Each
 * name is also in `logEventNames`, which is the catalogue a written line is
 * checked against.
 */
export const runEventNames = [
  'checkout.started',
  'checkout.coupon',
  'checkout.handed_off',
  'reservation.created',
  'order.paid',
  'claim.issued',
  'claim.redeemed',
  'entitlement.created',
  'usage.authorized',
  'usage.settled',
  'usage.released',
  'run.failed',
] as const satisfies readonly LogEventName[];

export type RunEventName = (typeof runEventNames)[number];

/**
 * The only fields a run event may carry: ids that locate the thing, an outcome,
 * and a cause for a refusal. Never a value.
 */
export type RunEventFields = {
  outcome?: string;
  cause?: string;
  order_id?: string | null;
  item_id?: string | null;
  connection_id?: string | null;
  claim_id?: string | null;
  entitlement_id?: string | null;
  hold_id?: string | null;
  reservation_id?: string | null;
  provider_session_id?: string | null;
  operation?: string | null;
};

export type LogLine = Record<string, unknown>;

/** Every finished line this package hands to a writer. */
export type LogSink = (line: LogLine) => void;

/** A finished line, before it reaches the sink that stamps what it omits. */
export type LogWrite = {
  event: LogEventName;
  level?: LogLevel;
  msg?: string;
  run_id?: string;
  req_id?: string;
  outcome?: string;
  cause?: string;
} & Record<string, unknown>;

export type RunLogWriter = LogSink;

export type RunLog = {
  runId: string;
  event(name: RunEventName, fields?: RunEventFields): void;
};

export const noRunLog: RunLog = { runId: '', event: () => undefined };

const allowedRunFields = new Set([
  'outcome',
  'cause',
  'order_id',
  'item_id',
  'connection_id',
  'claim_id',
  'entitlement_id',
  'hold_id',
  'reservation_id',
  'provider_session_id',
  'operation',
]);

// A defence in depth beside the field allowlist: a secret-shaped key is never
// copied, whatever a future caller passes.
const secretFieldPattern =
  /(claim.?code|access.?secret|api.?key|creator.?key|provider.?key|webhook.?secret|service.?secret|oidc.?secret|buyer.?email|recovery.?email|password|token|authorization|hb.?use|use.?link|integration.?link)/i;

const emailValuePattern = /[\w.+-]+@[\w-]+\.[\w.-]+/;
// A use link carries its secret in the hb_use query parameter. The code must
// never reach a log field, even inside an otherwise harmless route or URL.
const useCodeValuePattern = /(?:^|[?&#;\s])hb_use=/i;

/** The fields `docs/logging.md` requires of every line, in this order. */
const requiredFields = ['ts', 'level', 'service', 'event'] as const;

const levels: ReadonlySet<string> = new Set(logLevels);
const services: ReadonlySet<string> = new Set(logServices);

export type LogLineRefusal =
  | 'not_an_object'
  | 'missing_field'
  | 'invalid_field'
  | 'unknown_event'
  | 'secret_field'
  | 'email_value'
  | 'use_code_value';

/** A named reason a candidate line was refused, never the value that caused it. */
export class LogLineRefused extends Error {
  readonly reason: LogLineRefusal;

  constructor(reason: LogLineRefusal, detail: string) {
    super(`log line refused: ${reason}: ${detail}`);
    this.name = 'LogLineRefused';
    this.reason = reason;
  }
}

/**
 * Accept a candidate line or refuse it. Required: `ts`, `level`, `service` and
 * `event`, with a level and service the standard names and an event in the
 * catalogue. Refused, with the field named but never its value: a secret-shaped
 * key, a claim code, an access secret or an email-shaped value.
 */
function assertRequiredFields(record: LogLine): void {
  for (const field of requiredFields) {
    const value = record[field];
    if (typeof value !== 'string' || value.length === 0)
      throw new LogLineRefused('missing_field', field);
  }
}

function assertKnownFields(record: LogLine): void {
  if (!levels.has(record.level as string))
    throw new LogLineRefused('invalid_field', 'level');
  if (!services.has(record.service as string))
    throw new LogLineRefused('invalid_field', 'service');
  if (Number.isNaN(Date.parse(record.ts as string)))
    throw new LogLineRefused('invalid_field', 'ts');
  if (!catalogue.has(record.event as string))
    throw new LogLineRefused('unknown_event', String(record.event));
}

function assertSafeField(field: string, value: unknown): void {
  if (secretFieldPattern.test(field))
    throw new LogLineRefused('secret_field', field);
  if (typeof value === 'string' && emailValuePattern.test(value))
    throw new LogLineRefused('email_value', field);
  if (typeof value === 'string' && useCodeValuePattern.test(value))
    throw new LogLineRefused('use_code_value', field);
}

export function assertLogLine(line: unknown): asserts line is LogLine {
  if (!line || typeof line !== 'object' || Array.isArray(line))
    throw new LogLineRefused('not_an_object', 'a line is one JSON object');
  const record = line as LogLine;
  assertRequiredFields(record);
  assertKnownFields(record);
  for (const [field, value] of Object.entries(record))
    assertSafeField(field, value);
}

/** A field that may be copied: not secret-shaped, and not an email value. */
function printable(field: string, value: unknown): boolean {
  if (secretFieldPattern.test(field)) return false;
  if (typeof value === 'string' && emailValuePattern.test(value)) return false;
  if (typeof value === 'string' && useCodeValuePattern.test(value))
    return false;
  return true;
}

/**
 * The frame every line starts from: the instant, the level, the service and the
 * event. Callers add the fields their event carries.
 */
function lineFor(
  service: LogService,
  write: LogWrite,
  now: () => Date,
): LogLine {
  const line: LogLine = {
    ts: now().toISOString(),
    level: write.level ?? 'info',
    service,
    event: write.event,
  };
  for (const [field, value] of Object.entries(write)) {
    if (field === 'event' || field === 'level') continue;
    if (value === undefined || value === null || value === '') continue;
    if (!printable(field, value)) continue;
    line[field] = value;
  }
  return line;
}

export type ServiceLog = {
  write(line: LogWrite): void;
};

/**
 * The writer every service uses. One call, one JSON object, one event: the line
 * names its service and an event from the catalogue, and a secret-shaped or
 * email-shaped field is left out rather than printed. A line that still breaks
 * the standard is refused before it is written.
 */
export function createServiceLog(options: {
  service: LogService;
  write: LogSink;
  now?: (() => Date) | undefined;
}): ServiceLog {
  const now = options.now ?? (() => new Date());
  return {
    write(write) {
      const line = lineFor(options.service, write, now);
      assertLogLine(line);
      options.write(line);
    },
  };
}

/**
 * Create the writer for one run. The line carries the same frame as every other
 * service line plus the run id every process that touches the purchase shares;
 * only the locating ids, the outcome and a cause survive. A denied field, a
 * secret-shaped key or an email-shaped value is dropped, never printed.
 */
export function createRunLog(options: {
  runId: string;
  service: LogService;
  write: RunLogWriter;
  now?: (() => Date) | undefined;
}): RunLog {
  const now = options.now ?? (() => new Date());
  const frame = createServiceLog({
    service: options.service,
    now,
    write: options.write,
  });
  return {
    runId: options.runId,
    event(name, fields = {}) {
      const line: LogWrite = { event: name, run_id: options.runId };
      for (const [field, value] of Object.entries(fields)) {
        if (!allowedRunFields.has(field)) continue;
        if (typeof value !== 'string' || value.length === 0) continue;
        if (!printable(field, value)) continue;
        line[field] = value;
      }
      frame.write(line);
    },
  };
}

/** The part of a pino logger this package writes through. */
export type LeveledLogger = {
  debug(line: object): void;
  info(line: object): void;
  warn(line: object): void;
  error(line: object): void;
};

/**
 * Send a finished line through pino. The level is stamped by the logger that
 * filtered on it and the service by the logger's base, so the sink strips both
 * from the line rather than print each twice.
 */
export function serviceSink(log: LeveledLogger): LogSink {
  return (line) => {
    const level = (line.level as LogLevel | undefined) ?? 'info';
    const body: LogLine = { ...line };
    delete body.level;
    delete body.service;
    log[level](body);
  };
}

export type ServiceLoggerOptions = {
  level: LogLevel;
  base: { service: LogService };
  timestamp: false;
  formatters: { level: (label: string) => { level: string } };
};

/**
 * The pino options every API passes to Fastify: no pid or hostname, no second
 * timestamp, a string level and the service on every line. A line written
 * through `serviceSink` then carries exactly the frame the standard asks for.
 */
export function serviceLoggerOptions(
  service: LogService,
  level: LogLevel = 'info',
): ServiceLoggerOptions {
  return {
    level,
    base: { service },
    timestamp: false,
    formatters: { level: (label) => ({ level: label }) },
  };
}

export type Gauge = { name: string; help: string; value: number };

export type Counter = {
  inc(labels?: MetricLabels, amount?: number): void;
};

export type Histogram = {
  observe(labels: MetricLabels, value: number): void;
};

export type Metrics = {
  counter(name: string, help: string): Counter;
  histogram(name: string, help: string, buckets: readonly number[]): Histogram;
  render(gauges?: readonly Gauge[]): string;
};

type Series = { labels: MetricLabels; value: number };

type CounterState = {
  kind: 'counter';
  help: string;
  series: Map<string, Series>;
};

type HistogramSeries = {
  labels: MetricLabels;
  bucketCounts: number[];
  count: number;
  sum: number;
};

type HistogramState = {
  kind: 'histogram';
  help: string;
  buckets: readonly number[];
  series: Map<string, HistogramSeries>;
};

type MetricState = CounterState | HistogramState;

const metricNamePattern = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;
const labelNamePattern = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function assertName(name: string, pattern: RegExp, what: string): void {
  if (!pattern.test(name)) throw new Error(`Invalid ${what} name: ${name}`);
}

function seriesKey(labels: MetricLabels): string {
  return JSON.stringify(
    Object.entries(labels).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    ),
  );
}

function escapeLabelValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n');
}

function escapeHelp(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
}

function formatLabels(labels: MetricLabels): string {
  const entries = Object.entries(labels).sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  if (entries.length === 0) return '';
  const rendered = entries
    .map(([name, value]) => `${name}="${escapeLabelValue(value)}"`)
    .join(',');
  return `{${rendered}}`;
}

function withExtraLabel(labels: MetricLabels, name: string, value: string) {
  return { ...labels, [name]: value };
}

type HistogramRegistration = {
  name: string;
  help: string;
  buckets: readonly number[];
};

function sortedEntries<T>(map: Map<string, T>): [string, T][] {
  return [...map.entries()].sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
}

function counterState(
  states: Map<string, MetricState>,
  name: string,
  help: string,
): CounterState {
  const existing = states.get(name);
  if (existing) {
    if (existing.kind !== 'counter')
      throw new Error(
        `Metric ${name} is already registered as ${existing.kind}`,
      );
    return existing;
  }
  const created: CounterState = { kind: 'counter', help, series: new Map() };
  states.set(name, created);
  return created;
}

function histogramState(
  states: Map<string, MetricState>,
  { name, help, buckets }: HistogramRegistration,
): HistogramState {
  const existing = states.get(name);
  if (existing) {
    if (existing.kind !== 'histogram')
      throw new Error(
        `Metric ${name} is already registered as ${existing.kind}`,
      );
    return existing;
  }
  const created: HistogramState = {
    kind: 'histogram',
    help,
    buckets: [...buckets].sort((left, right) => left - right),
    series: new Map(),
  };
  states.set(name, created);
  return created;
}

function assertLabelNames(labels: MetricLabels): void {
  for (const labelName of Object.keys(labels))
    assertName(labelName, labelNamePattern, 'label');
}

function registerCounter(
  states: Map<string, MetricState>,
  name: string,
  help: string,
): Counter {
  assertName(name, metricNamePattern, 'metric');
  const state = counterState(states, name, help);
  return {
    inc(labels = {}, amount = 1) {
      assertLabelNames(labels);
      const key = seriesKey(labels);
      const series = state.series.get(key);
      if (series) series.value += amount;
      else state.series.set(key, { labels, value: amount });
    },
  };
}

function registerHistogram(
  states: Map<string, MetricState>,
  options: HistogramRegistration,
): Histogram {
  const { name, buckets } = options;
  assertName(name, metricNamePattern, 'metric');
  if (buckets.length === 0)
    throw new Error(`Histogram ${name} needs at least one bucket`);
  const state = histogramState(states, options);
  return {
    observe(labels, value) {
      assertLabelNames(labels);
      if (!Number.isFinite(value))
        throw new Error(`Histogram ${name} observed a non-finite value`);
      const key = seriesKey(labels);
      const existing = state.series.get(key);
      const series = existing ?? {
        labels,
        bucketCounts: state.buckets.map(() => 0),
        count: 0,
        sum: 0,
      };
      if (!existing) state.series.set(key, series);
      const bucket = state.buckets.findIndex((limit) => value <= limit);
      if (bucket >= 0) {
        const current = series.bucketCounts[bucket];
        series.bucketCounts[bucket] = (current ?? 0) + 1;
      }
      series.count += 1;
      series.sum += value;
    },
  };
}

function renderCounterSeries(
  name: string,
  state: CounterState,
  lines: string[],
): void {
  for (const [, series] of sortedEntries(state.series))
    lines.push(`${name}${formatLabels(series.labels)} ${String(series.value)}`);
}

function renderHistogramSeries(
  name: string,
  state: HistogramState,
  lines: string[],
): void {
  for (const [, series] of sortedEntries(state.series)) {
    let cumulative = 0;
    for (const [index, limit] of state.buckets.entries()) {
      cumulative += series.bucketCounts[index] ?? 0;
      lines.push(
        `${name}_bucket${formatLabels(
          withExtraLabel(series.labels, 'le', String(limit)),
        )} ${String(cumulative)}`,
      );
    }
    lines.push(
      `${name}_bucket${formatLabels(
        withExtraLabel(series.labels, 'le', '+Inf'),
      )} ${String(series.count)}`,
    );
    lines.push(
      `${name}_sum${formatLabels(series.labels)} ${String(series.sum)}`,
    );
    lines.push(
      `${name}_count${formatLabels(series.labels)} ${String(series.count)}`,
    );
  }
}

function renderGauge(gauge: Gauge, lines: string[]): void {
  assertName(gauge.name, metricNamePattern, 'metric');
  lines.push(`# HELP ${gauge.name} ${escapeHelp(gauge.help)}`);
  lines.push(`# TYPE ${gauge.name} gauge`);
  lines.push(`${gauge.name} ${String(gauge.value)}`);
}

function renderMetrics(
  states: Map<string, MetricState>,
  gauges: readonly Gauge[],
): string {
  const lines: string[] = [];
  for (const [name, state] of states) {
    lines.push(`# HELP ${name} ${escapeHelp(state.help)}`);
    lines.push(`# TYPE ${name} ${state.kind}`);
    if (state.kind === 'counter') renderCounterSeries(name, state, lines);
    else renderHistogramSeries(name, state, lines);
  }
  for (const gauge of gauges) renderGauge(gauge, lines);
  return lines.length ? `${lines.join('\n')}\n` : '';
}

export function createMetricsRegistry(): Metrics {
  const states = new Map<string, MetricState>();
  return {
    counter: (name, help) => registerCounter(states, name, help),
    histogram: (name, help, buckets) =>
      registerHistogram(states, { name, help, buckets }),
    render: (gauges = []) => renderMetrics(states, gauges),
  };
}

export type HttpRequestView = {
  method: string;
  url: string;
  routeOptions?: { url?: string | undefined } | undefined;
};

export type HttpReplyView = { statusCode: number };

export type HttpMetrics = {
  onRequest(request: HttpRequestView): void;
  onResponse(request: HttpRequestView, reply: HttpReplyView): void;
};

export const defaultDurationBuckets = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5,
] as const;

const unmeasuredPaths = new Set(['/healthz', '/readyz', '/metrics']);

export function createHttpMetrics(
  metrics: Metrics,
  buckets: readonly number[] = defaultDurationBuckets,
): HttpMetrics {
  const requests = metrics.counter(
    'http_requests_total',
    'HTTP requests by method, route and status.',
  );
  const duration = metrics.histogram(
    'http_request_duration_seconds',
    'HTTP request duration in seconds.',
    buckets,
  );
  const starts = new WeakMap<object, bigint>();
  return {
    onRequest(request) {
      if (unmeasuredPaths.has(request.url)) return;
      starts.set(request, process.hrtime.bigint());
    },
    onResponse(request, reply) {
      const start = starts.get(request);
      if (start === undefined) return;
      starts.delete(request);
      const labels = {
        method: request.method,
        route: request.routeOptions?.url ?? 'unmatched',
        status: String(reply.statusCode),
      };
      requests.inc(labels);
      duration.observe(labels, Number(process.hrtime.bigint() - start) / 1e9);
    },
  };
}
