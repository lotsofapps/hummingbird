import type { ReactNode } from 'react';

/** A dense receipt table scrolls inside its own column, never the page. */
export function TableWrap({ children }: { children: ReactNode }) {
  return <div className="table-wrap">{children}</div>;
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="error" role="alert">
      {message}
    </div>
  );
}

export const SIGN_IN_NOTICE_CODE = 'signin_notice';
export const SIGN_IN_NOTICE_MESSAGE =
  'Sign-in is changing. If you signed in before this update, the next update will ask you to sign in once more.';

/**
 * Temporary: the fm_* cookie names are read for one release after the rename,
 * and the next release removes that fallback. This message is the notice that
 * makes the one-time sign-out acceptable. It shows in the console Messages
 * list. Remove it with the fallback in `apps/creator-api/src/cookies.ts`; see
 * docs/operations.md.
 */
export function SignInNotice() {
  return (
    <p
      className="message-item"
      data-notice={SIGN_IN_NOTICE_CODE}
      data-signin-notice
    >
      {SIGN_IN_NOTICE_MESSAGE}
    </p>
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
