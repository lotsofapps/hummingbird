import {
  assertLogLine,
  createRunLog,
  createServiceLog,
  type LogLine,
  type LogSink,
  type LogWrite,
  type LogService,
  type RunLog,
} from '@hummingbird/observability';

/**
 * One durable money-path step. Every field is an id, an outcome or a cause:
 * the same fields a run log line may carry, never a value.
 */
export type RunEventRecord = {
  at: Date;
  runId: string;
  service: string;
  event: string;
  outcome: string | null;
  cause: string | null;
  order_id: string | null;
  item_id: string | null;
  claim_id: string | null;
  entitlement_id: string | null;
  hold_id: string | null;
  reservation_id: string | null;
  connection_id: string | null;
  provider_session_id: string | null;
  operation: string | null;
};

/**
 * The port that makes a run event durable. The application layer states it and
 * the database layer implements it, so a run log never knows SQL.
 */
export type RunEventPort = {
  append(record: RunEventRecord): Promise<void> | void;
};

const textFields = [
  'outcome',
  'cause',
  'order_id',
  'item_id',
  'claim_id',
  'entitlement_id',
  'hold_id',
  'reservation_id',
  'connection_id',
  'provider_session_id',
  'operation',
] as const;

function recordFor(line: LogLine): RunEventRecord {
  const record: RunEventRecord = {
    at: new Date(String(line.ts)),
    runId: String(line.run_id),
    service: String(line.service),
    event: String(line.event),
    outcome: null,
    cause: null,
    order_id: null,
    item_id: null,
    claim_id: null,
    entitlement_id: null,
    hold_id: null,
    reservation_id: null,
    connection_id: null,
    provider_session_id: null,
    operation: null,
  };
  for (const field of textFields) {
    const value = line[field];
    if (typeof value === 'string' && value.length > 0) record[field] = value;
  }
  return record;
}

/**
 * Persist one finished run log line. The line is checked again with the same
 * validator the writer uses, so a hand-built line that carries a secret-shaped
 * field is refused before the port is reached. A failed write never throws:
 * the caller already has its line, and a lost row must not fail a purchase.
 */
export function persistRunEvent(
  line: LogLine,
  port: RunEventPort,
  onFailure: (cause: string) => void,
): void {
  assertLogLine(line);
  let pending: Promise<void>;
  try {
    pending = Promise.resolve(port.append(recordFor(line)));
  } catch (error) {
    onFailure(error instanceof Error ? error.message : String(error));
    return;
  }
  pending.catch((error: unknown) => {
    onFailure(error instanceof Error ? error.message : String(error));
  });
}

/**
 * The run log a service uses when a run event must outlive the process. It
 * writes the same line the plain run log writes, then the same fields to the
 * durable port; service, event catalogue and redaction stay in one place.
 */
export function createRunEventLog(options: {
  runId: string;
  service: LogService;
  write: LogSink;
  port: RunEventPort;
  now?: (() => Date) | undefined;
}): RunLog {
  const warning = createServiceLog({
    service: options.service,
    write: options.write,
    ...(options.now ? { now: options.now } : {}),
  });
  return createRunLog({
    runId: options.runId,
    service: options.service,
    write: (line) => {
      options.write(line);
      persistRunEvent(line, options.port, (cause) => {
        const failed: LogWrite = {
          event: 'run.event.failed',
          level: 'warn',
          run_id: options.runId,
          cause,
        };
        warning.write(failed);
      });
    },
    ...(options.now ? { now: options.now } : {}),
  });
}
