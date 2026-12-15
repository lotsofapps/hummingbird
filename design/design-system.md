<!-- design:locked:05485ad 2026-12-15 -->
# Hummingbird design system — v3.1 rally

Status: locked 2026-12-11. This file replaces the v3 paper-and-glass direction. The structure
(three places, one trail level, one pane per page, one term per icon) is unchanged and stays in
[`ux.md`](ux.md). Git history holds the old visual language.

## What this document covers

The visual language of the creator console: colour, texture, type, layout, components, states and
accessibility. Each rule maps to a token in [`tokens.css`](tokens.css) and a class in
[`components.css`](components.css). The drawn parts are in this folder.

## Principles

1. **A working table, not a dashboard.** Warm paper holds the data; charcoal holds the controls.
2. **One loud band.** Each index page opens with an orange band: the page name in Anton. Nothing
   else on the page is that loud.
3. **Marks carry state.** Barcodes, badge ticks and stencil stamps say what needs a person.
   The band carries no mark and no decoration.
4. **One accent, used for action.** Orange marks the current place, the primary action, and the
   thing that needs attention. It is never used for small body text.
5. **Square and plain.** No rounded corners on surfaces, no glass, no gradients except the app
   icon. Rules are hairlines or 1 px ink.
6. **Numbers are the hero.** Money and counts are Anton or Barlow Condensed, set large. Labels are
   small, uppercase and tracked wide.

## Colour

| Token | Value | Use |
| --- | --- | --- |
| `--hb-ground` | `#141617` | The page behind the frame; blueprint grid ground. |
| `--hb-char` | `#1b1d1e` | Rail, live pane, alert strip, dark panels. |
| `--hb-char-2` | `#242728` | Raised dark surface, dark swatch. |
| `--hb-cream` | `#e9e1cd` | The frame. Warm paper. |
| `--hb-paper` | `#f1ead8` | The open row and the buyer sheet. |
| `--hb-cream-2` | `#ded3b8` | Quiet fill, inactive tab. |
| `--hb-ink` | `#191a1b` | Text on cream and orange. |
| `--hb-ink-2` | `#3d3a33` | Secondary ink. |
| `--hb-muted` | `#635c4e` | Labels and notes on cream. |
| `--hb-orange` | `#f26b21` | The band, the active rail block, the primary action. |
| `--hb-orange-2` | `#ff7d2e` | Orange on charcoal only, for small marks. |
| `--hb-on-char` | `#e9e1cd` | Text on charcoal. |
| `--hb-on-char-2` | `rgba(233,225,205,.68)` | Secondary text on charcoal. |
| `--hb-on-char-3` | `rgba(233,225,205,.42)` | Decorative rules only, never text. |

Measured contrast (WCAG 2.1): ink on orange **5.73:1**; cream on charcoal **12.99:1**; ink on
cream **13.38:1**; muted on cream **5.08:1**; orange-2 on charcoal **6.63:1**; secondary text on
charcoal **6.64:1**; rail idle text **6.64:1**. Orange on cream is **2.34:1**, so orange is never
small text on paper; state words sit on an orange fill in ink.

## Texture and surface

- **Blueprint ground.** The body is charcoal with a 24 px grid (`--hb-blueprint`), plus a 120 px
  major line. It reads as a workshop drawing, not a pattern.
- **Warm frame.** The frame is cream with a fixed grain (`--hb-grain`), square corners and a deep
  shadow. It sits on the ground like a sheet on a table.
- **The band.** Orange, full bleed inside the frame. The Anton title sits left, and nothing
  else: no motif, no place mark and no right-side stamp. The height and title size never
  change.
- **Marks.** Barcode: repeating 90° gradient. Badge ticks: four cream rectangles around the
  app emblem. Stencils: uppercase mono with wide tracking.
- **Charcoal pane.** The live object sits on charcoal with a 3 px orange top rule, a barcode top
  right, and grain. This is the only "card" on a page.

## Band

The band is one flat field on every page: the same orange, height, padding and Anton title at
`7cqw`. It shows the page title and nothing else. There is no per-place motif, no place mark
and no right-side stamp. A `.band-*` class survives on the shipped pages as a name only; it
draws nothing.

Rules:

- The band carries no decoration and no state.
- The title is the only content, at 1280 and at 390. At 620 and below the band keeps its
  height and the title keeps `11cqw`.
- A new page uses `.head` and the page title. It adds no band art.

## Type

| Family | Token | Use |
| --- | --- | --- |
| Anton | `--hb-display` | Page name, offer name, money, stat numbers. One weight. |
| Barlow Condensed 500–700 | `--hb-cond` | Item names, stage values, rail labels, buttons, stamp words. |
| Barlow 400–600 | `--hb-ui` | Sentences, notes, help text. |
| IBM Plex Mono 400–600 | `--hb-mono` | Labels, keys, times, IDs, amounts in tables, barcodes. |

Rules: display type is uppercase with tight leading (`.84–.9`); condensed labels are uppercase,
`.06em` tracking; mono labels are uppercase with `.12–.18em` tracking; sentence text is never
uppercase. Sizes are container units (`cqw`) inside the frame, so a page scales as one piece.
No size below `.72cqw` (about 7 px at the 940 px frame); mobile floors are in px.

## Layout

- Frame: max `940px`, square, full width below that. Page padding `32px 20px 48px`.
- Rail: `17%`, charcoal, full height. Top bar: cream, 1 px ink rule below.
- Main: padding `0 2.4cqw 2.4cqw`. Trail, band and alert strip bleed through the side padding.
- The band's title is `7cqw` Anton.
- One level of trail only. It sits above the band on child pages and is absent on Places.
- The sign-in page has no rail and no trail. Its band sits directly under the top bar; the
  entry is two columns at desktop and one at 620 and below.
- Breakpoint at `620px`: the rail becomes a fixed bottom bar with three equal links; the table
  drops the buyer column; facts stack; the checker shrinks but stays.

## Components

- **Top bar** (`.f-top`): app mark (32 px icon), Anton wordmark, mono subline, bordered tenant
  chip, ink square with the operator initials.
- **Rail** (`.f-rail`): three places with icons. The current place is an orange block with ink
  text; idle links are cream at 68%. On mobile, an orange top rule marks the current place.
- **Trail** (`.trail`): mono uppercase, link / faint slash / current page in ink.
- **Band** (`.head`): flat orange, Anton title. No motif, no mark, no stamp.
- **Alert strip** (`.needs`): charcoal; orange count; mono facts; underlined action; barcode.
- **Table** (`.cols`, `.sale`): mono head, condensed item and amount, mono buyer and time, stage
  stamps. The open row is paper with an orange left bar and an `open` stamp.
- **Live pane** (`.pane`): charcoal; orange rule; barcode; label, key, note; facts split by
  hairlines; actions are underlined mono text, the live action underlined in orange.
- **Sheet** (`.sheetlayer` + `.sheet`): the scrim is charcoal at 58%; the sheet is paper with a
  1 px ink border. A mono label, an Anton name and one mono meta line share a header with
  `Close`; the body holds section rows and one primary action. A sheet never carries a trail.
  The plan sheet puts its version-change confirm first: the affected offers and the new price
  are named before `Confirm`.
- **Offer head** (`.o-name`, `.price`): Anton name and price, outline state chip, mono facts,
  paper money sheet. The buy link is a pane of its own.
- **Sign-in entry** (`.entry-card`, `.entry-*`): a paper card with a mono label, one sentence
  line, one action per enabled provider, and the operator-linked identity note. A second
  provider is a quiet outlined action, never a second orange fill. The side block lists the
  three jobs or the provider set; it is not a pane.
- **Sections and rows** (`.sect`, `.srow`): label column in mono, value in condensed; whole row
  is the link where it navigates.
- **Actions**: `.lnk` is underlined mono; `.btn` is the one orange fill; `.btn.quiet` is the
  outlined second provider; `.btn.off` is the provider that waits; pane actions are text, the
  live action underlined in orange. Focus is a 2 px ink ring at 3 px offset.
- **Icons**: 24 grid, 1.5 stroke, round caps, no fill, `currentColor`. One term, one icon; the
  map is in `ux.md`. Sizes: 16 rail, 14 row/action, 12 inline. Idle is 62% ink on cream.
- **App icon**: the approved designer hummingbird silhouette alone, one flat ink `#191a1b` on a
  transparent background; no tile, disc, ring, ticks, grid or gradient. `app-icon.svg` and the
  maskable variant.

## States

- **Open**: paper row, orange bar, `open` stamp, pane below. One open row at a time.
- **Needs a person**: `.st.warn` is an orange fill with ink text (`failed`, `needs support`); an
  outline stamp is neutral (`awaiting payment`, `confirming`, `code issued`, `in use`). The
  alert strip counts them in words: `N needs you` and `M we are retrying`.
- **Sheet**: the page behind is dimmed and `aria-hidden`; the sheet sits over it with one
  primary action. `Close` and Esc dismiss it; no trail, no second level.
- **Sign-in handoff**: the pressed provider action reads `signing in…`; the other provider is
  `.off`; a muted stamp names the wait. There is no spinner and no new colour.
- **Sign-in refused**: one real callback message (`invalid_request`, `signin_failed`,
  `unprovisioned`) in a paper alert with an orange left bar, one `Retry` and one way back to
  the entry.
- **Sign-in not configured**: the app's line replaces the provider actions; no method is
  drawn to fill the gap.
- **Hover**: links darken to ink; the active rail block stays orange. Motion is 160 ms.
- **Focus**: 2 px ink ring, 3 px offset; never removed.
- **Disabled and loading**: disabled actions are muted. A working action keeps its label and
  adds a small spinning ring with `aria-busy`; status stays a word. Page loads use
  layout-shaped skeleton rows in `--hb-rule-soft` with a gentle pulse and a visible `Reading …`
  status word; a refresh keeps the existing data and shows `Updating…`. No new colour. The
  sign-in handoff still has no spinner.

## Accessibility

- Body text meets AA against its own surface; see the measured table above.
- State is never colour alone: stamps and strips always carry a word.
- The band's title is the page `h2`; every page keeps one `h1` only in the doc pages.
- Icons are decorative (`aria-hidden` via the sprite use); the label is the text beside them.
- Tap targets on mobile are at least 40 px high (rail links 48 px).
- Reduced motion: travel becomes a 120 ms crossfade; skeleton bones, status marks and busy
  spinners rest; layout does not move.

## Verification

- Every page was rendered at 1280 and 390 on 2026-12-11 and checked for overflow, overlap and
  contrast. Screenshots: [`docs/evidence/design-kit-hummingbird-map/`](../docs/evidence/design-kit-hummingbird-map/).
- The flat band was rendered at 1280 and 390 on 2026-12-12 and checked for a clear title and
  the shipped height: [`docs/evidence/header-band/`](../docs/evidence/header-band/).
- Every sign-in state was rendered at 1280 and 390 on 2026-12-11 and checked for overflow,
  overlap and contrast: [`docs/evidence/design-kit-login/`](../docs/evidence/design-kit-login/).
- The app icon was rendered at 16, 32, 64, 180, 192 and 512, and compared before and after:
  [`1280-before-after.png`](../docs/evidence/design-kit-app-icon-designer/1280-before-after.png)
  and [`1280-on-cream-and-charcoal.png`](../docs/evidence/design-kit-app-icon-designer/1280-on-cream-and-charcoal.png).
- The term-to-icon map was checked against `ux.md`; `Reveal code` uses the eye icon and
  `Reissue` is not a term.

## Open

- No dark/light switch: the console is one fixed surface, charcoal and cream.
- Sign-in has two methods only: OIDC and GitHub OAuth. There is no email or code-entry screen;
  the provider holds the credential. The entry, its handoff, its four callback errors and the
  no-provider state are in `login.html`.
- No new colour, radius, type family or icon enters the kit without a change to this document.
- The buyer access page is designed and locked elsewhere; it inherits these tokens.

---

- Locked by the owner on 2026-12-11, then re-locked on 2026-12-12 to the verified-email sign-in
  copy and the flat header band (`<!-- design:locked:ce9ebd4 2026-12-12 -->`).
- Re-locked again on 2026-12-13 to the shape-only ink app icon and the header bird-and-word
  lockup (`<!-- design:locked:169c16f 2026-12-13 -->`).
- Re-locked again on 2026-12-15 to the console loading and reduced-motion states
  (`<!-- design:locked:05485ad 2026-12-15 -->`).
- The style comes from the Avixo exploration of 2026-12-11, now retired into this kit.
