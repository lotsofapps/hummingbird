<!-- design:locked:deeb850 2026-12-24 type=visual-design -->
# Hummingbird design system — v3.1 rally

Status: locked 2026-12-11. Re-locked 2026-12-17 to the readability and layout pass: a 1200 px
frame, a 13 px type floor, and the dark control deck.
Re-locked 2026-12-18 to restore the header bird-and-word lockup at that px scale.
Re-locked 2026-12-22 to the Setup / Project and Setup / Your service topic pages: index pages
and topic pages with inline editors, confirm in place, notes and the quiet `?`.
Re-locked 2026-12-22 to offer edit Name (slug) and optional Display name fields, one
option per plan in the offer editor, and quiet `?` marks on the label line.
The structure (three places, one pane per page, one term per icon) is unchanged
and stays in [`ux.md`](ux.md); a trail now carries up to three crumbs. Git history holds the
old visual language.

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
- Offers, Plans, Offer, Activity and API tokens: primary actions, summary counts and the
  buy link sit in this deck.
- Setup index, Project and Project mode, the Project and Your service topic pages, and the
  four Account pages have no page-level controls. They omit the deck, so the band meets the
  paper with no empty dark strip.

## Type

| Family | Token | Use |
| --- | --- | --- |
| Anton | `--hb-display` | Page name in the band. One weight. 76 px, 52 px below 760. |
| Barlow Condensed 500–700 | `--hb-cond` | Offer names, amounts and section titles at 20 px bold. Rail, buttons, filters, stamps at 13–16 px. |
| Barlow 400–600 | `--hb-ui` | Sentences, notices, help and descriptions at 14–15 px, mixed case. |
| IBM Plex Mono 400–600 | `--hb-mono` | Times, IDs, API tokens and the crumb, at 13–14 px. |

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
- At most three crumbs. Every console page except sign-in puts one trail inside the
  band, including the three Places (`← Back · Sales`, `← Back · Offers`, `← Back · Setup`),
  the Account index (`← Back · Account`), child pages like `← Back · Offers / <slug>`,
  `← Back · Offers / Plans`, `← Back · Setup / <page>` and `← Back · Account / <topic>`, and
  topic pages like `← Back · Setup / Project / <Topic>` and `← Back · Setup / Your service /
  <Topic>`. Loading, error, empty and no-project heads use the same trail. On Account pages
  the rail marks no place; the account chip is the only current marker. On Setup topic pages
  the rail marks Setup and the account chip is a link, not current. Crumb words never wrap
  inside a crumb; a three-crumb trail wraps between crumbs with an 8 px row gap.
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
  `Setup / <page>`, or `Setup / Project / <Topic>` and `Setup / Your service / <Topic>`. Back
  calls browser history and is disabled and a lighter tint on a first page; a topic page
  opened with no history goes back to its index page. A three-crumb trail wraps between
  crumbs on a narrow screen (8 px row gap); each crumb is one unbroken word.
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
- **Live pane** (`.pane`): charcoal; orange rule; barcode; label, value, note; facts split by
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
  hidden from assistive technology, with an 8 s continuous trace loop that keeps animating
  under reduced motion (owner decision 2026-12-24; the graphic is decorative but this is
  motion a reduced-motion request would normally stop). At 760 and below it stacks under
  the card.
- **Sections and rows** (`.sect`, `.srow`): label column in mono, value in condensed; whole row
  is the link where it navigates.
- **Stamps**: `CODE ISSUED`, `IN USE`, `LIVE` and `ACTIVE` are solid charcoal-2 with cream text
  (`.done`). Waiting and draft (`AWAITING PAYMENT`, `CONFIRMING`, `DRAFT`) are a warm outline
  on paper. `FAILED` is solid orange with ink text (`.warn`). A stamp always carries its word.
- **Quiet explanation mark**: a small orange `?` immediately after the text it
  explains on the same line, not raised, with no box and no border. Closed, it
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
- **Topic pages** (Setup / Project and Setup / Your service): the index pages
  (`.cols.setuphead` + `.slist` rows, like Account) and their topic pages on paper with no
  deck. The checkable rules are in **Topic page rules** below.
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

## Topic page rules

Checkable rules for the nine 2026-12-22 pages (`project.html`, `project-name.html`,
`project-payment.html`, `project-offer-options.html`, `project-archive.html`,
`your-service.html`, `your-service-endpoint.html`, `your-service-services.html`,
`your-service-guide.html`). Each rule maps to the `Locked 2026-12-22` block at the end of
`components.css`.

**Page structure**

1. An index page uses the Account index: trail `← Back · <place> / <page>`, Anton title,
   `.cols.setuphead` head (`Topic`, `Summary`) and `.slist` rows with the term's icon, the
   topic name and one plain-words summary. Each row opens its topic page.
2. A topic page opens with its trail (`← Back · Setup / Project / <Topic>` or
   `← Back · Setup / Your service / <Topic>`), then the topic name in the band. It has no
   deck: band then paper.
3. Every topic page except Archive is rows inside `.sect`: mono label in the key column (`.k`), value in the value column (`.v`). A read value is bold: `.projval` is Barlow 600 at 17 px, ink, `overflow-wrap: anywhere`. Archive (`project-archive.html`) has no `.sect` rows: it is one `.danger` block holding the heading, the sentence, the actions and any error note.
4. Only one row is in edit or confirm at a time. Every other row stays in its read view. On Archive the confirm replaces the action inside the block.

**Actions and fields**

5. Text actions are `button.lnk` as shipped: Barlow Condensed 600, 15 px inside `.acts`,
   uppercase, letter-spacing .06em, no box, 2 px orange underline, padding `0 0 3px`. Hover
   underline is rust (`--hb-rust-line`). Disabled is muted (`--hb-muted`) with a `--hb-rule`
   underline and `cursor: not-allowed`. A destructive action is ink with a rust underline: the
   Endpoint row Remove, the Services row Remove, Archive project, Unarchive project,
   Regenerate, and every confirm button in rule 13; inside `.danger` the first action is rust
   and the quiet cancel is `rgba(25,26,27,.45)`. The offer options editor row Remove is not
   destructive: it is a plain `button.lnk` with the orange underline, like the Add actions,
   because it only edits the draft list until Save offer options.
6. A quiet action or hint (`.quiet` inside `.acts` or `.listacts`) is Barlow 400 at 14 px,
   `--hb-muted`, mixed case, letter-spacing 0. It is the `Cancel`, `Keep …` or
   `The project is archived.` text beside the actions.
7. `.acts` sits 10 px under the value, wraps, and has a 16 px × 22 px gap.
8. A field (`.field`) has a mono 13 px label with a quiet `?` where the explanation applies,
   and an input at `--hb-paper`, 1 px `--hb-rule` border, square corners, padding `10px 12px`,
   min-height 42 px, Barlow 15 px, ink. Focus draws a 2 px ink outline at 2 px offset.
9. Field widths: `.sect .v .field` max 520 px; a URL field (`.field.urlfield`) max 420 px.
   Two stacked fields are 12 px apart; a `.mode-ack` under a URL field is 14 px below it.
10. A checkbox row (`.mode-ack`) is Barlow 15 px, flex with a 10 px gap, 18 px checkbox at
    `accent-color: --hb-ink`, margin-top 8 px. The bold path name is followed by its quiet `?`.
11. An inline error under a field is `.note.err`: Barlow 600, `--hb-rust`, 6 px under the
    input (the field's own 6 px gap, margin 0). A `.note` inside `.sect .v` has margin-top
    6 px, no padding and no border.

**Confirm in place**

12. A destructive action asks once on its row. A Barlow 15 px sentence comes first
    (`.confirmq`, `--hb-ink-2`, margin-right 6 px), then the destructive `button.lnk`, then the
    quiet cancel. On one line the sentence sits 28 px left of the destructive button (22 px gap
    plus 6 px margin) and the two buttons are 22 px apart. When the row wraps, the sentence
    takes the first line and the buttons drop below it, 16 px apart. The row read actions are
    replaced, not added to.
13. Confirm texts: `Archive <name>` / `Keep project`; `Unarchive <name>` / `Keep archived`;
    `Remove endpoint` / `Keep endpoint`; `Regenerate secret` / `Keep secret`;
    `Remove service` / `Keep service`.

**Notes**

14. `.error-note`: orange (`--hb-orange`) fill, 1 px ink border, ink text, padding
    `14px 16px`, margin-top 16 px; label `.clab` in mono 13 px, 600, letter-spacing .14em,
    uppercase; message in Barlow 15 px, 600, line-height 1.45, 6 px under the label. A
    diagnosis paragraph `.note-detail` (weight 400) and a service-words paragraph
    `.note-said` (weight 400, italic) are further Barlow 15 px paragraphs in the same
    colour, each 6 px under the paragraph before. Inside `.sect .v` it is 10 px under the
    value and max 560 px wide; inside `.danger` it spans the block. At 760 and below it is
    14 px from the value with padding `12px 14px`.
15. `.done-note`: `--hb-paper` fill, 1 px ink border, a 5 px orange left border, padding
    `12px 14px`, margin-top 12 px; same label and message type (message 5 px under the
    label; `.note-detail` weight 400 and `.note-said` weight 400, italic, each 5 px under
    the paragraph before). Inside `.sect .v` it is 10 px under the value and max 560 px
    wide.
16. A save that works returns the row to its read view and prints `Saved.` in a done note or
    `.note` under the value; the index summary updates. A save that fails keeps the form open
    and prints an `.error-note` with `Could not save` (or the endpoint's own label) and the
    reason.

**Offer options editor**

17. The read view is four lists under the quiet `?` note `Lists`: `Currencies`, `Units`,
    `Validity presets`, `Operation names`. Each value row (`.olist .orow`) is a two-column
    grid, `minmax(0,1fr) auto`, 16 px column gap, baseline aligned, padding `12px 0`, 1 px
    `--hb-rule-soft` bottom rule, none on the last row. The value is `.n` (condensed 18 px)
    and the descriptor `.p` is Barlow 14 px, `--hb-muted`, right aligned.
18. The edit view turns each list into `.opt-list` rows: an input (same look as a field
    input, min-height 42 px, line-height 1.4) and a `Remove` action, 8 px apart, wrapping. An
    `Add …` action sits under each list. The validity rows also show `.opt-preview` (mono
    13 px, muted, min-width 64 px) beside the input.
19. A list problem is `.opt-error`: margin-top 4 px, padding `6px 10px`, 2 px orange left
    border, Barlow 500 14 px, ink. An empty list is `.opt-empty`: padding `8px 10px`, 1 px
    dashed `--hb-rule` border, Barlow 14 px, muted.
20. The editor sits directly on the paper: no top rule on `.opt-list`, no side inset.
    `Save offer options` and the quiet `Cancel` sit in `.listacts`, 6 px under the last list.

**Service path row and service secret pane**

21. The Path field is `.path-row`: the read-only endpoint base (`.path-base`, mono 14 px,
    muted, paper, 1 px rule border, no right border, padding `10px 12px`, max 55% width,
    `overflow-wrap: anywhere`) sits directly beside the path input, which takes the rest.
    The composed link shows under it as `Full URL` (`.path-preview`, 6 px below; `.svc-url`
    is mono 14 px, muted, `overflow-wrap: anywhere`). At 760 and below the base takes its own
    line at full width with a full border, and the input drops under it.
22. The service secret after `Regenerate` is shown in a `.pane` inside the secret row,
    never in a sheet: margin-top 10 px, max 560 px wide, charcoal with the 3 px orange top
    rule and barcode as the shipped pane. Its actions are `.pane .pacts button` in cream,
    condensed 15 px, uppercase, 2 px underline (`--hb-char-rule`, orange on the first action
    and on hover, `--hb-on-char-2` when disabled): `Copy` (reads `Copied` after a copy) and
    `Close`.

**Quiet `?`**

23. The mark is the shipped quiet-help button: an orange `?` on the same line as the label
    text, immediately after it, not raised, with no box and no border. Hover or open fills
    orange with ink text; on a deck or pane it is `--hb-orange-2`. Focus draws a 2 px ink
    outline (cream on charcoal) at 2 px offset on the mark. The invisible tap area is 44 px
    wide and the full height of the label row, inside the row, never covering inputs,
    buttons or links; row height does not change.
24. The popover `.qhelp-pop` is fixed, `min(420px, calc(100vw - 32px))` wide, paper, 1 px ink
    border, square, shadow `4px 4px 0` ink, padding `12px 14px 13px`, Barlow 15 px, line-height
    1.45. Its title is mono 13 px, 600, letter-spacing .12em, uppercase, `--hb-ink-2`, 6 px
    over the body; paragraphs are 8 px apart. A 10 px square arrow points at the `?`; the
    popover opens below the mark and flips above only when there is no room. It stays inside
    the frame with a 16 px margin.
25. The `?` sits on: Name, Buyer-facing name; Payment paths, the mode heading, Provider
    checkout, Direct sale, Checkout URL; Lists and each list label; Creator endpoint URL,
    Service secret, Name, Path; Picked by offers; Public guide; offer edit and new offer
    wizard field labels, including Name and Display name. See
    [`explanations.md`](explanations.md).

**States and breakpoints**

26. Archived: the Edit, Remove, Add and Regenerate actions are disabled and the row prints
    `The project is archived.` as a quiet hint. The Archive topic page offers
    `Unarchive project` instead of `Archive project`.
27. Testing: `Test` keeps its label, is disabled and carries `aria-busy="true"`. The test
    makes one check per platform call: availability in the project's mode (`live` when the
    project is live, `sandbox` otherwise), then each checkout URL of a mode with Provider
    checkout on, sandbox before live. It prints one note per check under the URL, above the
    actions, each 10 px under the note above it (rules 14 and 15): a done note when the check
    passes, an error note when it fails. The label (`.clab`) names the check and its state:
    `Availability · live · Passed` or `Availability · live · Failed` (`sandbox` for a sandbox
    project), `Sandbox checkout URL · Passed`, `Live checkout URL · Passed`, or `Sandbox
    checkout URL · Failed` / `Live checkout URL · Failed`. The
    message under the label is bold. A diagnosis paragraph `.note-detail` (weight 400) and
    the service's own words as `.note-said` (weight 400, italic): `Service said: “…”` follow
    it. A failed request that returns no checks prints one error note without a label:
    `Failed · <status> · <message>` or `Failed · the platform did not answer`.
28. Empty: `Not set`, `Not chosen`, `No endpoint yet`, `No services yet`, `No services yet.
    Add the services offers can pick from.`, `No offer uses this endpoint yet.`, and `—`.
29. At 760 and below: `.mode-ack` is a 40 px row with a 20 px checkbox centred; field and
    option inputs are at least 44 px high; `.path-row` stacks; `.error-note` tightens. At 360
    and below the band title drops to 30 px as on every page. Nothing in a topic page
    overflows the frame at 390 or 320.

## States

- **Open**: paper row, orange bar, `open` stamp, pane below. One open row at a time.
- **Topic row**: read, edit, confirm, saved (done note) and failed (error note) states per
  row; only one row open at a time. See **Topic page rules**.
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
  44 px high, and the stepper buttons and number field are 44 px. On the Project and Your
  service topic pages the quiet `?` tap area is 44 px wide and the full label-row height,
  `.mode-ack` is a 40 px row, and inputs are at least 44 px high. A disabled `.btn` keeps
  its label; its muted text on cream-2 is exempt from the text rule as an inactive control.
- No text under 13 px. Placeholder text meets the same floor and stays inside its field.
- Reduced motion: travel becomes a 120 ms crossfade; skeleton bones, status marks and busy
  spinners rest; layout does not move. The sign-in world-map trace keeps animating under
  reduced motion (owner decision 2026-12-24; a deliberate accessibility tradeoff for a
  decorative graphic hidden from assistive technology).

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
- The nine Project and Your service kit pages were rendered at 1280 and 390 on 2026-12-22
  and checked for overflow, unresolved icon references, console errors and computed-style
  parity with the approved mock frames:
  [`docs/evidence/design-kit-project/`](../docs/evidence/design-kit-project/) and
  [`docs/evidence/design-kit-your-service/`](../docs/evidence/design-kit-your-service/).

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
- Re-locked again on 2026-12-22 to the Setup / Project and Setup / Your service topic pages:
  index pages and topic pages, inline editors, confirm in place, `.error-note` and
  `.done-note`, the option list editor, the service path row and `Full URL` preview, the
  service secret pane, the quiet `?` marks with their popover, text-action `button.lnk`
  styles, quiet actions, the three-crumb trail that wraps, and six new icon symbols (28
  total) (`<!-- design:locked:87ad93b 2026-12-22 -->`).
- Re-locked again on 2026-12-22 to put quiet `?` marks on the label line, not raised,
  and to add the offer edit and new offer wizard Name and Display name labels and the
  one-option-per-plan offer editor picker (`<!-- design:locked:60f08a4 2026-12-22 -->`).
- Re-locked again on 2026-12-22 to rename the two credentials to API token and Service
  secret: the API tokens page is `api-tokens.html`, the icon symbol is `i-token`, the band
  and table parts are `band-tokens` and `tokenshead`, and the show-once panes add the env
  variable name and `Copy env line` (`<!-- design:locked:fc853ee 2026-12-22 -->`).
- Re-locked again on 2026-12-24 so the sign-in world-map graphic keeps animating under
  reduced motion (owner decision 2026-12-24; a deliberate accessibility tradeoff for a
  decorative graphic hidden from assistive technology)
  (`<!-- design:locked:8d67c65 2026-12-24 -->`).
- Re-locked again on 2026-12-24 so the sign-in world-map motion is continuous: an 8 s
  loop, trace passes starting 4 s apart with a slight overlap, exchange dots started evenly
  staggered with no wait before returning (owner decision 2026-12-24)
  (`<!-- design:locked:deeb850 2026-12-24 -->`).
- The style comes from the Avixo exploration of 2026-12-11, now retired into this kit.
