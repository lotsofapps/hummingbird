<!-- design:locked:bea3a7c 2026-12-03 -->

# Hummingbird dashboard — design system

Sits under `docs/spec.md` (locked) and `docs/architecture.md`. Product name is
**Hummingbird**; the repository stays `flea-market`. This document covers the creator
dashboard only. Operator surfaces are internal tools and are out of scope.

The working prototype that this document describes is `docs/design/system-draft.html`.
When the document and the prototype disagree, the document wins.

## 1. Intent

- **Product character, from the owner:** small · agile · responsive · active · productive.
- **Primary user:** a creator selling paid access — a developer, not a designer, who checks
  the console between other work.
- **Job:** see the money loop at a glance — an item is for sale, an order was paid, a claim
  was issued, an entitlement has budget left — and act on the one thing that broke.
- **Service boundary:** the console opens on Projects. One project is one AI service. Every
  endpoint, plan, item, order, claim and entitlement belongs to one project, and no screen
  mixes two. The project is a scope, not a second brand: the paper, the receipt and the
  blueprint do not change when the project changes.
- **Voice:** the console is a **document that happens to be alive**, not an app that happens
  to contain data. A receipt, a lot book, a drawing. The metaphor and the data are the same
  object.

## 2. The three grammars

Three borrowed grammars, each with one job and a hard boundary:

| Grammar | Borrowed from | Owns | Never |
|---|---|---|---|
| **Punk** | poster, zine | identity: sign-in, home cover, empty states, section headers | inside a table |
| **Receipt** | thermal slip, lot book | rows, totals, claims, entitlement | a dense explanation |
| **Blueprint** | technical drawing | explanation: callouts, lifecycle, revision stamp | the data itself |

The rules that stop them fighting:

1. **Punk appears at low density only.** One ghost wordmark, one loud button, one red mark.
2. **The receipt owns rows.** Mono columns, right-aligned totals, dashed cuts, per-day
   subtotal bands.
3. **The blueprint stays outside the data.** It gets its own column, never overlapping.
4. **The metaphor carries the meaning** — a slip is a promise, a ledger has subtotals.

## 3. What was rejected, and why

Roughly seventy directions were drawn across seven galleries
(`docs/design/exploration/`). The rejects, with the reason, because the reasons recur:

| Rejected | Reason |
|---|---|
| Glass, mesh gradients, aurora, iridescent | energy comes from a gradient, so it reads as a demo, not a ledger |
| Bento grid, KPI cards | every analytics dashboard since 2022 |
| Kanban with drag-to-action | a gesture away from refunding money by accident |
| Entity graph, isometric shelves | attractive, useless for a list of 200 orders |
| Arcade CRT, Memphis, synthwave | charming; nobody pays through them |
| Neon mint accent | cool and synthetic on warm paper; beside terracotta it reads as a traffic light |
| Two-tone green (pine + bright) | correct, but visually the single pine was chosen on review |

## 4. Colour

Light theme only, for now. Every value below is **measured against the paper**, not guessed.

| Token | Value | on paper | on band | Use |
|---|---|---|---|---|
| `--paper` | `#F5F3EC` | — | — | page |
| `--slip` | `#FCFAF3` | — | — | the slip, raised documents |
| `--band` | `#EFEBDE` | — | — | day bands, table headers |
| `--sel` | `#FBF7E9` | — | — | selected row, expanded row |
| `--ink` | `#15130F` | 16.71 | 15.56 | all data |
| `--ink2` | `#5F594C` | 6.26 | 5.83 | secondary text, buyer, meta |
| `--ink3` | `#706A5C` | 4.84 | 4.51 | small-caps labels only |
| `--red` | `#9E2A14` | 6.77 | 6.30 | broken — one row, once |
| `--blue` | `#12587F` | 6.93 | 6.45 | annotation only |
| `--green` | `#16714C` | 5.40 | 5.03 | verified — mark, bar, stamp |
| `--rule` | `#D6D0BE` | 1.39 | 1.29 | structural rule, box outline |
| `--rule2` | `#E9E4D4` | 1.15 | 1.07 | row separators |
| `--ghost` | `rgb(21 19 15 / 5.5%)` | — | — | the wordmark watermark |

Paper-coloured text on `--green` is 5.40:1, which is what the PAID stamp uses.

### Colour laws

```
ink      the data
blue     annotation — explains, never participates
red      broken — exactly one row, once per screen
green    verified — a mark, a bar, a stamp; never beside red
ghost    watermark only, never information
```

- **Red and green never share a row.** Red owns the ledger; green owns the slip.
- **Green is area, not a dot.** A 5 px bright mark reads as a light; a filled block reads as
  ink. Marks are permitted only at 6 px in the header, where nothing red is adjacent.
- **Blue never touches a number.** It appears in the annotation column, callout labels,
  lifecycle numerals and the selected-row accent.
- **No colour carries meaning alone.** Status is always a word; the mark or tint repeats it.
- **One loud mark per screen.** On sign-in it is the primary button; on home it is the
  "needs you" row; on the ledger it is the failed row; on the slip it is the stamp.

## 5. Type

| Role | Size / line | Weight | Notes |
|---|---|---|---|
| Display (home figure) | 46 / 44 | 500 | mono, tabular |
| Figure (slip amount) | 26 / 30 | 500 | mono |
| Section head | 41 / 38, 30 / 28 | 800 | lowercase, tracking −0.035em |
| Body | 12.5 / 19 | 400 | system UI |
| Row | 11.5 / 16 | 400 | ink or ink2 |
| Data | 11 / 18 | 400 | mono, tabular figures |
| Label (small caps) | 8.5–9.5 / 12 | 600 | tracking 0.2em, uppercase, ink3 |
| Annotation | 9.5 / 14 | 400 | mono, blue |

Rules:

- **Every number is mono and tabular.** Money, ids, times, counts, percentages.
- **Headings are lowercase** on identity surfaces; uppercase only in labels and stamps.
- **No font soup.** One UI family, one mono. Weight and size do the contrasting.
- The mono is `ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace` — never a webfont
  for a single screen.

## 6. Space, rules, shape

- Grid: 12 columns, 24 px gutters, 30 px page margin at 1280.
- Row height 34 px closed; expanded 96 px.
- Radii: **0–2 px.** Rounded rectangles, pills and 12 px corners are out; the shape language
  is paper and rules.
- Three line weights only:

```
1.5 px ink   section boundary, table header underline
1 px   rule  container outline, column rule (blue at 0.5 px for tracking)
1 px dashed  the cut — slip edges and totals only
```

- Elevation: exactly one shadow, on the slip (`0 14px 30px rgb(60 50 30 / 12%)`).
  **One exception:** the alert detail panel (§9.6) is a centered dialog with the same
  shadow and a scrim. It is the only other raised surface, and it exists only while open.
  Nothing else floats.

## 7. Layout

```
1280 desktop, ledger
┌──────────┬───────────────────────────────┬──────────────┐
│ rail 206 │ main                          │ annotation   │
│ nav      │ header + table                │ 188 px       │
└──────────┴───────────────────────────────┴──────────────┘

390 mobile
one column; day bands, one column of truth;
primary action pinned in the thumb zone (bottom 46 px bar)
```

The annotation column exists only where something needs explaining. It is omitted on
identity surfaces, and it never scrolls independently of the data.

**The rail tells the truth about scope.** Projects and Connections work without a
project. Plans, Items, Orders, Claims, Coupons, Entitlements, Alerts and the audit log
need one. Those eight sit below a dashed cut under the small-caps label `in a project`,
with a quiet `needs a project` chip beside the label. Until a project is chosen they stay
in place, disabled, at ink3 — never hidden, because a hidden tab cannot be found. Choosing
a project enables the group and opens Plans.

Every data tab carries one project strip under its heading: `project · <name>`, the state
word, and a quiet `change` control. The strip is a caption, not a tab and not a second
header. At 390 it sits directly under the top-bar project name and above the day bands.

## 8. Density ceilings

These are the rules that keep the three grammars from collapsing into noise. They are
limits, not preferences.

| Surface | Limit | When exceeded |
|---|---|---|
| Ledger | 9 columns | drop the buyer column to the expanded row |
| Projects | 6 columns | drop the updated time to the row's expanded line |
| Ledger | subtotal band every 8–10 rows | a wall of rows with no sums |
| Blueprint | 4 annotations per screen | it competes with the data |
| Punk | 1 ghost wordmark, 1 loud mark | it stops being an identity |
| Slip | 12 key/value rows | split into sections with a dashed cut |
| Green | 3 marks per screen + 1 filled area | it becomes a status light |

## 9. Components and required states

Every component below must be built with all eight states: **rest, hover, focus-visible,
active, disabled, loading, empty, error.** A component shipped with fewer is not done.

| Component | Notes |
|---|---|
| Button (primary, secondary, quiet) | primary is ink on paper; secondary is a rule outline; quiet is text. 3 px hard shadow on identity surfaces only |
| Sign-in button | the chosen provider button keeps its width, swaps its label for `signing in…`, shows a 12 px ink spinner, and disables every provider button until the redirect or an error. The other buttons never move |
| Landing decoration | one inline SVG vignette in the paper/receipt/blueprint grammar, `aria-hidden`, no gradient, no text, one ink and one red mark; opposite the sign-in card at ≥900 px, omitted below 900 px |
| Pick list | §9.1 select. Used wherever the valid answers are few: currency, quota unit, validity preset, plan version, provider, endpoint. Free text stays for name, slug, product ref and URL |
| Stepper | `−  value  +` in one control shell; the value is editable; step, minimum and maximum come from the offer option; mono value, 32 px height |
| Reference link | inline ink link to a detail view; underline on hover only; always followed by one back control on the detail |
| Alert detail panel | centered dialog, max 560 px, scrim, same shadow as the slip; close at top-right and bottom; Esc and scrim click close; focus enters and returns to the alert row (§9.6) |
| Connection card | 1 px rule card: name, host or account, item count, one status word, one quiet action. A secret field is write-only and never shows a stored value |
| Status | word + optional mark; `paid` ink, `active` ink, `failed` red, `held` ink2, `refunded` ink2 |
| Row | 34 px, id mono, buyer ink2, amount mono right-aligned |
| Expanded row | in place, 220 ms, cream fill, no left accent rule |
| Day band | `--band`, 8.5 px small caps, one per day |
| Subtotal row | mono, ink2 label, right-aligned sum |
| Slip | the order artefact: header, amount, claim, entitlement bar, barcode, stamp |
| Entitlement bar | 4 px track, green fill, always paired with `34 / 100` |
| Ghost wordmark | watermark only, never information, never a link; the brand word, never the section name; in flow at the foot of the cover, never behind a heading or a toolbar |
| Annotation column | blue mono, tick marks, revision stamp |
| Empty state | punk surface: ghost wordmark, one sentence, one action |
| Project row | name, state word, endpoint / plan / item counts, updated; selected takes the band tint and the 2 px ink left rule |
| Project strip | caption under a data heading: `project · <name>` + state word + quiet `change`; never a tab |
| Project switcher (mobile) | the project name in the top bar; tapping it opens the Projects list, never a dropdown of rows |
| Error state | red text in the one row that failed, plus the home "needs you" row |
| Toast / undo | paper card with a rule, 6 s, bottom-left on desktop, above the thumb bar on mobile |

## 9.1 Controls — one language for every interactive element

Every input, select, checkbox, radio, textarea and button is built from the same
geometry. A native widget with browser default styling is a defect, not a baseline.

```
height       32 px (compact rows) · 36 px (forms)
radius       0
border       1.5 px ink at rest · rule at disabled
background   slip · paper at disabled
padding      0 10 px
font         12.5 px body · mono only for values that are data (price, url, id)
focus        2 px blue outline, 1 px offset — never a border colour change alone
invalid      1.5 px red border, label stays ink, message 10.5 px red below
```

| Element | Rule |
|---|---|
| Text input | ink border, slip fill; a unit suffix (`/ mo`, `requests`) sits inside the shell in mono ink3 |
| Select | `appearance: none` plus a 12 px ink chevron drawn as a background SVG; the closed shape is fully ours, the popup stays native so keyboard, type-ahead and the iOS picker keep working |
| Checkbox, radio | 16 px, 1.5 px ink border, ink glyph; radio is the only round case — 0 radius elsewhere |
| Textarea | same shell, `min-height: 96px`, resize vertical only |
| Disabled | rule border, ink3 text, paper fill, no shadow, `cursor: not-allowed` |
| Read-only | paper fill, bottom rule only, mono value |
| Button | primary ink; secondary rule border; quiet text only. 3 px hard shadow on identity surfaces only |

All eight states apply (§9). No control carries meaning by colour alone: an invalid field
also states the problem in words.

- **A pick list where the answers are few.** Currency, quota unit, validity preset, plan
  version, provider and endpoint are chosen, never typed. The option list is the project's
  offer options or the tenant's own rows; an empty list disables the control and names the
  missing setup.
- **A stepper for a count that moves in ones.** Quota amount and operation cost use the
  stepper; the number stays editable for a large jump. The label names the unit:
  `quota (credits)`, `operation cost (units per call)`.
- **Only the name is plain text in the plan editor.** Every other plan value is a pick
  list, a stepper or money. This is the rule, not a preference.

## 9.2 Rail — selection and icons

- Item height 30 px, full rail width, icon 14 px at 1.25 px stroke, 9 px gap, label 12 px.
- **A rail row is left-aligned.** The icon sits in a fixed column and every label starts at
  one inset, so the icon column is a straight vertical line from the first row to the last.
  A centred row lets a longer label push its icon leftward, which reads as misalignment
  even though each row is internally tidy — the eye follows the icon column, not the row.
  The base button style centres its content; a rail row must override that.
- Rest: icon and label in ink2. Hover: both ink. Focus-visible: 2 px blue outline inset.
- **Selected: a 2 px ink rule at the left edge, label 700 in ink, icon ink, and a band
  tint behind the row.** Selection is never red — red means broken (§4).
- `aria-current="page"` on the selected item; icons are decorative and `aria-hidden`.
- Icons are inline SVG, drawn to the 14 px grid, never a dependency.
- **Projects is the first rail row.** The rail-top may carry the working project name in
  ink2 under the tag, but it is a label, not a control. A project changes from the
  Projects list or the strip's quiet `change` control, never from a rail dropdown.
- **The project group is marked and gated.** A dashed cut and the label `in a project`
  separate Projects and Connections from the eight project tabs. A `needs a project` chip
  sits beside the label. With no project, each project row is disabled at ink3,
  `aria-disabled="true"`, no hover, and its accessible name ends with `needs a project`.
  With a project, the chip clears and the rows enable. The group never hides.

## 9.3 Inspector — never move the page

Inspecting an entry's state must not change the height of the list. A `<details>` inside
a row does exactly that and is forbidden for structured data. This rule covers the ledger
tables. Alerts use the centered panel in §9.6 instead; the same promise holds — the list
does not move.

```
row click or Enter   selects the row (band tint), opens the inspector
inspector            fixed-width right column at ≥900 px,
                     bottom sheet below it; own scroll inside
page                 scroll position and list height never change
Escape               closes · ArrowUp/Down moves selection
motion               selection 120 ms tint · inspector 220 ms slide
                     reduced-motion: 120 ms crossfade, no slide
```

The inspector holds the before/after state as mono JSON, one block per side, labelled
`before` and `after`.

A column header must name what its cells contain. Where the cell is an action, the
header carries an accessible name only (`sr-only`) and the button names its target.
A header that says `State` over a button is a lie, even when nothing is broken.

## 9.4 Versioned objects — one current row, history behind it

A plan has versions the way a document has revisions, not the way a list has items.
A flat list of every version of every plan says the opposite: it makes v1 and v3 look
like peers, when one is current and the other is history.

```
row              one per plan: the current version, its price, quota, item count
history          behind that row, newest first: every version, one marked CURRENT,
                 each carrying the number of items that still hold it
new version      creates the next version and makes it current in one act
rollback         moves the current mark to an older version; nothing else changes
```

- **Nothing is edited in place.** A change is a new version. An old version keeps the
  numbers a buyer saw when it was current, which is what makes a rollback honest.
- **A rollback is a pointer move, not a copy.** It never rewrites a version and never
  repoints an item. Items move only through the item editor's explicit repoint (§9.3),
  so an open checkout keeps the price it started with.
- **Blind rollback is forbidden.** Every version in the history shows how many items
  hold it, because "which items would stay behind" is the question a rollback asks.
- Rollback is a write, so it takes the confirm step: name the version going out and the
  one coming back, and say that items keep their version.

## 9.5 Projects — the service boundary

A project is one AI service. It is the first surface after sign-in and the parent of every
data tab. The console never mixes two projects in one list.

```
list        one row per project: name, state word, endpoint count, plan count,
            item count, updated time. Six columns at 1280; key/value at 390.
selection   the selected row takes the band tint and the 2 px ink left rule, as in §9.2.
switch      choosing a row sets the working project and opens Plans. A quiet `change`
            control in the project strip returns to Projects.
context     every data tab carries `project · <name>` + state word + `change` directly
            under its heading. The strip is a caption, not a tab and not a header.
archived    the state word is `archived` in ink2, never red. The row keeps its counts.
            Archiving takes the confirm step: name the project and say items stop selling.
            No delete control exists.
empty       punk surface: ghost wordmark, one sentence, one `new project` action.
new/rename  the standard control geometry (§9.1); name is the only field.
mobile      the project name sits in the top bar; Projects stays first in the rail strip.
annotation  on Projects only: one blueprint note, "one project is one service; the tabs
            follow the project you pick." Blue, outside the rows.
```

- **The project is a scope, not a skin.** No token, type size or rule weight changes with
  the project. A different project is the same document with different rows.
- **Provider connections are creator-wide and say so.** On Connections they sit below a
  dashed cut under the label `provider accounts · creator-wide`, while the endpoints above
  the cut are the project's. The shared scope is visible, not inferred.
- **No project badge in the data rows.** The strip already names the scope; repeating it in
  every row would make the receipt lie about having one project per row.

## 9.6 Alerts — looser, and one centered panel

Alerts are the one surface where the receipt grammar loosens. They are not a ledger of
money; they are things asking for a person.

```
list         one card per alert, 12 px gap, 1 px rule, slip fill, radius 0
             line 1  type word (ink) · order id (mono ink2) · time (mono ink2)
             line 2  attempts and last error, one clamped line at 390
             action  `open` at the right; the whole card is also a button
empty        one sentence and no illustration: `nothing needs you`
```

The open control raises the **alert detail panel**:

```
desktop   centered, max-width 560 px, max-height min(78vh, 720 px), own scroll,
          same shadow as the slip, scrim rgb(21 19 15 / 28%)
390       full-height sheet: top bar sticky with the close control, body scrolls,
          page behind does not scroll, safe-area padding at the foot
close     X at top-right and a quiet `close` at the foot,
          Escape, and a scrim click; all three always reachable
focus     moves to the panel heading on open, is trapped inside while open,
          and returns to the alert card on close
content   type, order id, created time, attempts, last error, one quiet action
          (`resend notice`) and one reference link to the order
```

- The panel never covers its own close control at 390: the top bar is sticky and the body
  scrolls beneath it.
- The list keeps its height and scroll position while the panel is open.
- Motion: scrim 160 ms fade, panel 220 ms rise; reduced motion is a 120 ms crossfade.
- The panel is the only floating surface besides the slip (§6).

## 9.7 Plans — list, detail, and the few choices

```
list        one row per plan: name, current version, price, quota, item count, validity
row         opens the plan detail. The name is the link; the row is not a form
detail      current version, every figure, operation costs with the explanation,
            version history with CURRENT and item counts, `new version`, `roll back`
back        one control at the top left, `← plans`, returns to the list at the
            same scroll position; the URL is a real route, so browser back agrees
```

The plan editor follows §9.1 and the rule that only the name is text:

```
name        text input, disabled when adding a version to an existing plan
price       money input with the currency inside the shell
currency    pick list from the project's offer options
quota       stepper; unit is a pick list from the offer options
validity    pick list of presets from the offer options
operation   name is a pick list from the offer options; cost is a stepper.
            A free operation name appears only when the project allows new names
cost help   always visible under the field, one sentence:
            `operation cost is the number of budget units deducted for one
            billable call. empty means this operation does not use the ledger.`
```

- **Offer options are configured once per project.** A `configure offer options` link on
  the plan list opens a page with four groups: currencies, quota units, validity presets
  and operation names. Each is a small editable list with add and remove. A new project
  starts from the platform template; the creator edits its copy. Plans and orders keep
  their stored values when an option is removed.
- Removing an option that a current plan uses is allowed; the plan keeps its value and
  the pick list shows it as `current value` until the next version.
- Validity presets are stored in days and shown in days, hours or a mixed phrase; the
  underlying seconds are never shown to the creator.

## 9.8 Items — detail, references, preview

```
list        one row per item: slug, plan, provider, state, product ref
row         opens the item detail; the slug is the link
detail      the item's figures and its three references, each a link:
            plan version -> plan detail · provider -> connections detail ·
            endpoint -> connections detail
back        one `← items` control, same scroll position; real routes
state       `draft` or `published`; `not sellable` in ink2 with one reason line
            when the price link is missing or the provider connection is invalid
preview     a `preview buyer view` control opens the buyer page shell in a panel,
            labelled `private preview · writes nothing`, with a close control.
            It is never a public link and no token appears in its address
editor      plan version, provider, endpoint and provider connection are pick lists;
            currency is read-only and comes from the plan version, never a second field
```

- **Currency is one fact.** The item shows the plan's currency; the editor never offers a
  second currency control. Changing the plan version changes the displayed currency.
- **Forward and back are real.** Each detail is a route (`/items/:id`, `/plans/:id`), so
  the browser's back matches the `←` control. The `←` control names the list it returns to.
- The preview uses the buyer page's own type and spacing at 390 and 1280, inside the
  panel; it never mounts a checkout and never calls a write route.

## 9.9 Connections — two scopes, one page

```
top         project endpoints: `endpoints · <project>`, one card per endpoint
cut         dashed, then the label `provider accounts · creator-wide`
below       one card per provider connection
add         `save & test` is the one primary action for an endpoint:
            press -> spinner on the button, fields disabled,
            answer -> success card shows host and item count,
                      failure names the reason and keeps the old endpoint serving
provider    each card shows provider, account id, status word
            (`pending`, `verified`, `invalid`), and one quiet action:
            `set notification secret`, `rotate`, or `replace`
            no write-key field exists; a secret is write-only
```

- Endpoints belong to the selected project; provider accounts are creator-wide and say so
  above the cut. The page never mixes the two scopes in one list.
- Adding an endpoint does not replace the old one until the test answers. A failed save
  writes nothing and leaves the previous endpoint in place.
- Provider cards carry a small ranked advice block: fee and fit for the current price,
  all providers listed, none hidden or favoured. Below it, one four-step blueprint strip:
  `buyer → your checkout → provider confirms → your service notifies us`. Blue, outside
  the data, four annotations at most.
- `invalid` is red text plus the word; `pending` and `verified` are ink. No status is a
  dot alone.
- A provider connection with no items may be removed; one named by an item answers with
  the item slugs and removes nothing.

## 10. Motion

Five behaviours, a fixed budget, and no exception for delight.

```
arrival        180 ms + 900 ms decaying highlight   new row lands where the eye is
state morph    320 ms background, 160 ms label      same object, new state, no layout shift
inspect        220 ms panel / in-place expansion    the ledger never leaves your place
presence       7 s breath, 2.4 s blip, <5% amplitude  alive, still healthy
interruptible  100 ms acknowledgement, then ease    never block input
```

- Figures count up **once on first paint**, never on refetch.
- Three small signs of life, no more: the sign-in spinner turns at 900 ms per rotation; the
  landing vignette's red mark settles once over 600 ms and then rests; the rail's live dot
  keeps its 7 s breath. No parallax, no cursor follower, no looping illustration.
- Optimistic UI is allowed for resend and revoke; **never for refund** — money leaving waits
  for the server.
- `prefers-reduced-motion: reduce` replaces travel with a 120 ms crossfade, stops the
  spinner after one rotation, and stops the presence animation at rest.

## 11. Accessibility gates

WCAG 2.2 AA. These are gates, not goals:

- Body and data text ≥ 4.5:1 — satisfied by ink (16.71), ink2 (6.26), ink3 (4.84), red
  (6.77), blue (6.93), green (5.40) on paper.
- Small-caps labels are 8.5 px, so they use ink3 at 4.84:1, not the decorative rule colour.
- Interactive boundaries ≥ 3:1. The 1 px `--rule` (1.39) is decorative and never the only
  boundary of a control; inputs use ink or `--ink2`.
- Focus-visible: 2 px blue outline, 2 px offset, on every focusable element.
- Status never colour-only: the word is always present.
- Target size ≥ 24 px (mobile: 44 px for the pinned primary action).
- The ghost wordmark is `aria-hidden` and never below 4.5:1 for anything informational.

## 12. Do / don't

```
do     one figure at 46 px, everything else smaller
do     subtotal bands so a long list is verifiable
do     mono for every number, tabular always
do     keep one loud mark per screen
do     let the annotation column explain the machine

don't  put a gradient behind money
don't  put green beside red
don't  round a corner past 2 px
don't  add a left accent rule to a selected row
don't  annotate inside the data
don't  show a number in two typefaces
```

## 13. Open items

- **Night sheet.** The obvious inversion is blueprint at night: navy paper, cyan rules, ink
  becomes paper. Not designed. Constraint if it is built: the accent set must not change, or
  it stops being one system.
- **Two screens remain undrawn:** claims and entitlements. They are denser than the ledger
  and will test the ceilings in §8.
- **Signed-in user menu, settings, and key management** have no design yet.
- **Charts.** There is no chart grammar. The rule when it arrives: a chart is annotation, so
  it belongs in the blueprint column, drawn in blue, never as a decorative gradient.

## 14. Evidence map

| Artefact | What it proves |
|---|---|
| `docs/design/system-draft.html` | the five surfaces at 1280 and 390 |
| `docs/design/accent-test.html` | seven accent candidates, measured |
| `docs/design/accent-fix.html` | why green moved from marks to area, four variants |
| `docs/design/exploration/concept-gallery-2.html` | layout and interaction models |
| `docs/design/exploration/concept-gallery-3.html` | natural materials, depth, atmosphere |
| `docs/design/exploration/concept-gallery-4.html` | spatial, media and metaphor models |
| `docs/design/exploration/concept-gallery-5.html` | motion and mobile behaviour |
| `docs/design/exploration/concept-gallery-6.html` | one screen, eight identities |
| `docs/design/exploration/concept-gallery-7.html` | borrowed grammars — the three that won |
| `apps/dashboard/src/dashboard.visual.test.ts` | the Projects surface and every project-scoped tab at 390 and 1280 px |

Screenshots live in `~/.playwright-mcp/` and are not committed.
