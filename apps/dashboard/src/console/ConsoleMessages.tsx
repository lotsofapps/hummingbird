import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import type { ServicePlanView } from '@hummingbird/contracts';
import { SignInNotice } from '../components';

const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

const SHOW_SIGN_IN_NOTICE = true;

/**
 * The console Messages menu. It lists the temporary sign-in notice and every
 * service-plan notice. It is controlled so only one top-bar menu is open.
 */
export function ConsoleMessages({
  plan,
  open,
  onOpenChange,
}: {
  plan: ServicePlanView | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const notices = plan?.notices ?? [];
  const count = notices.length + (SHOW_SIGN_IN_NOTICE ? 1 : 0);

  useIsomorphicLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const node = panel.current;
      const picker = root.current;
      const trigger = button.current;
      if (!node || !picker || !trigger) return;
      const margin = 16;
      const width = node.getBoundingClientRect().width;
      const viewport = document.documentElement.clientWidth;
      const maxLeft = Math.max(margin, viewport - margin - width);
      const left = Math.min(
        Math.max(margin, trigger.getBoundingClientRect().left),
        maxLeft,
      );
      node.style.left = `${left - picker.getBoundingClientRect().left}px`;
      node.style.right = 'auto';
    };
    place();
    panel.current?.focus();
    window.addEventListener('resize', place);
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onOpenChange(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      onOpenChange(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', place);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onOpenChange]);

  return (
    <div className="messages-picker" ref={root} data-messages>
      <button
        type="button"
        className="f-messages"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={menuId}
        data-messages-button
        ref={button}
        onClick={() => onOpenChange(!open)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          if (!open) onOpenChange(true);
        }}
      >
        Messages
        {count > 0 ? (
          <span className="messages-count" data-message-count>
            {count}
          </span>
        ) : null}
      </button>
      <div
        className="messages-menu"
        id={menuId}
        role="dialog"
        aria-label="Messages"
        data-messages-menu
        ref={panel}
        tabIndex={-1}
        hidden={!open}
      >
        {count === 0 ? (
          <p className="messages-empty">No messages.</p>
        ) : (
          <>
            {SHOW_SIGN_IN_NOTICE ? <SignInNotice /> : null}
            {notices.map((notice) => (
              <p
                key={notice.code}
                className="message-item"
                data-notice={notice.code}
              >
                {notice.message}
              </p>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
