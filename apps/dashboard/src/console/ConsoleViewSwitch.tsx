import type { ProjectMode } from '@hummingbird/contracts';

const options: { mode: ProjectMode; label: string }[] = [
  { mode: 'sandbox', label: 'Sandbox' },
  { mode: 'live', label: 'Live' },
];

/**
 * The console view switch. It only changes what the console shows; it never
 * changes a project's mode. Always visible in the console header.
 */
export function ConsoleViewSwitch({
  view,
  onChange,
}: {
  view: ProjectMode;
  onChange: (next: ProjectMode) => void;
}) {
  return (
    <div
      className="view-switch"
      role="group"
      aria-label="Console view"
      data-console-view-switch
      data-console-view={view}
    >
      <span className="view-switch-label">View</span>
      {options.map((option) => {
        const active = option.mode === view;
        return (
          <button
            key={option.mode}
            type="button"
            className={active ? 'view-option on' : 'view-option'}
            aria-pressed={active}
            data-view-option={option.mode}
            data-active={active ? 'true' : 'false'}
            onClick={() => {
              if (!active) onChange(option.mode);
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
