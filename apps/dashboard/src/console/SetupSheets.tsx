import { useRef, useState, type FormEvent } from 'react';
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
  const [name, setName] = useState(service?.name ?? '');
  const [path, setPath] = useState(service?.path ?? '');
  const [inline, setInline] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const preview = composeServiceUrl(endpointUrl, path);

  async function save(event: FormEvent) {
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
      <form className="sect first" onSubmit={save}>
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
          >
            <div className="path-row">
              <span className="path-base">
                {origin ?? 'Set the endpoint first'}
              </span>
              <input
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
  navigate,
  onClose,
  onSaved,
}: {
  projectId: string;
  connection: CreatorConnectionView | undefined;
  navigate?: (next: string) => void;
  onClose: () => void;
  onSaved: (saved: { id: string; endpoint_url: string }) => void;
}) {
  const [url, setUrl] = useState(connection?.endpoint_url ?? '');
  const [serverKey, setServerKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const key = serverKey.trim();
  const canSave = Boolean(url.trim() && (connection || key));

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await api.saveCreatorEndpoint({
        ...(connection ? { id: connection.id } : {}),
        projectId,
        url: url.trim(),
        ...(key ? { bearerToken: key } : {}),
      });
      onSaved({ id: response.connection_id, endpoint_url: url.trim() });
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      label="Your service"
      name={connection ? 'Replace endpoint' : 'Add endpoint'}
      meta="one endpoint per project"
      onClose={onClose}
    >
      <form className="sect first" onSubmit={save}>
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
            />
          </Field>
          <Field
            label="Server key"
            hint={
              connection
                ? 'leave blank to keep the stored key'
                : 'the key set as HUMMINGBIRD_SERVER_KEY in your service'
            }
          >
            <input
              type="password"
              value={serverKey}
              onChange={(event) => setServerKey(event.target.value)}
              placeholder={
                connection ? 'keep the stored key' : 'your server key'
              }
              autoComplete="off"
            />
          </Field>
          <div className="note">
            {connection
              ? 'The stored server key stays as the bearer when this is blank. A new key replaces it and is stored write-only.'
              : 'The platform sends this server key as the bearer when it calls your service. It is stored write-only.'}
          </div>
          {connection || !navigate ? null : (
            <div className="acts">
              <button
                type="button"
                className="lnk"
                onClick={() => {
                  onClose();
                  navigate('/setup/server-keys');
                }}
              >
                Go to Server keys
              </button>
            </div>
          )}
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={busy || !canSave}
              aria-busy={busy || undefined}
            >
              Save endpoint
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
