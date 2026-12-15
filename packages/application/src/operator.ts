import type { OperatorRequestView } from '@hummingbird/contracts';

export type OperatorRequestRecord = {
  id: string;
  kind: 'support';
  creatorId: string;
  creatorName: string | null;
  /** An item slug and order short id for support. */
  subject: string;
  state: string;
  occurredAt: Date;
};

export type OperatorStore = {
  listRequests(): Promise<OperatorRequestRecord[]>;
};

function supportView(record: OperatorRequestRecord): OperatorRequestView {
  const stuck = record.state === 'resolution_required';
  return {
    id: record.id,
    kind: 'support',
    creator_id: record.creatorId,
    creator_name: record.creatorName,
    subject: record.subject,
    state: stuck ? 'Needs attention' : 'Paid · awaiting fulfilment',
    next_step: stuck
      ? 'Check the order with the provider, then handle support.'
      : 'Retry the fulfilment confirmation. No claim exists yet.',
    occurred_at: record.occurredAt.toISOString(),
  };
}

export function createOperatorUseCases({ store }: { store: OperatorStore }) {
  return {
    async listRequests(): Promise<OperatorRequestView[]> {
      return (await store.listRequests()).map(supportView);
    },
  };
}
