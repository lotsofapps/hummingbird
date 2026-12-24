import {
  useEffect,
  useId,
  useReducer,
  useState,
  type Dispatch,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import {
  themeAccentOptions,
  themeDefaultAccent,
  type MarketplaceAccent,
  type MarketplaceTheme,
  type ProjectView,
} from '@hummingbird/contracts';
import { api } from '../api';
import {
  marketplaceThemeLabel,
  marketplaceThemeOptions,
  marketplaceUrlProblem,
  normalizedMediaUrl,
  publicProjectLink,
  type MarketplaceThemeOption,
} from './marketplace';
import { BackTrail, CopyLink, ErrorNote, Field, QuietHelp } from './ui';

type MediaField = 'mark_url' | 'cover_url' | 'intro_video_url';

type MediaErrors = Partial<Record<MediaField, string | null>>;

type MarketplaceDraft = {
  theme: MarketplaceTheme;
  accent: MarketplaceAccent;
  mark_url: string;
  cover_url: string;
  intro_video_url: string;
};

type MarketplaceState = {
  saved: MarketplaceDraft;
  draft: MarketplaceDraft;
  errors: MediaErrors;
  busy: boolean;
  error: unknown;
};

type MarketplaceAction =
  | { type: 'media'; field: MediaField; value: string }
  | { type: 'check'; field: MediaField }
  | { type: 'set-errors'; errors: MediaErrors }
  | { type: 'theme'; theme: MarketplaceTheme }
  | { type: 'accent'; accent: MarketplaceAccent }
  | { type: 'saving' }
  | { type: 'saved'; project: ProjectView }
  | { type: 'failed'; error: unknown }
  | { type: 'cancel' };

function draftFromProject(project: ProjectView): MarketplaceDraft {
  return {
    theme: project.theme,
    accent: project.accent,
    mark_url: project.mark_url ?? '',
    cover_url: project.cover_url ?? '',
    intro_video_url: project.intro_video_url ?? '',
  };
}

function initialMarketplaceState(project: ProjectView): MarketplaceState {
  const draft = draftFromProject(project);
  return { saved: draft, draft, errors: {}, busy: false, error: null };
}

function cartsEqual(left: string, right: string): boolean {
  return left.trim() === right.trim();
}

function draftChanged(
  draft: MarketplaceDraft,
  saved: MarketplaceDraft,
): boolean {
  return (
    draft.theme !== saved.theme ||
    draft.accent !== saved.accent ||
    !cartsEqual(draft.mark_url, saved.mark_url) ||
    !cartsEqual(draft.cover_url, saved.cover_url) ||
    !cartsEqual(draft.intro_video_url, saved.intro_video_url)
  );
}

function marketplaceReducer(
  state: MarketplaceState,
  action: MarketplaceAction,
): MarketplaceState {
  switch (action.type) {
    case 'media':
      return {
        ...state,
        draft: { ...state.draft, [action.field]: action.value },
        errors: state.errors[action.field]
          ? { ...state.errors, [action.field]: null }
          : state.errors,
      };
    case 'check':
      return {
        ...state,
        errors: {
          ...state.errors,
          [action.field]: marketplaceUrlProblem(state.draft[action.field]),
        },
      };
    case 'set-errors':
      return { ...state, errors: action.errors };
    case 'theme':
      return {
        ...state,
        draft: {
          ...state.draft,
          theme: action.theme,
          accent: themeDefaultAccent[action.theme],
        },
      };
    case 'accent':
      return {
        ...state,
        draft: { ...state.draft, accent: action.accent },
      };
    case 'saving':
      return { ...state, busy: true, error: null };
    case 'saved': {
      const next = draftFromProject(action.project);
      return { ...state, saved: next, draft: next, busy: false };
    }
    case 'failed':
      return { ...state, error: action.error, busy: false };
    case 'cancel':
      return { ...state, draft: state.saved, errors: {}, error: null };
  }
}

async function submitMarketplace(input: {
  projectId: string;
  draft: MarketplaceDraft;
  dispatch: Dispatch<MarketplaceAction>;
  onProjectUpdated: (project: ProjectView) => void;
}) {
  const nextErrors: MediaErrors = {
    mark_url: marketplaceUrlProblem(input.draft.mark_url),
    cover_url: marketplaceUrlProblem(input.draft.cover_url),
    intro_video_url: marketplaceUrlProblem(input.draft.intro_video_url),
  };
  input.dispatch({ type: 'set-errors', errors: nextErrors });
  if (Object.values(nextErrors).some((message) => message !== null)) return;
  input.dispatch({ type: 'saving' });
  try {
    const updated = await api.saveProjectMarketplace(input.projectId, {
      theme: input.draft.theme,
      accent: input.draft.accent,
      mark_url: normalizedMediaUrl(input.draft.mark_url),
      cover_url: normalizedMediaUrl(input.draft.cover_url),
      intro_video_url: normalizedMediaUrl(input.draft.intro_video_url),
    });
    input.dispatch({ type: 'saved', project: updated });
    input.onProjectUpdated(updated);
  } catch (failure) {
    input.dispatch({ type: 'failed', error: failure });
  }
}

function useMarketplaceForm(
  project: ProjectView,
  onProjectUpdated: (project: ProjectView) => void,
) {
  const [state, dispatch] = useReducer(
    marketplaceReducer,
    project,
    initialMarketplaceState,
  );
  function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (state.busy) return;
    void submitMarketplace({
      projectId: project.id,
      draft: state.draft,
      dispatch,
      onProjectUpdated,
    });
  }
  return {
    ...state,
    changed: draftChanged(state.draft, state.saved),
    dispatch,
    submit,
  };
}

function useProjectLink(publicId: string): string {
  const [origin, setOrigin] = useState('https://hmb.sh');
  useEffect(() => {
    let active = true;
    api
      .publicConfig()
      .then((config) => {
        if (active && config.buyer_url)
          setOrigin(config.buyer_url.replace(/\/+$/, ''));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return publicProjectLink(publicId, origin);
}

function MarketplaceBand({ navigate }: { navigate: (next: string) => void }) {
  return (
    <div className="head band-project">
      <BackTrail
        parents={[
          { label: 'Setup', href: '/setup' },
          { label: 'Project', href: '/setup/project' },
        ]}
        current="Marketplace"
        backTo="/setup/project"
        navigate={navigate}
      />
      <h2>Marketplace</h2>
    </div>
  );
}

function ProjectLinkSection({ projectLink }: { projectLink: string }) {
  return (
    <div className="sect first">
      <div className="k">Project link</div>
      <div className="v">
        <div className="mk-link-row">
          <div className="mk-url mono" data-project-link>
            {projectLink}
          </div>
          <CopyLink text={projectLink} />
          <a
            className="lnk"
            href={projectLink}
            target="_blank"
            rel="noreferrer"
          >
            Open
          </a>
        </div>
        <p className="note">
          Share this link with buyers. It opens your project page and the offers
          shown in your Offers list. The link is fixed after you first publish.
          Only live projects have a page; sandbox and archived projects show
          nothing to buyers.
        </p>
      </div>
    </div>
  );
}

function ThemeCard({
  option,
  selected,
  dispatch,
}: {
  option: MarketplaceThemeOption;
  selected: boolean;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  return (
    <label className={selected ? 'mk-theme-card sel' : 'mk-theme-card'}>
      <input
        type="radio"
        name="marketplace-theme"
        value={option.id}
        checked={selected}
        aria-label={option.label}
        onChange={() => dispatch({ type: 'theme', theme: option.id })}
      />
      <span className="mk-shot">
        <img src={option.preview} alt="" />
      </span>
      <span className="mk-theme-name">
        {option.label}
        <span className="mk-dot" aria-hidden="true" />
      </span>
      <span className="mk-theme-desc">{option.description}</span>
      <span className="mk-theme-shows">{option.shows}</span>
    </label>
  );
}

function ThemeGrid({
  theme,
  dispatch,
}: {
  theme: MarketplaceTheme;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  return (
    <div className="mk-theme-grid" role="radiogroup" aria-label="Theme">
      {marketplaceThemeOptions.map((option) => (
        <ThemeCard
          key={option.id}
          option={option}
          selected={theme === option.id}
          dispatch={dispatch}
        />
      ))}
    </div>
  );
}

function AccentChip({
  option,
  selected,
  isDefault,
  dispatch,
}: {
  option: { id: MarketplaceAccent; label: string };
  selected: boolean;
  isDefault: boolean;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  return (
    <label className={selected ? 'mk-accent-chip sel' : 'mk-accent-chip'}>
      <input
        type="radio"
        name="marketplace-accent"
        value={option.id}
        checked={selected}
        aria-label={`${option.label}${isDefault ? ' (default)' : ''}`}
        onChange={() => dispatch({ type: 'accent', accent: option.id })}
      />
      <span className={`mk-swatch sw-${option.id}`} aria-hidden="true" />
      <span>{option.label}</span>
      {isDefault ? <span className="mk-accent-def">Default</span> : null}
    </label>
  );
}

function AccentPicker({
  theme,
  accent,
  dispatch,
}: {
  theme: MarketplaceTheme;
  accent: MarketplaceAccent;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  return (
    <div className="mk-accent-row" role="radiogroup" aria-label="Accent">
      {themeAccentOptions[theme].map((option) => (
        <AccentChip
          key={option.id}
          option={option}
          selected={accent === option.id}
          isDefault={themeDefaultAccent[theme] === option.id}
          dispatch={dispatch}
        />
      ))}
    </div>
  );
}

function ThemeSection({
  draft,
  dispatch,
}: {
  draft: MarketplaceDraft;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  return (
    <div className="sect">
      <div className="k">Theme</div>
      <div className="v">
        <ThemeGrid theme={draft.theme} dispatch={dispatch} />
        <div className="mk-accent-head">
          <span>Accent</span>
          <QuietHelp label="Accent" title="Accent">
            One small adjustment inside the theme. Each theme offers three
            checked colours; switching theme resets the accent to that theme's
            default. Nothing else can be changed.
          </QuietHelp>
        </div>
        <AccentPicker
          theme={draft.theme}
          accent={draft.accent}
          dispatch={dispatch}
        />
        <p className="note">
          Accent: one small adjustment inside the theme. Each theme offers three
          checked colours; switching theme resets the accent to that theme's
          default. Nothing else can be changed.
        </p>
        <p className="note">
          A slot the new theme does not show is kept, marked “Not shown in this
          theme”, and comes back if you switch back. Buyers see the new theme as
          soon as you save.
        </p>
      </div>
    </div>
  );
}

function MediaLinkField({
  field,
  label,
  hint,
  value,
  error,
  dispatch,
  extra,
}: {
  field: MediaField;
  label: string;
  hint: string;
  value: string;
  error: string | null | undefined;
  dispatch: Dispatch<MarketplaceAction>;
  extra?: ReactNode;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <Field label={label} hint={hint} controlId={id}>
      <>
        {extra}
        <input
          id={id}
          type="url"
          value={value}
          maxLength={2000}
          placeholder="https://…"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) =>
            dispatch({ type: 'media', field, value: event.target.value })
          }
          onBlur={() => dispatch({ type: 'check', field })}
        />
        {error ? (
          <div className="note err" id={errorId} role="alert">
            {error}
          </div>
        ) : null}
      </>
    </Field>
  );
}

function MarkField({
  draft,
  errors,
  dispatch,
}: {
  draft: MarketplaceDraft;
  errors: MediaErrors;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  return (
    <>
      <div className="mk-mediahead">Project mark</div>
      <MediaLinkField
        field="mark_url"
        label="Image link"
        hint="Square (1:1). Shown at 28–32px beside your seller name in the header of your project page (and on Exhibit buy pages)."
        value={draft.mark_url}
        error={errors.mark_url}
        dispatch={dispatch}
      />
    </>
  );
}

function CoverField({
  draft,
  errors,
  dispatch,
}: {
  draft: MarketplaceDraft;
  errors: MediaErrors;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  return (
    <>
      <div className="mk-mediahead">Project cover</div>
      <MediaLinkField
        field="cover_url"
        label="Image link"
        hint="Top of your project page. Slip crops it to 16:9; Exhibit shows it full-bleed behind your title (at least 600px tall, 480px on phones); Index crops it to 3:1 (2.4:1 on phones). Use one image that still reads when cropped all three ways."
        value={draft.cover_url}
        error={errors.cover_url}
        dispatch={dispatch}
      />
    </>
  );
}

function VideoField({
  draft,
  errors,
  dispatch,
}: {
  draft: MarketplaceDraft;
  errors: MediaErrors;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  const introHidden = draft.theme !== 'exhibit';
  return (
    <>
      <div className="mk-mediahead">
        Intro video
        {introHidden ? (
          <span className="mk-pill">Not shown in this theme</span>
        ) : null}
      </div>
      <MediaLinkField
        field="intro_video_url"
        label="Video link"
        hint="A direct link to one video file (.mp4 or .webm). Shown on the project page under the title in Exhibit, with your cover as the poster image. Links to a watch page (YouTube, Vimeo) do not work."
        value={draft.intro_video_url}
        error={errors.intro_video_url}
        dispatch={dispatch}
        extra={
          <span className="mk-pills">
            <span className="mk-pill">Exhibit only</span>
          </span>
        }
      />
    </>
  );
}

function ProjectMediaSection({
  draft,
  errors,
  dispatch,
}: {
  draft: MarketplaceDraft;
  errors: MediaErrors;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  return (
    <div className="sect">
      <div className="k">Project media</div>
      <div className="v">
        <p className="note">
          Paste links to your own files. We do not host images or video, and we
          do not upload anything.
        </p>
        <MarkField draft={draft} errors={errors} dispatch={dispatch} />
        <CoverField draft={draft} errors={errors} dispatch={dispatch} />
        <VideoField draft={draft} errors={errors} dispatch={dispatch} />
        <p className="note">
          We do not host images or video. Paste a link to your own file. A link
          that fails to load is hidden from buyers.
        </p>
        <p className="note">
          Accepted: links that start with https://. A saved link that later
          stops loading is simply hidden; buyers never see a broken image or a
          warning.
        </p>
      </div>
    </div>
  );
}

function ChangesSection({
  changed,
  busy,
  error,
  theme,
  dispatch,
}: {
  changed: boolean;
  busy: boolean;
  error: unknown;
  theme: MarketplaceTheme;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  return (
    <div className="sect">
      <div className="k">Changes</div>
      <div className="v">
        <p className="note mk-status" data-marketplace-status>
          <b>{changed ? 'Unsaved changes' : 'Saved'}</b>
          {changed ? ` · Theme ${marketplaceThemeLabel(theme)}` : ''}
        </p>
        {changed ? (
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={busy}
              aria-busy={busy || undefined}
            >
              Save
            </button>
            <button
              type="button"
              className="lnk"
              disabled={busy}
              onClick={() => dispatch({ type: 'cancel' })}
            >
              Cancel
            </button>
          </div>
        ) : null}
        <ErrorNote error={error} label="Could not save marketplace" />
      </div>
    </div>
  );
}

export function MarketplacePage({
  project,
  navigate,
  onProjectUpdated,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
  onProjectUpdated: (project: ProjectView) => void;
}) {
  const form = useMarketplaceForm(project, onProjectUpdated);
  const projectLink = useProjectLink(project.public_id);
  return (
    <>
      <MarketplaceBand navigate={navigate} />
      <form className="mk-form" noValidate onSubmit={form.submit}>
        <ProjectLinkSection projectLink={projectLink} />
        <ThemeSection draft={form.draft} dispatch={form.dispatch} />
        <ProjectMediaSection
          draft={form.draft}
          errors={form.errors}
          dispatch={form.dispatch}
        />
        <ChangesSection
          changed={form.changed}
          busy={form.busy}
          error={form.error}
          theme={form.draft.theme}
          dispatch={form.dispatch}
        />
      </form>
    </>
  );
}
