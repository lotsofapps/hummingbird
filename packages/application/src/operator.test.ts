import { describe, expect, it } from 'vitest';
import {
  createOperatorUseCases,
  type OperatorRequestRecord,
} from './operator.js';

function record(patch: Partial<OperatorRequestRecord>): OperatorRequestRecord {
  return {
    id: 'request-1',
    kind: 'support',
    creatorId: 'creator-1',
    creatorName: 'Willow Labs',
    subject: 'starter-pack · 1a2b3c4d',
    state: 'pending_confirmation',
    occurredAt: new Date('2026-12-01T10:00:00Z'),
    ...patch,
  };
}

describe('operator request queue', () => {
  it('reads a paid unmet fulfilment as support awaiting the retry', async () => {
    const useCases = createOperatorUseCases({
      store: { listRequests: async () => [record({})] },
    });
    const [request] = await useCases.listRequests();
    expect(request).toMatchObject({
      kind: 'support',
      creator_name: 'Willow Labs',
      subject: 'starter-pack · 1a2b3c4d',
      state: 'Paid · awaiting fulfilment',
      occurred_at: '2026-12-01T10:00:00.000Z',
    });
    expect(request!.next_step).toContain('No claim exists yet');
  });

  it('reads a stuck support order as needing attention', async () => {
    const useCases = createOperatorUseCases({
      store: {
        listRequests: async () => [record({ state: 'resolution_required' })],
      },
    });
    const [request] = await useCases.listRequests();
    expect(request).toMatchObject({ state: 'Needs attention' });
    expect(request!.next_step).toContain('handle support');
  });
});
