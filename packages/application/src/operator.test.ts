import { describe, expect, it } from 'vitest';
import {
  createOperatorUseCases,
  maskAccount,
  type OperatorRequestRecord,
} from './operator.js';

function record(patch: Partial<OperatorRequestRecord>): OperatorRequestRecord {
  return {
    id: 'request-1',
    kind: 'verification',
    creatorId: 'creator-1',
    creatorName: 'Willow Labs',
    provider: 'stripe',
    subject: 'acct_live_9f3q',
    state: 'pending',
    occurredAt: new Date('2026-12-01T10:00:00Z'),
    ...patch,
  };
}

describe('operator request queue', () => {
  it('masks a provider account id to the console shape', () => {
    expect(maskAccount('acct_live_9f3q')).toBe('acct_••••LIVE');
  });

  it('reads a pending verification as waiting, with the next step named', async () => {
    const useCases = createOperatorUseCases({
      store: { listRequests: async () => [record({})] },
    });
    const [request] = await useCases.listRequests();
    expect(request).toMatchObject({
      kind: 'verification',
      creator_name: 'Willow Labs',
      subject: 'Stripe · acct_••••LIVE',
      state: 'Waiting on Hummingbird',
      occurred_at: '2026-12-01T10:00:00.000Z',
    });
    expect(request!.next_step).toContain('first signed payment verifies');
    expect(JSON.stringify(request)).not.toContain('acct_live_9f3q');
  });

  it('reads an invalid verification as needing attention', async () => {
    const useCases = createOperatorUseCases({
      store: { listRequests: async () => [record({ state: 'invalid' })] },
    });
    const [request] = await useCases.listRequests();
    expect(request).toMatchObject({ state: 'Needs attention' });
    expect(request!.next_step).toContain('verify one signed payment');
  });

  it('reads a paid unmet fulfilment as support awaiting the retry', async () => {
    const useCases = createOperatorUseCases({
      store: {
        listRequests: async () => [
          record({
            kind: 'support',
            provider: null,
            subject: 'starter-pack · 1a2b3c4d',
            state: 'pending_confirmation',
          }),
        ],
      },
    });
    const [request] = await useCases.listRequests();
    expect(request).toMatchObject({
      kind: 'support',
      subject: 'starter-pack · 1a2b3c4d',
      state: 'Paid · awaiting fulfilment',
    });
    expect(request!.next_step).toContain('No claim exists yet');
  });

  it('reads a stuck support order as needing attention', async () => {
    const useCases = createOperatorUseCases({
      store: {
        listRequests: async () => [
          record({ kind: 'support', state: 'resolution_required' }),
        ],
      },
    });
    const [request] = await useCases.listRequests();
    expect(request).toMatchObject({ state: 'Needs attention' });
    expect(request!.next_step).toContain('handle support');
  });
});
