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
  offerListLayoutView,
  themeAccentOptions,
  themeDefaultAccent,
  themeDefaultListLayout,
  type CoverStyle,
  type MarketplaceAccent,
  type MarketplaceTheme,
  type OfferListLayout,
  type ItemView,
  type ProjectView,
} from '@hummingbird/contracts';
import { api } from '../api';
import {
  accentColours,
  mediaLinkLoads,
  mediaLoadError,
  marketplaceThemeLabel,
  marketplaceThemeOptions,
  marketplaceUrlProblem,
  normalizedMediaUrl,
  publicProjectLink,
  themeMarkArt,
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
  list_layout: OfferListLayout | null;
  cover_style: CoverStyle | null;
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
  | {
      type: 'patch';
      draft: Partial<MarketplaceDraft>;
      clearError?: MediaField | undefined;
    }
  | { type: 'saving' }
  | { type: 'saved'; project: ProjectView }
  | { type: 'failed'; error: unknown }
  | { type: 'cancel' };

function patchAction(
  draft: Partial<MarketplaceDraft>,
  clearError?: MediaField,
): MarketplaceAction {
  return { type: 'patch', draft, clearError };
}

function clearedErrors(errors: MediaErrors, field?: MediaField): MediaErrors {
  if (!field || !errors[field]) return errors;
  return { ...errors, [field]: null };
}

function draftFromProject(project: ProjectView): MarketplaceDraft {
  return {
    theme: project.theme,
    accent: project.accent,
    mark_url: project.mark_url ?? '',
    cover_url: project.cover_url ?? '',
    intro_video_url: project.intro_video_url ?? '',
    list_layout: project.list_layout,
    cover_style: project.cover_style,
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
    !cartsEqual(draft.intro_video_url, saved.intro_video_url) ||
    draft.list_layout !== saved.list_layout ||
    draft.cover_style !== saved.cover_style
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
        errors: clearedErrors(state.errors, action.field),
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
    case 'patch':
      return {
        ...state,
        draft: { ...state.draft, ...action.draft },
        errors: clearedErrors(state.errors, action.clearError),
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
  const probes: [MediaField, string, 'image' | 'video'][] = [
    ['mark_url', input.draft.mark_url, 'image'],
    ['cover_url', input.draft.cover_url, 'image'],
    ['intro_video_url', input.draft.intro_video_url, 'video'],
  ];
  const loaded = await Promise.all(
    probes.map(async ([field, value, kind]) => ({
      field,
      ok: await mediaLinkLoads(value, kind),
    })),
  );
  const loadErrors: MediaErrors = { ...nextErrors };
  for (const result of loaded) {
    if (!result.ok) loadErrors[result.field] = mediaLoadError;
  }
  if (Object.values(loadErrors).some((message) => message !== null)) {
    input.dispatch({ type: 'set-errors', errors: loadErrors });
    return;
  }
  input.dispatch({ type: 'saving' });
  try {
    const updated = await api.saveProjectMarketplace(input.projectId, {
      theme: input.draft.theme,
      accent: input.draft.accent,
      mark_url: normalizedMediaUrl(input.draft.mark_url),
      cover_url: normalizedMediaUrl(input.draft.cover_url),
      intro_video_url: normalizedMediaUrl(input.draft.intro_video_url),
      list_layout: input.draft.list_layout,
      cover_style: input.draft.cover_style,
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
        onChange={() =>
          dispatch(
            patchAction({
              theme: option.id,
              accent: themeDefaultAccent[option.id],
            }),
          )
        }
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
  colour,
  dispatch,
}: {
  option: { id: MarketplaceAccent; label: string };
  selected: boolean;
  isDefault: boolean;
  colour: string;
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
        onChange={() => dispatch(patchAction({ accent: option.id }))}
      />
      <span
        className={`mk-swatch sw-${option.id}`}
        style={{ background: colour }}
        aria-hidden="true"
      />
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
          colour={
            option.id === 'bubblegum' && theme === 'stamp'
              ? '#ff8fc7'
              : accentColours[option.id]
          }
          dispatch={dispatch}
        />
      ))}
    </div>
  );
}

function ToggleChip({
  name,
  value,
  label,
  selected,
  defaultLabel,
  onChange,
}: {
  name: string;
  value: string;
  label: string;
  selected: boolean;
  defaultLabel?: string | undefined;
  onChange: () => void;
}) {
  return (
    <label className={selected ? 'mk-accent-chip sel' : 'mk-accent-chip'}>
      <input
        type="radio"
        name={name}
        value={value}
        checked={selected}
        aria-label={`${label}${defaultLabel ? ' (default)' : ''}`}
        onChange={onChange}
      />
      <span>{label}</span>
      {defaultLabel ? (
        <span className="mk-accent-def">{defaultLabel}</span>
      ) : null}
    </label>
  );
}

function OfferListToggle({
  draft,
  dispatch,
}: {
  draft: MarketplaceDraft;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  const listLayout = offerListLayoutView(draft.theme, draft.list_layout);
  const listDefault = themeDefaultListLayout[draft.theme];
  const themeLabel = marketplaceThemeLabel(draft.theme);
  return (
    <div className="mk-toggle">
      <div className="mk-accent-head">
        <span>Offer list</span>
        <span className="mk-pill">Project</span>
      </div>
      <div className="mk-accent-row" role="radiogroup" aria-label="Offer list">
        {(['cards', 'rows'] as const).map((value) => (
          <ToggleChip
            key={value}
            name="marketplace-list-layout"
            value={value}
            label={value === 'cards' ? 'Cards' : 'Rows'}
            selected={listLayout === value}
            defaultLabel={
              listDefault === value ? `Default for ${themeLabel}` : undefined
            }
            onChange={() => dispatch(patchAction({ list_layout: value }))}
          />
        ))}
      </div>
      <p className="note">
        How offers are listed on the project page: <em>cards</em> (two columns
        with the offer cover and name, sub, price, meta) or <em>rows</em> (a
        line per offer with name, sub, price, meta). Defaults: Slip rows ·
        Exhibit cards · Index rows · Pillow cards · Prompt rows · Stamp cards.
        Words, order and price never change.
      </p>
    </div>
  );
}

function CoverStyleToggle({
  draft,
  dispatch,
}: {
  draft: MarketplaceDraft;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  const coverStyle = draft.cover_style ?? 'image';
  return (
    <div className="mk-toggle">
      <div className="mk-accent-head">
        <span>Cover style</span>
        <span className="mk-pill">Project cover</span>
      </div>
      <div className="mk-accent-row" role="radiogroup" aria-label="Cover style">
        {(
          [
            ['image', 'Image'],
            ['art', 'Theme art'],
            ['type', 'Type cover'],
          ] as const
        ).map(([value, label]) => (
          <ToggleChip
            key={value}
            name="marketplace-cover-style"
            value={value}
            label={label}
            selected={coverStyle === value}
            defaultLabel={value === 'image' ? 'Default' : undefined}
            onChange={() => dispatch(patchAction({ cover_style: value }))}
          />
        ))}
      </div>
      <p className="note">
        <em>Image</em>: your cover link shows; if it is empty or fails, the
        theme's cover art shows instead. <em>Theme art</em>: always the theme
        cover art (your link is kept). <em>Type cover</em>: the project title in
        the theme's display face on its own ground, no image. This setting is
        the project cover only; offer covers always fall back to the theme's
        offer art.
      </p>
    </div>
  );
}

function ThemeSwitchHelp() {
  return (
    <details className="mk-how">
      <summary>What changes when I switch theme?</summary>
      <p className="note">
        Your links and closed options stay saved — every theme has both offer
        lists, both gallery layouts and all three cover styles. A slot the new
        theme does not show (for example Intro Video outside Exhibit) is kept,
        marked “Not shown in this theme”, and comes back if you switch back.
        Bundled cover art swaps to the new theme automatically; the accent
        resets to the new theme's default. Buyers see the new theme as soon as
        you save.
      </p>
    </details>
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
        <p className="note">
          Pick one of six. The theme dresses your project page and every offer
          buy page. Inside a theme you can change the accent and a few closed
          options (offer list, cover style, gallery layout); fonts and the theme
          layout are fixed.
        </p>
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
          checked colours — Slip Rust / Pine / Navy · Exhibit Amber / Sky / Lime
          · Index Cobalt / Green / Plum · Pillow Bubblegum / Grape / Sea ·
          Prompt Phosphor / Ice / Ember · Stamp Tomato / Acid / Bubblegum.
          Switching theme resets the accent to that theme's default.
        </p>
        <OfferListToggle draft={draft} dispatch={dispatch} />
        <CoverStyleToggle draft={draft} dispatch={dispatch} />
        <ThemeSwitchHelp />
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
  actions,
}: {
  field: MediaField;
  label: string;
  hint: string;
  value: string;
  error: string | null | undefined;
  dispatch: Dispatch<MarketplaceAction>;
  extra?: ReactNode;
  actions?: ReactNode;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <Field label={label} hint={hint} controlId={id}>
      <>
        {extra}
        <div className="mk-url-row">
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
          {actions ? <div className="mk-url-acts">{actions}</div> : null}
        </div>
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
        hint="Square (1:1). Shown at 28–32px (Pillow 36px round, Stamp 44px) beside your seller name in the header of your project page (and on Exhibit buy pages). Empty by default; no stand-in mark appears. Use theme mark fills the slot with the theme's bundled mark art (not counted in your quota); the mark is still hidden on an empty page and when its link fails."
        value={draft.mark_url}
        error={errors.mark_url}
        dispatch={dispatch}
        actions={
          <button
            type="button"
            className="btn ghost mk-act"
            onClick={() =>
              dispatch(
                patchAction(
                  { mark_url: themeMarkArt(draft.theme) },
                  'mark_url',
                ),
              )
            }
          >
            Use theme mark
          </button>
        }
      />
    </>
  );
}

function CoverActions({ dispatch }: { dispatch: Dispatch<MarketplaceAction> }) {
  return (
    <>
      <button
        type="button"
        className="btn ghost mk-act"
        onClick={() =>
          dispatch(
            patchAction({ cover_url: '', cover_style: 'art' }, 'cover_url'),
          )
        }
      >
        Use theme art
      </button>
      <button
        type="button"
        className="btn ghost mk-act"
        onClick={() =>
          dispatch(
            patchAction({ cover_url: '', cover_style: 'type' }, 'cover_url'),
          )
        }
      >
        Use a type cover
      </button>
      <button
        type="button"
        className="btn ghost mk-act"
        onClick={() => dispatch(patchAction({ cover_url: '' }, 'cover_url'))}
      >
        Remove image
      </button>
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
        hint="Top of your project page. Crops: Slip 16:9; Exhibit full-bleed behind your title (at least 600px tall, 480px on phones); Index 3:1 (2.4:1 on phones); Pillow 16:10; Prompt and Stamp 16:9. Empty or failed → the theme's cover art (or the type cover when chosen). Use theme art and Use a type cover fill the slot with no file."
        value={draft.cover_url}
        error={errors.cover_url}
        dispatch={dispatch}
        actions={<CoverActions dispatch={dispatch} />}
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
        hint="A direct link to one video file (.mp4 or .webm). Shown on the project page under the title in Exhibit, with your cover as the poster image. Links to a watch page (YouTube, Vimeo) do not work. Hidden when empty or broken."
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

type ChecklistLine = {
  id: string;
  text: string;
  action: string;
  href?: string;
  onAction?: () => void;
};

function missingMediaLines(
  draft: MarketplaceDraft,
  items: ItemView[],
): ChecklistLine[] {
  const lines: ChecklistLine[] = [];
  if ((draft.cover_style ?? 'image') !== 'image' || !draft.cover_url.trim()) {
    lines.push({
      id: 'project-cover',
      text: 'Project cover is theme art',
      action: 'Add image',
      onAction: () => {
        const input = document.querySelector<HTMLInputElement>(
          '.mk-form input[type="url"]',
        );
        input?.focus();
      },
    });
  }
  for (const item of items) {
    const trimmed = item.display_metadata.name?.trim();
    const name = trimmed === undefined || trimmed === '' ? item.slug : trimmed;
    if (!item.cover_url) {
      lines.push({
        id: `${item.id}-cover`,
        text: `${name} cover is theme art`,
        action: 'Replace',
        href: `/offers/${item.id}`,
      });
    }
    if (item.gallery_urls.length === 0) {
      lines.push({
        id: `${item.id}-gallery`,
        text: `${name} has no gallery`,
        action: 'Add samples',
        href: `/offers/${item.id}`,
      });
    }
  }
  return lines;
}

function ChecklistRow({
  line,
  navigate,
  onClear,
}: {
  line: ChecklistLine;
  navigate: (next: string) => void;
  onClear: (id: string) => void;
}) {
  return (
    <div className="mk-check-line">
      <span>{line.text}</span> —{' '}
      {line.href ? (
        <a
          href={line.href}
          onClick={(event) => {
            event.preventDefault();
            navigate(line.href ?? '/');
          }}
        >
          {line.action}
        </a>
      ) : (
        <button type="button" className="lnk" onClick={line.onAction}>
          {line.action}
        </button>
      )}
      <button
        type="button"
        className="lnk mk-clear"
        aria-label={`Clear ${line.text}`}
        onClick={() => onClear(line.id)}
      >
        Clear
      </button>
    </div>
  );
}

function MissingMediaChecklist({
  draft,
  items,
  navigate,
}: {
  draft: MarketplaceDraft;
  items: ItemView[];
  navigate: (next: string) => void;
}) {
  const [cleared, setCleared] = useState<Set<string>>(() => new Set());
  const visible = missingMediaLines(draft, items).filter(
    (line) => !cleared.has(line.id),
  );
  if (visible.length === 0) return null;
  return (
    <div className="mk-checklist" data-missing-media>
      <div className="mk-mediahead">Missing media</div>
      <p className="note">
        Checklist lines stay until cleared; they never block saving.
      </p>
      {visible.map((line) => (
        <ChecklistRow
          key={line.id}
          line={line}
          navigate={navigate}
          onClear={(id) => setCleared((current) => new Set(current).add(id))}
        />
      ))}
    </div>
  );
}

function ProjectMediaSection({
  draft,
  errors,
  items,
  navigate,
  dispatch,
}: {
  draft: MarketplaceDraft;
  errors: MediaErrors;
  items: ItemView[];
  navigate: (next: string) => void;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  return (
    <div className="sect">
      <div className="k">Project media</div>
      <div className="v">
        <p className="note">
          Paste links to your own files. We host uploaded images when hosting is
          on; otherwise we host nothing. A cover link that is empty or fails to
          load shows the theme's bundled cover art; other slots that fail are
          hidden from buyers.
        </p>
        <MarkField draft={draft} errors={errors} dispatch={dispatch} />
        <CoverField draft={draft} errors={errors} dispatch={dispatch} />
        <VideoField draft={draft} errors={errors} dispatch={dispatch} />
        <p className="note">
          Accepted: links that start with https://. A link that fails the check
          at save shows “This link did not load. Use a direct HTTPS image link
          or use theme art.” A saved link that later stops loading never errors
          for buyers: covers show theme art, other slots are hidden.
        </p>
        <MissingMediaChecklist
          draft={draft}
          items={items}
          navigate={navigate}
        />
      </div>
    </div>
  );
}

function changedLabels(
  draft: MarketplaceDraft,
  saved: MarketplaceDraft,
): string[] {
  const labels: string[] = [];
  if (draft.theme !== saved.theme) labels.push('Theme');
  if (draft.accent !== saved.accent) labels.push('Accent');
  if (draft.list_layout !== saved.list_layout) labels.push('Offer list');
  if (draft.cover_style !== saved.cover_style) labels.push('Cover style');
  if (!cartsEqual(draft.mark_url, saved.mark_url))
    labels.push('Mark image link');
  if (!cartsEqual(draft.cover_url, saved.cover_url))
    labels.push('Cover image link');
  if (!cartsEqual(draft.intro_video_url, saved.intro_video_url))
    labels.push('Intro video link');
  return labels;
}

function ChangesSection({
  changed,
  savedDraft,
  draft,
  busy,
  error,
  dispatch,
}: {
  changed: boolean;
  savedDraft: MarketplaceDraft;
  draft: MarketplaceDraft;
  busy: boolean;
  error: unknown;
  dispatch: Dispatch<MarketplaceAction>;
}) {
  const labels = changedLabels(draft, savedDraft);
  return (
    <div className="sect">
      <div className="k">Changes</div>
      <div className="v">
        <p className="note mk-status" data-marketplace-status>
          <b>{changed ? 'Unsaved changes' : 'Saved'}</b>
          {changed && labels.length > 0 ? ` · ${labels.join(', ')}` : ''}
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
  const [items, setItems] = useState<ItemView[]>([]);
  useEffect(() => {
    let active = true;
    api
      .listItems(project.id)
      .then((loaded) => {
        if (active) setItems(loaded);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [project.id]);
  return (
    <>
      <MarketplaceBand navigate={navigate} />
      <form className="mk-form" noValidate onSubmit={form.submit}>
        <ProjectLinkSection projectLink={projectLink} />
        <ThemeSection draft={form.draft} dispatch={form.dispatch} />
        <ProjectMediaSection
          draft={form.draft}
          errors={form.errors}
          items={items}
          navigate={navigate}
          dispatch={form.dispatch}
        />
        <ChangesSection
          changed={form.changed}
          savedDraft={form.saved}
          draft={form.draft}
          busy={form.busy}
          error={form.error}
          dispatch={form.dispatch}
        />
      </form>
    </>
  );
}
