import { useCallback, useEffect, useRef, useState } from 'react';
import type { AlertView, ProjectView } from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import { Empty, ErrorBanner, Loading, ProjectStrip } from '../components';
import { formatDate, shortId } from '../format';
import { useRemote } from '../useRemote';

function typeWords(type: string): string {
  return type.replaceAll('_', ' ');
}

/**
 * The one floating surface besides the slip (§6, §9.6). The close control is
 * reachable three ways, and at 390 it sits in a sticky bar above the scrolling
 * body, so a long error text can never hide it.
 */
function AlertPanel({
  alert,
  onClose,
  onOpenOrders,
}: {
  alert: AlertView;
  onClose: () => void;
  onOpenOrders: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    close.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  function onKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = panel.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      className="alert-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="alert-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="alert-panel-title"
        ref={panel}
        onKeyDown={onKeyDown}
      >
        <header className="alert-panel-head">
          <h2 id="alert-panel-title">{typeWords(alert.type)}</h2>
          <button
            type="button"
            className="quiet alert-close"
            ref={close}
            aria-label="Close alert details"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <dl className="alert-facts">
          <div>
            <dt>Order</dt>
            <dd className="mono">{alert.order_id}</dd>
          </div>
          <div>
            <dt>Recorded</dt>
            <dd className="num">{formatDate(alert.created_at)}</dd>
          </div>
          <div>
            <dt>Delivery</dt>
            <dd>
              {alert.delivered_at
                ? `Delivered ${formatDate(alert.delivered_at)}`
                : `Pending · ${alert.attempts} attempts`}
            </dd>
          </div>
          {alert.last_error ? (
            <div>
              <dt>Last error</dt>
              <dd className="alert-error">{alert.last_error}</dd>
            </div>
          ) : null}
        </dl>
        <div className="alert-panel-actions">
          <button type="button" className="secondary" onClick={onOpenOrders}>
            View orders
          </button>
          <button type="button" className="quiet" onClick={onClose}>
            close
          </button>
        </div>
      </section>
    </div>
  );
}

export function AlertsPage({
  project,
  onChange,
  onOpenOrders,
  embedded = false,
}: {
  project: ProjectView;
  onChange: () => void;
  onOpenOrders: () => void;
  embedded?: boolean;
}) {
  const load = useCallback(() => api.listAlerts(project.id, 100), [project.id]);
  const alerts = useRemote(load);
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [open, setOpen] = useState<AlertView | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  function show(alert: AlertView, event: React.MouseEvent<HTMLButtonElement>) {
    opener.current = event.currentTarget;
    setOpen(alert);
  }

  function close() {
    setOpen(null);
    opener.current?.focus();
  }

  async function save(value: string | null) {
    setSaving(true);
    setSaveError(null);
    try {
      const view = await api.setNotification(value);
      setEmail('');
      setNotice(
        view.email === null
          ? 'Notification email cleared.'
          : `Notification email saved: ${view.email}`,
      );
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <div className="section-head">
        {embedded ? <h2>Alerts</h2> : <h1>Alerts</h1>}
        <button className="secondary" onClick={alerts.reload}>
          Refresh
        </button>
      </div>
      {embedded ? null : <ProjectStrip project={project} onChange={onChange} />}
      <p className="muted">
        One alert per type per order. Order alerts never use the notification
        email; the platform operator is notified separately.
      </p>

      <form
        className="card"
        onSubmit={(event) => {
          event.preventDefault();
          void save(email);
        }}
      >
        <h2>Notification email</h2>
        <p className="muted">
          Used only for creator account notices. Order alerts never use this
          address.
        </p>
        {notice ? <p>{notice}</p> : null}
        {saveError ? <ErrorBanner message={saveError} /> : null}
        <label className="inline">
          Email
          <input
            type="email"
            value={email}
            maxLength={320}
            placeholder="you@example.com"
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <button type="submit" disabled={saving || email.trim() === ''}>
          Save email
        </button>
        <button
          type="button"
          className="secondary"
          disabled={saving}
          onClick={() => void save(null)}
        >
          Clear email
        </button>
      </form>

      {alerts.error ? <ErrorBanner message={alerts.error} /> : null}
      {alerts.loading ? (
        <Loading />
      ) : alerts.data === null ? null : alerts.data.alerts.length === 0 ? (
        <Empty>No alerts. No action from you or Hummingbird.</Empty>
      ) : (
        <div className="alert-list">
          {alerts.data.alerts.map((alert) => (
            <button
              type="button"
              className="alert-card"
              key={`${alert.order_id}:${alert.type}`}
              onClick={(event) => show(alert, event)}
            >
              <span className="alert-card-top">
                <span className="alert-type">{typeWords(alert.type)}</span>
                <span className="mono alert-order">
                  {shortId(alert.order_id)}
                </span>
                <span className="num alert-time">
                  {formatDate(alert.created_at)}
                </span>
              </span>
              <span className="alert-card-meta">
                {alert.delivered_at
                  ? `Delivered ${formatDate(alert.delivered_at)}`
                  : `Pending · ${alert.attempts} attempts`}
                {alert.last_error ? ` · ${alert.last_error}` : ''}
              </span>
              <span className="alert-open">open</span>
            </button>
          ))}
        </div>
      )}

      {open ? (
        <AlertPanel
          alert={open}
          onClose={close}
          onOpenOrders={() => {
            close();
            onOpenOrders();
          }}
        />
      ) : null}
    </section>
  );
}
