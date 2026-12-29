<!-- design:locked:deeb850 2026-12-24 type=visual-design -->
# Hummingbird design kit (v3.1 rally)

- `design/` is the only design in this repository. It replaces every earlier design.
- Read `design/design-system.md` first. It is the frozen input. The kit pages are evidence; the design system wins when they disagree.
- Do not look for or create `v1`, `v2`, `current` or other versioned design folders, and do not keep copies of a design.
- Earlier design documents were retired and removed; git history holds them. Do not restore one.

Locked with `design-system.md` and `ux.md` on 2026-12-11.
This folder holds the three locked documents, the approved function map and the parts they
name, ready to use: tokens, CSS, an icon set, twenty-one page mocks, four documentation pages and a
sheet of components. `explanations.md` is the approved quiet-explanation record; the three
locked documents point at it and carry the lock.

## What is here

- `design-system.md` — the frozen direction: charcoal, cream and orange; Anton and Barlow; the grid, route and blueprint textures; the band, panes, sheets and stamps.
- `ux.md` — the console UX: three places, the login landing, Sales, Offers, Plans, Setup, the header sheets, navigation, terms and icons.
- `explanations.md` — the approved quiet-explanation design: hide each explanatory sentence behind a small orange `?`, the one tap rule, what stays visible, and the console inventory. Approved 2026-12-19.
- `function-map.html` — the approved map: every creator function, the unit it belongs to, its grain test, the journeys, and what changed. It is the source the locked UX now follows.
- `tokens.css` — every colour, type family, layout value and the motion value. No value outside `design-system.md` belongs here.
- `components.css` — the 1200 px frame, header with the env picker, `Messages` popover and account chip link, 184 px rail, notice, flat orange band, trail, dark control deck, flush paper, table, live pane, offer head, sign-in entry, index and section rows, plan picker and sticky plan footer, email field, actions, steps, sheets, icons, and the 760 breakpoint (top tab bar). The 2026-12-22 block adds the topic-page parts: value rows, inline editors, confirm in place, error and done notes, the option list editor, the service path row and preview, the quiet `?` marks and their popover on the label line, and text-action buttons that match the shipped console.
- `icons.svg` — the sprite. 28 symbols, one per term in the map in `ux.md`.
- `app-icon.svg` — the app mark: the approved designer hummingbird silhouette alone, one flat ink `#191a1b`, on a transparent background; no tile, disc, ring, ticks, grid or gradient. `app-icon-maskable.svg` is the same shape scaled for masked icons; PNG exports are `app-icon-16.png`, `app-icon-32.png`, `app-icon-180.png`, `app-icon-192.png`, `app-icon-512.png` and `app-icon-maskable-512.png`.
- `hummingbird-shape.svg` — the raw bird shape, separate from the locked app icon: no background, `currentColor`, cropped to the bird. `hummingbird-shape-4096.png` is the same shape at 3704×4096, transparent, ink `#191a1b`.
- `sales.html`, `offers.html`, `offer.html`, `plans.html`, `setup.html`, `project.html`, `project-name.html`, `project-payment.html`, `project-offer-options.html`, `project-archive.html`, `your-service.html`, `your-service-endpoint.html`, `your-service-services.html`, `your-service-guide.html`, `api-tokens.html`, `activity.html`, `account.html`, `account-plan.html`, `account-notifications.html`, `account-identity.html` — one file per page, each linking the two stylesheets and inlining the sprite so a `file://` preview works. `project.html` and `your-service.html` are now index pages, like `account.html`; the four `project-*.html` and three `your-service-*.html` files are their topic pages, drawn to the 2026-12-22 rules. The four Account pages are drawn to the 2026-12-21 header (env picker, `Messages` popover, account chip link) and the locked Account rules; the earlier page files keep their earlier header markup and notice strips, and `design-system.md` and `ux.md` win where they differ.
- `login.html` — the earlier kit drawing of the sign-in entry: the provider set, the handoff, the four callback errors, the no-provider line and the Sales landing. The shipped sign-in is now the compact card with the decorative world-map graphic described in `ux.md` and `design-system.md`; its screenshots are in `docs/evidence/dashboard-sign-in/`.
- `mock-sales.html` — the proposed login landing: returning and new creator, two states on one page. It uses the kit's tokens and components; it is a mock, not a locked page.
- `mock-offers.html` — the Offers concept: the index, one live offer, and a plan sheet with a version-change confirm over Plans. Same kit; a mock, not a locked page.
- `mock-setup.html` — the Setup concept: the index and Project. Same kit; a mock, not a locked page.
- `index.html` — the pack: page links, palette, type.
- `function-map.html` — the approved map as a page: the three places, the units, and the state words.
- `components.html` — every part, drawn at 900 px, with its class names, including the sheet.
- `icons.html` — all 28 terms and the app icon on one sheet.
- `doc.css` — styles for the four documentation pages only. Not part of the product.

Open `index.html` in a browser to see the pack.

## How to use it

- A page is a `.frame` on a `.hb-page`; inside it, the header (`.f-top`), then `.f-body` with `.f-rail` and `.f-main`. The main column is orange band, optional dark deck, then flush paper.
- Type is in pixels with a 13 px floor. Do not use container units for type, and do not set anything under 13 px.
- Every colour comes from `tokens.css`, including the sign-in world-map graphic (`--hb-ink`, `--hb-orange`, `--hb-muted`). Do not write a hex value into a page or script.
- An icon is `<svg class="ic ic-16"><use href="#i-sales"/></svg>` against the inlined sprite, always beside its word. Never alone, never instead of the word.
- One term, one icon. A term that is not in `ux.md` gets no icon until that map changes.

## Rules that hold across the pack

- Three places: Sales, Offers, Setup. No fourth. Account is an overlay area reached from the header account chip, with its own index and three topic pages; on Account pages the chip is the only current marker.
- One live pane per page at most, and it holds the live object a person acts on. A sheet is not a pane.
- A sheet is a cream panel over charcoal, with square corners, one primary action, and `Close` or Esc. It never carries a trail.
- A trail has at most three crumbs: place (or Account) as a link, then the page, then the topic where there is one, with a faint slash between crumbs and the current crumb in ink. It is the way back. Crumb words are links; they never wrap inside a crumb, and a three-crumb trail wraps between crumbs on a narrow screen.
- Read pages never edit setup; setup pages never show live data.
- Only what `docs/spec.md` has. No invented content, states or numbers.
- Orange is for the current place, the primary action and the thing that needs a person. It is never small body text on paper.
- Explanatory sentences are quiet: hidden by default behind a small orange `?`. The visual, placement, stay-visible list and the one interaction rule are in [`explanations.md`](explanations.md).

## Verification

- Re-locked on 2026-12-11 to the approved function map. The structure changed: Sales opens,
  Plans is a page under Offers, and the sale pane offers Reveal code and Resend paid notice.
- Re-locked on 2026-12-15 to remove the Payments setup page and provider connections
  (`<!-- design:locked:dc97995 2026-12-15 -->`).
- Re-locked on 2026-12-16 to add the offer API section and item integration links,
  and the external payment code on the claim-code and off-platform sheets
  (`<!-- design:locked:6fea838 2026-12-16 -->`).
- Re-locked again on 2026-12-16 to draw those surfaces in the offer and sales
  mocks: the API section, claim-code and integration-link sheets, and the
  off-platform sale pane (`<!-- design:locked:0ef2cae 2026-12-16 -->`).
- Re-locked again on 2026-12-16 to show Setup's creator endpoint URL wording,
  project service list and public-guide links, and the structured offer option
  row editors (`<!-- design:locked:cfbfbd0 2026-12-16 -->`).
- Re-locked again on 2026-12-16 to enter project services as paths on the fixed
  Creator endpoint origin, with the base origin beside the Path field and a
  preview of the composed URL (`<!-- design:locked:f5dc33b 2026-12-16 -->`).
- Re-locked again on 2026-12-16 to name the sale pane's Open offer and Open buy
  page shortcuts (`<!-- design:locked:9ac3726 2026-12-16 -->`).
- Re-locked again on 2026-12-16 to make the project's one HTTPS checkout page
  in Setup → Project shared by every offer in that project
  (`<!-- design:locked:fcad016 2026-12-16 -->`).
- Re-locked on 2026-12-17 to the readability pass: 1200 px frame, 13 px type floor, notice above the orange band, dark control deck, flush paper, and the rail as a top tab bar below 760. Checked at 1440, 700 and 390.
- Re-locked on 2026-12-18 to restore the header bird-and-word lockup from the 2026-12-13
  design pass at the fixed px scale: the mark's empty canvas is cancelled in `.f-brand`, the
  gap is about half the bird's optical width, the tagline sits under the word only and the H
  carries a 45-degree cut. Checked at 1280 and 390 (`<!-- design:locked:73d1011 2026-12-18 -->`).
- Quiet console explanations were approved on 2026-12-19 and recorded in
  `explanations.md`, with reference images in
  `docs/evidence/console-quiet-explanations/`. This record does not redraw the
  kit HTML pages and does not change dashboard code
  (`<!-- design:locked:1f6cab9 2026-12-19 -->`).
- Re-locked on 2026-12-20 to move the offer edit, new offer wizard, and coupon
  sheet from the old HelpToggle to the quiet `?`, as recorded in
  `explanations.md` (`<!-- design:locked:a8c6e58 2026-12-20 -->`).
- Re-locked on 2026-12-20 to the compact sign-in card with the decorative world-map
  graphic; the earlier `login.html` drawing is no longer the sign-in reference
  (`<!-- design:locked:5faa124 2026-12-20 -->`).
- Re-locked on 2026-12-21 to remove the system notice above the band and open every
  console page with its trail and title first
  (`<!-- design:locked:66c3e8f 2026-12-21 -->`).
- Re-locked on 2026-12-21 to replace the account sheet with the Account pages: the header
  account chip opens the Account index and three topic pages, Account / Plan, Account /
  Notifications and Account / Identity, each with its own trail back to Account. Adds the
  plan picker, sticky plan footer and email field to `components.css`, Plan (card),
  Notifications (bell) and Identity (ID badge) to the icon set, and the four Account pages
  to the kit. Rendered at 1280, 390 and 320 and checked for overflow, focus, tap areas and
  contrast (`<!-- design:locked:b7d7854 2026-12-21 -->`).
- Re-locked on 2026-12-22 to split Setup / Project and Setup / Your service into an index and
  topic pages, like Account: Project / Name, Payment, Offer options and Archive, and Your
  service / Endpoint, Services and Guide. Adds the topic-page parts to `components.css`, six
  terms and icons (Name, Payment, Offer options, Archive, Endpoint, Guide; 28 symbols), the
  `project-*.html` and `your-service-*.html` pages, and the `project.html` and
  `your-service.html` indexes. Rendered at 1280 and 390 and checked for overflow, icon
  references, console errors and style parity with the approved mock frames
  (`<!-- design:locked:87ad93b 2026-12-22 -->`).
- Re-locked on 2026-12-22 to place quiet `?` marks on the label line in `components.css`,
  and to record the offer edit Name (slug) and optional Display name fields, the
  one-option-per-plan offer editor picker, and the new offer wizard Name and Display name
  labels. No kit HTML page was redrawn (`<!-- design:locked:60f08a4 2026-12-22 -->`).
- Re-locked on 2026-12-22 to rename the two platform credentials: API tokens at
  `/setup/api-tokens` (Setup → API tokens), issued once with `HUMMINGBIRD_API_TOKEN` and a
  `Copy env line` action, and Service secrets with `HUMMINGBIRD_SERVICE_SECRET` and
  `Copy env line`. Renames the Setup page file to `api-tokens.html`, the icon to `token`, and
  the band and table parts to `band-tokens` and `tokenshead`
  (`<!-- design:locked:05fe197 2026-12-23 -->`).
- Re-locked on 2026-12-24 to show the complete integration request in the offer's
  integration link sheet: method `POST`, the real link URL, `Content-Type: application/json`,
  the JSON body with the offer's actual values and a fresh `idempotency_key`, optional
  `payment_code` and `channel` marked optional with placeholders, and `Copy curl`. Adds
  `.request-code` to `components.css` and redraws the sheet in `offer.html`
  (`<!-- design:locked:de0c264 2026-12-24 -->`).
- Re-locked on 2026-12-24 so the sign-in world-map graphic keeps animating under reduced
  motion (owner decision 2026-12-24; a deliberate accessibility tradeoff for a decorative
  graphic hidden from assistive technology). No kit HTML page was redrawn
  (`<!-- design:locked:8d67c65 2026-12-24 -->`).
- Re-locked again on 2026-12-24 so the sign-in world-map motion is continuous: an 8 s
  loop, trace passes starting 4 s apart with a slight overlap, exchange dots started evenly
  staggered with no wait before returning (owner decision 2026-12-24)
  (`<!-- design:locked:deeb850 2026-12-24 -->`).
- The offer and sales mocks were rendered at 1280 and 390 on 2026-12-16:
  `docs/evidence/design-kit-claim-code/` (`offer-desktop.png`, `offer-390.png`,
  `sales-desktop.png`, `sales-390.png`).
- Rendered at 1280 and 390 on 2026-12-11, every changed page. Screenshots are in
  `docs/evidence/design-kit-hummingbird-map/`.
- The sign-in entry and its states were added on 2026-12-11 and rendered at 1280 and 390:
  `docs/evidence/design-kit-login/`. Re-locked on 2026-12-12 to the flat band, with
  before/after evidence at `docs/evidence/header-band/`.
- The term map and icon sizes were kept; no icon changed in this pass.
- The app icon now uses the approved designer silhouette from `design/hummingbird-shape.svg`;
  its exports and the before-and-after sheet are in
  `docs/evidence/design-kit-app-icon-designer/`.
