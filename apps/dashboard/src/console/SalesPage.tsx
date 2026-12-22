import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type SyntheticEvent,
  type ReactNode,
} from 'react';
import type {
  AuditEntryView,
  ClaimView,
  CreatorConnectionView,
  EntitlementView,
  ItemView,
  OrderView,
  ProjectMode,
  ProjectView,
} from '@hummingbird/contracts';
import { ordersInView } from './consoleView';
import { api } from '../api';
import {
  buyLink,
  formatMoney,
  majorToMinor,
  offerName,
  shortId,
} from '../format';
import { useRemote } from '../useRemote';
import {
  BackTrail,
  CopyLink,
  ErrorNote,
  Field,
  LoadingNote,
  QuietHelp,
  RefreshStatus,
  Sheet,
  clock,
  dayLabel,
  stageHelp,
  stageLabels,
  stageOf,
  type Stage,
} from './ui';

type SalesData = {
  orders: OrderView[];
  claims: ClaimView[];
  entitlements: EntitlementView[];
  items: ItemView[];
  connections: CreatorConnectionView[];
};

const filters: { id: Stage | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'awaiting_payment', label: 'Awaiting payment' },
  { id: 'expired', label: 'Expired' },
  { id: 'confirming', label: 'Confirming' },
  { id: 'code_issued', label: 'Code issued' },
  { id: 'in_use', label: 'In use' },
  { id: 'failed', label: 'Failed' },
  { id: 'needs_support', label: 'Needs support' },
];

function supportUrl(): string | null {
  return (import.meta.env.VITE_SUPPORT_URL as string | undefined) ?? null;
}

function time(iso: string): string {
  return clock(iso);
}

function paidAmount(order: OrderView): {
  minor: number;
  currency: string;
} | null {
  return order.paid_amount_minor !== null && order.paid_currency !== null
    ? { minor: order.paid_amount_minor, currency: order.paid_currency }
    : null;
}

function paidNotes(order: OrderView, hosted: string[]): string[] {
  const actual = paidAmount(order);
  if (!actual) return hosted;
  const notes = [
    ...hosted,
    `paid ${formatMoney(actual.minor, actual.currency)}`,
  ];
  if (actual.minor !== order.price_minor || actual.currency !== order.currency)
    notes.push(`expected ${formatMoney(order.price_minor, order.currency)}`);
  return notes;
}

function fact(label: string, value: string, notes: string[] = []): ReactNode {
  return (
    <div className="fa">
      <div className="k">{label}</div>
      <div className="v">
        {value}
        {notes.map((note) => (
          <i key={note}>{note}</i>
        ))}
      </div>
    </div>
  );
}

function HistorySheet({
  projectId,
  order,
  onClose,
}: {
  projectId: string;
  order: OrderView;
  onClose: () => void;
}) {
  const load = useCallback(() => api.listAudit(projectId, 100), [projectId]);
  const remote = useRemote(load);
  const entries: AuditEntryView[] = (remote.data ?? []).filter(
    (entry) => entry.entity_id === order.id,
  );

  return (
    <Sheet
      label="History"
      name={order.slug}
      meta={`${time(order.created_at)} · ${dayLabel(order.created_at)}`}
      onClose={onClose}
    >
      {remote.loading && !remote.data ? (
        <LoadingNote what="history" layout="rows" rows={3} />
      ) : null}
      <ErrorNote error={remote.error} />
      <div className="sect first">
        <div className="k">Events</div>
        <div className="v">
          <div className="olist">
            {entries.map((entry) => (
              <div className="orow" key={entry.id}>
                <span className="n">{clock(entry.occurred_at)}</span>
                <span className="p">
                  {entry.action.replaceAll('.', ' ')} · {entry.entity_type}
                </span>
                <span className="s mut">{entry.actor_type}</span>
              </div>
            ))}
            {!remote.loading && entries.length === 0 ? (
              <div className="empty">No recorded events for this sale.</div>
            ) : null}
          </div>
        </div>
      </div>
    </Sheet>
  );
}

function MintSheet({
  project,
  items,
  onClose,
  onMinted,
}: {
  project: ProjectView;
  items: ItemView[];
  onClose: () => void;
  onMinted: () => void;
}) {
  const [itemId, setItemId] = useState(items[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [paymentCode, setPaymentCode] = useState('');
  const [channel, setChannel] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function mint(event: SyntheticEvent) {
    event.preventDefault();
    if (!itemId || busy) return;
    setBusy(true);
    setError(null);
    setLink(null);
    try {
      const parsed = amount.trim() ? Number(amount) : 0;
      const minor =
        Number.isFinite(parsed) && parsed > 0 ? majorToMinor(parsed, 'USD') : 0;
      const ticket = await api.mintTicket({
        project_id: project.id,
        sellable_item_id: itemId,
        idempotency_key: crypto.randomUUID(),
        ...(paymentCode.trim() ? { payment_code: paymentCode.trim() } : {}),
        ...(channel.trim() ? { channel: channel.trim() } : {}),
        ...(minor > 0 ? { amount_minor: minor } : {}),
      });
      setLink(ticket.link);
      onMinted();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      label="Direct sale"
      name="Record a sale"
      meta="the buyer paid you elsewhere"
      onClose={onClose}
    >
      <form className="sect first" onSubmit={(event) => void mint(event)}>
        <div className="k">
          Payment
          <QuietHelp label="Payment" title="Payment">
            Mint a one-time link for a buyer who paid you outside checkout. The
            link issues a code when the buyer opens it; it is not a reissue of
            an existing code.
          </QuietHelp>
        </div>
        <div className="v">
          <Field label="Offer">
            <select
              value={itemId}
              onChange={(event) => setItemId(event.target.value)}
            >
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.slug} · {offerName(item.display_metadata, item.slug)}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Amount"
            hint="optional; leave blank when the offer price applies"
          >
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="12.00"
            />
          </Field>
          <Field
            label="Payment code"
            hint="optional; the other platform's transaction or receipt number"
          >
            <input
              type="text"
              value={paymentCode}
              maxLength={128}
              onChange={(event) => setPaymentCode(event.target.value)}
              placeholder="bank transfer id, invoice number"
            />
          </Field>
          <Field
            label="Channel"
            hint="where the payment happened; only you see this"
          >
            <input
              type="text"
              value={channel}
              onChange={(event) => setChannel(event.target.value)}
              placeholder="bank transfer"
            />
          </Field>
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={busy || !itemId || items.length === 0}
              aria-busy={busy || undefined}
            >
              Mint link
            </button>
            <button type="button" className="lnk" onClick={onClose}>
              Cancel
            </button>
          </div>
          <ErrorNote error={error} />
          {items.length === 0 ? (
            <div className="mut">
              Create an offer first; a link names one offer.
            </div>
          ) : null}
          {link ? (
            <div className="pane">
              <div className="plabel">Sale link</div>
              <div className="pkey">{link}</div>
              <div className="pacts">
                <CopyLink text={link} label="Copy link" />
                <span className="q">
                  Send it to the buyer once. The link expires on its own.
                </span>
              </div>
            </div>
          ) : null}
        </div>
      </form>
    </Sheet>
  );
}

function SalePane({
  order,
  claim,
  entitlement,
  item,
  buyerOrigin,
  reveal,
  onReveal,
  onHistory,
  onResend,
  onNavigate,
  resending,
  actionError,
}: {
  order: OrderView;
  claim: ClaimView | undefined;
  entitlement: EntitlementView | undefined;
  item: ItemView | undefined;
  buyerOrigin: string;
  reveal: string | null;
  onReveal: () => void;
  onHistory: () => void;
  onResend: () => void;
  onNavigate: (next: string) => void;
  resending: boolean;
  actionError: unknown;
}) {
  const stage = stageOf(order, claim, entitlement);
  const support = supportUrl();
  const canReveal = claim?.state === 'issued';
  const canResend = stage === 'awaiting_payment';
  const offerHref = item ? `/offers/${encodeURIComponent(item.id)}` : null;
  const buyHref = item ? buyLink(item.link_id, buyerOrigin) : null;

  return (
    <div className="pane">
      <div className="plabel">
        {claim
          ? 'Claim'
          : order.source === 'direct_sale'
            ? 'Sale link'
            : 'Payment'}
      </div>
      <div className="pkey">
        {reveal !== null && reveal !== ''
          ? reveal
          : claim
            ? `${shortId(claim.id).toUpperCase().slice(0, 4)}-${shortId(
                claim.id,
              )
                .toUpperCase()
                .slice(4, 8)}-••••`
            : order.source === 'direct_sale'
              ? 'Direct sale'
              : 'Waiting on your notice'}
      </div>
      <div className="pnote">
        {reveal
          ? 'Shown once. The reveal is recorded in history; close the sale to clear it.'
          : canReveal
            ? 'The code is issued. Reveal returns it once and records the reveal in history.'
            : canResend
              ? 'Resend records your authenticated paid notice for this order. It does not resend a claim code.'
              : 'The buyer holds this sale; no creator action changes it.'}
      </div>
      <div className={claim ? 'facts six' : 'facts'}>
        {fact(
          'Payment',
          order.payment_status,
          paidNotes(
            order,
            order.source === 'direct_sale'
              ? [
                  'paid directly to you',
                  order.channel ?? 'channel not named',
                  ...(order.payment_code
                    ? [`payment code ${order.payment_code}`]
                    : []),
                ]
              : ['Provider checkout'],
          ),
        )}
        {fact(
          'Fulfilment',
          order.fulfillment_status.replaceAll('_', ' '),
          order.fulfillment_status === 'fulfilled'
            ? [
                order.source === 'direct_sale'
                  ? 'sale completed'
                  : 'claim issued',
              ]
            : order.fulfillment_status === 'expired'
              ? ['payment window closed']
              : ['claim not issued yet'],
        )}
        {claim
          ? fact(
              'Claim',
              claim.state,
              claim.state === 'issued'
                ? ['not redeemed yet']
                : claim.state === 'redeemed'
                  ? ['redeemed; a code cannot be shown again']
                  : [
                      claim.valid_until
                        ? dayLabel(claim.valid_until)
                        : 'no window',
                    ],
            )
          : null}
        {entitlement
          ? fact(
              'Access',
              `${entitlement.state} · ${entitlement.remaining} left`,
              [
                entitlement.expires_at
                  ? `expires ${dayLabel(entitlement.expires_at)}`
                  : 'no expiry',
                `${entitlement.used} used`,
              ],
            )
          : null}
        {fact(
          'Delivery',
          order.fulfillment_status === 'fulfilled'
            ? 'delivered'
            : 'not delivered',
          ['buyer page'],
        )}
        {fact(
          'Source',
          order.source === 'direct_sale' ? 'Direct sale' : 'Provider checkout',
          [order.source === 'direct_sale' ? 'minted link' : 'offer buy link'],
        )}
      </div>
      {actionError ? <ErrorNote error={actionError} /> : null}
      <div className="pacts">
        {canReveal ? (
          <>
            <button
              type="button"
              className="lnk"
              onClick={onReveal}
              disabled={resending}
              aria-busy={resending || undefined}
            >
              Reveal code
            </button>
            <QuietHelp label="Reveal code" title="Reveal code">
              Resend paid notice shows only on a sale awaiting your notice
            </QuietHelp>
          </>
        ) : canResend ? (
          <>
            <button
              type="button"
              className="lnk"
              onClick={onResend}
              disabled={resending}
              aria-busy={resending || undefined}
            >
              Resend paid notice
            </button>
            <QuietHelp label="Resend paid notice" title="Resend paid notice">
              One confirmed action; no claim is issued until the payment is
              verified
            </QuietHelp>
          </>
        ) : (
          <button type="button" className="lnk" onClick={onHistory}>
            History
          </button>
        )}
        {canReveal || canResend ? (
          <button type="button" className="lnk" onClick={onHistory}>
            History
          </button>
        ) : null}
        {offerHref ? (
          <a
            className="lnk"
            href={offerHref}
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey ||
                event.button !== 0
              )
                return;
              event.preventDefault();
              onNavigate(offerHref);
            }}
          >
            Open offer
          </a>
        ) : null}
        {buyHref ? (
          <a
            className="lnk"
            href={buyHref}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open buy page
          </a>
        ) : null}
        {support ? <a href={support}>Contact support</a> : null}
        {canReveal || canResend ? null : (
          <span className="q">
            No reissue, no revoke; the claim rules are final
          </span>
        )}
      </div>
    </div>
  );
}

export function SalesPage({
  project,
  view,
  search,
  navigate,
  onProjectReload,
}: {
  project: ProjectView;
  view: ProjectMode;
  search: string;
  navigate: (next: string) => void;
  onProjectReload: () => void;
}) {
  const load = useCallback(async (): Promise<SalesData> => {
    const [orders, claims, entitlements, items, connections] =
      await Promise.all([
        api.listOrders(project.id, 100),
        api.listClaims(project.id, 100),
        api.listEntitlements(project.id, 100),
        api.listItems(project.id),
        api.listConnections(project.id),
      ]);
    return {
      orders,
      claims,
      entitlements,
      items,
      connections: connections.creator_connections,
    };
  }, [project.id]);
  const remote = useRemote(load);

  const params = new URLSearchParams(search);
  const offerFilter = params.get('offer');
  const queryOrder = params.get('order');

  const [filter, setFilter] = useState<Stage | 'all'>('all');
  const [find, setFind] = useState('');
  const [openId, setOpenId] = useState<string | null>(queryOrder);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [mintOpen, setMintOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [buyerOrigin, setBuyerOrigin] = useState(() =>
    typeof window === 'undefined' ? '' : window.location.origin,
  );

  useEffect(() => {
    let active = true;
    api
      .publicConfig()
      .then((config) => {
        if (active && config.buyer_url)
          setBuyerOrigin(config.buyer_url.replace(/\/+$/, ''));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const data = remote.data;
  const claimByOrder = useMemo(
    () => new Map((data?.claims ?? []).map((claim) => [claim.order_id, claim])),
    [data],
  );
  const entitlementByOrder = useMemo(
    () =>
      new Map(
        (data?.entitlements ?? []).map((entry) => [entry.order_id, entry]),
      ),
    [data],
  );

  const allOrders = useMemo(() => data?.orders ?? [], [data]);
  const orders = useMemo(
    () => ordersInView(allOrders, view),
    [allOrders, view],
  );
  const itemByOrder = useMemo(
    () =>
      new Map(
        orders.map((order) => [
          order.id,
          (data?.items ?? []).find(
            (entry) =>
              entry.id === order.sellable_item_id || entry.slug === order.slug,
          ),
        ]),
      ),
    [orders, data],
  );
  const stages = useMemo(
    () =>
      new Map(
        orders.map((order) => [
          order.id,
          stageOf(
            order,
            claimByOrder.get(order.id),
            entitlementByOrder.get(order.id),
          ),
        ]),
      ),
    [orders, claimByOrder, entitlementByOrder],
  );

  const needsYou = orders.filter(
    (order) => stages.get(order.id) === 'awaiting_payment',
  ).length;
  const retrying = orders.filter(
    (order) => stages.get(order.id) === 'confirming',
  ).length;

  const needle = find.trim().toLowerCase();
  const visible = orders.filter((order) => {
    const stage = stages.get(order.id) ?? 'awaiting_payment';
    if (filter !== 'all' && stage !== filter) return false;
    if (offerFilter && order.slug !== offerFilter) return false;
    if (!needle) return true;
    const buyer = entitlementByOrder.get(order.id)?.buyer_ref ?? '';
    return `${order.id} ${order.slug} ${buyer}`.toLowerCase().includes(needle);
  });

  const historyOrder = historyId
    ? orders.find((order) => order.id === historyId)
    : undefined;
  const firstRun = (() => {
    if (allOrders.length > 0) return null;
    if (!data) return null;
    if (data.connections.length === 0)
      return {
        step: 2,
        title: 'Add your service endpoint',
        body: 'Paste the URL your service listens on. You will use it to fetch entitlements for every sale.',
        link: '/setup/your-service',
        label: 'Open Your service',
      };
    const firstItem = data.items[0];
    if (!firstItem)
      return {
        step: 4,
        title: 'Create your first offer',
        body: 'Put a price and your service together, then publish it.',
        link: '/offers',
        label: 'Open Offers',
      };
    return {
      step: 4,
      title: 'Share your first buy link',
      body: 'Your offer is ready. Send the buy link to a buyer; the first sale will appear here.',
      link: `/offers/${encodeURIComponent(firstItem.id)}`,
      label: 'Open the offer',
    };
  })();

  async function reveal(order: OrderView) {
    const claim = claimByOrder.get(order.id);
    if (!claim) return;
    setBusy(order.id);
    setActionError(null);
    try {
      const result = await api.revealClaim(project.id, claim.id);
      setRevealed((current) => ({ ...current, [order.id]: result.claim_code }));
      remote.reload();
    } catch (failure) {
      setActionError(failure);
    } finally {
      setBusy(null);
    }
  }

  async function resend(order: OrderView) {
    setBusy(order.id);
    setActionError(null);
    try {
      await api.paidNotice(order.id, {
        amount_minor: order.price_minor,
        currency: order.currency,
      });
      remote.reload();
    } catch (failure) {
      setActionError(failure);
    } finally {
      setBusy(null);
    }
  }

  const header = (
    <div className="head band-sales">
      <BackTrail current="Sales" navigate={navigate} />
      <h2>Sales</h2>
    </div>
  );

  if (remote.loading && !data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="sales" layout="sales" rows={5} />
      </>
    );
  }
  if (remote.error && !data) {
    return (
      <>
        {header}
        <ErrorNote error={remote.error} label="Could not read sales" />
      </>
    );
  }

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />

      <div className="deck">
        {needsYou + retrying > 0 ? (
          <div className="needs">
            <div className="al">
              <span className="n">{needsYou}</span>
              <span className="t">
                <b>Needs you</b>
                <span>Paid notice to resend</span>
              </span>
              <a
                className="show"
                href="#"
                onClick={(event) => {
                  event.preventDefault();
                  setFilter('awaiting_payment');
                }}
              >
                Show
              </a>
            </div>
            <span className="vsep" />
            <div className="al quiet">
              <span className="n">{retrying}</span>
              <span className="t">
                <b>We are retrying</b>
                <span>Payment confirmation</span>
              </span>
              <a
                className="show"
                href="#"
                onClick={(event) => {
                  event.preventDefault();
                  setFilter('confirming');
                }}
              >
                Show
              </a>
            </div>
            <span className="sp" />
            <span className="ticks" aria-hidden="true" />
          </div>
        ) : null}

        <div className="controls">
          <div className="filters">
            {filters.map((entry) => (
              <a
                key={entry.id}
                href="#"
                className={filter === entry.id ? 'on' : ''}
                onClick={(event) => {
                  event.preventDefault();
                  setFilter(entry.id);
                }}
              >
                {entry.label}
              </a>
            ))}
          </div>
          <label className="find">
            <input
              type="search"
              value={find}
              onChange={(event) => setFind(event.target.value)}
              placeholder="Order id or buyer reference"
              aria-label="Order id or buyer reference"
            />
          </label>
        </div>
      </div>

      {firstRun ? (
        <div className="firstcard firstrun">
          <div className="step">
            <b>Step {firstRun.step} of 4</b> · {firstRun.title}
          </div>
          <p>{firstRun.body}</p>
          <a
            className="lnk"
            href={firstRun.link}
            onClick={(event) => {
              event.preventDefault();
              navigate(firstRun.link);
            }}
          >
            {firstRun.label}
          </a>
        </div>
      ) : null}

      <div className="cols">
        <span>Time</span>
        <span>Offer</span>
        <span className="c-buyer">Buyer reference</span>
        <span className="r">Amount</span>
        <span>Stage</span>
      </div>

      {visible.length === 0 ? (
        <div className="empty">
          {allOrders.length === 0
            ? 'No sales yet. Your first sale will appear here.'
            : orders.length === 0
              ? `No ${view} orders in this project.`
              : 'No sales match this view.'}
        </div>
      ) : null}

      {visible.map((order) => {
        const claim = claimByOrder.get(order.id);
        const entitlement = entitlementByOrder.get(order.id);
        const stage = stages.get(order.id) ?? 'awaiting_payment';
        const open = openId === order.id;
        return (
          <div key={order.id}>
            <button
              type="button"
              className={open ? 'sale open' : 'sale'}
              onClick={() => {
                setOpenId(open ? null : order.id);
                setActionError(null);
              }}
            >
              <span className="tm">{time(order.created_at)}</span>
              <span className="it">{order.slug}</span>
              <span className="by">{entitlement?.buyer_ref ?? '—'}</span>
              <span className="am">
                {formatMoney(
                  order.paid_amount_minor ?? order.price_minor,
                  order.paid_currency ?? order.currency,
                )}
              </span>
              <span
                className={
                  stage === 'failed' || stage === 'needs_support'
                    ? 'st warn'
                    : stage === 'code_issued' || stage === 'in_use'
                      ? 'st done'
                      : 'st'
                }
                title={stageHelp(order, claim, entitlement)}
              >
                {stageLabels[stage]}
              </span>
            </button>
            {open ? (
              <SalePane
                order={order}
                claim={claim}
                entitlement={entitlement}
                item={itemByOrder.get(order.id)}
                buyerOrigin={buyerOrigin}
                reveal={revealed[order.id] ?? null}
                onReveal={() => void reveal(order)}
                onHistory={() => setHistoryId(order.id)}
                onResend={() => void resend(order)}
                onNavigate={navigate}
                resending={busy === order.id}
                actionError={openId === order.id ? actionError : null}
              />
            ) : null}
          </div>
        );
      })}

      <div className="listacts">
        <a
          className="lnk"
          href="#"
          onClick={(event) => {
            event.preventDefault();
            setMintOpen(true);
          }}
        >
          Record a Direct sale
        </a>
      </div>

      {historyOrder ? (
        <HistorySheet
          projectId={project.id}
          order={historyOrder}
          onClose={() => setHistoryId(null)}
        />
      ) : null}

      {mintOpen ? (
        <MintSheet
          project={project}
          items={data?.items ?? []}
          onClose={() => setMintOpen(false)}
          onMinted={() => {
            remote.reload();
            onProjectReload();
          }}
        />
      ) : null}
    </>
  );
}
