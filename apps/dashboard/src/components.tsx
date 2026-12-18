import { useState, type ReactNode } from 'react';
import type { ProjectView, ServicePlanView } from '@hummingbird/contracts';
import { ProjectModeSwitch } from './console/ProjectModeSwitch';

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
      <span className="project-strip-state" data-stage={project.stage}>
        {project.stage}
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
    <div className="notice signin-notice" role="status" data-signin-notice>
      <b>Notice</b>
      <span>
        Sign-in is changing. If you signed in before this update, the next
        update will ask you to sign in once more.
      </span>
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

const stageLabels: Record<ProjectView['stage'], string> = {
  draft: 'Draft',
  published: 'Published',
  archived: 'Archived',
};

const modeLabels: Record<ProjectView['mode'], string> = {
  sandbox: 'Sandbox',
  live: 'Live',
};

/**
 * The project header: stage badge, strong mode badge, mode switch control and
 * one on-sale line. Plan or slot problems show as a paused notice, never as a
 * stage.
 */
export function ProjectHeader({
  project,
  navigate,
  plan,
  onChanged,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
  plan: ServicePlanView | null;
  onChanged: () => void;
}) {
  const onSale = project.on_sale;
  const paused =
    !onSale.on_sale &&
    (onSale.reason_code === 'plan_unpaid' ||
      onSale.reason_code === 'over_live_slots');
  return (
    <div className="project-header" data-project-header>
      <div className="project-header-top">
        <span
          className="stage-badge"
          data-stage-badge
          data-stage={project.stage}
        >
          {stageLabels[project.stage]}
        </span>
        <span className="mode-field-label" data-mode-label>
          Project mode
        </span>
        <span
          className="mode-chip"
          data-mode-chip
          data-mode={project.mode}
          aria-label={`Project mode: ${modeLabels[project.mode]}`}
        >
          {modeLabels[project.mode]}
        </span>
        <ProjectModeSwitch
          project={project}
          plan={plan}
          onChanged={onChanged}
        />
      </div>
      <p
        className="on-sale-line"
        data-on-sale={onSale.on_sale ? 'true' : 'false'}
      >
        {onSale.on_sale ? (
          'On sale'
        ) : (
          <>
            Not selling — {onSale.reason}{' '}
            <a
              href="/setup/project"
              onClick={(event) => {
                if (
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey ||
                  event.button !== 0
                )
                  return;
                event.preventDefault();
                navigate('/setup/project');
              }}
            >
              Settings
            </a>
          </>
        )}
      </p>
      {paused && !onSale.on_sale ? (
        <p className="paused-notice" role="status" data-paused-notice>
          Selling is paused — {onSale.reason}
        </p>
      ) : null}
    </div>
  );
}
