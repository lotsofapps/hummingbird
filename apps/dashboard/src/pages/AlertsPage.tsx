import { useCallback, useState } from 'react';
import type { ProjectView } from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import {
  Empty,
  ErrorBanner,
  Loading,
  ProjectStrip,
  TableWrap,
} from '../components';
import { formatDate, shortId } from '../format';
import { useRemote } from '../useRemote';

export function AlertsPage({
  project,
  onChange,
}: {
  project: ProjectView;
  onChange: () => void;
}) {
  const load = useCallback(() => api.listAlerts(project.id, 100), [project.id]);
  const alerts = useRemote(load);
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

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
        <h1>Alerts</h1>
        <button className="secondary" onClick={alerts.reload}>
          Refresh
        </button>
      </div>
      <ProjectStrip project={project} onChange={onChange} />
      <p className="muted">
        Order problems recorded for this creator account, newest first. The
        platform operator is notified separately.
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
        <Empty>No alerts yet.</Empty>
      ) : (
        <TableWrap>
          <table>
            <thead>
              <tr>
                <th>Recorded</th>
                <th>Type</th>
                <th>Order</th>
                <th>Delivery</th>
              </tr>
            </thead>
            <tbody>
              {alerts.data.alerts.map((alert) => (
                <tr key={`${alert.order_id}:${alert.type}`}>
                  <td className="num">{formatDate(alert.created_at)}</td>
                  <td className="mono">{alert.type}</td>
                  <td className="mono">{shortId(alert.order_id)}</td>
                  <td>
                    {alert.delivered_at
                      ? `Delivered ${formatDate(alert.delivered_at)}`
                      : `Pending · ${alert.attempts} attempts`}
                    {alert.last_error ? (
                      <div className="muted">{alert.last_error}</div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </section>
  );
}
