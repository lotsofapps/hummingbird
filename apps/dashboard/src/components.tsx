import type { ReactNode } from 'react';
import type { ProjectView } from '@flea-market/contracts';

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
