import { useCallback, useState } from 'react';
import type { ProjectView } from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import {
  ErrorBanner,
  Ghost,
  Loading,
  PaymentsWarning,
  TableWrap,
} from '../components';
import { formatDate } from '../format';
import { paymentBlocker } from '../payments';
import { useRemote } from '../useRemote';

type Form = { mode: 'new' } | { mode: 'rename'; project: ProjectView };

/**
 * Projects is the service boundary (§9.5). A project is a scope, not a skin:
 * choosing one sets the working project and opens Plans. There is no delete.
 */
export function ProjectsPage({
  projects,
  error,
  loading,
  selectedId,
  onSelect,
  onReload,
  onOpenConnections,
}: {
  projects: ProjectView[] | null;
  error: string | null;
  loading: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onReload: () => void;
  onOpenConnections: () => void;
}) {
  const [form, setForm] = useState<Form | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [archive, setArchive] = useState<ProjectView | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const loadConnections = useCallback(
    () =>
      selectedId === null
        ? Promise.resolve(null)
        : api.listConnections(selectedId),
    [selectedId],
  );
  const connections = useRemote(loadConnections);
  const blocker = paymentBlocker(connections.data?.provider_connections ?? []);

  function open(formValue: Form) {
    setForm(formValue);
    setName(formValue.mode === 'rename' ? formValue.project.name : '');
    setFormError(null);
  }

  async function submit() {
    if (!form) return;
    setSaving(true);
    setFormError(null);
    try {
      if (form.mode === 'new') await api.createProject({ name: name.trim() });
      else await api.renameProject(form.project.id, { name: name.trim() });
      setForm(null);
      onReload();
    } catch (failure) {
      setFormError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  async function confirmArchive() {
    if (!archive) return;
    setSaving(true);
    setActionError(null);
    try {
      await api.archiveProject(archive.id);
      setArchive(null);
      onReload();
    } catch (failure) {
      setActionError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  if (loading && projects === null) return <Loading />;
  if (error) return <ErrorBanner message={error} />;

  if (projects !== null && projects.length === 0) {
    return (
      <section className="projects-empty">
        <Ghost>hummingbird</Ghost>
        <p className="label">projects</p>
        <p className="projects-empty-line">A project is one AI service.</p>
        <button onClick={() => open({ mode: 'new' })}>new project</button>
        {form ? (
          <ProjectForm
            name={name}
            saving={saving}
            error={formError}
            onName={setName}
            onCancel={() => setForm(null)}
            onSubmit={submit}
          />
        ) : null}
      </section>
    );
  }

  return (
    <section className="projects-section" data-projects="list">
      <div className="section-head">
        <h1>Projects</h1>
        <button onClick={() => open({ mode: 'new' })}>New project</button>
      </div>

      {blocker ? (
        <PaymentsWarning blocker={blocker} onFix={onOpenConnections} />
      ) : null}

      {form ? (
        <ProjectForm
          name={name}
          saving={saving}
          error={formError}
          onName={setName}
          onCancel={() => setForm(null)}
          onSubmit={submit}
        />
      ) : null}

      {actionError ? <ErrorBanner message={actionError} /> : null}

      <div className="projects-layout">
        <div className="projects-main">
          <TableWrap>
            <table className="projects-table">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>State</th>
                  <th className="r">Endpoints</th>
                  <th className="r">Plans</th>
                  <th className="r">Items</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {projects?.map((project) => (
                  <tr
                    key={project.id}
                    className={
                      project.id === selectedId
                        ? 'project-row is-selected'
                        : 'project-row'
                    }
                    data-project-row={project.id}
                    aria-current={
                      project.id === selectedId ? 'true' : undefined
                    }
                    onClick={() => onSelect(project.id)}
                  >
                    <td className="project-name" data-label="project">
                      <button
                        type="button"
                        className="project-pick"
                        onClick={(event) => {
                          event.stopPropagation();
                          onSelect(project.id);
                        }}
                      >
                        {project.name}
                      </button>
                      <span className="project-actions">
                        <button
                          type="button"
                          className="quiet"
                          onClick={(event) => {
                            event.stopPropagation();
                            open({ mode: 'rename', project });
                          }}
                        >
                          rename
                        </button>
                        {project.state === 'live' ? (
                          <button
                            type="button"
                            className="quiet"
                            onClick={(event) => {
                              event.stopPropagation();
                              setActionError(null);
                              setArchive(project);
                            }}
                          >
                            archive
                          </button>
                        ) : null}
                      </span>
                    </td>
                    <td data-label="state">
                      <span
                        className="status project-state"
                        data-state={project.state}
                      >
                        {project.state}
                      </span>
                    </td>
                    <td className="num" data-label="endpoints">
                      {project.endpoint_count}
                    </td>
                    <td className="num" data-label="plans">
                      {project.plan_count}
                    </td>
                    <td className="num" data-label="items">
                      {project.item_count}
                    </td>
                    <td className="num" data-label="updated">
                      {formatDate(project.updated_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>

          {archive ? (
            <div
              className="archive-confirm card"
              role="group"
              aria-label={`Confirm archive for ${archive.name}`}
            >
              <h3>Archive {archive.name}?</h3>
              <p>
                Items in {archive.name} stop selling. The project and its
                history stay readable.
              </p>
              <div className="actions">
                <button
                  type="button"
                  onClick={() => void confirmArchive()}
                  disabled={saving}
                >
                  {saving ? 'Archiving…' : 'Confirm archive'}
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setArchive(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <aside className="annotation projects-anno" aria-label="Project notes">
          <span className="tick" aria-hidden="true" />
          <p>
            one project is one service; the tabs follow the project you pick.
          </p>
        </aside>
      </div>
    </section>
  );
}

function ProjectForm({
  name,
  saving,
  error,
  onName,
  onCancel,
  onSubmit,
}: {
  name: string;
  saving: boolean;
  error: string | null;
  onName: (value: string) => void;
  onCancel: () => void;
  onSubmit: () => Promise<void>;
}) {
  return (
    <form
      className="card form project-form"
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit();
      }}
    >
      <label>
        Project name
        <input
          value={name}
          onChange={(event) => onName(event.target.value)}
          maxLength={200}
          required
        />
      </label>
      {error ? <ErrorBanner message={error} /> : null}
      <div className="actions">
        <button type="submit" disabled={saving || name.trim() === ''}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
