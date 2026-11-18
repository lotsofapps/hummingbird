import type { ReactNode } from 'react';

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
 * the meaning alone (docs/design-system.md §11).
 */
export function Status({ value }: { value: string }) {
  const state = value.replaceAll('_', '-');
  const label = value.replaceAll('_', ' ');
  return (
    <span className={`status status-${state}`} data-status={value}>
      {label}
    </span>
  );
}
