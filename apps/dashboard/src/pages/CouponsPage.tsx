import { useCallback, useState } from 'react';
import type {
  CouponView,
  CreateCouponRequest,
  ItemView,
  PlanView,
  ProjectView,
  UpdateCouponRequest,
} from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import { Empty, ErrorBanner, Loading, Status, TableWrap } from '../components';
import { formatDate, formatMoney, majorToMinor, minorToMajor } from '../format';
import { useRemote } from '../useRemote';

type List = {
  coupons: CouponView[];
  items: ItemView[];
  plans: PlanView[];
};

function valueOf(coupon: CouponView): string {
  return coupon.discount_type === 'percent'
    ? `${coupon.percent ?? 0}%`
    : formatMoney(coupon.amount_minor ?? 0, coupon.currency ?? 'USD');
}

function windowOf(coupon: CouponView): string {
  if (!coupon.starts_at && !coupon.ends_at) return 'always';
  return `${coupon.starts_at ? formatDate(coupon.starts_at) : 'now'} – ${
    coupon.ends_at ? formatDate(coupon.ends_at) : 'no end'
  }`;
}

function dateInput(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function CouponForm({
  coupon,
  items,
  plans,
  onSaved,
  onCancel,
}: {
  coupon: CouponView | null;
  items: readonly ItemView[];
  plans: readonly PlanView[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [itemId, setItemId] = useState(
    coupon?.sellable_item_id ?? items[0]?.id ?? '',
  );
  const [code, setCode] = useState(coupon?.code ?? '');
  const [kind, setKind] = useState<'percent' | 'fixed'>(
    coupon?.discount_type ?? 'percent',
  );
  const [percent, setPercent] = useState(String(coupon?.percent ?? 10));
  const [amount, setAmount] = useState(
    coupon?.amount_minor
      ? String(minorToMajor(coupon.amount_minor, coupon.currency ?? 'USD'))
      : '1.00',
  );
  const [startsAt, setStartsAt] = useState(
    dateInput(coupon?.starts_at ?? null),
  );
  const [endsAt, setEndsAt] = useState(dateInput(coupon?.ends_at ?? null));
  const [maxRedemptions, setMaxRedemptions] = useState(
    coupon?.max_redemptions ? String(coupon.max_redemptions) : '',
  );
  const [discountRef, setDiscountRef] = useState(
    coupon?.provider_discount_ref ?? '',
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const item = items.find((entry) => entry.id === itemId);
  const currency =
    plans.find((plan) => plan.id === item?.plan_version_id)?.currency ?? 'USD';

  function build():
    { create: CreateCouponRequest } | { update: UpdateCouponRequest } | string {
    if (!coupon && !itemId) return 'Choose an item.';
    if (!code.trim()) return 'Coupon code is required.';
    const percentValue = Number(percent);
    const amountValue = Number(amount);
    const amountMinor = majorToMinor(amountValue, currency);
    if (
      kind === 'percent' &&
      (!Number.isInteger(percentValue) || percentValue < 1 || percentValue > 99)
    )
      return 'Percent must be a whole number from 1 to 99.';
    if (
      kind === 'fixed' &&
      (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
    )
      return 'Fixed discount must be greater than zero.';
    if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt))
      return 'The end must be after the start.';
    const max = maxRedemptions.trim() ? Number(maxRedemptions) : undefined;
    if (max !== undefined && (!Number.isSafeInteger(max) || max <= 0))
      return 'Maximum redemptions must be a positive whole number.';
    const common = {
      code: code.trim(),
      discount_type: kind,
      ...(kind === 'percent'
        ? { percent: percentValue }
        : { amount_minor: amountMinor }),
      ...(startsAt ? { starts_at: new Date(startsAt) } : {}),
      ...(endsAt ? { ends_at: new Date(endsAt) } : {}),
      ...(max !== undefined ? { max_redemptions: max } : {}),
      ...(discountRef.trim()
        ? { provider_discount_ref: discountRef.trim() }
        : {}),
    } satisfies Omit<CreateCouponRequest, 'sellable_item_id'>;
    return coupon
      ? { update: common }
      : { create: { ...common, sellable_item_id: itemId } };
  }

  async function submit() {
    const built = build();
    if (typeof built === 'string') {
      setError(built);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (coupon && 'update' in built)
        await api.updateCoupon(coupon.id, built.update);
      else if ('create' in built) await api.createCoupon(built.create);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="card form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2>{coupon ? `Edit ${coupon.code}` : 'New coupon'}</h2>
      <div className="grid">
        {!coupon ? (
          <label>
            Item
            <select
              value={itemId}
              onChange={(event) => setItemId(event.target.value)}
              required
            >
              <option value="">Choose an item</option>
              {items.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.slug}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label>
          Code
          <input
            value={code}
            onChange={(event) => setCode(event.target.value)}
            maxLength={64}
            required
          />
        </label>
        <label>
          Discount
          <select
            value={kind}
            onChange={(event) =>
              setKind(event.target.value === 'fixed' ? 'fixed' : 'percent')
            }
          >
            <option value="percent">Percent</option>
            <option value="fixed">Fixed amount</option>
          </select>
        </label>
        {kind === 'percent' ? (
          <label>
            Percent
            <input
              className="mono"
              type="number"
              min="1"
              max="99"
              step="1"
              value={percent}
              onChange={(event) => setPercent(event.target.value)}
              required
            />
          </label>
        ) : (
          <label>
            Amount ({currency})
            <input
              className="mono"
              type="number"
              min="0"
              step="any"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              required
            />
          </label>
        )}
        <label>
          Starts
          <input
            type="datetime-local"
            value={startsAt}
            onChange={(event) => setStartsAt(event.target.value)}
          />
        </label>
        <label>
          Ends
          <input
            type="datetime-local"
            value={endsAt}
            onChange={(event) => setEndsAt(event.target.value)}
          />
        </label>
        <label>
          Maximum redemptions
          <input
            className="mono"
            type="number"
            min="1"
            step="1"
            value={maxRedemptions}
            onChange={(event) => setMaxRedemptions(event.target.value)}
          />
        </label>
        <label>
          Provider discount reference (seller-owned only)
          <input
            className="mono"
            value={discountRef}
            onChange={(event) => setDiscountRef(event.target.value)}
            maxLength={255}
          />
        </label>
      </div>
      {error ? <ErrorBanner message={error} /> : null}
      <div className="actions">
        <button type="submit" disabled={saving}>
          {saving ? 'Saving…' : coupon ? 'Save coupon' : 'Create coupon'}
        </button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function CouponsPage({
  project,
  embedded = false,
}: {
  project: ProjectView;
  embedded?: boolean;
}) {
  const load = useCallback(async (): Promise<List> => {
    const [coupons, items, plans] = await Promise.all([
      api.listCoupons(),
      api.listItems(project.id),
      api.listPlans(project.id),
    ]);
    const itemIds = new Set(items.map((item) => item.id));
    return {
      coupons: coupons.coupons.filter((coupon) =>
        itemIds.has(coupon.sellable_item_id),
      ),
      items,
      plans,
    };
  }, [project.id]);
  const remote = useRemote(load);
  const [editing, setEditing] = useState<CouponView | null>(null);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  if (remote.loading) return <Loading label="Opening coupons…" />;
  if (remote.error) return <ErrorBanner message={remote.error} />;
  const data = remote.data;
  if (!data) return null;

  const itemFor = (id: string) =>
    data.items.find((item) => item.id === id)?.slug ?? id;

  async function deactivate(coupon: CouponView) {
    setNotice(null);
    try {
      await api.deactivateCoupon(coupon.id);
      remote.reload();
    } catch (failure) {
      setNotice(errorMessage(failure));
    }
  }

  return (
    <section className="page" aria-labelledby="coupons-heading">
      <div className="page-head">
        <div>
          <p className="label">price, not access</p>
          {embedded ? (
            <h2 id="coupons-heading">Coupons</h2>
          ) : (
            <h1 id="coupons-heading">Coupons</h1>
          )}
          <p className="lede">
            A coupon changes the amount a buyer pays. It never changes what the
            payment must prove.
          </p>
        </div>
        <button
          onClick={() => {
            setCreating(true);
            setEditing(null);
          }}
        >
          New coupon
        </button>
      </div>
      {notice ? <ErrorBanner message={notice} /> : null}
      {creating || editing ? (
        <CouponForm
          key={editing?.id ?? 'new'}
          coupon={editing}
          items={data.items}
          plans={data.plans}
          onCancel={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={() => {
            setCreating(false);
            setEditing(null);
            remote.reload();
          }}
        />
      ) : null}
      {data.coupons.length === 0 ? (
        <Empty>
          No coupons yet. A coupon is scoped to one item and one provider
          discount reference.
        </Empty>
      ) : (
        <TableWrap>
          <table aria-labelledby="coupons-heading">
            <thead>
              <tr>
                <th>Code</th>
                <th>Item</th>
                <th>Value</th>
                <th>Window</th>
                <th>Uses</th>
                <th>State</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.coupons.map((coupon) => (
                <tr key={coupon.id}>
                  <td className="mono">{coupon.code}</td>
                  <td>{itemFor(coupon.sellable_item_id)}</td>
                  <td>{valueOf(coupon)}</td>
                  <td>{windowOf(coupon)}</td>
                  <td className="mono">
                    {coupon.reserved_count + coupon.redeemed_count}
                    {coupon.max_redemptions
                      ? ` / ${coupon.max_redemptions}`
                      : ''}
                  </td>
                  <td>
                    <Status value={coupon.active ? 'active' : 'inactive'} />
                  </td>
                  <td>
                    <button
                      className="secondary"
                      onClick={() => {
                        setEditing(coupon);
                        setCreating(false);
                      }}
                    >
                      Edit
                    </button>{' '}
                    {coupon.active ? (
                      <button
                        className="quiet"
                        onClick={() => void deactivate(coupon)}
                      >
                        Deactivate
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </section>
  );
}
