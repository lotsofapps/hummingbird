import {
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  ClaimView,
  EntitlementView,
  OrderView,
} from '@hummingbird/contracts';
import { errorFixUrl, errorMessage } from '../api';

export type Stage =
  | 'awaiting_payment'
  | 'expired'
  | 'confirming'
  | 'code_issued'
  | 'in_use'
  | 'failed'
  | 'needs_support';

export const stageLabels: Record<Stage, string> = {
  awaiting_payment: 'awaiting payment',
  expired: 'expired',
  confirming: 'confirming',
  code_issued: 'code issued',
  in_use: 'in use',
  failed: 'failed',
  needs_support: 'needs support',
};

export function stageOf(
  order: OrderView,
  claim: ClaimView | undefined,
  entitlement: EntitlementView | undefined,
): Stage {
  if (order.payment_status === 'failed') return 'failed';
  if (order.fulfillment_status === 'resolution_required')
    return 'needs_support';
  if (order.fulfillment_status === 'expired') return 'expired';
  if (order.source === 'direct_sale') {
    if (order.ticket_state === 'spent') return 'in_use';
    if (order.ticket_state === 'expired') return 'failed';
    return 'code_issued';
  }
  if (order.fulfillment_status === 'fulfilled') {
    if (claim?.state === 'expired') return 'failed';
    if (claim?.state === 'issued') return 'code_issued';
    if (claim?.state === 'redeemed') return 'in_use';
    if (
      entitlement &&
      ['active', 'nearly_spent', 'spent'].includes(entitlement.state)
    )
      return 'in_use';
    return 'code_issued';
  }
  if (order.payment_status === 'paid') return 'confirming';
  return 'awaiting_payment';
}

export function stageHelp(
  order: OrderView,
  claim: ClaimView | undefined,
  entitlement: EntitlementView | undefined,
): string {
  const stage = stageOf(order, claim, entitlement);
  switch (stage) {
    case 'awaiting_payment':
      return 'Payment is not confirmed yet. If the buyer already paid, resend the paid notice.';
    case 'expired':
      return 'The buyer did not pay within the 30-minute payment window. The order is closed; the buyer can buy again.';
    case 'confirming':
      return 'Payment is confirmed. The claim code is being issued.';
    case 'code_issued':
      return 'The claim code is issued and waiting for the buyer to redeem it.';
    case 'in_use':
      if (order.source !== 'direct_sale')
        return 'The buyer redeemed the code. Access is in use.';
      if (claim?.state === 'issued')
        return 'The buyer holds the claim code and has not redeemed it yet.';
      if (claim?.state === 'redeemed')
        return 'The buyer redeemed the code. Access is in use.';
      return 'The buyer opened the sale link. Access is in use.';
    case 'failed':
      if (order.payment_status === 'failed') return 'Payment failed.';
      if (order.source === 'direct_sale' && order.ticket_state === 'expired')
        return 'The Direct sale link expired before the buyer opened it.';
      return 'The claim code expired before the buyer redeemed it.';
    case 'needs_support':
      return 'Fulfilment needs resolution. Contact support.';
  }
}

export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function isToday(iso: string): boolean {
  return new Date(iso).toDateString() === new Date().toDateString();
}

export function ErrorAlert({
  label,
  message,
}: {
  label?: string;
  message: string;
}) {
  return (
    <div className="error-note" role="alert">
      {label ? <div className="clab">{label}</div> : null}
      <p>{message}</p>
    </div>
  );
}

export function ErrorNote({
  error,
  label = 'Could not save',
}: {
  error: unknown;
  label?: string;
}) {
  if (!error) return null;
  const fixUrl = errorFixUrl(error);
  return (
    <>
      <ErrorAlert label={label} message={errorMessage(error)} />
      {fixUrl ? (
        <a className="lnk" href={fixUrl} data-fix-url={fixUrl}>
          Choose a plan
        </a>
      ) : null}
    </>
  );
}

export function LoadingNote({
  what = 'the page',
  layout = 'rows',
  rows = 4,
}: {
  what?: string;
  layout?: LoadingLayout;
  rows?: number;
}) {
  return (
    <div className="loading-note">
      <p className="loading-status" role="status" aria-live="polite">
        <span className="loading-mark" aria-hidden="true" />
        Reading {what}…
      </p>
      <div className="sk-body" aria-hidden="true">
        <SkeletonBody layout={layout} rows={rows} />
      </div>
    </div>
  );
}

export type LoadingLayout =
  'rows' | 'sales' | 'sections' | 'setup' | 'connections' | 'offer';

function Bone({ className }: { className?: string }) {
  return <span className={['sk-bone', className].filter(Boolean).join(' ')} />;
}

function OfferRowSkeleton({ count }: { count: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <div className="sk-row sk-orow" key={index}>
          <Bone />
          <Bone />
          <Bone />
        </div>
      ))}
    </>
  );
}

function SkeletonBody({
  layout,
  rows,
}: {
  layout: LoadingLayout;
  rows: number;
}) {
  if (layout === 'sales') {
    return (
      <div className="sk-sales">
        <div className="sk-controls">
          {Array.from({ length: 5 }, (_, index) => (
            <Bone key={index} />
          ))}
        </div>
        {Array.from({ length: rows }, (_, index) => (
          <div className="sk-row sk-sale" key={index}>
            {Array.from({ length: 5 }, (_, cell) => (
              <Bone key={cell} />
            ))}
          </div>
        ))}
      </div>
    );
  }
  if (layout === 'sections') {
    return (
      <div className="sk-sections">
        {Array.from({ length: rows }, (_, index) => (
          <div className="sk-row sk-sect" key={index}>
            <Bone />
            <Bone />
          </div>
        ))}
      </div>
    );
  }
  if (layout === 'setup') {
    return (
      <div className="sk-list sk-setup">
        {Array.from({ length: rows }, (_, index) => (
          <div className="sk-row sk-srow" key={index}>
            <Bone />
            <Bone />
          </div>
        ))}
      </div>
    );
  }
  if (layout === 'connections') {
    return (
      <div className="sk-conns">
        {Array.from({ length: rows }, (_, index) => (
          <div className="sk-row sk-conn" key={index}>
            {Array.from({ length: 4 }, (_, cell) => (
              <Bone key={cell} />
            ))}
          </div>
        ))}
      </div>
    );
  }
  if (layout === 'offer') {
    return (
      <>
        <div className="sk-offer">
          <div className="sk-offer-left">
            <Bone className="sk-name" />
            <Bone className="sk-chip" />
            <Bone className="sk-price" />
            <Bone className="sk-line" />
            <div className="sk-kv">
              {Array.from({ length: 4 }, (_, index) => (
                <div className="sk-kvrow" key={index}>
                  <Bone />
                  <Bone />
                </div>
              ))}
            </div>
          </div>
          <div className="sk-buy">
            <Bone />
            <Bone />
            <Bone />
          </div>
        </div>
        <div className="sk-offer-coupons">
          <div className="sk-row sk-coupon-label">
            <Bone />
          </div>
          <OfferRowSkeleton count={rows > 2 ? 2 : rows} />
        </div>
      </>
    );
  }
  return (
    <div className="sk-list">
      <OfferRowSkeleton count={rows} />
    </div>
  );
}

/** Keeps existing data on screen during a reload and reports a failed refresh. */
export function RefreshStatus({
  loading,
  error,
}: {
  loading: boolean;
  error: string | null;
}) {
  return (
    <>
      {loading ? (
        <p className="updating" role="status" aria-live="polite">
          <span className="updating-mark" aria-hidden="true" />
          Updating…
        </p>
      ) : null}
      {error ? <ErrorAlert label="Could not refresh" message={error} /> : null}
    </>
  );
}

export function DoneNote({
  label,
  message,
}: {
  label?: string;
  message: string;
}) {
  return (
    <div className="done-note" role="status">
      {label ? <div className="clab">{label}</div> : null}
      <p>{message}</p>
    </div>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

/** Whether the console has a previous page for its Back control. */
export const ConsoleBackContext = createContext(false);

/** True for sheets rendered inside the page view rather than over the frame. */
export const PageSheetContext = createContext(false);

/** One sheet over the frame. Esc and the backdrop both close it. */
export function Sheet({
  label,
  name,
  meta,
  wide = false,
  onClose,
  children,
}: {
  label: string;
  name: string;
  meta?: ReactNode;
  /** A wide sheet for the buyer preview, item editor and project switch. */
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const canGoBack = useContext(ConsoleBackContext);
  const pageSheet = useContext(PageSheetContext);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const sheet = layer.current;
    if (!sheet) return;
    const hidden: HTMLElement[] = [];
    let node: Element | null = sheet;
    while (node && node !== document.body) {
      const parent: Element | null = node.parentElement;
      if (!parent || parent === document.body) break;
      for (const sibling of Array.from(parent.children)) {
        if (
          sibling === node ||
          !(sibling instanceof HTMLElement) ||
          sibling.hasAttribute('inert') ||
          sibling.getAttribute('aria-hidden') !== null
        ) {
          continue;
        }
        sibling.setAttribute('aria-hidden', 'true');
        sibling.setAttribute('inert', '');
        hidden.push(sibling);
      }
      node = parent;
    }
    return () => {
      for (const element of hidden) {
        element.removeAttribute('aria-hidden');
        element.removeAttribute('inert');
      }
    };
  }, []);

  return (
    <div
      className={wide ? 'sheetlayer wide' : 'sheetlayer'}
      onClick={onClose}
      ref={layer}
    >
      <div
        className={wide ? 'sheet wide' : 'sheet'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="stop">
          <div>
            <div className="slab">{label}</div>
            <h3 className="sname" id={titleId}>
              {name}
            </h3>
            {meta ? <div className="smeta">{meta}</div> : null}
          </div>
          {pageSheet ? (
            <button
              type="button"
              className="lnk back"
              disabled={!canGoBack}
              onClick={() => window.history.back()}
            >
              Back
            </button>
          ) : null}
          <button type="button" className="lnk close" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * A question-mark toggle beside a field label. The usage text stays hidden
 * until clicked, and the button carries aria-expanded and aria-controls for
 * keyboard and screen-reader users.
 */
export function HelpToggle({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="help-mark"
        aria-label={`About ${label}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen((value) => !value);
        }}
      >
        ?
      </button>
      {open ? (
        <span id={id} className="help-text mut">
          {children}
        </span>
      ) : null}
    </>
  );
}

export function Field({
  label,
  hint,
  help,
  children,
}: {
  label: string;
  hint?: ReactNode;
  help?: ReactNode;
  children: ReactNode;
}) {
  const fallbackId = useId();
  if (!help) {
    return (
      <label className="field">
        <span>{label}</span>
        {children}
        {hint ? <span className="mut">{hint}</span> : null}
      </label>
    );
  }
  const childId = isValidElement<{ id?: string }>(children)
    ? children.props.id
    : undefined;
  const controlId = childId ?? `${fallbackId}-control`;
  const control =
    isValidElement<{ id?: string }>(children) && !childId
      ? cloneElement(children, { id: controlId })
      : children;
  return (
    <div className="field">
      <span>
        <label htmlFor={controlId}>{label}</label>
        <HelpToggle label={label}>{help}</HelpToggle>
      </span>
      {control}
      {hint ? <span className="mut">{hint}</span> : null}
    </div>
  );
}

export function CopyLink({
  text,
  label = 'Copy',
}: {
  text: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      className="lnk"
      onClick={() => {
        void navigator.clipboard?.writeText(text);
      }}
    >
      {label}
    </button>
  );
}

export function ModalActions({ children }: { children: ReactNode }) {
  return <div className="acts">{children}</div>;
}
