import type { ReactNode } from 'react';

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="error" role="alert">
      {message}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <p className="muted">{label}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Status({ value }: { value: string }) {
  return (
    <span className={`badge badge-${value.replaceAll('_', '-')}`}>
      {value.replaceAll('_', ' ')}
    </span>
  );
}
