<!-- design:locked:b7d7854 2026-12-21 -->
# Hummingbird design system — v3.1 rally

Status: locked 2026-12-11. Re-locked 2026-12-17 to the readability and layout pass: a 1200 px
frame, a 13 px type floor, and the dark control deck.
Re-locked 2026-12-18 to restore the header bird-and-word lockup at that px scale.
The structure (three places, one trail level, one pane per page, one term per icon) is unchanged
and stays in [`ux.md`](ux.md). Git history holds the old visual language.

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
| `--hb-cream-2` | `#ded3b8` | Quiet fill, inactive tab, the open sale row. |
| `--hb-strip` | `#e5dcc6` | Full-bleed column and section header on the paper. |
| `--hb-rust` | `#8f3206` | Destructive heading on paper. |
| `--hb-rust-line` | `#a33a08` | Underline on a destructive action. The action word itself is ink. |
| `--hb-ink` | `#191a1b` | Text on cream and orange. |
| `--hb-ink-2` | `#3d3a33` | Secondary ink. |
| `--hb-muted` | `#635c4e` | Labels and notes on cream. |
| `--hb-orange` | `#f26b21` | The band, the active rail block, the primary action. |
| `--hb-orange-2` | `#ff7d2e` | Orange on charcoal only, for small marks. |
| `--hb-on-char` | `#e9e1cd` | Text on charcoal. |
| `--hb-on-char-2` | `rgba(233,225,205,.68)` | Secondary text on charcoal. |
| `--hb-on-char-3` | `rgba(233,225,205,.42)` | Decorative rules only, never text. |

Measured contrast (WCAG 2.1): ink on orange **5.73:1**; cream on charcoal **12.99:1**; ink on
paper **14.52:1**; muted on paper **5.52:1**; orange-2 on charcoal **6.63:1**; secondary text on
charcoal **6.64:1**; rail idle text **6.64:1**; rust on paper **6.66:1**; cream on charcoal-2
**11.55:1**. Orange on cream is **2.34:1**, so orange is never small text on paper; a failed
state sits on an orange fill in ink. `--hb-on-char-3` is decorative only and is never text.

## Texture and surface

- **Blueprint ground.** The body is charcoal with a 24 px grid (`--hb-blueprint`), plus a 120 px
  major line. It reads as a workshop drawing, not a pattern.
- **Warm frame.** The frame is cream with a fixed grain (`--hb-grain`), square corners and a deep
  shadow. It sits on the ground like a sheet on a table.
- **The band.** Orange, full bleed inside the main column. The Anton title sits left. A child
  page may put its one-level crumb in the band, above the title. No motif, no place mark and
  no right-side stamp.
- **Marks.** Barcode: repeating 90° gradient. Badge ticks: four cream rectangles around the
  app emblem. Stencils: uppercase mono with wide tracking.
- **Charcoal pane.** The live object sits on charcoal with a 3 px orange top rule, a barcode top
  right, and grain. This is the only "card" on a page.

## Messages

There is no system notice above the band. Notices live in the signed-in top-bar `Messages`
control. It is mono uppercase like `Guide` and shows a count badge when messages exist. Its
popover is a paper panel with a 1 px ink border, hard offset shadow and square corners. It
lists each service-plan notice and the temporary sign-in notice as 14 px Barlow sentences, or
`No messages.` when empty. It closes on Escape or an outside click, and only one top-bar menu
is open at a time.

## Band

The band is one flat orange field: padding `22px 32px 20px`, Anton title at 76 px (52 px at
760 and below). A child page puts the crumb inside the band, 13 px mono, above the title.
There is no per-place motif, no place mark and no right-side stamp. A `.band-*` class survives
on the shipped pages as a name only; it draws nothing.

Rules:

- The band carries no decoration and no state.
- The title is the page `h2`.
- A new page uses `.head` and the page title. It adds no band art.

## Dark control deck

Pages with page-level controls put them on charcoal (`--hb-char`, raised fields on
`--hb-char-2`) directly under the band, with a 3 px ink top rule. Text on the deck is cream.
Orange is the active filter, the primary button, and the attention count.

- Sales: the alert strip is its own row (`N Needs you`, `M We are retrying`, each with
  `Show`, and the rally barcode). The seven stage filters and the search field share the
  next row.
- Offers, Plans, Offer, Activity and Server keys: primary actions, summary counts and the
  buy link sit in this deck.
- Setup index, Project and Project mode have no page-level controls. They omit the deck, so
  the band meets the paper with no empty dark strip.

## Type

| Family | Token | Use |
| --- | --- | --- |
| Anton | `--hb-display` | Page name in the band. One weight. 76 px, 52 px below 760. |
| Barlow Condensed 500–700 | `--hb-cond` | Offer names, amounts and section titles at 20 px bold. Rail, buttons, filters, stamps at 13–16 px. |
| Barlow 400–600 | `--hb-ui` | Sentences, notices, help and descriptions at 14–15 px, mixed case. |
| IBM Plex Mono 400–600 | `--hb-mono` | Times, IDs, keys and the crumb, at 13–14 px. |

Rules: display type is uppercase with tight leading (`.84`); condensed labels are uppercase;
sentence text is never uppercase. Sizes are pixels. Nothing in the kit is under 13 px at any
viewport, including 390. The old `.72cqw` micro-type rule is retired. Container units are not
used for type.

## Layout

- Frame: max `1200px` (`--hb-frame-max`), square, full width below that. The ground stays
  `#141617` with the blueprint grid. Page padding `32px 20px 48px` on the ground; the frame
  is full-bleed at 760 and below.
- Top bar: bird-and-word lockup and `Creator console` subline, the Sandbox / Live env
  picker directly beside it, then the plain project name, `Guide`, `Messages` and the operator
  initials.
- Rail: `184px` (`--hb-rail`), charcoal, full height, with the three places.
  The current place is an orange block with an ink edge.
- Main: no side inset. Band, optional deck and paper run edge to edge in the main column.
  Every console page opens with its trail and title first, with nothing above the band.
- One level of trail only. Every console page except sign-in puts one trail inside the
  band, including the three Places (`← Back · Sales`, `← Back · Offers`, `← Back · Setup`),
  the Account index (`← Back · Account`) and child pages like `← Back · Offers / <slug>`,
  `← Back · Offers / Plans`, `← Back · Setup / <page>` and `← Back · Account / <topic>`.
  Loading, error, empty and no-project heads use the same trail. On Account pages the rail
  marks no place; the account chip is the only current marker.
- The sign-in page has no rail, no trail and no band. Its paper column holds a
  compact card (content up to 440 px wide) beside the decorative world-map graphic at
  desktop, stacked in one column at 760 and below.
- Breakpoint at `760px` (tablet and phone): the rail becomes one scrolling row of tabs under
  the wordmark, the current place kept as the orange block with an ink bottom edge. The sale
  table keeps offer, amount, time and stage. Facts and section rows stack. Nothing is clipped
  to make a placeholder fit.

## Components

- **Top bar** (`.f-top`): the bird-and-word lockup, Anton wordmark with its H-cut and the mono
  `Creator console` subline under the word only; there is no version suffix. The mark is sized
  to the word's cap height; its empty 512 canvas is cancelled with negative inline margins so
  layout sees the bird, with a gap about half the bird's optical width (50 px mark box, 26 px
  wordmark and 9 px gap; 40 px mark box, 20 px wordmark and 6 px gap at 760 and below). The H
  carries a 45-degree cut echoing the wing. Directly beside the brand sits the Sandbox / Live
  env picker: a paper button with a 1 px ink border, mono uppercase label, 9 px swatch (orange
  for Sandbox, ink for Live) and a small muted caret. Its menu is a paper panel with a 1 px
  ink border and shadow, two rows with a mono name and a Barlow description, the current row
  on the strip colour with a 3 px orange left border and a `Current` mark. On the right sit
  the project name as plain mono text with no border, the mono `Guide` link with no underline,
  the mono uppercase `Messages` control with a count badge when messages exist, and the ink
  square with the operator initials. The account chip is a link to `/account`; on Account
  pages it is the current marker: orange fill, ink initials, a 2 px ink inset ring. It is
  not a rail item and there is no fourth place. `Messages` opens a paper popover with a 1 px ink border,
  hard offset shadow and square corners listing the notices, or `No messages.` when empty; only
  one top-bar menu is open at a time. The bar still wraps with the same parts.
- **Rail** (`.f-rail`): three places with icons. The current place is an orange block with ink
  text; idle links are cream at 68%. On mobile, an orange top rule marks the current place.
- **Trail** (`.trail`): 13 px mono uppercase inside the band on every console page except
  sign-in. It leads with a `← Back` button, a centered dot, then the place (and page where
  there is one): `Sales`, `Offers`, `Offers / <slug>`, `Offers / Plans`, `Setup`, or
  `Setup / <page>`. Back calls browser history and is disabled and a lighter tint on a
  first page; an Account topic opened with no history goes back to the Account index.
  The place (or `Account`) is a link; the current page sits after a slash; clickable words
  are dark ink and the current crumb is full ink (`--hb-ink`) at weight 600 (5.73:1 on
  orange), with no permanent underline; hover underlines a link and keyboard focus draws
  the ink ring.
- **Band** (`.head`): flat orange, Anton title. No motif, no mark, no stamp.
- **Deck** (`.deck`, `.needs`, `.controls`, `.deckctl`): charcoal control row under the band.
  Filters, search, primary buttons, the offer summary and the buy link live here.
- **Paper** (`.f-main`): flush `#f1ead8`. Column heads are full-bleed `#e5dcc6` strips
  (`.cols`). Rows are hairline-separated. No inset gap under the deck.
- **Table** (`.cols`, `.sale`): condensed head, 20 px condensed offer and amount, mono time
  and buyer, stage stamps. The open row takes a warm fill, an orange left bar and an `open` mark.
- **Live pane** (`.pane`): charcoal; orange rule; barcode; label, key, note; facts split by
  hairlines; actions are underlined mono text, the live action underlined in orange.
- **Sheet** (`.sheetlayer` + `.sheet`): the scrim is charcoal at 58%; the sheet is paper with a
  1 px ink border. A mono label, an Anton name and one mono meta line share a header with
  `Close`; the body holds section rows and one primary action. A sheet never carries a trail.
  The plan sheet puts its version-change confirm first: the affected offers and the new price
  are named before `Confirm`.
- **Offer head** (`.o-name`, `.price`): Anton name and price, outline state chip, mono facts,
  paper money sheet. The buy link is a pane of its own.
- **Sign-in entry** (`.entry-main`, `.entry-grid`, `.entry-card`, `.entry-*`): a compact
  paper card with a 1 px ink border and square corners, content up to 440 px wide, on the
  paper column.
  It holds the alert when present, the `Sell a plan. We keep the books.` heading, one action
  per enabled provider and the state fine print. A second provider is a quiet outlined
  action, never a second orange fill. The mono card label, second sentence line, default
  identity note and side block lists are removed; the refused, no-provider and handoff
  messages stay. Beside the card sits the decorative world-map graphic (`.entry-side`,
  `.signin-graphic`): an inline SVG drawn with `--hb-ink`, `--hb-orange` and `--hb-muted`,
  hidden from assistive technology, with a 16 s trace loop and one still frame under reduced
  motion. At 760 and below it stacks under the card.
- **Sections and rows** (`.sect`, `.srow`): label column in mono, value in condensed; whole row
  is the link where it navigates.
- **Stamps**: `CODE ISSUED`, `IN USE`, `LIVE` and `ACTIVE` are solid charcoal-2 with cream text
  (`.done`). Waiting and draft (`AWAITING PAYMENT`, `CONFIRMING`, `DRAFT`) are a warm outline
  on paper. `FAILED` is solid orange with ink text (`.warn`). A stamp always carries its word.
- **Quiet explanation mark**: a small orange `?` immediately after the text it
  explains, raised like a superscript, with no box and no border. Closed, it
  stays quiet. Hovered or open, it fills orange. The popover is paper, ink
  border, hard offset shadow, square corners. Explanation text stays at or
  above 13 px. The full rule is in [`explanations.md`](explanations.md).
- **Actions**: `.lnk` is 16 px condensed with a 2 px underline. `.btn` is the orange fill.
  `.btn.ghost` is the cream outline used on the deck. `.btn.quiet` is the outlined second
  provider on paper. `.btn.off` is the provider that waits. Pane actions are text, the live
  action underlined in orange. `Revoke`, `Remove` and `Archive project` are ink
  (`#191a1b`) with a rust underline (`--hb-rust-line`); the danger heading is rust
  (`--hb-rust`). Orange is never the colour of those words on cream. Focus is a 2 px ink
  ring at 3 px offset, cream when the control sits on charcoal.
- **Account pages**: the Account index (`.cols.setuphead` + `.slist` rows), and the Plan,
  Notifications and Identity pages on paper with no deck. **Plan picker** (`.planpick`,
  `.planopt`, `.ptext`, `.planx`, `.planfoot`): radio rows with the circle mark in the first
  column and name, price (right) and description in the second; the checked row is
  `--hb-cream-2` with a 4 px orange left edge; focus is a 2 px ink outline inside the row;
  the Studio `Extra blocks` stepper is `−`, a 0–20 number field and `+` on paper with ink
  borders; the sticky footer on cream has a 2 px ink top rule, the `Selected …` summary, one
  `.btn`, and a note (rust for an error). **Email field**: `.field` with a mono label, an
  ink-bordered input on paper and a `.note.err` in rust. **Confirm in place**: a Barlow
  sentence before the destructive `.lnk` and a quiet `Cancel` link. Plan (card),
  Notifications (bell) and Identity (ID badge) join the icon set: 22 symbols.
- **Icons**: 24 grid, 1.5 stroke, round caps, no fill, `currentColor`. One term, one icon; the
  map is in `ux.md`. Sizes: 16 rail, 14 row/action, 12 inline. Idle is 62% ink on cream.
- **App icon**: the approved designer hummingbird silhouette alone, one flat ink `#191a1b` on a
  transparent background; no tile, disc, ring, ticks, grid or gradient. `app-icon.svg` and the
  maskable variant.

## States

- **Open**: paper row, orange bar, `open` stamp, pane below. One open row at a time.
- **Needs a person**: `.st.warn` is an orange fill with ink text (`failed`). Completed and live
  states (`.done`) are charcoal with cream text. Waiting and draft stay an outline. The deck
  counts them: `N Needs you` and `M We are retrying`, each with `Show`.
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
- Tap targets on mobile are at least 40 px high (rail links 44 px, buttons 38 px with the
  row padding around them). On Account pages at 760 and below the account chip, the trail
  Back and link, and `.lnk` text actions extend an invisible 40 px tap area, `.btn` is
  44 px high, and the stepper buttons and number field are 44 px. A disabled `.btn` keeps
  its label; its muted text on cream-2 is exempt from the text rule as an inactive control.
- No text under 13 px. Placeholder text meets the same floor and stays inside its field.
- Reduced motion: travel becomes a 120 ms crossfade; skeleton bones, status marks, busy
  spinners and the sign-in world-map trace rest; layout does not move.

## Verification

- The readability pass was checked at 1440, 700 and 390 on 2026-12-17: no text under 13 px,
  no overlapping controls, placeholders fully visible, and the Sales, Offers, Setup, Offer
  and Project frames aligned to the approved console.
- Every page was rendered at 1280 and 390 on 2026-12-11 and checked for overflow, overlap and
  contrast. Screenshots: [`docs/evidence/design-kit-hummingbird-map/`](../docs/evidence/design-kit-hummingbird-map/).
- The flat band was rendered at 1280 and 390 on 2026-12-12 and checked for a clear title and
  the shipped height: [`docs/evidence/header-band/`](../docs/evidence/header-band/).
- Every sign-in state was rendered at 1280 and 390 on 2026-12-11 and checked for overflow,
  overlap and contrast: [`docs/evidence/design-kit-login/`](../docs/evidence/design-kit-login/).
- The compact sign-in card and world-map graphic were rendered at 1280 and 390 on 2026-12-20
  and checked for overflow, overlap and contrast:
  [`docs/evidence/dashboard-sign-in/`](../docs/evidence/dashboard-sign-in/).
- The app icon was rendered at 16, 32, 64, 180, 192 and 512, and compared before and after:
  [`1280-before-after.png`](../docs/evidence/design-kit-app-icon-designer/1280-before-after.png)
  and [`1280-on-cream-and-charcoal.png`](../docs/evidence/design-kit-app-icon-designer/1280-on-cream-and-charcoal.png).
- The term-to-icon map was checked against `ux.md`; `Reveal code` uses the eye icon and
  `Reissue` is not a term.
- The four Account kit pages were rendered at 1280 and 390 on 2026-12-21 and checked for
  overflow, for the open Messages popover sitting inside its frame, and for contrast:
  [`docs/evidence/design-kit-account/`](../docs/evidence/design-kit-account/).

## Open

- No dark/light switch: the console is one fixed surface, charcoal and cream.
- Sign-in has two methods only: OIDC and GitHub OAuth. There is no email or code-entry screen;
  the provider holds the credential. The entry, its handoff, its four callback errors and the
  no-provider state are drawn in the dashboard and its screenshots in
  `docs/evidence/dashboard-sign-in/`; `design/login.html` is the earlier kit drawing.
- No new colour, radius, type family or icon enters the kit without a change to this document.
  The sign-in world-map graphic adds no colour: it uses only `--hb-ink`, `--hb-orange` and
  `--hb-muted` and their opacities.
- The buyer access page is designed and locked elsewhere; it inherits these tokens.

---

- Locked by the owner on 2026-12-11, then re-locked on 2026-12-12 to the verified-email sign-in
  copy and the flat header band (`<!-- design:locked:ce9ebd4 2026-12-12 -->`).
- Re-locked again on 2026-12-13 to the shape-only ink app icon and the header bird-and-word
  lockup (`<!-- design:locked:169c16f 2026-12-13 -->`).
- Re-locked again on 2026-12-15 to the console loading and reduced-motion states
  (`<!-- design:locked:05485ad 2026-12-15 -->`).
- Re-locked again on 2026-12-17 to the 1200 px frame, the 13 px type floor, the notice above
  the band, the dark control deck, flush paper, and high-contrast stamps and destructive
  actions (`<!-- design:locked:f9bbb46 2026-12-17 -->`).
- Re-locked again on 2026-12-18 to restore the header bird-and-word lockup from the 2026-12-13
  design pass at the readability pass's fixed px scale
  (`<!-- design:locked:73d1011 2026-12-18 -->`).
- Re-locked again on 2026-12-19 to move the offer page's Back control from the rail into
  the start of its title-band trail, before a dot and `Offers / <slug>`, with tone marking
  clickable trail words and no permanent underline (`<!-- design:locked:5c46dc2 2026-12-19 -->`).
- Re-locked again on 2026-12-19 to put the static orange square brand and `Creator console`
  subline beside an env picker menu for Sandbox / Live, with the project name and `Guide` as
  plain mono controls and no version suffix (`<!-- design:locked:2c71377 2026-12-19 -->`).
- Re-locked again on 2026-12-19 to restore the header bird-and-word lockup from `app-icon.svg`
  beside the `Creator console` subline and Sandbox / Live env picker, with plain mono project
  name and `Guide` controls (`<!-- design:locked:cbc0420 2026-12-19 -->`).
- Quiet console explanations were approved on 2026-12-19: a small orange `?`
  hides each explanatory sentence. See [`explanations.md`](explanations.md)
  (`<!-- design:locked:1f6cab9 2026-12-19 -->`).
- Re-locked again on 2026-12-20 to move the offer edit, new offer wizard, and
  coupon sheet from the pill HelpToggle to the quiet `?`
  (`<!-- design:locked:a8c6e58 2026-12-20 -->`).
- Re-locked again on 2026-12-20 to carry the `← Back` trail on every console page except
  sign-in, including Places and loading, error, empty and no-project heads, with Back
  disabled on a first page
  (`<!-- design:locked:98839b6 2026-12-20 -->`).
- Re-locked again on 2026-12-20 to the compact sign-in card with the decorative world-map
  graphic, without the band title, mono card label, default copy or side block lists
  (`<!-- design:locked:5faa124 2026-12-20 -->`).
- Re-locked again on 2026-12-21 to drop the system notice above the band, add the top-bar
  Messages popover, and open every console page with its trail and title first
  (`<!-- design:locked:fc13502 2026-12-21 -->`).
- Re-locked again on 2026-12-21 to the Account pages: the account chip is a link to the
  Account index and the only current marker on Account pages (orange fill, ink inset ring);
  the trail's current crumb is full ink at weight 600; Account adds the plan picker rows,
  Studio extra-block stepper and sticky footer, the masked email field with its error note,
  the in-place confirm, the three new icon symbols, and 40 px mobile tap areas for the chip,
  trail and text actions (`<!-- design:locked:b7d7854 2026-12-21 -->`).
- The style comes from the Avixo exploration of 2026-12-11, now retired into this kit.
