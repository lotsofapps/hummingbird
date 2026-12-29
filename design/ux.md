<!-- design:locked:deeb850 2026-12-24 type=visual-design -->
# Hummingbird UX (v1)

Status: locked 2026-12-10. Re-locked 2026-12-11 to the owner-approved function map
(approved 2026-12-11), then re-locked 2026-12-12 to the
verified-email creator accounts (owner decision 2026-12-10), the SDK section of the
Your service guide (owner decision 2026-12-12) and the flat header band (owner decision
2026-12-12). Re-locked 2026-12-22 to split Setup / Project and Setup / Your service into an
index and topic pages, like Account. Re-locked 2026-12-22 to make the offer Name
the editable slug with an optional Display name, list one option per plan in the
offer editor, and put every quiet `?` on the label line. The owner approved the three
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
  only kit tokens. Its map trace loops every 8 s, passes overlap slightly and exchange dots
  are staggered so the motion stays continuous, and it keeps animating when reduced motion
  is requested (owner decision 2026-12-24). The graphic is decorative and hidden from
  assistive technology, but this is motion a reduced-motion request would normally stop.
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
  plan it reads, the endpoint and display facts. The offer title, list row and link text
  are the item slug (Name); the edit sheet edits Name as the slug, unique in the project,
  and offers an optional Display name whose hint says a blank value shows Name to buyers.
  Console lists, confirm dialogs, Sales and the buyer page show the Display name when set
  and the slug when blank. It opens with the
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
  integration links. **New integration link** opens a sheet that creates one link and shows
  the complete callable request once: `POST`, the real link URL, the header
  `Content-Type: application/json` (no API token or Authorization header) and the JSON body
  with a fresh `idempotency_key` and the offer's `amount_minor` price when known; optional
  `payment_code` and `channel` are marked optional with placeholder examples. It offers
  `Copy curl` and `Copy link`, and a plain note that the link is shown once, is scoped to
  this item and can be revoked. Each link row shows its short id, created or revoked date,
  and `Revoke` until revoked. The link is a capability for this item, not an API token.
- **Issue claim code** ("Sold elsewhere?") is a sheet from the offer. It takes optional
  payment code (the other platform's transaction or receipt number), channel and amount. The
  issued code is shown once with `Copy` and states the payment code it is bound to.
- **Plans** is its own page under Offers, one row per plan with its live version, live price
  and the count of offers that use it.
  - A plan has one active version. Every offer points to one plan version. The offer editor
    shows one option per plan in the project: the offer's own version for its current plan,
    so an older pinned version stays selected, and the plan's current version for every other
    plan; the chosen option shows that version's price and quota, and the confirm flow stays
    when the chosen version differs from the offer's version.
  - A project may name one HTTPS checkout page in Setup → Project. Every offer in the
    project uses it; when it is not set, the platform purchase page is used.
  - Adding a version or rolling back moves every offer using the plan.
  - Before it applies, a loud confirm names how many offers move, up to five of their names
    (then `+N more`) and the new price. A plan opens as a sheet over Plans, so the trail stays
    `← Back · Offers / Plans`.

## Setup

- A short index of five small pages, one question each, each with its state in plain words:
  `Project`, `Project mode`, `Your service`, `API tokens`, `Activity`. No tables, no routes on
  the index.
- Every page under Setup opens with the trail `← Back · Setup / <page>` above its title
  (the Setup index with `← Back · Setup`, a Project or Your service topic with
  `← Back · Setup / Project / <Topic>` or `← Back · Setup / Your service / <Topic>`); the
  trail is the way back.
- Project is an index, like Account: trail `← Back · Setup / Project`, title `Project`, a
  two-column list (`Topic`, `Summary`) with one row per topic, its icon and its state in plain
  words. Each row opens its topic page. Routes: `/setup/project`, `/setup/project/name`,
  `/setup/project/payment`, `/setup/project/offer-options`, `/setup/project/archive`. Each
  topic page opens with the trail `← Back · Setup / Project / <Topic>` and the topic as its
  title, band then paper with no deck.
  - Index summaries: Name (`<name> · buyers see <buyer-facing name>`), Payment
    (`Sandbox: <paths> · Live: <paths>`), Offer options (`N currencies · N units · N validity
    presets · N operation names`, each count in its singular form when it is one: `1
    currency`, `1 unit`, `1 validity preset`, `1 operation name`), Archive (`Sandbox`,
    `Live` or `Archived`).
  - Name (`/name`): rows `Name` and `Buyer-facing name`, each with its quiet `?`, its value in
    bold and one action, `Rename` or `Change name` (`Add name` when empty). An empty
    buyer-facing name reads `Not set`. The action opens the field in place on the row with
    `Save name` and `Cancel`; focus lands in the field. An empty project name prints `Enter a
    name.` in rust under the field and marks it invalid. A valid save returns to the read view
    with the new value, `Saved.` under it, and the index summary updated. A failed save keeps
    the form open and prints an error note: `Could not save` / `Request failed`.
  - Payment (`/payment`): the read view opens with the read-only `Payment paths` summary and
    its quiet `?`, then one row per mode, `Sandbox` and `Live`, each with its paths
    (`Payment paths: Provider checkout · Direct sale`), the checkout URL when set
    (`Checkout URL: <url>`, or `Checkout URL: Not set` when Provider checkout is on with no
    URL), and `Edit sandbox config` or `Edit live config`. A mode with no path reads
    `Not chosen`. The action opens the mode's checkboxes in place: `Provider checkout.` and
    `Direct sale.`, each with its quiet `?`, and the mode heading carries the delivery note
    behind its own `?`. The `Checkout URL` field, with its `?`, appears only when Provider
    checkout is ticked. A URL that is not HTTPS with no credentials prints `Enter an HTTPS URL
    with no credentials.` in rust under the field and marks it invalid. `Save sandbox config`
    or `Save live config` returns to the read view with `Saved.` and the updated index
    summary. While the project is archived the action is disabled and the row says `The
    project is archived.`
  - Offer options (`/offer-options`): the four lists — `Currencies`, `Units`, `Validity
    presets`, `Operation names` — under the quiet `?` note `Lists`. Each list shows one value
    per row with its descriptor on the right (`three-letter code`, `unit`, `access length`,
    `operation`), and an `Edit` row holds `Edit offer options`. The action turns each list
    into its editor in place: one input per row with `Remove`, an `Add` link under each list
    (`Add currency`, `Add unit`, `Add validity preset`, `Add operation name`), the list label
    with its own `?`, and a preview beside each validity row. The first problem in each list
    prints under it in a box with an orange left edge and marks its rows invalid; an empty
    list shows a dashed empty note (`No units yet. Add one to let plans and offers use it.`).
    `Save offer options` returns to the read view with `Saved.` and the updated index summary.
    A failed save keeps the editor open with `Could not save` / `Request failed`. While the
    project is archived the action is disabled and the row says `The project is archived.`
  - Archive (`/archive`): a danger block with the heading `Archive project` in rust and the
    sentence `This stops selling the service. Buyers can no longer open the project or its
    offers.` The action `Archive project` is ink with a rust underline and asks once in place:
    `Archiving <name> stops selling its offers. You can unarchive it later from this page.`,
    `Archive <name>` and `Keep project`. After the confirm the page flips to
    `Unarchive project`, which asks once in place: `Unarchiving <name> returns it to Sandbox.
    It will not sell until you go live again.`, `Unarchive <name>` and `Keep archived`. A
    failed save prints `Could not save` / `Request failed` inside the danger block. Project
    status and the `Go live` control are not on these pages; they stay on Project mode.
- Project mode: the project status badge (Sandbox, Live or Archived), the on-sale line
  (`On sale` or `Not selling — <reason>` with a `Settings` link), a paused notice when selling
  is paused, and the project mode switch. In Sandbox status, `Go live` promotes directly and
  is disabled with its reason and a plan link when blocked. In Live status, `Switch to
  sandbox` opens the selling-offers confirm and alarm dialogs. An archived project has no
  switch.
- Your service is an index, like Account and Project: trail `← Back · Setup / Your service`,
  title `Your service`, a two-column list (`Topic`, `Summary`) with three rows: `Endpoint`
  (`<url> · N offers use it`, or `1 offer uses it`, or `No endpoint yet`), `Services` (`N
  services · N linked offers`, with `1 service` and `1 linked offer` when it is one, or `No
  services yet`) and `Guide` (`Base URL and auth, endpoint contract, paid notice`). Routes: `/setup/your-service`, `/setup/your-service/endpoint`,
  `/setup/your-service/services`, `/setup/your-service/guide`. Each topic page opens with the
  trail `← Back · Setup / Your service / <Topic>` and the topic as its title, band then paper
  with no deck.
  - Endpoint (`/endpoint`): the `Creator endpoint URL` row, with its quiet `?`, shows the URL
    in bold with `Test`, `Replace` and `Remove`, and the visible actions sentence `Saving asks
    your service for availability first and writes nothing when it does not answer. Test
    checks the availability route and each checkout URL with the saved service secret and
    reports what each one says. Remove is refused while an offer still names this endpoint,
    and the page says which offer.` `Test` keeps its label while it runs (disabled,
    `aria-busy="true"`). It makes one check per platform call: availability in the project's
    mode (`live` when the project is live, `sandbox` otherwise), then each checkout URL of a
    mode with Provider checkout on, sandbox before live; each checkout URL is called as a
    buyer handoff with fixed probe values. Each check prints its own note under the URL, above
    the actions: a done note when it passes, an error note when it fails. The label names the
    check and its state: `Availability · live · Passed` or `Availability · live · Failed` (the
    mode word is `sandbox` or `live`), `Sandbox checkout URL · Passed`, `Live checkout URL ·
    Passed`, or `Sandbox checkout URL · Failed` / `Live checkout URL · Failed`. The message
    under the label is bold, for example `The service answered available.`, `The sandbox
    checkout page accepted the handoff parameters and opened checkout for a test order.`,
    `The sandbox checkout page did not accept the handoff parameters (status 400).`, `Service
    secret rejected (401).` or `The live checkout URL returned status 404.` A
    diagnosis follows in regular weight and the service's own words in italic as `Service
    said: “…”`. When the request returns no checks, one error note prints without a label:
    `Failed · <status> · <message>` or `Failed · the platform did not answer`. `Replace` opens
    the `URL` field in place with the read-only `Service secret`
    field (`Secret stored — write-only`), the note `Saving a new URL keeps the stored service
    secret.` and `Save endpoint` / `Cancel`. An empty URL prints `Enter an endpoint URL.`; a
    URL that is not HTTPS without credentials prints `Creator endpoint must be HTTPS without
    credentials.` A valid save returns to the read view with `Saved.` under the URL and the
    `Changed` time follows. A failed save keeps the form open and prints `Could not save the
    endpoint` / `creator endpoint did not answer`. `Remove` asks once in place: `Remove <url>
    from <name>?` with `Remove endpoint` (rust) and `Keep endpoint`; while an offer names the
    endpoint, removal is refused in place on the row: the confirm closes and one error note
    under the actions reads `Could not remove the endpoint` / `an item still names this
    endpoint: <names>`. With no endpoint the row reads `No endpoint yet` with `Add
    endpoint`; `Add endpoint` opens the URL field with the read-only Service secret field
    reading `Generated by Hummingbird · stored write-only`, the note `Generate creates the
    endpoint and its service secret. The secret is shown once. Copy it now — it will not be
    shown again.` and `Generate` / `Cancel`. The `Service secret` row, with its quiet `?`,
    reads `Stored — write-only` with `Regenerate` and the visible note `Regenerate replaces it
    in place; the old secret stops working at once.` `Regenerate` asks once in place:
    `Regenerate the service secret?` with `Regenerate secret` (rust) and `Keep secret`. After
    the confirm the new secret shows in a charcoal pane in the row, never in a sheet, with
    `Set it in your service as HUMMINGBIRD_SERVICE_SECRET. Hummingbird sends this secret as
    Authorization: Bearer when it calls your service. Your service checks it. It is not your
    API token.`, `Copy` (changes to `Copied`), `Copy env line` and `Close`. `Used by` lists the offers (`<names> · N
    offers`, `1 offer`, or `No offer uses this endpoint yet.`); `Changed` shows the time and
    `by you`, or
    `—`. While the project is archived, `Test` stays available; `Replace`, `Remove` and
    `Regenerate` are disabled and the rows print `The project is archived.` as a quiet hint.
  - Services (`/services`): each service is a row under the quiet `?` note `Picked by
    offers`: its full URL in bold, its linked offers (`1 linked offer`, `no linked offers`),
    and `Edit` and `Remove`. The Add row holds `Add service` and the visible note `Removal is
    blocked while offers use a service.` `Edit` opens `Name` and `Path` in place on the row,
    each with its quiet `?`; Path sits beside the read-only endpoint base and `Full URL`
    previews the composed link, updating as the path is typed. `Add service` opens a `New
    service` row with the same fields, `Add service` and `Cancel`. An empty name prints `Name
    the service.`; a path that does not start with `/` prints `Path must start with /.` A
    save returns the row to the read view with `Saved.` under it, the index summary updated,
    and focus on the saved row's `Edit`. `Remove` asks once in place: `Remove <name> from
    <project>?` with `Remove service` (rust) and `Keep service`; while offers use the
    service, removal is refused in place on the row: the confirm closes and one error note
    under the actions reads `Could not remove the service` / `1 offer uses this service.
    Archive that offer first.` or `N offers use this service. Archive those offers first.`
    With no services the page reads `No services yet.
    Add the services offers can pick from.` With no endpoint, `Add service` prints `Set the
    Creator endpoint URL first, then add a service.` While the project is archived `Edit`,
    `Remove` and `Add service` are disabled and the rows say `The project is archived.` A
    failed save keeps the form open and prints `Could not save` / `Request failed`. Offers
    and items pick one and store its URL, and editing or removing a service or changing the
    endpoint never changes what an offer already saved.
  - Guide (`/guide`): the public guide links on their own page under the quiet `?` note
    `Public guide`: `Base URL and auth`, `Endpoint contract`, `Paid notice`, `Public guide`,
    `Markdown` and `llms.txt`. The long guide does not live on the page.
- API tokens (`/setup/api-tokens`): token id, created time and state, with `Issue token` and
  `Revoke`, and a plain statement that the token goes in the service's
  `HUMMINGBIRD_API_TOKEN`. The quiet `?` on `Where it goes` says `set it in your service; your
  service sends it to the platform. It is not the service secret.`, and the row shows
  `HUMMINGBIRD_API_TOKEN` with `Copy env line`. A new token is shown once, in a sheet with
  `Copy`, `Copy env line`, the env var `HUMMINGBIRD_API_TOKEN`, and the help `It is not the
  service secret.`; closing the sheet ends the only view. There is no last-use column and no
  rotate button; two active tokens coexist on purpose.
- Activity: the audit log for the project, with a limit control and one sheet per entry.
- No pane anywhere in Setup: these are settings, not live objects. The service secret
  pane lives inside its row and is not a page pane.

## Account

- The account chip in the header is a link to the Account index. Account is an overlay area,
  not a sheet and not a fourth place: the rail keeps its three words, and on every Account
  page no rail item is current.
- The chip is the only current marker on Account pages: an orange square with an ink inset
  ring. On the index it carries `aria-current="page"`; on a topic page `aria-current="true"`.
- Four small pages, one topic each: the index, Plan, Notifications, Identity. Routes:
  `/account`, `/account/plan`, `/account/notifications`, `/account/identity`. Account pages
  have no charcoal deck and carry no sheet; they open band then paper. Setup / Project and
  Setup / Your service follow the same index-and-topic shape (see Setup).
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
  on a charcoal deck under the title. Setup's index, Project, Project mode, the Project and
  Your service topic pages and the four Account pages have no deck.
- Every console page except sign-in opens its orange band with one trail that answers
  "where am I" and is the way back. It leads with `← Back` (a button that steps through
  browser history; disabled and a lighter tint when there is no previous page), a centered
  dot, then the trail: `Sales` on Sales, `Offers` on the Offers list, `Offers / <slug>` on
  an offer, `Offers / Plans` on Plans, `Setup` on the Setup index, `Setup / <page>` on a
  Setup section, `Setup / Project / <Topic>` on a Project topic page, `Setup / Your service /
  <Topic>` on a Your service topic page, `Account` on the Account index, and `Account / Plan`,
  `Account / Notifications` or `Account / Identity` on an Account topic. The place (or
  `Account`) and each parent page are links in dark ink; the current crumb is full ink, weight
  600; the slash is faint. At most three crumbs: place (or Account), then page, then topic; the
  rail carries no Back control. Crumb words never wrap inside a crumb; a three-crumb trail
  wraps between crumbs on a narrow screen. An Account, Project or Your service topic page
  opened directly with no history sends Back to its index page.
  Clickable trail words have no permanent underline and show underline on hover and a
  focus ring on keyboard focus. Loading, error, empty and no-project heads show the same
  trail for their page. Sign-in has no trail.
- The trail is not a second navigation. It never lists siblings, and a page that would need a
  fourth crumb is doing two jobs.
- A sale opens in place. A `?order=` URL may open the same pane for a support link. A plan
  sheet may be `/offers/plans?plan=starter`, opened over Plans. Neither adds a trail level.
- Dangerous acts sit at the bottom of the object's page or sheet, two-step, with the
  consequence named: archive project, revoke an API token, remove endpoint, roll back plan,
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
| Name | pencil | Project row |
| Payment | banknote | Project row |
| Offer options | list | Project row |
| Archive | archive box | Project row |
| Project mode | swap arrows | Setup row |
| Your service | server | Setup row |
| Endpoint | plug | Service row |
| Guide | open book | Service row |
| API tokens | key | Setup row |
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
  `?`, desktop and mobile, is in [`explanations.md`](explanations.md). The `?` sits on the same line as its
label text, not raised, with its 44 px tap area inside the label row and not
covering inputs, buttons or links; row height does not change. On the
  Project and Your service topic pages the `?` sits on: Name, Buyer-facing name;
  Payment paths, the mode heading, Provider checkout, Direct sale, Checkout URL;
  Lists and each list label; Creator endpoint URL, Service secret, Name, Path;
  Picked by offers (the services note); Public guide. The endpoint actions
  sentence, the regenerate note, the generate note, `Removal is blocked while
  offers use a service.` and every error, done and archive note stay visible.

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
  badge) (`<!-- design:locked:b7d7854 2026-12-21 -->`).
- Re-locked again on 2026-12-22 to split Setup / Project and Setup / Your service into an index
  with topic pages, like Account. Project opens an index of Name, Payment, Offer options and
  Archive; Your service opens an index of Endpoint, Services and Guide. Each topic page edits
  one section in place (fields, checkboxes, the four option lists, the service path row),
  confirms destructive acts in place, and shows `Saved.` or an error note on the row. The
  service secret shows once in a pane inside its row; `Regenerate` confirms in place. Archive
  moves to its own page and the Project pages no longer carry the status row or `Go live`.
  Trails gain a third crumb (`Setup / Project / <Topic>`, `Setup / Your service / <Topic>`)
  and wrap between crumbs. Adds six terms and icons: Name (pencil), Payment (banknote), Offer
  options (list), Archive (archive box), Endpoint (plug) and Guide (open book); Services uses
  the server icon. Adds the quiet `?` marks, the option list editor, the path row and preview,
  the error and done notes, and text-action buttons to `components.css`, and nine kit pages
  (`<!-- design:locked:87ad93b 2026-12-22 -->`).
- Re-locked again on 2026-12-22 to make the offer Name the editable slug with an optional
  Display name defaulting to the slug, show one option per plan in the offer editor using
  the offer's own version for its current plan, and place quiet `?` marks on the label line
  (`<!-- design:locked:60f08a4 2026-12-22 -->`).
- Re-locked again on 2026-12-22 to name the two credentials API token and Service secret:
  Setup → API tokens lives at `/setup/api-tokens`, the issue sheet and show-once panes show
  `HUMMINGBIRD_API_TOKEN` and `HUMMINGBIRD_SERVICE_SECRET` with `Copy env line`, and the help
  notes that each is not the other (`<!-- design:locked:05fe197 2026-12-23 -->`).
- Re-locked again on 2026-12-24 to show the complete integration request in the offer's
  integration link sheet: `POST`, the real link URL, `Content-Type: application/json`, the
  JSON body with the offer's actual values and a fresh `idempotency_key`, optional fields
  marked optional, and `Copy curl` (`<!-- design:locked:de0c264 2026-12-24 -->`).
- Re-locked again on 2026-12-24 so the sign-in world-map graphic keeps animating under
  reduced motion (owner decision 2026-12-24; a deliberate accessibility tradeoff for a
  decorative graphic hidden from assistive technology)
  (`<!-- design:locked:8d67c65 2026-12-24 -->`).
- Re-locked again on 2026-12-24 so the sign-in world-map motion is continuous: an 8 s
  loop, trace passes starting 4 s apart with a slight overlap, exchange dots started evenly
  staggered with no wait before returning (owner decision 2026-12-24)
  (`<!-- design:locked:deeb850 2026-12-24 -->`).
- Structure A stands: project status lives on the Setup / Project mode page, not in the header.
  B (a project page first) is dropped.
- The pages are drawn in the v3.1 rally style and reviewed at 1440, 700 and 390: Sign in, Sales,
  Offers, Offer, Plans, Setup, Project, Project / Name, Project / Payment, Project / Offer
  options, Project / Archive, Project mode, Your service, Your service / Endpoint, Your
  service / Services, Your service / Guide, API tokens, Activity, Account, Account / Plan,
  Account / Notifications, Account / Identity.
- The icons are a first sheet and may be redrawn before implementation; the term map is
  fixed.
- Create and edit sheets (new offer, issue token, rename, coupon) are named and drawn as the
  sheet part; a future page uses the same part.
- Change this file only by re-running the design task and overwriting the lock marker.
