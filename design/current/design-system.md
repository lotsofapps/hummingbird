<!-- design:locked:ecbf928 2026-12-07 -->

# The Counter — frozen design system

- **Status:** accepted and locked. Implementation and review agents check work against this file; they do not re-open the direction.
- **Direction:** "The Counter". The console is a shop ledger, not a dashboard.
- **Scope:** the Hummingbird creator console and the buyer pages.
- **Supersedes:** the earlier design system, retired and removed when this file was adopted.
- **Upstream:** `docs/spec.md` is locked and wins on product rules. This file wins on interface and copy.
- **Evidence:** `design/current/concept.html` is the current evidence. When it and this file disagree, this file wins.
- **Evidence note:** the nine captures in `design/current/screens/` were re-taken from `concept.html` at commit `78271d9` and match its copy. §12 lists them.
- **Checklists:** every item in §9 is written to be judged from a screenshot at 1280 and 390.

## 1. Design goals and accepted references

- Goal: run the shop from a phone — see the day, share the offer, see the one thing that is waiting.
- Goal: money first. Four figures and one receipt. No chart grammar, no KPI cards.
- Goal: every number tells the reader who acts next.
- Goal: fewer nouns. One offer, one code, one access. Plans, items, claims, entitlements and coupons stay underneath as named sub-views.
- Goal: paper stays. The same document serves seller and buyer.
- Goal: the buy link is a first-class control on Today and on every offer. It is the only share object.
- Goal: readable at arm's length — body 14/22, an 11px label floor, 44px phone targets.
- Goal: an honest waiting state. Name the object, the consequence and the owner, with one action or `No action from you`.
- Goal: a pending provider connection sells. Only an invalid connection refuses checkout. An item on a pending connection is `Live`.
- Goal: an agent buyer can decide without guessing. Structured price, unit, validity and credential; availability is decided live at checkout and is never cached.
- Reference (accepted): `design/current/concept.html`, The Counter, 5 December 2026.
- Reference: usability round 1, 5 December 2026 — four blind personas, seven P0 findings.
- Reference: usability round 2, 5 December 2026 — the dead end, the buyer trust block, the machine layer and the single share action pass.
- Reference: nine clean captures, `design/current/screens/*.png`, names unchanged.
- Reference: benchmark — Gumroad and Lemon Squeezy set the bar for instant checkout, a shareable link and a buyer with no account. The Counter wins on the seller's day, the blocked state and the receipt. It does not compete on payouts, tax or integrations.
- Rejected: ten tabs without a map; a `PUBLISHED` state that hides a blocked checkout; a preview with no copyable link; desktop-first tables at 390; a second status vocabulary; a buy button that looks enabled while buying is impossible; build notes visible in the product.
- Success measure: 0 sellers blocked without a named owner; under 30 seconds from sign-in to a copied buy link; under 1% of orders without a clear next step; AA at 390 and 1280.

## 2. People

- **Creator, daily.** Question: "Is my shop making money, and what is broken?" Opens on a phone between other work. Gets Today, Offers, Sales, Access and Shop. Never gets a payment secret, a stored bearer token or a buyer email. A creator API key it issues is shown once, at issue, and may then be revoked.
- **Buyer, once.** Question: "What do I get, for how long, and how do I start?" Arrives from a link with no account. Gets one product page, provider checkout, a claim ticket and a status page. Never gets a project, a plan version or an internal state word.
- **Operator, behind the glass.** Question: "Which paid order is waiting for fulfilment, and for whom?" Gets a request queue with creator, project and order. Never gets a UI that pretends the creator can fix it.
- **Agent buyer, no human.** Question: "What do I get, at what price, and what credential do I get?" Gets structured offer data, price, unit, validity and a typed receipt. Never has to guess.

## 3. Five destinations

- Rule: the rail has exactly five destinations, in this order: **Today, Offers, Sales, Access, Shop**.
- Rule: counts sit at the right of Offers (offers), Sales (orders) and Access (codes in use plus unclaimed codes).
- Rule: `Alerts`, `Audit log`, `Project settings`, `Notification email` and `Sign out` live in the account area at the foot of the rail. They are never tabs.
- Rule: the selected destination has a 2px ink rule at its left edge, a band tint and a 600 label. Selection is never red.
- Rule: the project is a caption, not a tab. The switcher shows the project name, its state and one `change` control. Opening it lists every project with `live` or `archived`, and offers create, rename and archive. Projects are never a rail destination.
- Rule: Offer detail is not a sixth destination. It opens from Offers and keeps Offers selected.
- Rule: Connections, Coupons, Plans, Claims and Entitlements are named sub-views, not rail tabs. Connections lives in Shop; Coupons and Plans live in Offers; Claims and Entitlements live in Access.

### Today
- Job: the whole shop in one screen — money, access, the blocker, the link.
- Contains: four figures, in this order — `Paid today`, `Awaiting payment · <count>`, `Access in use`, `Orders this week`.
- Contains: the single warning, when one exists. It is amber only for a wait the platform operator owns, such as a paid order whose fulfilment confirmation is still retrying.
- Contains: the buy link with `Copy`, above any table. The caption says the link needs no account.
- Contains: recent sales with Order, Offer, Buyer ref, Time, Amount and Status, plus `All sales →`. A paid order whose fulfilment is still pending reads `Paid · awaiting fulfilment` and offers no claim action.
- Contains: access today — one bar per active access with used / total, requests left and end date. An unclaimed paid code is a sentence, never a second buyer.
- Contains: this week — `Paid`, `Fees`, `You receive`, `Payment rate`.
- Contains: the project caption with offer and sales counts.
- Rule: an item on a `pending` provider connection is `Live`, so Today shows no warning for it.
- N/A: charts, sparklines, gauges, KPI cards, spend forecasts.

### Offers
- Job: one list of things for sale, with the plans and coupons behind them.
- Contains: one row per offer — name, provider, public buy link or `Not published yet`, price, quota, validity, state pill.
- Contains: `Copy link` on every published row, without opening the row.
- Contains: filter chips `All`, `Live`, `Draft`, `Needs attention` with counts.
- Contains: one reason panel for each offer whose state needs a reason, with one action. A pending provider connection is not a reason.
- Sub-view **Plans**: one row per plan, not per offer or version. Name, current version, price, quota, items using the current version, updated. A plan's history opens from its row, marks which version is current and how many items use each. Each version keeps the numbers it was created with; one plan may serve several items.
- Sub-view **Coupons**: create, list, edit and deactivate item-scoped coupons. Columns code, item, value, dates, used / limit, state. One coupon per order; no stacking.
- N/A: a separate Plans, Items, Coupons, Claims or Entitlements destination. They are named sub-views inside Offers, Access and Shop.

### Offer detail
- Job: what a buyer sees, the link to send, the plan version, the item's provider, and the one warning only when the item cannot sell.
- Contains: breadcrumb back to Offers. `Edit` is secondary; `Copy buy link` is primary.
- Contains: the state pill and a summary in the order quota · validity · price · project.
- Contains: the item's provider and the rule `Each item picks its provider. It cannot change after the first order; duplicate the item instead.`
- Contains: the single blocking warning only when the offer cannot sell: an `invalid` provider connection, no acknowledged provider price for the current version, an archived project, or metadata the item cannot serve.
- Contains: the buy link field with `Copy` and `Preview`.
- Contains: a buyer-view preview, drawn as the buyer page — sample request, seller block, title, description, price, live provider box, live buy button. A paused variant is drawn only for an offer that cannot sell.
- Contains: the plan version with the current version marked.
- Contains: `What you receive` with the exact fee sentence.
- Contains: three figures — `Orders`, `Paid`, `Access in use`.
- Rule: sharing outranks editing. The primary action is always the link.
- Rule: a pending provider connection produces no warning and no paused buy button.

### Sales
- Job: one ledger, readable at seven rows or seven hundred.
- Contains: page totals for paid and awaiting.
- Contains: the ledger columns Order, Offer, Buyer, Provider, Time, Amount, Payment, Fulfilment. Payment and fulfilment are separate columns, never one combined status.
- Contains: one day band per day and one subtotal row per day.
- Contains: a fixed inspector column for the selected row. The page never moves.
- Contains: in the inspector — masked buyer ref, payment, fulfilment, claim, access, provider, and the money block.
- Rule: payment and fulfilment are separate facts. `Paid` means both are confirmed. A paid order whose fulfilment is still pending reads `Paid · awaiting fulfilment`.
- Rule: `View claim` appears only when a claim exists. A paid order with no claim shows `Copy order id` and `Contact support` instead.
- Rule: a buyer email never appears.
- Rule: all times are the creator's local time, and the footnote says so.

### Access
- Job: claims and entitlements as one story.
- Sub-view **Claims**: every claim, newest first — claim reference mask, order short id, item, issue time, access-window end once redeemed, remaining and total budget, and exactly one state word: `issued`, `redeemed`, `expired` or `void`, where `void` means the order never completed. The list never carries the code; a reveal returns one code on demand and is audited.
- Sub-view **Entitlements**: every entitlement — item, masked buyer reference, used, remaining and held units, and exactly one state word: `active`, `nearly spent`, `spent`, `issued`, `expired` or `revoked`. Each row carries the `used / quota · left` bar. The footer reads `Across N entitlements · U / Q spent · P%`. One list read fills every row.
- Contains: aggregate figures across all access.
- Contains: ended access, with the revocation sentence.
- Rule: exact state words are the spec's words. They live in these sub-views and detail panels, never as a new list pill.
- Rule: a code is never shown in a list. A reveal shows one code, on demand.

### Shop
- Job: how the shop connects and gets paid.
- Sub-view **Connections**: the selected project's creator endpoints and the creator-wide provider connections.
- Contains: for each provider connection — provider, masked account id, status, creation time, item count and slugs, `in use` or `unused`, and attach, one details form that saves the account id, checkout page and notification secret together, and retire. The status words are the spec's: `Verified`, `Waiting on Hummingbird` (pending; the first signed payment verifies it and checkout is open) or `Needs attention`.
- Contains: for each creator endpoint — host, creation time, item count and slugs, and `in use` or `unused`, with one link to Project settings. The page states that a saved endpoint is tested once for reachability; endpoints are changed only on Project settings.
- Contains: the per-item provider rule — connections are creator-wide; each item picks its own provider at create or edit; the provider is fixed after the first order.
- Contains: project offer options — currencies, quota units, validity presets, operation names, with `Edit offer options`.
- Contains: history in plain sentences.
- Contains: alerts, with the one-alert-per-type-per-order rule. Order alerts never use the notification email; the platform operator is notified separately.
- Contains: the notification email, its masked value and a `Change` control.
- Contains: at most one plain link out to a provider's own dashboard. No balance, payout date or payout amount.
- Rule: no payment secret, no stored bearer token, no tax control and no payout figure on this page. A new creator key is shown once on Project settings, never here.
- Rule: no Store URL. The buy link `/b/{slug}` is the only share object.

### Project settings

- Job: the one place to hold the credential the creator service uses and the URL it answers, with a guide to wire both.
- Rule: it is an account-area page, not a sixth destination.
- Contains: the creator key list — short id, creation time, `Active` or `Revoked`, and `Issue key` or `Revoke`. A new key appears once under `new key · shown once` with `Copy key`; dismissing it removes the value from the page. No read shows a stored key.
- Contains: the selected project's endpoint — full service URL, creation and change time, item count and slugs, `in use` or `unused`, `Add endpoint`, `Replace` and `Remove`. The page states that a save is tested once for reachability and writes nothing when it fails. A refused removal names the item slugs in one red line.
- Contains: an integration guide with three numbered steps and a diagram for each: the endpoint contract (`v1/metadata`, `v1/reservations`, `v1/reservations/confirm`), the catalog read with a creator key, and the provider price ack. Every URL, request and response is shown with a copy control.
- Rule: the guide is inside the page, not an external document, and shows no stored secret.

## 4. Status vocabulary

- Rule: exactly seven status words exist. No synonym is allowed in a status pill.
- The seven: `Live`, `Draft`, `Awaiting payment`, `Needs attention`, `Paid`, `Paid · awaiting fulfilment`, `Expired`.
- Rule: a pill is a 7px square mark plus the word. The word always carries the meaning; colour never carries it alone.
- Rule: one pill per row, chosen by this precedence: `Needs attention` → `Paid · awaiting fulfilment` → `Awaiting payment` → `Expired` → `Draft` → `Live` / `Paid`.
- Rule: the exact claim and entitlement words live in the Access sub-views and detail panels, never in a list pill.
- Rule: connection rows use the spec's words `Verified`, `Waiting on Hummingbird` and `Needs attention`. `Waiting on Hummingbird` on a connection means `pending`: the first signed payment verifies it and checkout stays open. It never blocks a sale and never pauses the buyer page.
- Rule: the vocabulary covers the creator console. Buyer pages use plain sentences (`Paid`, `Ready to claim`), not pills.

### State table

- `Live` → colour Verified green `#16714C`, 7px mark → who acts: nobody → allowed: `Copy buy link`, `Preview`, `Edit`. Meaning: buyable now. A pending provider connection does not change this.
- `Draft` → colour Ink 2 `#5F594C` → who acts: the seller → allowed: `Publish offer`, `Open draft`, `Edit`. Meaning: not published; no public buy link.
- `Awaiting payment` → colour Waiting amber `#8A5A11` → who acts: the buyer and the payment provider; the seller cannot clear it → allowed for the seller: none; view the order and `Contact support` only. Meaning: an order placed, not yet confirmed. Never a blocker.
- `Needs attention` → colour Broken red `#9E2A14` → who acts: the seller → allowed: the one named fix plus `Open offer`; `Contact support` when the fix is outside the console. Meaning: a seller-owned problem stops selling. Examples: an `invalid` provider connection, no acknowledged provider price for the current version, an archived project, or metadata the item cannot serve.
- `Paid` → colour Verified green `#16714C` → who acts: nobody → allowed: `View claim` only when a claim exists, and `Copy order id`. Meaning: payment confirmed and fulfilment confirmed.
- `Paid · awaiting fulfilment` → colour Waiting amber `#8A5A11` → who acts: Hummingbird, the operator; the seller cannot clear it → allowed for the seller: none; `Contact support` only, and the copy says `No action from you`. Meaning: payment is confirmed and fulfilment confirmation is still retrying. No claim exists. Never shown as plain `Paid`.
- `Expired` → colour Ink 2 `#5F594C` → who acts: nobody → allowed: view only; no renew action. Meaning: the window ended or the quota is used up.

### Colour laws

- Law: amber marks a wait owned outside the seller — a paid order awaiting fulfilment, or a payment that has not landed. The seller has no action, and the copy says so.
- Law: red marks a problem the seller owns and can fix. Red is never used for a wait.
- Law: green means verified, paid, fulfilled or live. Green never shares a row with red.
- Law: the only blocking state is `Needs attention` (red); it stops selling. `Paid · awaiting fulfilment` is amber and never stops a sale.
- Rule: `issued`, `redeemed`, `expired`, `void`, `active`, `nearly spent`, `spent` and `revoked` are exact state words. They appear only in the Access sub-views or a detail panel, never as a new list vocabulary.
- N/A: a second vocabulary for claims, access, payments or payouts.

## 5. One warning component

- Rule: exactly one warning component exists.
- Rule: at most one instance per screen. Warnings never stack.
- Rule: when two waits compete, the first renders and names the second. The second does not render at the same time.
- Rule: the warning names the object, the consequence and the owner, then either one action or `No action from you`.
- Variant **operator-owned**: amber border `#8A5A11`, fill `#FBF3E4`, heading names the operator-owned wait, owner `Hummingbird`. The only such wait in V1 is a paid order whose fulfilment confirmation is still retrying; the copy says `No action from you`. It never stops a sale.
- Variant **seller-owned**: red border `#9E2A14`, fill `#FBF1EC`, heading names the problem, owner `you`. This is the only variant that blocks selling.
- Rule: a pending provider connection is not a blocker. It shows `Waiting on Hummingbird` on its Connections row, the item is `Live`, and the buyer page is open.
- Rule: the warning has no dismiss control. It clears when the state clears.
- Rule: the warning carries a `Contact support` link on console surfaces.
- Rule: the warning never appears on the buyer page. The buyer sees the inline `BUYING IS PAUSED` box and the paused buy button only when the item cannot sell.

## 6. Tokens

### Colour

- Paper `#F5F3EC` — page.
- Slip `#FCFAF3` — raised panels, receipts, link fields.
- Band `#EFEBDE` — day bands, chips, bar tracks.
- Selected `#FBF7E9` — selected list row.
- Selected data `#F1ECDD` — selected table row.
- Rule `#D6D0BE` — container outline and structural rule.
- Rule 2 `#E9E4D4` — row separator.
- Ink `#15130F` — all data. 16.7:1 on paper.
- Ink 2 `#5F594C` — secondary text and meta. 6.3:1 on paper.
- Ink 3 `#706A5C` — 11px labels only. 4.84:1 on paper.
- Stamp blue `#12587F` — the one blue accent: links, focus ring, annotation. 6.9:1 on paper.
- Verified green `#16714C` — live, paid and verified marks and bars. 5.4:1 on paper.
- Waiting amber `#8A5A11` — waits and warnings. 5.3:1 on paper.
- Broken red `#9E2A14` — seller-owned problems. 6.8:1 on paper.
- Fill: amber warning `#FBF3E4`; red warning `#FBF1EC`; success `#F0F6F1`.
- **Palette shape:** paper and receipt (paper, slip, band, rule), ink (ink, ink 2, ink 3), one blue accent (stamp), three semantic marks (verified, waiting, broken).
- Rule: the product name is Hummingbird, but the palette adds no hummingbird hue. The identity is warm paper and ink, not a brand colour.
- Rule: blue is action, link and focus. It is never a status and never sits on a money figure.
- Rule: all normal text is at least 4.5:1 on paper. Amber is 5.3:1. Rule `#D6D0BE` is 1.4:1 and is decorative only; it is never the only boundary of a control.
- Rule: on the band tint, use ink or ink 2 for information. Do not use ink 3 there for information.
- Rule: focus is a 2px `#12587F` ring with a 3px offset, on every focusable element.
- Rule: status, error and selection are never colour-only.
- N/A: a brand violet, teal, gradient, mesh or glass surface.

### Type

- Display and page titles: Fraunces 600, 32–40px, line 1.05–1.1, tracking −0.02em.
- Body: Instrument Sans 400, 14/22; 15/23 on buyer desktop.
- Rows: Instrument Sans 400, 13/19.
- Information floor: 12px. A caption is 12px.
- Labels: IBM Plex Mono 500, 11px, uppercase, tracking .12–.14em, ink 3. This is the label floor.
- Figures: IBM Plex Mono 500, tabular numerals, 30–44px for a headline figure.
- Controls: Instrument Sans 600, 12.5px.
- Rule: no text renders below 11px anywhere. No information renders below 12px.
- Rule: every number is mono and tabular — money, ids, times, counts, percentages.
- Rule: line length stops at 68 characters.
- Rule: user content is never transformed — no uppercase, no title-casing of a name.
- Rule: headings are sentence case. Uppercase belongs to labels and stamps only.
- Fallbacks: Fraunces → Georgia, serif. Instrument Sans → system sans. IBM Plex Mono → `ui-monospace`, Menlo, monospace.
- N/A: a second display face or a decorative face.

### Space, radius, elevation

- Base unit: 4px.
- Steps in use: 4, 6, 8, 10, 12, 14, 16, 18, 22, 24, 28, 30, 34, 40, 48.
- Page padding: 28–30px desktop; 16px phone.
- Panel padding: 16–18px; price panel 22px.
- Stack gap: 22px between body blocks; 8–14px inside a block.
- Table row: 48px. Ledger column gap: 8px.
- Rail: 212px desktop. Top bar: 64px. Buyer content: maximum 980px.
- Radius: 0 everywhere. The only round shapes are the ticket notch circles.
- Elevation: one shadow token, `0 18px 40px rgb(60 50 30 / 14%)`, for the buyer receipt and a modal only. Console panels are flat with a 1px rule.
- Borders: 1px rule for containers; 1.5px ink for a table-header underline and a section boundary; 1px dashed for a cut.
- N/A: rounded cards, pills, 12px corners, blur or glass.

### Control sizes

- Desktop control: 40px high. Phone control: 44px high.
- The buyer buy button is 44px at both widths.
- Compact in-row control: 32px. It is never a primary action on touch.
- Touch target: at least 44px on phone, including when the visual control is 32px.
- Focus ring: 2px blue, 3px offset.
- N/A: 38px as a product control size. The concept mockup draws 38px; this rule supersedes it.

### Motion

- Selection tint: 120ms. Panel: 220ms. Interruptible at any point.
- `prefers-reduced-motion: reduce` removes travel and keeps an instant state change.
- Figures count up once on first paint, never on refresh.
- N/A: parallax, looping illustration, cursor effects.

## 7. Components and states

### Blocking warning

- States: operator-owned (amber); seller-owned (red).
- Structure: 1px border, 18px fill, 20px square `!` mark, heading, one paragraph, then one action or the no-action line.
- Rule: the heading names the object. The paragraph names the consequence and the owner. The last sentence says who acts.
- Rule: one per screen, above the content it affects. Never inside a table row.

### Buy button

- States: `live` — label `Buy now`, ink fill, 44px, enabled; `paused` — label `Buy now · paused`, disabled at 40% opacity, 44px; `pressed`; `focus-visible`.
- Rule: a `pending` or `verified` provider connection leaves the button live. Only an item that cannot sell shows paused: an `invalid` connection, no acknowledged provider price for the current version, an archived project, or metadata the item cannot serve.
- Rule: paused is never hidden and never relabelled as live. The reason sits directly above it in `BUYING IS PAUSED`.
- Rule: the buy button is the only primary action on the buyer page.
- Rule: after a click, the button disables until the provider handoff. The label does not change. This state is not drawn and is verified in code, not by screenshot.
- N/A: a disabled buy button without the word `paused` and the reason box.

### Receipt

- States: `paid · ready to claim` — claim code, `Claim this code`, no API key; `claimed` — API key, endpoint, requests left, expiry; `recovered` — the same receipt reopened by email, no state change.
- Contains: `PAID · <date>` stamp, `Payment received.`, `Keep this page. It is your receipt.`, `CLAIM CODE · USE ONCE`, the full code, offer, quota, order, price, the claim button, a status block with `Paid` and `Ready to claim`, and the lost-link sentence.
- After claim: masked `hb_live_••••••7B56` with `Copy`, `Endpoint`, `Requests left`, `Expires`, and the footer `Sold by Willow Labs` / `Receipt`.
- Rule: the receipt carries the claim code. The API key appears only after claim redemption, never at `ready_to_claim`.
- Rule: the receipt is the buyer's record. No login is needed to see it.
- Rule: the code is shown in full once, on the receipt. It cannot be recovered after claim.
- Rule: email is for recovery only, and the receipt says so.
- Rule: the endpoint is the creator's own service host, never a platform domain. No customer traffic touches the platform.
- N/A: an expired-receipt layout. Not drawn; copy is not fixed.

### Machine-readable offer block

- Shape: `sku`, `price { amount, currency }`, `unit`, `quantity`, `validity_days`, `starts`, `delivery`.
- Frozen values: `sku` `"willow-labs/starter-pack"`; `price` amount `"5.00"`, currency `"USD"`; `unit` `"request"`; `quantity` `100`; `validity_days` `30`; `starts` `"on_claim"`; `delivery` `"api_key"`.
- Rule: the values above are the reference sample. An implementation with other data keeps the keys and the frozen enum values.
- Rule: availability is not part of this block. It is decided live at checkout and never cached. The block describes the offer, not whether it is buyable now.
- Rule: the same offer feeds the human page and the machine block. They never disagree.
- Receipt shape at `ready_to_claim`: `order`, `claim_code`, `endpoint`, `requests`, `expires_at`, `state`. No `api_key`.
- Receipt shape after claim: `order`, `endpoint`, `requests`, `expires_at`, `state` `"claimed"`, and `api_key`.
- Frozen values: `order` `"83c2636e"`; `claim_code` `"7B56-ED2E-FC4B"`; `endpoint` `"api.willow-labs.dev"`; `requests` `100`; `expires_at` `"2026-12-25"`; `state` `"ready_to_claim"`; after claim, `api_key` `"hb_live_…7B56"` and `state` `"claimed"`.
- N/A: the full enum for `state`. Only the values above are frozen by the accepted direction. Do not invent other values in UI copy.

### Status pill

- States: the seven in §4.
- Structure: 7px square mark plus an 11.5px 600 word. No border inside a table; a 1px rule when standalone.
- Rule: the word is always present. The mark repeats it.
- Rule: exact state words are never promoted to pills.

### Supporting inventory

- **Link field** — states: idle, copied, truncated. The URL truncates with an ellipsis; `Copy` is a real button; `Preview` sits beside it.
- **Data table** — states: default, hover, selected. Whole row selects; 48px rows; day bands; no inline expansion.
- **Ticket** — states: claim, access, receipt. Masked by default; reveal is audited; the code leaves the screen on close.
- **Panel** — states: default, flat, dashed. Groups one idea; no nested cards; no decorative title.
- **Field** — states: label, hint, error. Label above, hint below, error in red with the fix; 44px on touch.
- **Empty state** — states: no data, no results. One plain sentence and one action. Never a zero total.
- **Navigation** — states: rail, phone tab bar, account menu. Five destinations.
- N/A: a toast grammar, a console modal grammar and a chart grammar.

## 8. Exact copy

- Rule: these strings appear verbatim, including case, spacing and the middle dot `·` (U+00B7). Do not paraphrase.
- Rule: preserve the curly apostrophe in `seller’s`.
- Rule: phone surfaces may drop a clause only where this section lists the short form.
- Rule: amounts in a quoted sentence are the reference sample. Keep the sentence shape and the fee rule when the data changes.

### Today and console chrome

- `Your shop is live.`
- `A paid order is waiting for fulfilment`
- `Order 27462966 is paid. We are still confirming fulfilment with your service and retry every minute. Hummingbird owns this step. No action from you.`
- `No action from you`
- `Your buy link`
- `Send this to buyers. They need no account. Every order on this page came from it.`
- `Paid today`
- `Awaiting payment · 1`
- `Access in use`
- `Orders this week`
- `1 paid code not claimed`
- `You receive`
- `Payment rate`
- `2 of 3 paid`
- `Paid · awaiting fulfilment`

### Offers and offer detail

- `What buyers can buy, and what they get.`
- `Not published yet`
- `Copy link`
- `Plans`
- `One plan may serve several items. Each row is one plan, with its current version and its history.`
- `Current version`
- `Version history`
- `Items using`
- `Coupons`
- `New coupon`
- `Create`
- `Edit`
- `Deactivate`
- `Each item picks its provider.`
- `Draft. Publishing makes it buyable and opens its buy link.`
- `Copy buy link`
- `This is what buyers see. No account, no project, no plan.`
- `Each item picks its provider. It cannot change after the first order; duplicate the item instead.`
- `SAMPLE REQUEST · 100 PER PACK`
- `Paddle · secure`
- `Buy now`
- `BUYING IS PAUSED`
- `No payment can be taken right now.`
- `Buy now · paused`
- `Buyer pays $5.00. Paddle keeps $0.45. You receive $4.55. That is 9.0% of the sale.`
- `Paddle collects tax for you. Sales under $10 pay a larger share in fixed fees.`
- `Buyers keep the version they bought. A rollback moves the pointer.`
- `What you receive`

### Sales

- `3 orders · $10.00 paid · $5.00 awaiting`
- `Subtotal · 2 paid · 1 awaiting`
- `All times are shown in your local time. Day totals include every order, paid or not.`
- `Buyer ref`
- `C41D · masked`
- `fulfilled`
- `pending_confirmation`
- `none`
- `Copy order id`

### Access

- `1 access in use · 1 code not claimed`
- `Claims`
- `Entitlements`
- `Masked · never the code`
- `Masked · never the buyer`
- `Revealing a code is recorded in the audit log and shown only until you close the row.`
- `starts on claim`
- `Across 4 entitlements · 141 / 325 spent · 43%`
- `Expired and used-up codes stay readable. A revoked code shows who revoked it and when.`
- Claims use exactly `issued`, `redeemed`, `expired`, `void`. Entitlements use exactly `active`, `nearly spent`, `spent`, `issued`, `expired`, `revoked`. Rendered as words, not pills.

### Shop

- `Creator-wide connections. Each item picks its provider.`
- `Connections`
- `Pending. The first signed payment verifies it. Checkout is open.`
- `Verified. Checkout is open.`
- `Connections are creator-wide. Each item picks its provider when it is created or edited. The provider cannot change after the first order; duplicate the item instead.`
- `in use`
- `unused`
- `Attach connection`
- `Rotate`
- `Saved 18 Nov · tested once for reachability`

### Project settings

- `Project settings`
- `Creator API keys`
- `Issue key`
- `new key · shown once`
- `Copy key`
- `I stored it`
- `Revoke`
- `Your service URL`
- `Add endpoint`
- `Replace`
- `Remove`
- `Manage endpoints and API keys in Project settings`
- `Integration guide`
- `Answer the creator endpoint`
- `Read the catalog with your creator key`
- `Acknowledge the provider price`
- `Used only for creator account notices. Order alerts never use this address.`
- `w•••@willow-labs.dev`
- `Open Paddle`
- `Edit offer options`

### Buyer page

- `Sold by Willow Labs`
- `100 requests to the flower classifier. Claim one code to get an API key, valid 30 days after you claim.`
- `100 requests, counted per call`
- `Starts when you claim, not when you pay`
- `One code, one buyer, no account`
- `api.willow-labs.dev/v1/classify`
- `Docs, limits and error codes`
- `Price`
- `One payment · access lasts 30 days from claim`
- `Email · for recovery only`
- `Why add an email?`
- `We’ll use this email only to help you recover access to this purchase if you lose the purchase link. It is not a buyer account and we will not use it for marketing.`
- `The seller’s payment setup is not valid. No payment can be taken right now. Check back soon.`
- `Payment is handled by Paddle. You do not need an account. If anything goes wrong, recover your purchase by email.`
- `By paying you agree to the seller’s terms. Hummingbird provides the receipt and access, not the service.`
- `Have a coupon?`
- `Payment received.`
- `Keep this page. It is your receipt.`
- `CLAIM CODE · USE ONCE`
- `Claim this code`
- `Paid`
- `Ready to claim`
- `Claiming starts your 30 days. The code works once.`
- `Lost the link? Recover this purchase with the email you entered. Codes cannot be recovered after you claim; ask the seller for support.`
- `Your access is live. Use this key with the endpoint.`
- `Recover purchase`
- `Payment by Paddle. No account needed.` — phone short form.
- `Sold by Willow Labs` — phone footer.
- `Starts when you claim` — phone short form.
- `No account needed` — phone short form.
- `Docs, limits and errors` — concept phone short form. Replace with `Docs, limits and error codes` when next edited; the full form is canonical.

### Machine-readable block

- `The same offer, machine-readable`
- `For agent buyers`
- `ready_to_claim`
- `claimed`

## 9. Per-screen acceptance checklist

### Every console screen

- [ ] The rail shows exactly five destinations, labelled `Today`, `Offers`, `Sales`, `Access`, `Shop`, in that order.
- [ ] The selected destination has a tinted row and a 2px ink rule at its left edge.
- [ ] The account foot lists `Alerts`, `Audit log`, `Project settings`, `Notification email` and `Sign out`.
- [ ] No rail tab is named Plans, Items, Claims, Entitlements, Coupons, Connections or Projects. Those are sub-views.
- [ ] The project switcher is visible and is not a tab. It lists projects with `Live` or `Archived`, and offers `Create project`, `Rename` and `Archive`.
- [ ] At most one warning is visible, and only when an operator-owned step is waiting.
- [ ] At most one primary action appears in the top bar. Today and Offer detail use `Copy buy link`.
- [ ] No text renders below 11px; no information renders below 12px.
- [ ] Every control is at least 40px high at 1280 and 44px at 390.
- [ ] The focused control shows a 2px blue ring at a 3px offset.
- [ ] No chart, gauge, sparkline or KPI card is visible.
- [ ] No provider secret, stored bearer token, buyer email or build note is visible. The only credential shown is a newly issued creator key, once, on Project settings.
- [ ] No Store URL field, payout panel, payout date or payout amount appears anywhere.
- [ ] The page has no horizontal scroll at 390.

### Today

- [ ] The heading is `Today`.
- [ ] The subtitle is `Your shop is live.` It does not mention verification or paused payments.
- [ ] Exactly four figures appear, in this order: `Paid today`, a caption starting `Awaiting payment ·`, `Access in use`, `Orders this week`.
- [ ] One amber warning is visible, headed `A paid order is waiting for fulfilment`.
- [ ] The warning names order `27462966`, says Hummingbird is still confirming fulfilment and retries every minute, and contains `No action from you` and a `Contact support` link.
- [ ] The warning has no action button of its own, and does not stop the sale.
- [ ] No verification warning appears. A pending connection never raises one.
- [ ] `Your buy link` appears above the sales table, with the URL and a `Copy` button.
- [ ] The link caption contains `Send this to buyers. They need no account.`
- [ ] `Recent sales` lists Order, Offer, Buyer, Time, Amount and Status, and `All sales →` is present.
- [ ] The rows read `Paid`, `Paid · awaiting fulfilment` and `Awaiting payment`. No paid row reads plain `Paid` while fulfilment is pending.
- [ ] `Access today` shows used / total, requests left, the active dates and `1 paid code not claimed` as a sentence.
- [ ] `This week` lists `Paid`, `Fees`, `You receive` and `Payment rate`.
- [ ] The project panel shows the project name, its `live` or `archived` state and `2 offers · 3 sales.`
- [ ] No buyer email is visible.

### Offers

- [ ] The heading is `Offers`; the subtitle is `What buyers can buy, and what they get.`
- [ ] One row per offer shows name, link or `Not published yet`, price, quota, validity, provider and state pill.
- [ ] The filter chips show `All`, `Live`, `Draft` and `Needs attention` with counts.
- [ ] The published row shows the public URL `hummingbird.market/b/starter-pack` and `Copy link`. The row's pill reads `Live`.
- [ ] An item on a pending connection reads `Live`. Its provider cell says `Paddle` and the connection's pending state; the pill is never `Needs attention`.
- [ ] The draft's pill reads `Draft`; its panel contains `Draft. Publishing makes it buyable and opens its buy link.` and `Publish offer`.
- [ ] The `Plans` sub-view lists one row per plan, never one row per item, with current version, price, items using it and history.
- [ ] The `Coupons` sub-view lists code, item, value, dates, `used / limit` and state, and offers `New coupon`, `Edit` and `Deactivate`.
- [ ] No separate Plans, Items, Coupons or Entitlements destination appears.
- [ ] No full payment secret or account token is visible.

### Offer detail

- [ ] The breadcrumb reads `Offers / Starter pack`.
- [ ] `Copy buy link` is primary; `Edit` is secondary.
- [ ] The summary reads `100 requests · 30 days · $5.00 · for Default` and the state pill is `Live`.
- [ ] The provider line reads `Paddle · acct_7F3Q · pending` and states `Pending does not block checkout.`
- [ ] One sentence carries the per-item rule: `Each item picks its provider. It cannot change after the first order; duplicate the item instead.`
- [ ] No verification warning and no paused checkout appear.
- [ ] The buy link field shows `https://hummingbird.market/b/starter-pack` with `Copy` and `Preview`.
- [ ] The buyer view contains the sample request, `Sold by Willow Labs`, the title, the description, `$5.00`, `Paddle · secure` and an enabled `Buy now` at 44px.
- [ ] `Price versions` marks `v1 · current` and offers `New price version`.
- [ ] `What you receive` contains the exact fee sentence and the tax sentence.
- [ ] The three figures `Orders`, `Paid` and `Access in use` are present.
- [ ] Editing is not the primary action.

### Sales

- [ ] The heading is `Sales`; the summary shows both paid and awaiting totals.
- [ ] The ledger columns are Order, Offer, Buyer, Provider, Time, Amount, Payment, Fulfilment. Payment and fulfilment are separate columns.
- [ ] A day band names the day; a subtotal row reads `Subtotal · 2 paid · 1 awaiting` and shows the day total.
- [ ] Selecting a row opens a fixed right-hand inspector. The table does not shift or change height.
- [ ] The inspector shows offer and version, masked buyer ref, payment, fulfilment, claim, access and provider.
- [ ] A paid order whose fulfilment is unconfirmed reads `Paid · awaiting fulfilment`. It never reads plain `Paid`.
- [ ] Its fulfilment line reads `pending_confirmation`; its claim line reads `none`; `View claim` is absent.
- [ ] `View claim` appears only when a claim exists for the order (AC-21).
- [ ] The inspector's money block reads `Buyer pays $5.00. Paddle keeps $0.45. You receive $4.55. That is 9.0% of the sale.`
- [ ] The footer says all times are local and day totals include paid and unpaid orders.
- [ ] No buyer email address appears anywhere.

### Access

- [ ] The heading is `Access`; the summary shows access in use and codes not claimed.
- [ ] Sub-views `Claims` and `Entitlements` are visible. Neither is a rail tab.
- [ ] `Entitlements` shows, per entitlement, used / total, requests left, requests held, and its exact state word.
- [ ] The state words are written as words, not colour-only pills: `active`, `nearly spent`, `spent`, `issued`, `expired`, `revoked`.
- [ ] The active entitlement shows the masked buyer ref `A3F2 ••••`, offer, `34 / 100 · 60 left`, `6 held`, the word `active`, its window and a green progress bar.
- [ ] A `spent` row turns its bar red, prints `spent` in red, and carries no green.
- [ ] The aggregate line reads `Across 4 entitlements · 141 / 325 spent · 43%`.
- [ ] `Claims` lists every claim, not only unclaimed ones, with the exact words `issued`, `redeemed`, `expired` and `void`.
- [ ] Each claim row shows a mask such as `9F3A ••••`, the order short id, the item, issue time, window end once redeemed, and remaining / total budget once redeemed.
- [ ] The audit sentence is visible before any reveal: `Revealing a code is recorded in the audit log and shown only until you close the row.`
- [ ] A `Reveal code` action exists for an unclaimed code. Revealed text disappears when the row closes.
- [ ] No full claim code is visible before a reveal, and no buyer email is visible.

### Shop

- [ ] The heading is `Shop`; the subtitle is `Creator-wide connections. Each item picks its provider.`
- [ ] The `Connections` sub-view lists each creator-wide connection once, with provider, masked account, state and the items using it.
- [ ] A pending connection reads `Waiting on Hummingbird` and says the first signed payment verifies it and checkout is open. It is not a blocker.
- [ ] Only an invalid connection reads `Needs attention` and refuses checkout.
- [ ] The sub-view carries the per-item rule: `Each item picks its provider when it is created or edited. The provider cannot change after the first order; duplicate the item instead.`
- [ ] `Attach connection` and `Rotate` are present. Rotate shows the warning that the old connection stops at once.
- [ ] The creator endpoint rows are read-only and offer one link, `Manage endpoints and API keys in Project settings`.
- [ ] No Store URL is shown.
- [ ] Offer options list currencies, quota units, validity presets and operations, with `Edit offer options`.
- [ ] History entries are plain sentences, with `Open full log`.
- [ ] Alerts states the one-per-type-per-order rule.
- [ ] Notification email shows `w•••@willow-labs.dev` and `Change`. It never shows the full address.
- [ ] At most one neutral link out to the provider, labelled `Open Paddle`. No payout date, amount, rule or balance is shown.
- [ ] No secret, write key, stored bearer token or tax control is visible.

### Project settings

- [ ] The heading is `Project settings`, and it is reachable from the account area, not the destination rail.
- [ ] The key list shows each key by short id, creation time and `Active` or `Revoked`; no key value is visible.
- [ ] `Issue key` shows the new key once under `new key · shown once`, with `Copy key`; dismissing it removes the value.
- [ ] `Revoke` acts on one key by id; a revoked key offers no revoke.
- [ ] The endpoint panel shows the selected project's full service URL and offers `Add endpoint`, `Replace` and `Remove`.
- [ ] A refused removal draws exactly one red line naming the item slugs.
- [ ] The integration guide is on the page, with at least three diagrams and a copy control on every URL and example.
- [ ] No stored secret appears in the guide.

### Buyer desktop

- [ ] The header shows `HUMMINGBIRD` and `Secure checkout · Paddle`.
- [ ] The sample request block shows `POST /v1/classify`, `{ "image": "flower.jpg" }`, the arrow, `{ "label": "daisy", "score": 0.97 }` and `SAMPLE REQUEST · 100 PER PACK`.
- [ ] The seller line reads `Sold by Willow Labs` with `Contact` and `Terms`.
- [ ] The title is the offer name; the description names the quota, the claim, the API key and the 30 days from claim.
- [ ] The benefit list contains `100 requests, counted per call`, `Starts when you claim, not when you pay`, `One code, one buyer, no account` and `api.willow-labs.dev/v1/classify` with `Docs, limits and error codes`.
- [ ] The price panel shows `Price`, `$5.00` and `One payment · access lasts 30 days from claim`.
- [ ] The email field is labelled `Email · for recovery only` (rendered uppercase) and `Why add an email?` is present.
- [ ] The disclosure body is the exact approved text: `We’ll use this email only to help you recover access to this purchase if you lose the purchase link. It is not a buyer account and we will not use it for marketing.`
- [ ] `Buy now` is enabled at 44px. No paused box appears while the connection is pending.
- [ ] On an invalid connection only, `BUYING IS PAUSED`, its reason and a disabled `Buy now · paused` replace the button.
- [ ] The fine print contains the Paddle/no-account sentence and the seller's-terms sentence.
- [ ] `Have a coupon?` and `Apply` are present.
- [ ] No project, plan version, sidebar or internal state word appears.

### Buyer phone

- [ ] The header shows `HUMMINGBIRD` and `SECURE`.
- [ ] The reading order is sample request, title, description, price, benefits, email, buy button. No paused box appears on a pending connection.
- [ ] The price line shows `$5.00` and `30 days`.
- [ ] The benefit list contains `100 requests, counted per call`, `Starts when you claim`, `No account needed` and `Docs, limits and error codes`.
- [ ] The email label reads `EMAIL · FOR RECOVERY ONLY`, and the disclosure uses the same approved text as desktop.
- [ ] `Buy now` is full width, enabled and 44px high.
- [ ] On an invalid connection only, `BUYING IS PAUSED` and a disabled `Buy now · paused` replace the button.
- [ ] The footer shows `Sold by Willow Labs` and `Recover purchase`.
- [ ] The receipt screen shows `Payment received.`, `Keep this page. It is your receipt.`, `CLAIM CODE · USE ONCE`, the full claim code, `Claim this code` at 44px, `Paid` and `Ready to claim`.
- [ ] The receipt at `ready_to_claim` shows the claim code and no API key.
- [ ] The access screen, shown only after redemption, shows `Your access is live. Use this key with the endpoint.`, masked `hb_live_••••••7B56` with `Copy`, `Endpoint`, `Requests left`, `Expires`, and the footer `Sold by Willow Labs` / `Receipt`.
- [ ] The Today phone shows the date, `Today`, the paid figure, the paid-awaiting warning with `No action from you.`, the buy link with `Copy`, recent sales, and the five-item bottom tab bar.
- [ ] No account, project or plan word appears on any buyer screen.

### Machine-readable block

- [ ] The heading is `The same offer, machine-readable`, with `For agent buyers`.
- [ ] The offer block contains `sku`, `price`, `unit`, `quantity`, `validity_days`, `starts` and `delivery`. It contains no `availability` and no `reason`.
- [ ] `price` is an object with amount `"5.00"` and currency `"USD"`.
- [ ] The footnote says availability is read live at checkout and is never cached in the item view.
- [ ] The ready-to-claim receipt block contains `order`, `claim_code`, `endpoint`, `requests`, `expires_at` and `state`. It contains no `api_key`.
- [ ] The after-claim receipt block contains `api_key` and `state` `"claimed"`. The key appears only after redemption.
- [ ] `endpoint` is the creator's host, `api.willow-labs.dev/v1/classify`. No platform-hosted inference endpoint appears.
- [ ] The human page and the machine block agree on sku, price, unit, quantity and validity.

## 10. Out of scope

- N/A: **payouts** — no payout engine, schedule editor, date, amount or balance maths. At most one neutral link out to the provider.
- N/A: **store URL or discovery** — the buy link `/b/{slug}` is the only share object. No seller storefront page, directory or search.
- N/A: **platform inference endpoint** — the platform sells access. The machine block names only the creator's own endpoint.
- N/A: **tax** — Paddle collects tax. There is no tax UI and no tax line beyond the fee sentence.
- N/A: **integrations** — connect, do not build. No app store, marketplace or webhook to a creator-chosen endpoint.
- N/A: **refunds and guarantee copy** — not designed. Do not invent a promise.
- N/A: **verification ETA** — cannot be invented. The UI never shows a countdown.
- N/A: **operator console screens** — an internal tool. The creator sees only the wait and its owner.
- N/A: **buyer accounts and project-scoped buy URLs**.
- N/A: **dark mode**.
- N/A: **teams, roles and multi-user access**.
- N/A: **analytics, forecasts and charts**.
- N/A: **marketing pages**.

## 11. Open items

- The buyer phone header reads only `SECURE`; the truncation is unfixed.
- A pending buy-button state after the click is not drawn.
- What happens to an order stuck in `Awaiting payment` is a product decision, not interface.
- `Contact support` has no destination in the concept.

## 12. Freshness

- Corrected on 2026-12-05 against `docs/spec.md` lock `e339763` and `docs/system-design.md` lock `7d9130a`.
- Line 1 names the commit that added this file. The stamp changes only through a new acceptance round, never through an edit.
- Evidence: `concept.html`, sha256 `93f058d60f3ef64b6216d01cacabcd0fe064725f8ddc828f8db5dbbfb76534aa`. The nine PNGs under `design/current/screens/` were re-taken from it at commit `78271d9` and match its copy:
  `buyer-desktop.png`, `console-access.png`, `console-offer-detail.png`, `console-offers.png`, `console-sales.png`, `console-shop.png`, `console-today.png`, `machine-readable.png`, `phones.png`.
- Re-check when `docs/spec.md` is re-locked, the concept is re-accepted, or a new usability round runs.
- N/A: automatic staleness detection.
