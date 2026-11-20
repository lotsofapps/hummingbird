import { describe, expect, it, vi } from 'vitest';
import { LogLineRefused } from '@flea-market/observability';
import {
  createRunEventLog,
  persistRunEvent,
  type RunEventPort,
} from './run-events.js';

function line(): Record<string, unknown> {
  return {
    ts: '2026-11-19T16:16:01.296Z',
    level: 'info',
    service: 'creator-api',
    event: 'order.paid',
    run_id: 'run-1',
    order_id: '02235166-159d-4c68-8254-da80e142429c',
    outcome: 'paid',
  };
}

describe('run event persistence', () => {
  it('does not call the port when the line is refused for a secret-shaped field', () => {
    const append = vi.fn(async () => undefined);

    expect(() =>
      persistRunEvent({ ...line(), claim_code: 'ABC-123' }, { append }, () => {
        // must not be reached
      }),
    ).toThrow(LogLineRefused);
    expect(append).not.toHaveBeenCalled();
  });

  it('does not fail the call when the row write fails, and warns with the run id', async () => {
    const lines: Record<string, unknown>[] = [];
    const port: RunEventPort = {
      append: async () => {
        throw new Error('database down');
      },
    };
    const run = createRunEventLog({
      runId: 'run-1',
      service: 'creator-api',
      write: (written) => lines.push(written),
      port,
      now: () => new Date('2026-11-19T16:16:01.296Z'),
    });

    expect(() =>
      run.event('order.paid', {
        order_id: '02235166-159d-4c68-8254-da80e142429c',
        outcome: 'paid',
      }),
    ).not.toThrow();
    await vi.waitFor(() => expect(lines).toHaveLength(2));

    expect(lines[0]).toMatchObject({
      event: 'order.paid',
      run_id: 'run-1',
      outcome: 'paid',
    });
    expect(lines[1]).toMatchObject({
      event: 'run.event.failed',
      level: 'warn',
      run_id: 'run-1',
    });
  });
});
