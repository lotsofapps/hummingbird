import { useId, useRef, useState, type SyntheticEvent } from 'react';
import type {
  CreatorConnectionView,
  ProjectServiceView,
} from '@hummingbird/contracts';
import { api } from '../api';
import {
  composeServiceUrl,
  serviceOrigin,
  servicePathProblem,
} from './serviceUrl';
import { ErrorNote, Field, Sheet } from './ui';

export function ServiceSheet({
  projectId,
  endpointUrl,
  service,
  onClose,
  onSaved,
}: {
  projectId: string;
  endpointUrl: string;
  service?: ProjectServiceView;
  onClose: () => void;
  onSaved: (service: ProjectServiceView) => void;
}) {
  const origin = serviceOrigin(endpointUrl);
  const pathId = useId();
  const [name, setName] = useState(service?.name ?? '');
  const [path, setPath] = useState(service?.path ?? '');
  const [inline, setInline] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const preview = composeServiceUrl(endpointUrl, path);

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    setInline(null);
    if (!name.trim()) {
      setInline('Name the service.');
      return;
    }
    if (!origin) {
      setInline('Set the Creator endpoint URL first.');
      return;
    }
    const pathProblem = servicePathProblem(path);
    if (pathProblem) {
      setInline(pathProblem);
      return;
    }
    const composed = composeServiceUrl(endpointUrl, path);
    if (!composed || composed.length > 2000) {
      setInline('The full URL must be 2000 characters or fewer.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = service
        ? await api.updateService(service.id, {
            project_id: projectId,
            name: name.trim(),
            path: path.trim(),
          })
        : await api.createService({
            project_id: projectId,
            name: name.trim(),
            path: path.trim(),
          });
      onSaved(saved);
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      label="Project services"
      name={service ? 'Edit service' : 'Add service'}
      meta="picked by offers"
      onClose={onClose}
    >
      <form className="sect first" onSubmit={(event) => void save(event)}>
        <div className="k">Service</div>
        <div className="v">
          <Field label="Name" hint="shown in the offer service picker">
            <input
              value={name}
              maxLength={200}
              onChange={(event) => setName(event.target.value)}
              placeholder="Credit lookup"
            />
          </Field>
          <Field
            label="Path"
            hint="required · starts with / · stays on the Creator endpoint domain"
            controlId={pathId}
          >
            <div className="path-row">
              <span className="path-base">
                {origin ?? 'Set the endpoint first'}
              </span>
              <input
                id={pathId}
                value={path}
                maxLength={2000}
                onChange={(event) => setPath(event.target.value)}
                placeholder="/use"
                aria-required="true"
              />
            </div>
          </Field>
          <div className="path-preview" aria-live="polite">
            <span className="mut">Full URL</span>{' '}
            <span className="svc-url">
              {preview ??
                (origin
                  ? `${origin}/…`
                  : 'Set the Creator endpoint URL first.')}
            </span>
          </div>
          {inline ? (
            <div className="opt-error" role="alert">
              {inline}
            </div>
          ) : null}
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {service ? 'Save service' : 'Add service'}
            </button>
            <button type="button" className="lnk" onClick={onClose}>
              Cancel
            </button>
          </div>
          <ErrorNote error={error} />
        </div>
      </form>
    </Sheet>
  );
}

export function EndpointSheet({
  projectId,
  connection,
  onClose,
  onSaved,
}: {
  projectId: string;
  connection: CreatorConnectionView | undefined;
  onClose: () => void;
  onSaved: (saved: { id: string; endpoint_url: string }) => void;
}) {
  const [existing] = useState(connection);
  const [url, setUrl] = useState(existing?.endpoint_url ?? '');
  const [secret, setSecret] = useState<string | null>(null);
  const [pending, setPending] = useState<{
    id: string;
    endpoint_url: string;
  } | null>(null);
  const [busy, setBusy] = useState<'save' | 'regenerate' | null>(null);
  const [error, setError] = useState<unknown>(null);
  const canSave = Boolean(url.trim());

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    if (!canSave) return;
    setBusy('save');
    setError(null);
    try {
      const saved = await api.saveCreatorEndpoint({
        ...(existing ? { id: existing.id } : {}),
        projectId,
        endpointUrl: url.trim(),
      });
      const info = { id: saved.connection_id, endpoint_url: url.trim() };
      if ('service_secret' in saved) {
        setSecret(saved.service_secret);
        setPending(info);
      } else {
        onSaved(info);
        onClose();
      }
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(null);
    }
  }

  async function regenerate() {
    if (!existing) return;
    setBusy('regenerate');
    setError(null);
    try {
      const rotated = await api.regenerateCreatorServiceSecret(
        projectId,
        existing.id,
      );
      setSecret(rotated.service_secret);
      onSaved({
        id: rotated.connection_id,
        endpoint_url: existing.endpoint_url,
      });
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(null);
    }
  }

  function closeAfterSecret() {
    if (pending) onSaved(pending);
    onClose();
  }

  return (
    <Sheet
      label="Your service"
      name={existing ? 'Replace endpoint' : 'Add endpoint'}
      meta="one endpoint per project"
      onClose={secret ? closeAfterSecret : onClose}
    >
      {secret ? (
        <>
          <div className="sect first">
            <div className="k">Secret</div>
            <div className="v">
              <div className="pane">
                <div className="plabel">Service secret</div>
                <div className="pkey">{secret}</div>
                <div className="pnote">
                  Secret stored — write-only. Copy it now — it will not be shown
                  again.
                </div>
                <div className="pnote">
                  Set it in your service as{' '}
                  <code>hummingbird_service_secret</code>. Hummingbird sends
                  this secret as <code>Authorization: Bearer</code> when it
                  calls your service. Your service checks it. It is not your API
                  token.
                </div>
                <div className="pacts">
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => {
                      void navigator.clipboard.writeText(secret);
                    }}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        `hummingbird_service_secret=${secret}`,
                      );
                    }}
                  >
                    Copy env line
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div className="sect">
            <div className="k" />
            <div className="v">
              <div className="acts">
                <button
                  type="button"
                  className="lnk"
                  onClick={closeAfterSecret}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <form className="sect first" onSubmit={(event) => void save(event)}>
          <div className="k">Endpoint</div>
          <div className="v">
            <Field
              label="URL"
              hint="the creator service endpoint URL the platform calls"
            >
              <input
                type="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://northline.dev/meta"
                required
              />
            </Field>
            <Field
              label="Service secret"
              hint={
                <>
                  Hummingbird sends this secret as{' '}
                  <code>Authorization: Bearer</code> when it calls your service.
                  Your service checks it. It is not your API token.
                </>
              }
            >
              <div className="ep-secret mut">
                {existing
                  ? 'Secret stored — write-only'
                  : 'Generated by Hummingbird · stored write-only'}
              </div>
            </Field>
            <div className="note">
              {existing
                ? 'Saving a new URL keeps the stored service secret. Regenerate replaces it in place; the old secret stops working at once.'
                : 'Generate creates the endpoint and its service secret. The secret is shown once. Copy it now — it will not be shown again.'}
            </div>
            <div className="acts">
              <button
                type="submit"
                className="btn"
                disabled={busy !== null || !canSave}
                aria-busy={busy !== null || undefined}
              >
                {existing ? 'Save endpoint' : 'Generate'}
              </button>
              {existing ? (
                <button
                  type="button"
                  className="lnk"
                  disabled={busy !== null}
                  aria-busy={busy === 'regenerate' || undefined}
                  onClick={() => void regenerate()}
                >
                  Regenerate
                </button>
              ) : null}
              <button type="button" className="lnk" onClick={onClose}>
                Cancel
              </button>
            </div>
            <ErrorNote error={error} />
          </div>
        </form>
      )}
    </Sheet>
  );
}

/**
 * Adds a missing endpoint and/or service over an open console form. The form
 * below stays mounted with its values; the new row is selected by the caller.
 */
export function SetupPrerequisiteSheet({
  projectId,
  endpointUrl,
  needsService,
  onClose,
  onEndpointSaved,
  onServiceSaved,
}: {
  projectId: string;
  endpointUrl: string | null;
  needsService: boolean;
  onClose: () => void;
  onEndpointSaved: (connectionId: string) => void;
  onServiceSaved: (service: ProjectServiceView) => void;
}) {
  const [url, setUrl] = useState(endpointUrl);
  const [step, setStep] = useState<'endpoint' | 'service'>(
    endpointUrl ? 'service' : 'endpoint',
  );
  const advanced = useRef(false);

  if (step === 'endpoint') {
    return (
      <EndpointSheet
        projectId={projectId}
        connection={undefined}
        onClose={() => {
          if (!advanced.current) onClose();
        }}
        onSaved={(saved) => {
          advanced.current = true;
          setUrl(saved.endpoint_url);
          onEndpointSaved(saved.id);
          if (needsService) setStep('service');
          else onClose();
        }}
      />
    );
  }
  return (
    <ServiceSheet
      projectId={projectId}
      endpointUrl={url ?? ''}
      onClose={onClose}
      onSaved={(service) => {
        onServiceSaved(service);
        onClose();
      }}
    />
  );
}
