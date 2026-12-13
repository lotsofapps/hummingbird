<!-- design:locked:d350550 2026-12-13 -->

# The creator console: every function, and where it lives

Status: locked 2026-12-12. The owner approved the map on 2026-12-11; it was
locked on 2026-12-12 to the flat header band. It tests the locked UX
(`design/ux.md`, lock `ce9ebd4`) against the code and `docs/spec.md`.

Basis: `apps/dashboard/src/App.tsx`, `route.ts`, `api.ts` and every file under
`apps/dashboard/src/pages/`; `apps/creator-api/src/server.ts`;
`packages/contracts/src/{commerce,offers,reads}.ts`; `docs/spec.md`
(`scope-dashboard`, `scope-claim`, `scope-provider-connection`, `scope-ticket`,
`ac-38`, `ac-39`); `design/ux.md`, `design/README.md`,
`design/design-system.md`; the nine kit pages in `design/`.

How to read the tables. **Frequency** is an estimate from the job, not a
measurement. **Unit** is the smallest thing that can stand alone: a page, a
card, a pane, a sheet, a row, or a part of a row. A fact that is true of exactly
one order is a part of that order's pane, not a function of its own.

---

## 1. The map in one view

```text
HEADER   [ project ▾ ]                                  [ account ▾ ]
         switch sheet: projects, New project            sheet: Notifications, Sign out

SALES  (opens)
├─ head: the page title
├─ band: what is waiting, with Show
├─ controls: stage filter, find a sale
├─ list: one row per sale
│   └─ pane: payment · fulfilment · claim · access · delivery · source
│       ├─ Reveal code            (claim issued)
│       ├─ Resend paid notice     (payment waiting on the creator)
│       ├─ History                (sheet)
│       └─ Contact support
├─ card: the next setup step     (until setup is complete)
└─ action: Record an off-platform sale  (sheet)

OFFERS
├─ index: one row per offer
├─ offer page
│   ├─ pane: the buy link
│   ├─ sheet: buyer preview
│   ├─ fact: plan, its live version and price (links to Plans)
│   ├─ section: coupons, with a sheet for one coupon
│   └─ parts: price, real money, provider, display
└─ Plans  (page: one row per plan)
    └─ sheet: one plan, its operation costs, items, versions and version-change confirm

SETUP
├─ index: five rows, one question each
├─ Project      name, buyer-facing name, offer options, rename, archive
├─ Your service endpoint, items using it, replace/remove, integration guide
├─ Payments     provider connections, attach, rotate, retire
├─ Server keys  list, issue, revoke
└─ Activity     project audit log
```

The whole console is four kinds of surface: three places, one header, and
sheets that belong to a single object. There is no dashboard.

---

## 2. Function inventory

Grouped by where the function should live. The **Today** column names the
current code or kit surface, so a reader can find it.

### Header and account

| ID | Function | The job the creator does | How often | Today | Right unit |
|---|---|---|---|---|---|
| H1 | Switch project | Work on a different service | Daily | `ProjectSwitcher` dialog, `App.tsx` | Sheet from the header chip |
| H2 | Create project | Start a new service | Once per service | `ProjectSwitcher` dialog | Sheet from the switch sheet |
| H3 | Notification email | Choose where platform alerts go | Once, then rarely | `AlertsPage` form; rail link to `/shop` | Account sheet |
| H4 | Sign out | Leave the console | Rare | Account menu, rail foot | Account menu row |

### Sales

| ID | Function | The job the creator does | How often | Today | Right unit |
|---|---|---|---|---|---|
| S1 | Check the day | See what needs attention and what sold | Several times a day | `SalesPage` needs band and list | The Sales page |
| S2 | Triage what is waiting | See what is stuck and open it | Daily | `TodayPage` pending warning; locked `.needs` | Band above the list |
| S3 | Read the sale list | Scan what happened, newest first | Daily | `SalesPage` ledger; `TodayPage` recent table | Page list |
| S4 | Narrow the list | Filter by stage, find one sale | Several times a week | None; `SalesPage` is unsearched | Two list controls |
| S5 | Inspect a sale | Read everything true of one order | Daily when selling | `SaleInspector` in `SalesPage` | Pane inside the row |
| S6 | Reveal the claim code | Give a buyer the code they lost | Rare | `ClaimsPage` Reveal | Pane action |
| S7 | Resend the paid notice | Record a payment the platform has not seen | Rare | API only: `api.paidNotice`; no UI | Pane action, pending state only |
| S8 | Open the sale's history | Prove what happened to one order | Rare | Kit only; `AuditPage` is project-wide | Sheet from the pane |
| S9 | Contact support about a sale | Hand one stuck order to a person | Rare | `SaleInspector` Contact support | Pane action |
| S10 | Record an off-platform sale | Mint a link for a buyer paid elsewhere | Rare | API only: `POST /v1/tickets` | Sheet from Sales |
| S11 | See the next setup step | Know what still blocks the first sale | Once | `FirstRun` block on `PlansPage` | Card on Sales |

### Offers

| ID | Function | The job the creator does | How often | Today | Right unit |
|---|---|---|---|---|---|
| O1 | Read the offers index | See what is for sale and its state | Weekly | `ItemsPage` index | Page list |
| O2 | Read an offer | Check one offer's price, provider and state | Weekly | `ItemsPage` offer detail | Page |
| O3 | Create an offer | Put a price and a product together | Monthly | `OfferWizard` | Sheet, three steps |
| O4 | Edit an offer | Change its product, provider, endpoint or display | Monthly | `ItemForm` | The offer page in edit |
| O5 | Publish a draft | Make the offer buyable | Once per offer | `publishItem` action | Page action |
| O6 | Duplicate an offer | Start a variant without retyping | Rare | Offer detail Duplicate | Page action, with confirm |
| O7 | Copy the buy link | Share the one link every buyer uses | Weekly | Offer detail Copy link / Copy buy link | Pane |
| O8 | Preview the buyer page | See what the buyer will see | Occasional | Buyer preview in `ItemsPage` | Sheet |
| O9 | Read metadata from the service | Fill display fields from the product ref | Occasional | `itemMetadataPreview` / Read from endpoint | Form action |
| O11 | Browse Plans | See the project's prices and versions | Monthly | `PlansPage` index | Page list under Offers |
| O12 | Read a plan | Check price, operation costs, checkout page, items and versions | Monthly | `PlansPage` detail | Sheet over Plans |
| O13 | Create a plan | Add a reusable price, and optionally its checkout page | Occasional | `PlanForm` | Sheet |
| O14 | Add a plan version | Change a price or checkout page; every offer using the plan moves to it | Occasional | `addPlanVersion` | Action in the plan sheet, with confirm |
| O15 | Roll back a plan | Make an older version current for every offer using the plan | Rare | `rollbackPlan` | Action in the plan sheet, with confirm |
| O16 | Configure offer options | Set the currencies, units and operation names | Once per project | Offer options page under Offers | Section in Setup > Project |
| O17 | Read an offer's coupons | See the codes for this item | Occasional | `CouponsPage` list | Section on the offer |
| O18 | Create, edit or deactivate a coupon | Change the price for a set of buyers | Occasional | `CouponForm` | Sheet from the coupon section |

### Setup

| ID | Function | The job the creator does | How often | Today | Right unit |
|---|---|---|---|---|---|
| P1 | Read the Setup index | Find the one setting to change | Weekly | Locked `setup.html`; code has no Setup place | Page list of five rows |
| P2 | Read the project identity | Check the name and buyer-facing name | Once | `ProjectSwitcher`; profile route has no UI | Page section |
| P3 | Rename the project | Fix the internal name | Rare | `ProjectSwitcher` | Page action |
| P4 | Archive the project | Stop selling this service | Once | `ProjectSwitcher` | Page action, at the bottom, two-step |
| P5 | Read the service endpoint | See which host the service uses | Setup | `ConnectionsPage`; `ProjectSettingsPage` | Page section |
| P6 | Add or replace the endpoint | Point the project at the service | Rare | `ConnectionsPage`; `ProjectSettingsPage` | Sheet |
| P7 | Remove the endpoint | Stop using an endpoint | Rare | `ConnectionsPage` | Row action, refused while items use it |
| P8 | Read the integration guide | Learn the three calls and copy values | Once | `ProjectSettingsPage` | Page section on Your service |
| P9 | Read provider connections | See which provider accounts are attached | Setup | `ConnectionsPage` | Page section |
| P10 | Attach a provider | Connect a Stripe, Paddle or PayPal account | Once per provider | `ConnectionsPage` | Sheet |
| P11 | Rotate a provider connection | Replace a connection without breaking sales | Rare | `ConnectionsPage` change details | Sheet with the four steps |
| P12 | Retire a provider connection | Stop using an old connection | Rare | `ConnectionsPage` Retire | Row action, refused while items use it |
| P13 | Read server keys | See the keys the service calls with | Setup | `ProjectSettingsPage` creator API keys | Page section |
| P14 | Issue a key | Give the service a new key | Rare | Issue key | Sheet, key shown once |
| P15 | Revoke a key | Stop a key from working | Rare | Revoke | Row action, with confirm |
| P16 | Read the activity log | Find who changed what, and when | Rare | `AuditPage` | Page |

**Not console functions.** The buyer item page, checkout, purchase status,
ticket page and recovery pages are the buyer's path. Operator requests
(`/operator/requests`), tenant provisioning and entitlement revoke are operator
surfaces. They stay out of this map.

---

## 3. Grain test

One line per entry: why it is that unit and not smaller or larger.

| ID | Why this unit |
|---|---|
| H1 | A project is a scope, not a screen; switching is a header act. |
| H2 | One field and one confirm; a sheet, because there is no project to show yet. |
| H3 | One address for the whole account; a sheet, not a project page. |
| H4 | One row in the account menu; it does not need a page. |
| S1 | One line read before anything else; it belongs to the Sales head, not a page. |
| S2 | A count and a filter; a band above the list, not a destination. |
| S3 | A page lists one object type: sales. |
| S4 | Two controls on the list; filtering is not a place. |
| S5 | Everything true of one order; a pane inside the row, never a page of its own. |
| S6 | One audited action on one claim; a text action in the pane. |
| S7 | One rare write on one order; a confirmed action in the pane. |
| S8 | A filtered slice of audit rows; a sheet, because it is one order's history. |
| S9 | A handoff, not a workflow; an action in the pane. |
| S10 | A write that creates a sale; a sheet from Sales, because that is where the sale will appear. |
| S11 | One next step; a card, because it is guidance, not an object. |
| O1 | A page lists one object type: offers. |
| O2 | Everything true of one offer; a page, because it has its own URL and state. |
| O3 | A short write flow with no object yet; a sheet, not a page. |
| O4 | Edits one offer; the offer page in edit, not a second page. |
| O5 | One state change on one offer; a page action. |
| O6 | A copy of one offer; a page action, with confirm because it creates a new object. |
| O7 | One live link; a pane, and the only live thing on the offer page. |
| O8 | A read-only view of the buyer's page; a sheet, because it is a preview, not the offer. |
| O9 | One read from the service; an action in the form. |
| O11 | A page lists one object type: plans. |
| O12 | A plan is a short record with versions; a sheet over Plans, so the trail stays one level. |
| O13 | Creates one plan; a sheet. |
| O14 | Adds a live version to one plan; every offer using it moves. An action in the plan sheet, with a confirm that names the offers and the new price. |
| O15 | Moves the plan's live version; every offer using it moves. An action in the plan sheet, with the same confirm. |
| O16 | Project vocabulary; a section in Setup > Project, because the plan editor reads it. |
| O17 | Coupons are item-scoped; a section on the offer, not a page. |
| O18 | One coupon write; a sheet from the coupon section. |
| P1 | A page lists pages, not objects; five rows, one question each. |
| P2 | Two names on one project; a page section. |
| P3 | One field on one project; a page action. |
| P4 | A destructive one-time act; a page action at the bottom, two-step. |
| P5 | One endpoint per project; a page section. |
| P6 | One endpoint write; a sheet, because the bearer is the server key. |
| P7 | One row action; refused while an item still names it. |
| P8 | A read-only guide; a page section, because the creator copies from it. |
| P9 | A list of provider connections; a page section. |
| P10 | One connection write; a sheet, because the checkout URL is part of the row. |
| P11 | A new row plus a repoint; a sheet with the four steps, never a rotate button. |
| P12 | One row action; refused while an item still names it. |
| P13 | A list of keys; a page section. |
| P14 | One key shown once; a sheet with Copy. |
| P15 | One row action, destructive; confirm. |
| P16 | A page lists one object type: audit rows. |

**The grain rules this table applies.**

1. A page lists one object type. Sales lists sales. Offers lists offers. Plans
   lists plans. Setup lists pages. Activity lists audit rows.
2. A pane holds everything true of exactly one order. Payment, fulfilment,
   claim, access, delivery and source are parts of the pane, not six functions.
3. A sheet is a short write or a preview that has no identity of its own. The
   new offer, one coupon, one plan, one key, one project switch.
4. A row part is a fact that is not separately actionable: a buyer reference, a
   stage word, a budget line, a copy button.
5. If a unit needs a second trail level, it is doing two jobs. A plan opened
   from Plans is a sheet for that reason.

---

## 4. Journeys

### 4.1 First login, new creator

Assumes a platform operator has provisioned the tenant and linked the identity.
Without that, sign-in already answers "no creator access".

1. Sign in through an enabled provider. The console asks `/auth/me`.
2. No project exists. **Sales still opens.** The page shows a one-field card:
   name the project (H2), not a project gate.
3. The project chip fills (H1). The first-run card (S11) shows the first
   incomplete step, not four forms at once.
4. **Your service**: add the endpoint (P6); the server key is its bearer. Read the
   integration guide (P8) and make the first call.
5. **Payments**: attach a provider connection (P10) with its checkout URL. No
   account reference or provider secret is stored. A plan may later name its own
   checkout page, which wins over this one for the offers using it.
6. **Offers > Plans**: set offer options if the defaults do not fit (O16), then
   create a plan (O13), or let the offer wizard create one.
7. **Offers**: create the first offer (O3), read metadata (O9), publish (O5),
   copy the buy link (O7).
8. Return to **Sales**. The card now names the last step, "Share your buy link",
   and disappears after the first sale.

The first 30 seconds answer one question: "What is the one thing I do next?"
They do not show a tour, a dashboard or four empty panels.

Current mismatch: `FirstRun` marks the endpoint and provider steps
`owner="operator"`. `scope-provider-connection` and `scope-dashboard` make both
creator self-service. The copy must say "you", and the steps must link to the
two Setup pages.

### 4.2 First sale to fulfil

1. The buyer pays on the creator's hosted checkout page: the plan's own page when
   it names one, else the provider connection's. The creator's service
   calls the paid notice, or a signed provider event arrives.
2. **Sales** is already open. The sale appears at the top of the list (S3) as
   `confirming` while the platform confirms the reservation; the band counts it
   as `we are retrying` (S2).
3. Open the row (S5). The pane shows payment verified, fulfilment
   `pending_confirmation`, and the delivery attempt.
4. **There is no creator fulfil action.** The platform confirms and retries.
   The correct screen says so in plain words. A timeout keeps the sale pending;
   it never asks the creator for a support override.
5. On success the claim is issued and delivery is recorded. The pane now shows
   the claim state, the access budget and the delivery time. The creator does
   nothing unless the buyer asks for the code.
6. If the amount or currency does not match, or the order reaches
   `resolution_required`, the pane offers Contact support (S9).

This journey is the reason "fulfil" must not be a button. The creator watches;
the platform works.

### 4.3 A resend after a lost code

This is the journey the kit gets wrong. There is no code reissue in the product.

1. The buyer says they lost the code. Open **Sales** (S1), narrow the list (S4)
   by order id or buyer reference, and open the sale (S5).
2. If the claim is `issued`, choose **Reveal code** (S6). The API returns the
   decrypted code once, with `no-store`, and appends one audit row. Closing the
   pane removes it from the page. Send it through the creator's own channel.
3. If the claim is `redeemed`, the code is burned. The access secret was shown
   only at redemption and cannot be recovered. Purchase recovery can issue a
   replacement handle only for an unredeemed claim. The creator can only
   Contact support (S9).
4. If the sale is off-platform and the ticket link is lost, there is no
   reissue. `out-n17` is explicit. The mint sheet (S10) must say this before
   the creator sends the link.
5. "Resend" is not a code action. The only resend in the product is the
   **paid notice** (S7), and it applies to an order waiting for payment
   confirmation, not to a claim.

Locked UX says "Reissue it if the buyer lost the code" (`design/ux.md`) and
draws `Reissue code` (`design/components.html`). The spec says the creator
reads claim state and a reveal returns the code once in that response
(`scope-claim`, `ac-39`). Reveal is the real function. Reissue does not exist.

### 4.4 Creating an offer

1. **Offers** (O1) → **New offer** (O3). A three-step sheet.
2. **Price**: name, price and currency, quota and unit, validity, operation
   costs, and optionally the plan's own HTTPS checkout page. The few-choice
   values come from offer options (O16). The creator may
   instead pick an existing plan (O11, O12); the offer then reads that plan's
   live version and price, and links to the plan.
3. **Service**: provider account (P10 if none), product reference, endpoint
   (P6 if none), Read metadata (O9), display name, description, image.
4. **Review**: the real-money line (buyer pays, provider keeps, you receive),
   the buyer preview (O8), then Create and publish (O5).
5. Copy the buy link (O7) and share it.
6. Later, a price or checkout page change is a new version of the plan (O14) or a
   rollback (O15). The plan has one live version, and that version moves every
   offer using the plan; there is no per-offer version pin. Before it applies, the
   confirm names the count of affected offers, their names and the new price.
   An offer's provider cannot change after its first order; duplicate the offer
   (O6).

Edge: `createOffer` requires a provider connection, an endpoint and a plan
reference in one request. If either connection is missing, the sheet must keep
the typed values and link to Setup. Today the wizard can dead-end on a missing
prerequisite. That is a real first-run failure, not a cosmetic one.

### 4.5 Checking payments

1. **Sales** opens. Read the band (S2): the count that needs you and the count
   we are retrying. Then scan the list (S1) for the newest sale and its stage.
2. Narrow by stage (S4): awaiting payment, failed, confirming, code issued,
   in use. Search by order id or buyer reference when the buyer writes in.
3. Open a sale (S5). Payment facts: provider, status, transaction id, amount,
   and the quoted provider fee. Fulfilment facts: confirmation state and
   attempts. Claim and access facts: state, budget left, window end.
4. If payment is waiting on the creator's notice, **Resend paid notice** (S7),
   with a confirm that says it records a payment. If the payment failed or the
   amount mismatched, Contact support (S9).
5. If the sale is off-platform, the pane shows source, channel and ticket state
   instead of a provider transaction.
6. Match the transaction id in the provider's own dashboard. There is no payout
   or reconciliation page; the money never passes through the platform
   (`out-n6`). The fee line is a quote, not a settlement.

### 4.6 Rotating a server key

1. **Setup** (P1) → **Server keys** (P13).
2. **Issue key** (P14). The key is shown once. Copy it now.
3. Deploy it to the creator service and make one authenticated call. A successful
   call is the proof the key works; the API does not return a last-use time.
4. **Revoke** the old key (P15), with a confirm. Activity records the issue and
   the revoke (P16).
5. There is no rotate button. Two keys coexist on purpose, so the service never
   goes dark between steps. A leaked key takes the same path, with revoke first.

This is the creator API key, not a provider secret. Provider rotation is P11 and
has its own four steps: add a connection, repoint items, verify one event,
retire the old row.

---

## 5. Composition

Three places, one header, sheets for single objects.

```text
HEADER ── scope + account
│
├─ SALES ─────────────── live, read, act
│   ├─ head + band + controls
│   ├─ list ── row ── pane ── actions
│   ├─ first-run card
│   └─ record off-platform sale
│
├─ OFFERS ────────────── setup, preview, counts
│   ├─ index ── offer page ── buy link pane
│   │              ├─ plan sheet
│   │              ├─ coupon sheet
│   │              └─ buyer preview sheet
│   └─ Plans ── plan sheet
│
└─ SETUP ─────────────── write once, read history
    ├─ index
    ├─ Project
    ├─ Your service
    ├─ Payments
    ├─ Server keys
    └─ Activity
```

**The split is by time scale, not by feature.** Sales is what is happening now.
Offers is what is for sale. Setup is what the service is wired to. A creator
who is unsure where to go asks: "Is this about a sale, an offer, or the
wiring?" Those are the three places.

**What moved, and why.**

| From today | To | Why |
|---|---|---|
| Today page | Sales head + list | It duplicates the sale list and turns live facts into cards. |
| Access place (claims, entitlements) | Inside a sale | Both are one-to-one with an order; a list of them is a second view of the same object. |
| Alerts page | Inside a sale; email in the account sheet | An alert names an order. The delivery record belongs to that order. The address is account-wide. |
| Offers > Plans tab | Offers > Plans page | Plans are project-scoped and can be shared; they are not inside one offer. |
| Offers > Coupons tab | Coupon section on the offer | A coupon names one item; a project-wide coupon list has no job. |
| Shop page | Nothing | It is a bundle of Connections, offer options, alerts and audit. Each has a real home. |
| Project dialog as a gate | Header switch; Project page under Setup | Switching is a header act. Renaming and archiving are project settings. |
| Second pane on the offer | Buyer preview sheet | One live pane per page; a preview is not live. |

**Contradictions to resolve before locking.**

| # | Locked design says | Code or spec says | Call |
|---|---|---|---|
| 1 | Three places; Sales opens (`ux.md`) | Five rail destinations; Today is `/` (`route.ts`, `App.tsx`) | Three places. Sales opens. Delete Today. |
| 2 | Claims and entitlements live inside a sale | Separate `AccessPage` with two tabs | Inside the sale. Delete the Access place. |
| 3 | Alerts are not designed; notification email is account-level by implication | `AlertsPage` is a page; `/shop` holds the email form; spec requires alerts and notification email | Alert facts in the sale pane; email in the account sheet; delete the Alerts page. |
| 4 | Plans live inside their offer | Plans are project-scoped (`createPlanRequest.project_id`, `/v1/plans`) and can be shared by items | A Plans page under Offers; a plan opens as a sheet. A shared plan must show "used by N offers"; that count feeds the version-change warning. |
| 5 | Payments is read-only | `scope-provider-connection` and `ConnectionsPage` allow attach, rotate and retire | Self-service. The locked read-only page is wrong and needs a design change. |
| 6 | `Reissue code` in the sale pane | No reissue exists; reveal returns the code once per response, audited (`scope-claim`, `ac-39`) | Replace with **Reveal code**. Delete reissue. |
| 7 | `Revoke access` in the sale pane | Only the platform operator revokes an entitlement, through an audited operator route (`server.ts`; `spec.md` line 937) | Remove it from the creator pane. Support is the path. |
| 8 | The strip mentions "to resend", but the pane has no resend | Spec requires a resend control for orders waiting on the paid notice; `POST /v1/orders/:id/paid-notice` supports a dashboard source | Add **Resend paid notice** to the pending sale pane. |
| 9 | Sale stages `paid`, `claimed`, `in use`, `failed`, `held` | `PaymentStatus` has 3 values; `FulfillmentStatus` has 5; `held` is a ledger number; claim state is `redeemed`, not `claimed` | Derive one stage from the two statuses. Use `redeemed`. There is no held sale. |
| 10 | Not designed; `FirstRun` is on Plans | `FirstRun` labels the endpoint and provider `operator`; both are creator self-service (`scope-provider-connection`) | Put the next-step card on Sales; label both "you". |
| 11 | Project is a header switch; no project home | `ProjectSwitcher` also renames and archives; `ProjectSettingsPage` is a separate write surface | Header switches and creates. Setup > Project renames, archives and holds offer options. |
| 12 | Offer options have no home | `offerOptions(projectId)` is project-scoped; the plan editor reads it | A section in Setup > Project. |
| 13 | Integration guide is omitted | `scope-dashboard` puts it in Project settings | Put it on Your service, where the service is wired; this needs a spec wording change. |
| 14 | Off-platform sale is not in the UX | `scope-ticket` and `POST /v1/tickets` exist; no console surface | A sheet from Sales, with the "keep the link" warning. |
| 15 | Setup pages never show live data | The locked offer page itself shows Orders / Paid / Access in use | Allow one counts line on the offer page, linked to the filtered sale list. |
| 16 | One live pane per page | The offer page draws a buy-link pane and a buyer sheet | The buyer preview is a sheet, not a second pane. |
| 17 | `Server keys`, `Create key` | Code says "Creator API keys", `Issue key` | Keep `Server keys` as the place; use `Issue key`; one term everywhere. |
| 18 | Claims are inside a sale, so no Claims page | `ac-38` says "the Claims page reads `GET /v1/claims`" and visual tests assert it | The API and tests can stay; the page goes. `ac-38` needs a spec re-lock, not a code deletion. |
| 19 | Server keys show last use | `CreatorKeyView` has only id, created and revoked; no last-use write exists | Drop the column for v1, or add last-use tracking as a schema change. I would drop it. |

Two contradictions have implementation cost beyond design. Removing the Claims
and Entitlements pages changes the acceptance wording in `ac-38` and the visual
test suite. Removing Today changes the default route and every test that opens
`/`. Both are worth doing, but they are spec-and-test changes, not a stylesheet
change.

---

## 6. The login landing

**Sales opens. Always.**

A returning creator's first 30 seconds:

1. The list opens first, so "did anything happen?" takes one glance.
2. The band answers "is anything stuck?" and only counts what the creator can
   act on. "We are retrying" is a separate count, because it asks for nothing.
3. The list answers "what was the last sale?" One row opens in place.
4. If a sale needs a decision, one action is visible. If not, the page is quiet.

A new creator's first 30 seconds:

1. Sales opens with a named project. If there is no project, the page still
   opens and shows a one-field "Name your project" card. The page is not
   replaced by a gate.
2. The first-run card shows one next step and a progress count, not four empty
   panels. The step links to the page that completes it.
3. After the first sale, the card collapses to a single line and then goes.

Why Sales and not Offers: the creator's first question after login is "did
anyone buy?", not "what is my catalogue?". Why Sales and not Today: Today is
the same information with the list pushed one click away, and it turns live
facts into KPI cards, which the locked UX forbids. Why not a separate first-run
page: it would be a fourth place that exists only once, and the first sale
would not appear where the creator was told to look.

The one rule the lock already has right: no dashboard, no KPI cards, no empty
chart. A count is a word in the band, not a card.

---

## 7. Navigation

| Move | Where it happens | Rule |
|---|---|---|
| Change place | Left rail on desktop; bottom bar at 620 and below | Three words, always in the same order: Sales, Offers, Setup. |
| Switch project | Header chip → sheet | The sheet lists projects and offers New project. It does not rename or archive. |
| Open a page | Place index → page | Trail `Offers / xA568`, `Setup / Payments`. One level: place, then page. |
| Go back | The place link in the trail; browser back for page routes | The trail never lists siblings. |
| Open a sale | Expand the row in place | No new page. A `?sale=` URL may open the same pane for support links. |
| Open a plan | Sheet over Plans | A plan is not a page, so the trail stays `Offers / Plans`. |
| Open a sheet | Create, edit, preview, confirm, history | Sheets close with Esc or Close. They never carry a trail. |
| Find a sale | Filter and search on Sales | Both controls sit above the list. Filtering never moves the creator off the list. |
| Reach a rare page | Setup index | Project, Your service, Payments, Server keys, Activity. |
| Dangerous act | Bottom of its page or sheet | Archive project, revoke key, retire connection, roll back plan, deactivate coupon. Two-step, with the consequence named. |
| One-time act | First-run card; integration guide | Guidance lives where the result appears, not in a separate tour. |

**Where rare, dangerous and one-time things go.**

- **Rare**: Setup index. Activity, key issue, provider attach. They are pages,
  not rail destinations.
- **Dangerous**: the bottom of the object's page, never the header and never a
  row's default click. Archive project is at the bottom of Project. Revoke key
  is on the key row, with a confirm. Rollback is in the plan sheet. Retire is
  on the connection row.
- **One-time**: the first-run card on Sales and the integration guide on Your
  service. Neither gets its own place.
- **Never**: Alerts, Audit, Notification email and Sign out do not belong in the
  rail. Alerts are facts inside a sale; Activity is under Setup; the email and
  sign-out are account.

**Deep links.** A sale pane should be addressable, for support: `/sales?order=`.
A plan sheet can be `/offers/plans?plan=starter`, opened over the Plans page.
Neither adds a trail level.

---

## 8. Appearance in the rally kit

The kit pages stay as they are. This table says which existing part each unit
uses, and which parts still need drawing.

| Unit | Rally part | Notes |
|---|---|---|
| Header | `.f-top`, `.f-chip`, `.f-who` | The chip opens the project sheet. |
| Rail | `.f-rail`, `.ic` | 2px ink bar on desktop; bottom bar at 620 and below. |
| Page head | `.head`, `h2` | One flat orange band, page title only. |
| Waiting band | `.needs` | `b` in orange for the actionable count; `.lnk` for Show. |
| Sale list | `.cols`, `.sale`, `.st` | Time, offer, buyer reference, amount, one stage word. No provider or fulfilment columns; those are pane facts. |
| Open sale | `.sale.open`, `.pane`, `.plabel`, `.pkey`, `.pnote`, `.facts`, `.fa`, `.pacts` | One pane inside the row. The facts grid holds payment, fulfilment, claim, access, delivery, source. |
| Revealed code | `.pkey` | The masked value becomes the code; Copy beside it; the note says it clears on close and the reveal is audited. |
| Pane actions | `.pacts a` | Text actions, not buttons. Reveal is first only when the claim is issued. No reissue, no revoke. |
| Sale history | A sheet of `.slist` / `.srow` | Time, actor, action, one line. No page. |
| First-run card | Paper surface, new part | One next step, one progress count, one action. Not a KPI card and not a four-panel checklist. |
| Offers index | `.head`, `.olist`, `.orow` | Each row: name, price · quota · validity, state, one counts link. |
| Offer page | `.o-top`, `.o-name`, `.o-state`, `.price`, `.kv`, `.sect` | The offer's facts, one section per kind: price, provider, display, coupons. |
| Buy link | `.buy` with `.url` and `.row` | The one live pane on the offer page. Chain icon, Copy, Preview. |
| Buyer preview | `.pv` in a sheet | Cream paper, the buyer's view, the access-key note. Never a standing pane. |
| Real money | `.money`, `.mrow` | Buyer pays, provider keeps, you receive. Three rows, no percentages only. |
| Coupons | `.olist` / `.orow` inside the offer | One row per code; New coupon and row actions open a sheet. |
| Plans | `.olist` / `.orow`, then a sheet | Plan name, live price, live version, used-by count. The sheet holds operation costs, items, versions, and the add-version or rollback confirm. The confirm names the affected offers and the new price. |
| Setup index | `.olist` / `.orow` or `.slist` / `.srow` | Five rows, each with icon, name, one state sentence. |
| Setup page | `.head`, `.sect` | Settings rows. No pane anywhere in Setup. |
| Server keys | `.slist` / `.srow` | Key id, created, state; Issue and Revoke. |
| Issue key sheet | Paper sheet, `.pkey`, Copy | The key is shown once. Closing the sheet ends the only view. |
| Activity | Table of `.srow`, sheet for one entry | Limit control; before and after in mono. |
| Sheets | New part: cream panel over charcoal | Square corners, one primary action, Close and Esc. The kit names sheets but does not draw them. |
| Confirmations | Sheet with the consequence in the first line | Archive, revoke, retire, rollback, resend paid notice. |
| Terms | Locked map | Sales, Offers, Setup, Project, Your service, Payments, Server keys, Activity, Claim, Access, Delivery, Buy link, Reveal, Replace, Remove, Revoke, History, Create, Filter. |

**Plan model implication.** An offer references its plan and resolves the
plan's live version when it reads price and operation costs. It does not store
a frozen version. Today's model pins a plan version to the item, so this is a
build change, recorded here but not made in this design pass.

**Status words.** Use the model's words, not new ones.

- Payment: `awaiting payment`, `paid`, `failed`.
- Fulfilment: `awaiting reservation`, `awaiting payment`, `confirming`,
  `fulfilled`, `needs support` (for `resolution_required`).
- Claim: `issued`, `redeemed`, `expired`, `void`.
- Access: `active`, `nearly spent`, `spent`, `expired`, `revoked`.

The sale row shows one derived stage: `awaiting payment`, `failed`,
`confirming`, `code issued`, `in use`, `needs support`. It does not show
`claimed` or `held`; neither is an order state.

---

## 9. Open questions

1. **Can one plan serve several offers?** Yes (owner, 2026-12-11). Plans are
   live and shared. A plan has one active version, and adding a version or
   rolling back moves every offer that uses the plan. The Plans page and the
   "used by N offers" count stay; the count feeds the version-change warning.
2. **Does the waiting band count only what the creator can act on?** I propose
   two counts: "needs you" (resend, fix a connection) and "we are retrying"
   (confirmation pending, replacement unavailable). The lock's single "need
   you" count includes states that ask for nothing.
3. **Is sale search server-side?** The list reads at most 100 rows and has no
   query. Support for an old order needs a search route or a deep link. Decide
   before drawing the control.
4. **Where does the integration guide live?** The spec says Project settings;
   the job belongs to Your service. Moving it needs a spec re-lock.
5. **Does the notification email belong to the account or the project?** The
   route is creator-wide; the lock does not design it. I propose account-wide.
6. **Do large creators still need a claims or entitlements list?** I say no for
   v1, because the sale is the object. If support needs a cross-sale export,
   that is a support tool, not a creator place.
7. **Can the first-run card be dismissed?** It should return only while a setup
   step is missing, and never block the list.
8. **What does rollback promise?** Answered (owner, 2026-12-11): rollback
   changes the live version for every offer using the plan. Offers do not keep
   an older version until repointed. The confirm names the count of offers,
   their names and the new price before it applies.

---

## 10. What to change in the locked documents

This analysis does not edit them. If the owner accepts the map, the next design
pass needs:

- `design/ux.md`: three places stay, but Plans moves out of the offer; reveal
  replaces reissue; revoke leaves the creator pane; resend is added; the sale
  stages use the model's words; the first-run card is named; the account sheet
  is named; Payments becomes self-service.
- `design/README.md`: add the map page and the sheet part.
- `docs/spec.md`: `ac-38` must describe claim state inside a sale, not a Claims
  page; the integration guide's home moves to Your service.
- Tests: the default route, the Claims and Entitlements pages, and the Today
  page are asserted today. Those assertions change with the map.

---

- Approved by the owner on 2026-12-11; locked on 2026-12-12 to the flat header band
  (`<!-- design:locked:5393e7d 2026-12-12 -->`).
