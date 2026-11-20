import type { Pool } from 'pg';
import type {
  RunEventPort,
  RunEventRecord,
} from '@flea-market/application/run-events';

const insertSql = `
  INSERT INTO run_event
    (at, run_id, service, event, outcome, cause, order_id, item_id,
     claim_id, entitlement_id, hold_id, reservation_id, connection_id,
     provider_session_id, operation)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
`;

/**
 * The durable side of a run log: one row per money-path step. Writes are
 * serialized so rows keep the order the run met them, and `flush` gives a
 * caller (or a test) the last write's promise.
 */
export class PostgresRunEvents implements RunEventPort {
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly pool: Pool) {}

  append(record: RunEventRecord): Promise<void> {
    const write = this.tail.then(() => this.insert(record));
    this.tail = write.catch(() => undefined);
    return write;
  }

  /** Resolve once every accepted row has been written or has failed. */
  flush(): Promise<void> {
    return this.tail;
  }

  private async insert(record: RunEventRecord): Promise<void> {
    await this.pool.query(insertSql, [
      record.at,
      record.runId,
      record.service,
      record.event,
      record.outcome,
      record.cause,
      record.order_id,
      record.item_id,
      record.claim_id,
      record.entitlement_id,
      record.hold_id,
      record.reservation_id,
      record.connection_id,
      record.provider_session_id,
      record.operation,
    ]);
  }
}
