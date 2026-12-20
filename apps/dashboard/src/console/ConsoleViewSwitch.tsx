import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import type { ProjectMode } from '@hummingbird/contracts';

const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

const options: {
  mode: ProjectMode;
  label: string;
  description: string;
}[] = [
  {
    mode: 'sandbox',
    label: 'Sandbox',
    description: 'Draft and test projects. New projects start here.',
  },
  {
    mode: 'live',
    label: 'Live',
    description: 'Projects and orders that are on sale.',
  },
];

/**
 * The console environment picker. It only changes what the console shows; it
 * never changes a project's mode. Always visible beside the brand.
 */
export function ConsoleViewSwitch({
  view,
  onChange,
  open,
  onOpenChange,
}: {
  view: ProjectMode;
  onChange: (next: ProjectMode) => void;
  open: boolean;
  onOpenChange: (next: boolean) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const current = options.find((option) => option.mode === view) ?? options[0]!;
  const currentIndex = options.findIndex((option) => option.mode === view);

  useIsomorphicLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const node = menu.current;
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
    items.current[currentIndex]?.focus();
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
  }, [open, currentIndex, onOpenChange]);

  function choose(mode: ProjectMode) {
    onOpenChange(false);
    button.current?.focus();
    if (mode !== view) onChange(mode);
  }

  function moveFocus(index: number, delta: number) {
    const next = (index + delta + options.length) % options.length;
    items.current[next]?.focus();
  }

  return (
    <div
      className="env-picker"
      role="group"
      aria-label="Console view"
      data-console-view-switch
      data-console-view={view}
      ref={root}
    >
      <button
        type="button"
        className="env-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        data-env-button
        ref={button}
        onClick={() => onOpenChange(!open)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          if (!open) onOpenChange(true);
          else {
            const index = currentIndex < 0 ? 0 : currentIndex;
            moveFocus(index, event.key === 'ArrowDown' ? 1 : -1);
          }
        }}
      >
        <span className={`env-swatch ${current.mode}`} aria-hidden="true" />
        {current.label}
        <i className="env-caret" aria-hidden="true">
          ▾
        </i>
      </button>
      <div
        className="env-menu"
        id={menuId}
        role="menu"
        aria-label="Console view"
        data-env-menu
        ref={menu}
        hidden={!open}
      >
        {options.map((option, index) => {
          const active = option.mode === view;
          return (
            <button
              key={option.mode}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              className={active ? 'env-option on' : 'env-option'}
              data-view-option={option.mode}
              data-active={active ? 'true' : 'false'}
              ref={(node) => {
                items.current[index] = node;
              }}
              onClick={() => choose(option.mode)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  moveFocus(index, 1);
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  moveFocus(index, -1);
                } else if (event.key === 'Home') {
                  event.preventDefault();
                  items.current[0]?.focus();
                } else if (event.key === 'End') {
                  event.preventDefault();
                  items.current[options.length - 1]?.focus();
                }
              }}
            >
              <span
                className={`env-swatch ${option.mode}`}
                aria-hidden="true"
              />
              <span className="env-option-text">
                <span className="env-option-name">{option.label}</span>
                <span className="env-option-desc">{option.description}</span>
              </span>
              {active ? <span className="env-current">Current</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
