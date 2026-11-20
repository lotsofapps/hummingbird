import { describe, expect, it, vi } from 'vitest';
import { expireHolds, MAX_BATCHES, sweepExpiredHolds } from './expire-holds.js';

function sink() {
  const lines: string[] = [];
  return { lines, write: (line: string) => void lines.push(line) };
}

describe('sweepExpiredHolds', () => {
  it('stops on a zero batch', async () => {
    const expireDue = vi.fn(async () => 0);
    await expect(sweepExpiredHolds({ expireDue })).resolves.toEqual({
      expired: 0,
      batches: 1,
      capped: false,
    });
    expect(expireDue).toHaveBeenCalledOnce();
  });

  it('keeps going after a partial batch and stops on the next zero', async () => {
    const counts = [5, 2, 0];
    const expireDue = vi.fn(async () => counts.shift() ?? 0);
    await expect(
      sweepExpiredHolds({ expireDue, batchSize: 10 }),
    ).resolves.toEqual({ expired: 7, batches: 3, capped: false });
    expect(expireDue).toHaveBeenCalledTimes(3);
  });

  it('stops at the batch cap and reports it', async () => {
    const expireDue = vi.fn(async () => 1);
    await expect(sweepExpiredHolds({ expireDue })).resolves.toEqual({
      expired: MAX_BATCHES,
      batches: MAX_BATCHES,
      capped: true,
    });
    expect(expireDue).toHaveBeenCalledTimes(MAX_BATCHES);
  });

  it('passes one timestamp and the batch size to every call', async () => {
    const now = new Date('2026-01-01T00:00:00.000Z');
    const calls: [Date, number][] = [];
    const expireDue = vi.fn(async (at: Date, size: number) => {
      calls.push([at, size]);
      return calls.length === 1 ? 1 : 0;
    });
    await sweepExpiredHolds({ expireDue, now, batchSize: 7 });
    expect(calls).toEqual([
      [now, 7],
      [now, 7],
    ]);
  });
});

describe('expireHolds', () => {
  it('prints the total, logs one line and exits 0', async () => {
    const stdout = sink();
    const stderr = sink();
    const counts = [3, 0];
    const code = await expireHolds({
      expireDue: async () => counts.shift() ?? 0,
      stdout: stdout.write,
      stderr: stderr.write,
    });

    expect(code).toBe(0);
    expect(stdout.lines).toEqual(['3\n']);
    expect(stderr.lines).toHaveLength(1);
    expect(JSON.parse(stderr.lines[0]!)).toMatchObject({
      ts: expect.any(String),
      level: 'info',
      service: 'jobs',
      event: 'holds.expired',
      expired: 3,
      batches: 2,
      capped: false,
    });
  });

  it('exits non-zero on a database error and prints no total', async () => {
    const stdout = sink();
    const stderr = sink();
    const code = await expireHolds({
      expireDue: async () => {
        throw new Error('connection refused');
      },
      stdout: stdout.write,
      stderr: stderr.write,
    });

    expect(code).toBe(1);
    expect(stdout.lines).toEqual([]);
    expect(stderr.lines).toHaveLength(1);
    expect(JSON.parse(stderr.lines[0]!)).toMatchObject({
      ts: expect.any(String),
      level: 'error',
      service: 'jobs',
      event: 'holds.sweep.failed',
      cause: 'connection refused',
    });
  });
});
