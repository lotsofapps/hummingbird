<!-- design:locked:fc13502 2026-12-21 -->
# Hummingbird UX (v1)

Status: locked 2026-12-10. Re-locked 2026-12-11 to the owner-approved function map
(approved 2026-12-11), then re-locked 2026-12-12 to the
verified-email creator accounts (owner decision 2026-12-10), the SDK section of the
Your service guide (owner decision 2026-12-12) and the flat header band (owner decision
2026-12-12). The owner approved the three
places, the login landing, the sale pane and its actions and Plans under Offers.
Every console page here is drawn in this folder (open `index.html`). The earlier one-page
mocks were retired and removed; git history holds them.

## What the console is for

- One creator, a developer, checks it between other work.
- Three jobs: **sell** (set up what people can buy), **watch** (a sale becomes paid, code
  issued, in use), **fix** (act on the one thing stuck).
- The buyer path is separate and is already designed: item page, checkout, purchase status,
  access page.

## The rule that makes it simple

- One object per page. A page never lists two different things.
- Read pages never edit setup; setup pages never show live data.
- State lives with the object that owns it. A claim belongs to one order. An entitlement
  belongs to one order. A delivery belongs to one order. None of them is a list of its own.
- Anything that is one-to-one with an order is shown inside that order, not on a page.
- A sheet is a short write or a preview with no identity of its own: the new offer, one
  coupon, one plan, one key, one project switch, one sale's history, one integration
  link, the buyer preview.

## Three places, one header

**Sales opens. Always.** There is no dashboard, no Today page, no separate Access place.

| Old surface | Where it lives now |
|---|---|
| Today | The Sales head and the sale list |
| Claims and Entitlements | Inside a sale |
| Alerts | Facts inside a sale; the notification email is in Account / Notifications |
| Shop | Nothing; its parts have real homes |
| Projects dialog as a gate | The header switch sheet; renaming and archiving are in Setup > Project |
| Plans tab inside an offer | A Plans page under Offers |
| Coupons tab | A coupon section on the offer |
| Audit as its own place | Activity under Setup; one sale's history in a sheet |

The three words, always in this order: **Sales**, **Offers**, **Setup**.

## Sign in

- The console has one entry, not a project gate. It asks `/auth/providers` and shows one link
  per complete provider. The first provider is the one orange action; any further provider is
  a quiet outlined action.
- OIDC and GitHub OAuth are the only methods. OIDC is one parameterised adapter (Google,
  Entra, Auth0, Keycloak); GitHub identifies the user by numeric account id. There is no email
  or code-entry screen: the provider holds the credential.
- After a link is pressed the entry waits (`signing in…`) while the browser goes to the
  provider. On return, the callback sets a server-managed session and Sales opens.
- A refused callback shows one message, with `Retry` and the entry as the way back:
  `invalid_request` (the response was incomplete), `signin_failed` (the exchange or state
  check failed), `email_unverified` (the provider did not verify an email address), or
  `unprovisioned` (no creator keyed by the verified email is provisioned).
- Sign-in creates no tenant. The operator provisions one creator tenant keyed by a verified
  email, and one creator may link several identities when each presents the same verified
  email. An unprovisioned or unverified identity is refused with no session and no creator
  data.
- With no complete provider, `/auth/providers` is empty and the entry says `Sign-in is not
  configured. Ask the platform operator.` and offers no action.
- A returning creator lands on Sales. A new creator lands on Sales with the name-project card
  first. Sales opens in both cases.
- The entry is a compact paper card, not a page title band: the sign-in page has no rail, no
  trail, no notice, no sheet and no pane. The card holds the alert when present, the heading
  `Sell a plan. We keep the books.`, one action per complete provider and the state fine
  print. The mono `Creator console` label, the second sentence line and the default identity
  note are removed; the refused, no-provider and handoff messages stay.
- A decorative world-map graphic sits beside the card at desktop and below it at 760 and
  below. It is hidden from assistive technology, carries no text, state or action, and uses
  only kit tokens. Its map trace loops every 16 s; under reduced motion it rests on one
  still frame.
- The entry, its handoff, its four callback errors and the no-provider state are drawn in the
  dashboard; their screenshots are in `docs/evidence/dashboard-sign-in/`. `design/login.html`
  is the earlier kit drawing and does not show the compact card or the world-map graphic.

## The login landing

Both landings come after the entry above. A returning creator sees:

1. A two-count deck under the title: **N needs you** (paid notice to resend, an endpoint to fix) and
   **M we are retrying** (payment confirmation, a replacement that is not available). Each
   count has its own `Show`. Retrying asks for nothing, so it is a separate count.
2. A stage filter and a search field on the same dark row, above the list.
3. The sale list, newest first. One row opens in place.

A new creator sees:

1. Sales opens with no project. The page is not replaced by a gate: a one-field card asks
   for the project name, and the chip fills when it is saved.
2. One "next step" card shows the first incomplete setup step and a progress count. The step
   links to the page that completes it. It disappears after the first sale.
3. The list stays quiet: one empty line, not four empty panels.

## Sales

- Deck: two counts, each with `Show`. The actionable count is orange; the retrying count is
  muted. The stage filter and the search by order id or buyer reference share the row under
  the counts. Filtering never moves the creator off the list.
- List: newest first, one row per sale: time, offer, masked buyer reference, amount, one
  stage word.
- Stage words are the model's words: `awaiting payment`, `failed`, `confirming`,
  `code issued`, `in use`, `needs support`. There is no `held` and no `claimed`; neither is
  an order state.
- A row opens in place, never a new page. The pane holds everything true of that order:
  payment, fulfilment, claim, access, delivery and source. An off-platform sale also
  shows its external payment code when one was recorded. A timeout keeps the sale
  `confirming`; it never asks the creator for a support override.
- Pane actions are text actions, never buttons:
  - **Reveal code**: only while the claim is `issued`. The code is returned once in that
    response, the reveal is recorded in history, and closing the sale clears it. There is no
    reissue; a redeemed code cannot be recovered.
  - **Resend paid notice**: only while the payment waits on the creator's own notice. It
    records a payment; it never resends a claim code.
  - **History**: a sheet of that order's audit rows.
  - **Open offer**: opens the sale's offer in the console.
  - **Open buy page**: opens the offer's public buyer page in a new tab.
  - **Contact support**: for a failed payment, a mismatched amount, or a sale that needs
    support.
- **Record an off-platform sale** is a sheet from Sales. It mints a ticket link for a buyer
  who paid elsewhere and says plainly that the link cannot be reissued if it is lost. The
  sheet takes optional channel, amount and external payment code.
- There is no creator `Revoke access` and no fulfil button. The platform confirms and
  retries; the operator is the only surface that revokes an entitlement.

## Offers

- A short index: one row per offer with name, `$12.00 · 500 credits · valid 30 days`, and one
  state word (`live`, `draft`). `New offer` and `Plans` sit under the list.
- An offer page holds its whole offer: name and state, the price, quota and validity, the
  plan it reads, the endpoint and display facts. It opens with the
  trail `← Back · Offers / xA568`; `Back` steps through history and is disabled on a first
  page.
- The buy link (`hmb.sh/xA568`) with `Copy` is the one live pane on the page: one link for
  every buyer. `Preview` opens the buyer preview as a sheet, marked `Keep it safe. This is
  the only time it is shown.` The preview is never a second standing pane.
- One counts line links to the sale list filtered to this offer: `Orders 3 · Paid 2 · Access
  in use 1`.
- Coupons are a section on the offer, one row per code, with a sheet for one coupon. There is
  no project-wide coupon page.
- An **API** section on the offer shows how the API is used for the item: the item and
  project ids, the creator-auth claim-code route and the public item route, plus the item's
  integration links. **New integration link** opens a sheet that creates one link, shows the
  link once with `Copy` and a plain note that it is scoped to this item, needs no server key
  and can be revoked. Each link row shows its short id, created or revoked date, and
  `Revoke` until revoked. The link is a capability for this item, not a creator API key.
- **Issue claim code** ("Sold elsewhere?") is a sheet from the offer. It takes optional
  payment code (the other platform's transaction or receipt number), channel and amount. The
  issued code is shown once with `Copy` and states the payment code it is bound to.
- **Plans** is its own page under Offers, one row per plan with its live version, live price
  and the count of offers that use it.
  - A plan has one active version. Every offer points to one plan version, and the offer editor
    can move it to any version of any plan in the project.
  - A project may name one HTTPS checkout page in Setup → Project. Every offer in the
    project uses it; when it is not set, the platform purchase page is used.
  - Adding a version or rolling back moves every offer using the plan.
  - Before it applies, a loud confirm names how many offers move, up to five of their names
    (then `+N more`) and the new price. A plan opens as a sheet over Plans, so the trail stays
    `← Back · Offers / Plans`.

## Setup

- A short index of five small pages, one question each, each with its state in plain words:
  `Project`, `Project mode`, `Your service`, `Server keys`, `Activity`. No tables, no routes on
  the index.
- Every page under Setup opens with the trail `← Back · Setup / <page>` above its title
  (the Setup index with `← Back · Setup`); the trail is the way back.
- Project: name, buyer-facing name, the offer options the plan editor reads — currencies,
  units, validity presets and operation names — edited as one suite of structured lists
  with one row per option, add and remove controls, inline validation and a clear empty
  state, `Rename`, and `Archive project` at the bottom as a two-step act that names what
  buyers lose.
- Project mode: the project status badge (Sandbox, Live or Archived), the on-sale line
  (`On sale` or `Not selling — <reason>` with a `Settings` link), a paused notice when selling
  is paused, and the project mode switch. In Sandbox status, `Go live` promotes directly and
  is disabled with its reason and a plan link when blocked. In Live status, `Switch to
  sandbox` opens the selling-offers confirm and alarm dialogs. An archived project has no
  switch.
- Your service: the creator endpoint URL the platform calls, which offers use it, when it
  last changed, `Test`, `Replace`, `Remove`. Saving asks the service for metadata first and
  writes nothing when it does not answer; `Test` asks again; a refused removal names the
  offer that still holds it. Below it, the project's service list holds each service name
  and composed HTTPS URL with add, edit and remove. Adding or editing a service takes a
  Path field with the fixed Creator endpoint origin shown beside it and a preview of the
  composed URL, validates the path inline, and refuses add or edit with a clear message
  when the project has no Creator endpoint URL. Offers and items pick one and store its
  URL, and editing or removing a service or changing the endpoint never changes what an
  offer already saved. A short link
  opens the public guide for the Creator API base URL, server key auth, endpoint contract
  and paid-notice integration; the long guide does not live on the page. No stored secret
  is shown.
- Server keys: key id, created time and state, with `Issue key` and `Revoke`, and a plain
  statement that the key goes in the service's `HUMMINGBIRD_SERVER_KEY`. A new key is shown
  once, in a sheet with `Copy`, and closing the sheet ends the only view. There is no
  last-use column and no rotate button; two keys coexist on purpose.
- Activity: the audit log for the project, with a limit control and one sheet per entry.
- No pane anywhere in Setup: these are settings, not live objects.

## Account

- The account chip in the header is a link to the Account index. Account is an overlay area,
  not a sheet and not a fourth place: the rail keeps its three words, and on every Account
  page no rail item is current.
- The chip is the only current marker on Account pages: an orange square with an ink inset
  ring. On the index it carries `aria-current="page"`; on a topic page `aria-current="true"`.
- Four small pages, one topic each: the index, Plan, Notifications, Identity. Routes:
  `/account`, `/account/plan`, `/account/notifications`, `/account/identity`. Account pages
  have no charcoal deck and carry no sheet; they open band then paper.
- Account index: trail `← Back · Account`, title `Account`. A two-column list (`Topic`,
  `Summary`) with one row per topic, its icon and its state in plain words: Plan (`Studio ·
  $25.00/month · Active`), Notifications (`Email set · y***@northline.dev`, or `No email
  set`), Identity (`Account ID creator_7e2f4c1a…`). Each row opens its topic page.
- Account / Plan: trail `← Back · Account / Plan`, title `Plan`. Facts first, then the plan
  picker. Facts: `Current plan` (tier, effective monthly price, status stamp `Active`,
  `Past due` or `Restricted`); `Renews <date>` (or `Grace ends <date> · live services keep
  running until then` when past due; `Renews <date> · then <tier> · <price>/month` when a
  change is scheduled); `Paused services` when any live services are paused (count, names and
  `· they return when the plan covers them`); with no subscription, `No subscription`, stamp
  `Free` and `Choose a plan to publish live services and sandbox projects.` Group `What it
  covers`: `Live services` used of limit and available, `Sandbox projects` used of limit, and
  `Extra blocks` when there are any (`N Studio block · adds 5 live services and 1 sandbox
  project`). Group `Change plan` (or `Choose a plan` with no subscription): three radio rows,
  Starter, Builder and Studio, each with its monthly price and its live-service and
  sandbox-project counts; the current plan carries the stamp `Current plan`. Studio opens an
  `Extra blocks` stepper inside its row: minus, a whole number 0–20, plus, with the note
  `$5.00/month each · adds 5 live services and 1 sandbox project`; the Studio price always
  shows the effective price for its blocks. The checked row is `--hb-cream-2` with a 4 px
  orange left edge; focus draws the ink ring inside the row. A sticky footer under the list
  reads `Selected <tier> [with N extra block(s)] · <price>/month` (with `· <amount> more per
  month` or `· <amount> less per month` when it differs) and holds one action:
  `Upgrade to <tier>`, `Downgrade to <tier>`, `Add N extra block(s)`, `Remove N extra
  block(s)`, `Start <tier>` with no subscription, or `Current plan` disabled when the
  selection matches. Its note: upgrades `Upgrades start now. You pay the prorated difference
  now; charges under $0.70 go on the next bill.`; downgrades `Downgrades start <renew date>.
  You keep your current capacity until then.`; no subscription `You will go to checkout to
  start the plan. Nothing is charged until you pay there.`; restricted `The service plan is
  restricted. The plan cannot be changed right now.` A bad block count prints `Enter a whole
  number from 0 to 20.` by the stepper and restores the last valid value. In `Restricted`
  the picker is disabled. Plan notices never sit on the page; they live in the header
  `Messages` popover.
- Account / Notifications: trail `← Back · Account / Notifications`, title `Notifications`.
  One section `Notification email` shows the saved address masked (first character, then at
  least three `*`, then the domain: `y***@northline.dev`) with the sentence `Platform alerts
  for this account go here. Buyers never see this address.` visible under it, and the actions
  `Change email` and `Remove email`. `Change email` (`Add email` when none) opens an inline
  field labelled `New notification email` with `Save email` and `Cancel`; an invalid address
  shows `Enter a valid email address.` under the field, and a save shows `Saved as
  <masked>.` `Remove email` asks once in place: `Platform alerts will stop.` with `Remove
  email` (rust) and `Keep email`. With no address the section reads `No email set` and
  `Platform alerts are off. Add an email to receive them.` The API returns only the masked
  address; reading it needs `GET /v1/notifications` beside `PUT /v1/notifications`.
- Account / Identity: trail `← Back · Account / Identity`, title `Identity`. Rows:
  `Account ID` with the opaque id and the sentence `The platform operator uses this ID for
  your account.` visible under it; `Sign-in` with `Managed by the platform operator.` and the
  sentence `The console does not list your sign-in methods.` visible under it; `Sign out`
  with `Sign out of the creator console. You will need to sign in again.` and the `Sign out`
  action. The two helper sentences stay visible on the topic pages; they are not behind `?`.

## Header and sheets

- One header on every page: the bird-and-word lockup with `Creator console` under the
  wordmark, the Sandbox / Live env picker directly beside the brand, and the project name,
  `Guide`, `Messages` and account chip on the right.
- The signed-in `Messages` control is mono uppercase like `Guide` and carries a count badge
  when messages exist. It opens a paper popover with each service-plan notice and the
  temporary sign-in notice, or `No messages.` when there are none. It closes on Escape or an
  outside click, and only one top-bar menu is open at a time.
- The env picker button shows the current view with a colour swatch and opens a menu with the
  Sandbox and Live rows, each with a short description and `Current` on the active row.
  Choosing the other row switches the view; choosing the current row only closes the menu,
  as do Escape and an outside click.
- The project name opens the project switch sheet. It lists the creator's projects and offers
  `New project`. It does not rename or archive; those live in Setup > Project.
- The account chip links to the Account index; the account pages are in Account above.
  It is not a sheet.
- A sheet is a cream panel over a charcoal scrim. It has square corners, one primary action,
  and closes with `Close` or Esc. A sheet never carries a trail and never becomes a page.

## Navigation

- Three words, always in the same place: `Sales`, `Offers`, `Setup`. The env picker sits
  beside the brand, and the project name and account chip sit in the header.
- Each word carries one icon, always beside the word, never instead of it.
- No submenus, no settings sections.
- Desktop: a 184 px left rail, the current page an orange block. At 760 and below the same
  three collapse to one scrolling row of tabs under the wordmark, still an orange block.
- Every page opens with its trail and title first in the orange band; no notice, banner or
  header sits above it. Page-level controls (counts, filters, search, primary actions) sit
  on a charcoal deck under the title. Setup's index, Project and Project mode and the four
  Account pages have no deck.
- Every console page except sign-in opens its orange band with one trail that answers
  "where am I" and is the way back. It leads with `← Back` (a button that steps through
  browser history; disabled and a lighter tint when there is no previous page), a centered
  dot, then the trail: `Sales` on Sales, `Offers` on the Offers list, `Offers / <slug>` on
  an offer, `Offers / Plans` on Plans, `Setup` on the Setup index, `Setup / <page>` on a
  Setup section, `Account` on the Account index, and `Account / Plan`, `Account /
  Notifications` or `Account / Identity` on an Account topic. The place (or `Account`) is a
  link in dark ink; the current page is full ink, weight 600; the slash is faint. One level
  only: place (or Account), then page; the rail carries no Back control. An Account topic
  page opened directly with no history sends Back to the Account index.
  Clickable trail words have no permanent underline and show underline on hover and a
  focus ring on keyboard focus. Loading, error, empty and no-project heads show the same
  trail for their page. Sign-in has no trail.
- The trail is not a second navigation. It never lists siblings, and a page that would need a
  second level is doing two jobs.
- A sale opens in place. A `?order=` URL may open the same pane for a support link. A plan
  sheet may be `/offers/plans?plan=starter`, opened over Plans. Neither adds a trail level.
- Dangerous acts sit at the bottom of the object's page or sheet, two-step, with the
  consequence named: archive project, revoke key, remove endpoint, roll back plan,
  deactivate coupon.

## Terms and icons

- One term, one icon, everywhere. The map below is the contract; a term that is not on it
  gets no icon until it is added here.
- An icon never stands alone: it sits beside its word. The narrow rail may stack the icon
  above its word.
- Drawn on a 24 grid, 1.5 stroke, round caps, no fill, `currentColor`. Sizes: 16 in the rail,
  14 in a row or with an action, 12 inline.
- Idle icons draw at 70% ink; the current place draws at full ink. Icons never take the accent
  or a colour of their own.

| Term | Icon | Where |
|---|---|---|
| Sales | receipt | rail |
| Offers | tag | rail |
| Setup | sliders | rail |
| Plan | card | Account row |
| Notifications | bell | Account row |
| Identity | ID badge | Account row |
| Project | folder | Setup row |
| Project mode | swap arrows | Setup row |
| Your service | server | Setup row |
| Server keys | key | Setup row |
| Activity | pulse | Setup row |
| Claim | ticket | sale pane |
| Access | gauge | sale pane |
| Delivery | paper plane | sale pane |
| Buy link | chain | offer pane |
| Copy | two sheets | action |
| Reveal | eye | action |
| Replace | swap arrows | action |
| Remove | minus in a circle | action |
| Revoke | slash in a circle | action |
| History | clock with arrow | action |
| Create | plus | action |
| Filter | funnel | list action |

- The icons above are a first sheet; they may be redrawn before implementation. The map is
  the part that must not drift.

## Interaction rules

- Expand in place. Nothing that a person checks moves them off the list.
- One action per state: `awaiting payment` offers `Resend paid notice`; `confirming` offers
  nothing but wait; `code issued` offers `Reveal code`; `failed` and `needs support` offer
  `Contact support`; `in use` offers `Contact support` for a lost code and nothing else.
- Copy and reveal are the only two-step actions, because both are destructive to repeat.
- Each page has at most one pane, and the pane holds the live object a person acts on: the
  sale on Sales, the buy link on an Offer. A page with nothing live (Setup) has none. A sheet
  is not a pane.
- No dashboard, no KPI cards, no empty chart.
- Explanatory sentences are quiet. Hide each one by default behind a small
  orange `?` on the text it explains. NOTICE, status, errors, and archive and
  consequence warnings stay visible. The two Account helper sentences stay
  visible on their topic pages. The one interaction rule for every quiet
  `?`, desktop and mobile, is in [`explanations.md`](explanations.md).

## Pane placement

- The pane never floats free of its object. On Sales it sits inside the opened row; on an
  Offer it sits beside the offer.
- Everything that is true of exactly one order (payment, fulfilment, claim, access, delivery,
  source) sits in that order's pane, not on a page.
- On a narrow screen the pane comes first, then the object it belongs to.

## Not designed

- Operator surfaces: N/A, internal.
- Tenant provisioning and identity linking: N/A, the operator does it.
- Sign-up and account settings beyond the notification email: N/A, the operator provisions the
  creator and links identities to it.

## Open

- Locked by the owner on 2026-12-10, re-locked on 2026-12-11 to the approved function map,
  then re-locked on 2026-12-12 to the verified-email creator accounts, the SDK section of the
  Your service guide and the flat header band (`<!-- design:locked:ce9ebd4 2026-12-12 -->`).
- Re-locked again on 2026-12-13 to the shape-only ink app icon and the header bird-and-word
  lockup (`<!-- design:locked:169c16f 2026-12-13 -->`).
- Re-locked again on 2026-12-14 to remove the fee breakdown card from the offer page
  (`<!-- design:locked:7245803 2026-12-14 -->`).
- Re-locked again on 2026-12-15 to remove the Payments setup page and provider
  connections (`<!-- design:locked:dc97995 2026-12-15 -->`).
- Re-locked again on 2026-12-16 to add the offer API section with item
  integration links and the external payment code on the claim-code and
  off-platform sale sheets (`<!-- design:locked:6fea838 2026-12-16 -->`).
- Re-locked again on 2026-12-16 to align the offer and sales mocks with those
  surfaces (`<!-- design:locked:0ef2cae 2026-12-16 -->`).
- Re-locked again on 2026-12-16 to match Setup's creator endpoint URL wording,
  project service list and public-guide links, and the structured offer option
  row editors (`<!-- design:locked:cfbfbd0 2026-12-16 -->`).
- Re-locked again on 2026-12-16 to enter project services as paths on the
  fixed Creator endpoint origin, with the base origin beside the Path field and
  a preview of the composed URL (`<!-- design:locked:f5dc33b 2026-12-16 -->`).
- Re-locked again on 2026-12-16 to name the sale pane's Open offer and Open buy
  page shortcuts (`<!-- design:locked:9ac3726 2026-12-16 -->`).
- Re-locked again on 2026-12-16 to make the project's one HTTPS checkout page
  in Setup → Project shared by every offer in that project
  (`<!-- design:locked:fcad016 2026-12-16 -->`).
- Re-locked again on 2026-12-17 to the readability pass: 1200 px frame, 13 px type floor,
  notice above the band, dark control deck, and the rail as a top tab bar below 760
  (`<!-- design:locked:f9bbb46 2026-12-17 -->`).
- Re-locked again on 2026-12-18 to restore the header bird-and-word lockup from the 2026-12-13
  design pass at the readability pass's fixed px scale
  (`<!-- design:locked:73d1011 2026-12-18 -->`).
- Re-locked again on 2026-12-19 to let the offer editor pick any plan version in the
  project and cap the confirm's named offers at five plus `+N more`
  (`<!-- design:locked:01767c0 2026-12-19 -->`).
- Re-locked again on 2026-12-19 to move the console's Back control from the rail into the
  offer page's title-band trail, ahead of `Offers / <slug>`
  (`<!-- design:locked:5c46dc2 2026-12-19 -->`).
- Re-locked again on 2026-12-19 to put a static orange square brand with the `Creator console`
  subline beside the Sandbox / Live env picker menu, with plain project name and `Guide`
  controls (`<!-- design:locked:2c71377 2026-12-19 -->`).
- Re-locked again on 2026-12-19 to restore the header bird-and-word lockup from `app-icon.svg`
  with the `Creator console` subline, Sandbox / Live env picker, plain project name and
  `Guide` (`<!-- design:locked:cbc0420 2026-12-19 -->`).
- Quiet console explanations were approved on 2026-12-19: hide each explanatory
  sentence behind a small orange `?`. See [`explanations.md`](explanations.md)
  (`<!-- design:locked:1f6cab9 2026-12-19 -->`).
- Re-locked again on 2026-12-20 to move the offer edit, new offer wizard, and
  coupon sheet from the pill HelpToggle to the quiet `?`
  (`<!-- design:locked:a8c6e58 2026-12-20 -->`).
- Re-locked again on 2026-12-20 to put the `← Back` trail on every console page except
  sign-in, as `Sales`, `Offers`, `Offers / <slug>`, `Offers / Plans`, `Setup` and
  `Setup / <page>` (`<!-- design:locked:98839b6 2026-12-20 -->`).
- Re-locked again on 2026-12-20 to the compact sign-in card with the decorative world-map
  graphic, without the band title, mono card label, default copy or side block lists
  (`<!-- design:locked:5faa124 2026-12-20 -->`).
- Re-locked again on 2026-12-21 to open every console page with its trail and title first,
  move service-plan and sign-in notices into the top-bar Messages popover, and move the
  project status and mode switch from the header to Setup / Project mode
  (`<!-- design:locked:fc13502 2026-12-21 -->`).
- Re-locked again on 2026-12-21 to turn the account sheet into the Account pages: the header
  account chip opens an index with a Summary of each topic's state and three topic pages,
  Account / Plan, Account / Notifications and Account / Identity, each with its own trail
  back to Account; the chip is the only current marker on those pages. The trail's current
  crumb is full ink. Plan facts, the plan picker with a Studio extra-block stepper and a
  sticky footer, the masked notification email with inline change, remove and validation,
  and the two helper sentences shown on the Notifications and Identity pages replace the
  sheet. Account adds three terms and icons: Plan (card), Notifications (bell), Identity (ID
  badge) (`<!-- design:locked:PENDING 2026-12-21 -->`).
- Structure A stands: project status lives on the Setup / Project mode page, not in the header.
  B (a project page first) is dropped.
- The pages are drawn in the v3.1 rally style and reviewed at 1440, 700 and 390: Sign in, Sales,
  Offers, Offer, Plans, Setup, Project, Project mode, Your service, Server keys, Activity,
  Account, Account / Plan, Account / Notifications, Account / Identity.
- The icons are a first sheet and may be redrawn before implementation; the term map is
  fixed.
- Create and edit sheets (new offer, issue key, rename, coupon) are named and drawn as the
  sheet part; a future page uses the same part.
- Change this file only by re-running the design task and overwriting the lock marker.
