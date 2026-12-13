import { useState, type ReactNode } from 'react';
import type { ProjectView } from '@hummingbird/contracts';
import type { PaymentBlocker } from './payments';

/**
 * The caption under a data heading that names the working project (§9.5).
 * It is a caption, not a tab and not a header.
 */
export function ProjectStrip({
  project,
  onChange,
}: {
  project: ProjectView;
  onChange: () => void;
}) {
  return (
    <p className="project-strip" data-project-strip>
      <span className="project-strip-name">project · {project.name}</span>
      <span className="project-strip-state" data-state={project.state}>
        {project.state}
      </span>
      <button type="button" className="quiet" onClick={onChange}>
        change
      </button>
    </p>
  );
}

/** A dense receipt table scrolls inside its own column, never the page. */
export function TableWrap({ children }: { children: ReactNode }) {
  return <div className="table-wrap">{children}</div>;
}

/** The punk wordmark: a watermark only, never information, never a link. */
export function Ghost({ children }: { children: ReactNode }) {
  return (
    <span className="ghost" aria-hidden="true">
      {children}
    </span>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="error" role="alert">
      {message}
    </div>
  );
}

/**
 * Temporary: the fm_* cookie names are read for one release after the rename,
 * and the next release removes that fallback. This banner is the notice that
 * makes the one-time sign-out acceptable. Remove it with the fallback in
 * `apps/creator-api/src/cookies.ts`; see docs/operations.md.
 */
export function SignInNotice() {
  return (
    <div className="signin-notice" role="status" data-signin-notice>
      Sign-in is changing. If you signed in before this update, the next update
      will ask you to sign in once more.
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <p className="loading" role="status" aria-live="polite">
      <span className="loading-dot" aria-hidden="true" />
      {label}
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty" role="status">
      <p>{children}</p>
    </div>
  );
}

/**
 * Status is always a word. The tint or mark repeats it; colour never carries
 * the meaning alone (design/design-system.md §4).
 */
export function Status({ value, label }: { value: string; label?: string }) {
  const state = value.replaceAll('_', '-');
  return (
    <span className={`status status-${state}`} data-status={value}>
      {label ?? value.replaceAll('_', ' ')}
    </span>
  );
}

/**
 * One blocking warning per screen. It names the object, the consequence, the
 * owner and the next step. There is no dismiss control.
 */
export function PaymentsWarning({
  blocker,
  onFix,
}: {
  blocker: PaymentBlocker;
  onFix: () => void;
}) {
  const support = (
    import.meta.env.VITE_SUPPORT_URL as string | undefined
  )?.trim();
  return (
    <aside
      className={`payment-warning payment-warning-${blocker.tone}`}
      data-payment-warning={blocker.tone}
      aria-label={blocker.heading}
    >
      <p className="payment-warning-owner">{blocker.owner}</p>
      <h2>{blocker.heading}</h2>
      <p>{blocker.body}</p>
      {blocker.second ? (
        <p className="payment-warning-second">{blocker.second}</p>
      ) : null}
      <div className="payment-warning-foot">
        {blocker.action ? (
          <button type="button" onClick={onFix}>
            {blocker.next}
          </button>
        ) : (
          <p className="payment-warning-next">{blocker.next}</p>
        )}
        {support ? <a href={support}>Contact support</a> : null}
      </div>
    </aside>
  );
}

/** The one share action every offer carries. */
export function CopyBuyLink({
  url,
  label = 'Copy buy link',
  className = 'secondary',
}: {
  url: string;
  label?: string;
  className?: string;
}) {
  const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setResult('copied');
      window.setTimeout(() => setResult('idle'), 1500);
    } catch {
      setResult('failed');
    }
  }

  return (
    <button
      type="button"
      className={['copy-buy-link', className].filter(Boolean).join(' ')}
      onClick={() => void copy()}
    >
      {result === 'copied'
        ? 'Copied'
        : result === 'failed'
          ? 'Copy failed'
          : label}
    </button>
  );
}

/** Copy any guide value: a URL, a key or a request body. */
export function CopyValue({
  value,
  label = 'Copy',
}: {
  value: string;
  label?: string;
}) {
  const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setResult('copied');
      window.setTimeout(() => setResult('idle'), 1500);
    } catch {
      setResult('failed');
    }
  }

  return (
    <button
      type="button"
      className="copy-value quiet"
      onClick={() => void copy()}
    >
      {result === 'copied'
        ? 'Copied'
        : result === 'failed'
          ? 'Copy failed'
          : label}
    </button>
  );
}
