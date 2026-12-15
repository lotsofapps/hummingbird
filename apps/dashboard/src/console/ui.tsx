import { useEffect, useRef, type ReactNode } from 'react';
import type {
  ClaimView,
  EntitlementView,
  OrderView,
} from '@hummingbird/contracts';
import { errorMessage } from '../api';

export type Stage =
  | 'awaiting_payment'
  | 'confirming'
  | 'code_issued'
  | 'in_use'
  | 'failed'
  | 'needs_support';

export const stageLabels: Record<Stage, string> = {
  awaiting_payment: 'awaiting payment',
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
  if (order.source === 'off_platform') {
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
  return <ErrorAlert label={label} message={errorMessage(error)} />;
}

export function LoadingNote({ what = 'the page' }: { what?: string }) {
  return <div className="empty">Reading {what}…</div>;
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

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
  /** A wide sheet for the buyer preview and the item editor. */
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const layer = useRef<HTMLDivElement>(null);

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
    // Keep the rail usable: its Back control must work while a detail sheet
    // is open, so `data-sheet-keep` marks a sibling the sheet leaves alone.
    const hidden: HTMLElement[] = [];
    let node: Element | null = sheet;
    while (node && node !== document.body) {
      const parent: Element | null = node.parentElement;
      if (!parent || parent === document.body) break;
      for (const sibling of Array.from(parent.children)) {
        if (
          sibling === node ||
          !(sibling instanceof HTMLElement) ||
          sibling.hasAttribute('data-sheet-keep') ||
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
        aria-labelledby="sheet-name"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="stop">
          <div>
            <div className="slab">{label}</div>
            <h3 className="sname" id="sheet-name">
              {name}
            </h3>
            {meta ? <div className="smeta">{meta}</div> : null}
          </div>
          <button type="button" className="lnk close" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint ? <span className="mut">{hint}</span> : null}
    </label>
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
