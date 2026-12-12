import type { OperatorRequestView } from '@hummingbird/contracts';

export type OperatorRequestRecord = {
  id: string;
  kind: 'verification' | 'support';
  creatorId: string;
  creatorName: string | null;
  provider: string | null;
  /** A provider account id for verification, an item slug and order short id for support. */
  subject: string;
  state: string;
  occurredAt: Date;
};

export type OperatorStore = {
  listRequests(): Promise<OperatorRequestRecord[]>;
};

/** The same `acct_••••7F3Q` shape the creator console uses. */
export function maskAccount(id: string): string {
  const prefix = id.match(/^[a-z]+_/i)?.[0] ?? '';
  const visible = id
    .slice(prefix.length)
    .replace(/[^0-9a-z]/gi, '')
    .slice(0, 4)
    .toUpperCase();
  return visible ? `${prefix}••••${visible}` : id;
}

const providerNames: Record<string, string> = {
  stripe: 'Stripe',
  paddle: 'Paddle',
  paypal: 'PayPal',
};

function verificationView(record: OperatorRequestRecord): OperatorRequestView {
  const invalid = record.state === 'invalid';
  const provider = record.provider
    ? (providerNames[record.provider] ?? record.provider)
    : 'Provider';
  return {
    id: record.id,
    kind: 'verification',
    creator_id: record.creatorId,
    creator_name: record.creatorName,
    subject: `${provider} · ${maskAccount(record.subject)}`,
    state: invalid ? 'Needs attention' : 'Waiting on Hummingbird',
    next_step: invalid
      ? 'Attach or rotate the connection, then verify one signed payment.'
      : 'The first signed payment verifies it. Checkout is already open.',
    occurred_at: record.occurredAt.toISOString(),
  };
}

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
      return (await store.listRequests()).map((record) =>
        record.kind === 'verification'
          ? verificationView(record)
          : supportView(record),
      );
    },
  };
}
