<!-- design:locked:13d0d16 2026-12-05 -->

# The Counter — frozen design system

- **Status:** accepted and locked. Implementation and review agents check work against this file; they do not re-open the direction.
- **Direction:** "The Counter". The console is a shop ledger, not a dashboard.
- **Scope:** the Hummingbird creator console and the buyer pages.
- **Supersedes:** `docs/design-system.md` for every surface this file covers. The earlier document is retired for new work.
- **Upstream:** `docs/spec.md` is locked and wins on product rules. This file wins on interface and copy.
- **Evidence:** `design/current/concept.html` and the nine captures in `design/current/screens/`. When an evidence file and this file disagree, this file wins.
- **Evidence note:** `console-today.png`, `console-shop.png`, `console-offer-detail.png`, `buyer-desktop.png` and `phones.png` were re-captured from the frozen concept at HEAD and now match its copy: `willa@willow-labs.dev` with `Change`, `Orders paid before 21:20 are unaffected`, `Hummingbird owns this step`, `Buy now · paused`, and the buyer `Docs, limits and error codes` line. The other four captures are unchanged. The copy in §8 stays binding.
- **Checklists:** every item in §9 is written to be judged from a screenshot at 1280 and 390.

## 1. Design goals and accepted references

- Goal: run the shop from a phone — see the day, share the offer, settle the one thing that is blocked.
- Goal: money first. Four figures and one receipt. No chart grammar, no KPI cards.
- Goal: every number tells the reader who acts next.
- Goal: fewer nouns. One offer, one code, one access. Plans and items stay underneath.
- Goal: paper stays. The same document serves seller and buyer.
- Goal: the buy link is a first-class control on Today and on every offer.
- Goal: readable at arm's length — body 14/22, an 11px label floor, 44px phone targets.
- Goal: an honest blocked state. Name the object, the consequence and the owner, with one action or `No action from you`.
- Goal: an agent buyer can decide without guessing. Structured availability, price, unit, validity and credential.
- Reference (accepted): `design/current/concept.html`, The Counter, 5 December 2026.
- Reference: usability round 1, 5 December 2026 — four blind personas, seven P0 findings.
- Reference: usability round 2, 5 December 2026 — the dead end, the buyer trust block, the machine layer and the single share action pass.
- Reference: nine clean captures, `design/current/screens/*.png`, names unchanged.
- Reference: benchmark — Gumroad and Lemon Squeezy set the bar for instant checkout, a shareable link and a buyer with no account. The Counter wins on the seller's day, the blocked state and the receipt. It does not compete on payouts, tax or integrations.
- Rejected: ten tabs without a map; a `PUBLISHED` state that hides a blocked checkout; a preview with no copyable link; desktop-first tables at 390; a second status vocabulary; a buy button that looks enabled while buying is impossible; build notes visible in the product.
- Success measure: 0 sellers blocked without a named owner; under 30 seconds from sign-in to a copied buy link; under 1% of orders without a clear next step; AA at 390 and 1280.

## 2. People

- **Creator, daily.** Question: "Is my shop making money, and what is broken?" Opens on a phone between other work. Gets Today, Offers, Sales, Access and Shop. Never gets a payment secret, a bearer token or a buyer email.
- **Buyer, once.** Question: "What do I get, for how long, and how do I start?" Arrives from a link with no account. Gets one product page, provider checkout, a claim ticket and a status page. Never gets a project, a plan version or an internal state word.
- **Operator, behind the glass.** Question: "Which account do I need to verify, and for whom?" Gets a request queue with creator, project and account. Never gets a UI that pretends the creator can fix it.
- **Agent buyer, no human.** Question: "Is it buyable now, at what price, and what credential do I get?" Gets structured offer data, availability and a typed receipt. Never has to guess.

## 3. Five destinations

- Rule: the rail has exactly five destinations, in this order: **Today, Offers, Sales, Access, Shop**.
- Rule: counts sit at the right of Offers (offers), Sales (orders) and Access (codes in use plus unclaimed codes).
- Rule: `Alerts`, `Audit log`, `Notification email` and `Sign out` live in the account area at the foot of the rail. They are never tabs.
- Rule: the selected destination has a 2px ink rule at its left edge, a band tint and a 600 label. Selection is never red.
- Rule: the project is a caption, not a tab. The switcher shows the project name and one `change` control.
- Rule: Offer detail is not a sixth destination. It opens from Offers and keeps Offers selected.

### Today
- Job: the whole shop in one screen — money, access, the blocker, the link.
- Contains: four figures, in this order — `Paid today`, `Awaiting payment · <count>`, `Access in use`, `Orders this week`.
- Contains: the single blocking warning, when one exists.
- Contains: the buy link with `Copy`, above any table. The caption says the link needs no account.
- Contains: recent sales with Order, Offer, Buyer ref, Time, Amount and Status, plus `All sales →`.
- Contains: access today — one bar per active access with used / total, requests left and end date. An unclaimed paid code is a sentence, never a second buyer.
- Contains: this week — `Paid`, `Fees`, `You receive`, `Payment rate`.
- Contains: the project caption with offer and sales counts.
- N/A: charts, sparklines, gauges, KPI cards, spend forecasts.

### Offers
- Job: one list of things for sale.
- Contains: one row per offer — name, public buy link or `Not published yet`, price, quota, validity, state pill.
- Contains: `Copy link` on every published row, without opening the row.
- Contains: filter chips `All`, `Live`, `Draft`, `Waiting on Hummingbird` with counts.
- Contains: one reason panel for each offer whose state needs a reason, with one action.
- Contains: `Pricing versions in use` — offer, current version, price, quota, used by, updated.
- N/A: a separate Plans tab, Items tab or Entitlements tab. Plans and items live inside Offers.
- N/A: coupon management UI. The buyer's `Have a coupon?` row is the only coupon surface drawn; management is an open item.

### Offer detail
- Job: what a buyer sees, the link to send, the price versions and the one blocker.
- Contains: breadcrumb back to Offers. `Edit` is secondary; `Copy buy link` is primary.
- Contains: the state pill and a summary in the order quota · validity · price · project.
- Contains: the single blocking warning when payments are paused.
- Contains: the buy link field with `Copy` and `Preview`.
- Contains: a buyer-view preview, drawn as the buyer page — sample request, seller block, title, description, price, paused box, paused buy button.
- Contains: price versions with the current version marked.
- Contains: `What you receive` with the exact fee sentence.
- Contains: three figures — `Orders`, `Paid`, `Access in use`.
- Rule: sharing outranks editing. The primary action is always the link.

### Sales
- Job: one ledger, readable at seven rows or seven hundred.
- Contains: page totals for paid and awaiting.
- Contains: the ledger columns Order, Offer, Buyer, Provider, Time, Amount, Status.
- Contains: one day band per day and one subtotal row per day.
- Contains: a fixed inspector column for the selected row. The page never moves.
- Contains: in the inspector — masked buyer ref, payment, fulfilment, claim, access, provider, and the money block.
- Rule: a buyer email never appears.
- Rule: all times are the creator's local time, and the footnote says so.

### Access
- Job: claims and access as one story.
- Contains: one panel per active access — masked ref and offer, state, order, issue and end dates, used / total with remaining, last request.
- Contains: a claims list of unclaimed codes only, masked, with the audit consequence stated before the reveal.
- Contains: aggregate figures across all access.
- Contains: ended access, with the revocation sentence.
- Rule: a code is never shown in a list. A reveal shows one code, on demand.

### Shop
- Job: where the shop lives and how it gets paid.
- Contains: the Store URL with state and one sentence of provenance.
- Contains: the payment-account warning — provider, masked account, attached date, request date, owner of the fix.
- Contains: pricing options — currencies, quota units, validity presets, operation names.
- Contains: payouts as a read-only line — next payout date, amount, the provider's rule, and one link out.
- Contains: history in plain sentences.
- Contains: alerts, with the one-alert-per-type-per-order rule.
- Contains: the notification email, its value and a `Change` control.
- Rule: no payment secret, no bearer token and no tax control on this page.

## 4. Status vocabulary

- Rule: exactly seven status words exist. No synonym is allowed in a status pill.
- The seven: `Live`, `Draft`, `Awaiting payment`, `Waiting on Hummingbird`, `Needs attention`, `Paid`, `Expired`.
- Rule: a pill is a 7px square mark plus the word. The word always carries the meaning; colour never carries it alone.
- Rule: one pill per row, chosen by this precedence: `Needs attention` → `Waiting on Hummingbird` → `Awaiting payment` → `Expired` → `Draft` → `Live` / `Paid`.
- Rule: the exact state word lives in the detail panel, never in a list.
- Rule: the vocabulary covers the creator console. Buyer pages use plain sentences (`Paid`, `Ready to claim`), not pills.

### State table

- `Live` → colour Verified green `#16714C`, 7px mark → who acts: nobody → allowed: `Copy buy link`, `Preview`, `Edit`. Meaning: buyable now.
- `Draft` → colour Ink 2 `#5F594C` → who acts: the seller → allowed: `Publish offer`, `Open draft`, `Edit`. Meaning: not published; no public buy link.
- `Awaiting payment` → colour Waiting amber `#8A5A11` → who acts: the buyer and the payment provider; the seller cannot clear it → allowed for the seller: none; view the order and `Contact support` only. Meaning: an order placed, not yet confirmed. Never a blocker.
- `Waiting on Hummingbird` → colour Waiting amber `#8A5A11` → who acts: Hummingbird, the operator → allowed for the seller: none; `Contact support` only, and the warning says `No action from you`. Meaning: payments are paused by verification.
- `Needs attention` → colour Broken red `#9E2A14` → who acts: the seller → allowed: the one named fix plus `Open offer`; `Contact support` when the fix is outside the console. Meaning: a seller-owned problem stops selling.
- `Paid` → colour Verified green `#16714C` → who acts: nobody → allowed: `View claim`, `Copy order id`. Meaning: payment confirmed and the order fulfilled.
- `Expired` → colour Ink 2 `#5F594C` → who acts: nobody → allowed: view only; no renew action. Meaning: the window ended or the quota is used up.

### Colour laws

- Law: amber marks a wait owned outside the seller — Hummingbird's verification, or a payment that has not landed. The seller has no action, and the copy says so.
- Law: red marks a problem the seller owns and can fix. Red is never used for a wait.
- Law: green means verified, paid or live. Green never shares a row with red.
- Law: the only blocking states are `Waiting on Hummingbird` (amber) and `Needs attention` (red).
- Rule: `Active`, `Issued`, `fulfilled`, `on schedule` and `ready to claim` are exact state words. They appear only inside a detail panel or in a buyer sentence, never as a new list vocabulary.
- N/A: a second vocabulary for claims, access, payments or payouts.

## 5. One blocking component

- Rule: exactly one blocking component exists — the warning.
- Rule: at most one instance per screen. Warnings never stack.
- Rule: when two blockers exist, the first renders and names the second. The second does not render at the same time.
- Rule: the warning names the object, the consequence and the owner, then either one action or `No action from you`.
- Variant **operator-owned**: amber border `#8A5A11`, fill `#FBF3E4`, heading `Payments are paused`, owner `Hummingbird`.
- Variant **seller-owned**: red border `#9E2A14`, fill `#FBF1EC`, heading names the problem, owner `you`.
- Rule: the warning has no dismiss control. It clears when the state clears.
- Rule: the warning carries a `Contact support` link on console surfaces.
- Rule: the warning never appears on the buyer page. The buyer sees the inline `BUYING IS PAUSED` box and the paused buy button.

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
- Rule: paused is never hidden and never relabelled as live. The reason sits directly above it in `BUYING IS PAUSED`.
- Rule: the buy button is the only primary action on the buyer page.
- Rule: after a click, the button disables until the provider handoff. The label does not change. This state is not drawn and is verified in code, not by screenshot.
- N/A: a disabled buy button without the word `paused` and the reason box.

### Receipt

- States: `paid · ready to claim` — code, `Claim this code`; `claimed` — API key, endpoint, requests left, expiry; `recovered` — the same receipt reopened by email, no state change.
- Contains: `PAID · <date>` stamp, `Payment received.`, `Keep this page. It is your receipt.`, `CLAIM CODE · USE ONCE`, the full code, offer, quota, order, price, the claim button, a status block with `Paid` and `Ready to claim`, and the lost-link sentence.
- After claim: masked `hb_live_••••••7B56` with `Copy`, `Endpoint`, `Requests left`, `Expires`, and the footer `Sold by Willow Labs` / `Receipt`.
- Rule: the receipt is the buyer's account. No login is needed to see it.
- Rule: the code is shown in full once, on the receipt. It cannot be recovered after claim.
- Rule: email is for recovery only, and the receipt says so.
- N/A: an expired-receipt layout. Not drawn; copy is not fixed.

### Machine-readable offer block

- Shape: `sku`, `price { amount, currency }`, `unit`, `quantity`, `validity_days`, `starts`, `delivery`, `availability`, `reason`.
- Frozen values: `sku` `"willow-labs/starter-pack"`; `price` amount `"5.00"`, currency `"USD"`; `unit` `"request"`; `quantity` `100`; `validity_days` `30`; `starts` `"on_claim"`; `delivery` `"api_key"`; `availability` `"paused"`; `reason` `"seller_payment_unverified"`.
- Rule: the values above are the reference sample. An implementation with other data keeps the keys and the frozen enum values.
- Rule: `reason` is present whenever `availability` is not live, and absent when it is.
- Rule: the same offer feeds the human page and the machine block. They never disagree.
- Receipt shape: `order`, `claim_code`, `api_key`, `endpoint`, `requests`, `expires_at`, `state`.
- Frozen values: `order` `"83c2636e"`; `claim_code` `"7B56-ED2E-FC4B"`; `api_key` `"hb_live_…7B56"`; `endpoint` `"api.hummingbird.market"`; `requests` `100`; `expires_at` `"2026-12-25"`; `state` `"ready_to_claim"`.
- N/A: the full enum for `availability`, `reason` and `state`. Only the values above are frozen by the accepted direction. Do not invent other values in UI copy.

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

- `Your shop is live. Payments are paused while Hummingbird verifies your account.`
- `Payments are paused`
- `Orders paid before 21:20 are unaffected`
- `No action from you`
- `we will email willa@willow-labs.dev when it is fixed`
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
- `Payment account not verified`
- `Hummingbird owns this step and no action is needed from you`

### Offers and offer detail

- `What buyers can buy, and what they get.`
- `Not published yet`
- `Copy link`
- `Why the first offer is waiting`
- `Its payment account is not verified, so payment is paused. The offer itself is live; buyers can open it, but the Buy button is off.`
- `Draft. Publishing makes it buyable and opens its buy link.`
- `Pricing versions in use`
- `Copy buy link`
- `This is what buyers see. No account, no project, no plan.`
- `SAMPLE REQUEST · 100 PER PACK`
- `Paddle · secure`
- `BUYING IS PAUSED`
- `No payment can be taken right now.`
- `Buyer pays $5.00. Paddle keeps $0.45. You receive $4.55. That is 9.0% of the sale.`
- `Paddle collects tax for you. Sales under $10 pay a larger share in fixed fees.`
- `Buyers keep the version they bought. A rollback moves the pointer.`
- `What you receive`

### Sales

- `3 orders · $10.00 paid · $5.00 awaiting`
- `Subtotal · 2 paid · 1 awaiting`
- `All times are shown in your local time. Day totals include every order, paid or not.`
- `Buyer ref`
- `7B56 · masked`
- `fulfilled`

### Access

- `1 access in use · 1 code not claimed`
- `Masked · never the code`
- `Revealing a code is recorded in the audit log and shown only until you close the row.`
- `starts on claim`
- `Expired and used-up codes stay readable. A revoked code shows who revoked it and when.`

### Shop

- `One service, one payment account, one set of prices.`
- `The service behind your offers. Hummingbird checked it once; it does not poll.`
- `Paddle · acct_7F3Q · attached 18 Nov. Payments are paused until Hummingbird verifies it. Requested 25 Nov; Hummingbird owns this step and no action is needed from you.`
- `Next payout · 1 Dec`
- `Paddle pays out to your bank 3 days after the sale, minus the fee. Orders still waiting on payment are not included.`
- `Used only for creator account notices. Order alerts never use this address.`
- `willa@willow-labs.dev`

### Buyer page

- `Sold by Willow Labs`
- `100 requests to the flower classifier. Claim one code to get an API key, valid 30 days after you claim.`
- `100 requests, counted per call`
- `Starts when you claim, not when you pay`
- `One code, one buyer, no account`
- `api.hummingbird.market/v1/classify`
- `Docs, limits and error codes`
- `Price`
- `One payment · access lasts 30 days from claim`
- `Email · for recovery only`
- `Why we ask`
- `The seller is verifying their payment account. No payment can be taken right now. Check back soon.`
- `Buy now · paused`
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
- `seller_payment_unverified`
- `ready_to_claim`

## 9. Per-screen acceptance checklist

### Every console screen

- [ ] The rail shows exactly five destinations, labelled `Today`, `Offers`, `Sales`, `Access`, `Shop`, in that order.
- [ ] The selected destination has a tinted row and a 2px ink rule at its left edge.
- [ ] The account foot lists `Alerts`, `Audit log`, `Notification email` and `Sign out`.
- [ ] No rail tab is named Plans, Items, Claims, Entitlements, Coupons, Connections or Projects.
- [ ] The project caption is visible and is not a tab.
- [ ] At most one blocking warning is visible.
- [ ] At most one primary action appears in the top bar. Today and Offer detail use `Copy buy link`.
- [ ] No text renders below 11px; no information renders below 12px.
- [ ] Every control is at least 40px high at 1280 and 44px at 390.
- [ ] The focused control shows a 2px blue ring at a 3px offset.
- [ ] No chart, gauge, sparkline or KPI card is visible.
- [ ] No provider secret, bearer token, buyer email or build note is visible.
- [ ] The page has no horizontal scroll at 390.

### Today

- [ ] The heading is `Today`.
- [ ] The subtitle is `Your shop is live. Payments are paused while Hummingbird verifies your account.`
- [ ] Exactly four figures appear, in this order: `Paid today`, a caption starting `Awaiting payment ·`, `Access in use`, `Orders this week`.
- [ ] One amber warning is visible. Its heading is `Payments are paused`.
- [ ] The warning contains `Orders paid before 21:20 are unaffected`, `No action from you`, the address `willa@willow-labs.dev` and a `Contact support` link.
- [ ] The warning has no action button of its own.
- [ ] `Your buy link` appears above the sales table, with the URL and a `Copy` button.
- [ ] The link caption contains `Send this to buyers. They need no account.`
- [ ] `Recent sales` lists Order, Offer, Buyer, Time, Amount and Status, and `All sales →` is present.
- [ ] `Access today` shows used / total, requests left, the active dates and `1 paid code not claimed` as a sentence.
- [ ] `This week` lists `Paid`, `Fees`, `You receive` and `Payment rate`.
- [ ] The project panel shows the project name and `2 offers · 3 sales.`
- [ ] No buyer email is visible.

### Offers

- [ ] The heading is `Offers`; the subtitle is `What buyers can buy, and what they get.`
- [ ] One row per offer shows name, link or `Not published yet`, price, quota, validity and state pill.
- [ ] The published row shows the public URL `hummingbird.market/b/starter-pack` and `Copy link`.
- [ ] Filter chips show `All`, `Live`, `Draft` and `Waiting on Hummingbird` with counts.
- [ ] The first offer's pill reads `Waiting on Hummingbird`; the draft's pill reads `Draft`.
- [ ] A panel headed `Why the first offer is waiting` says the offer is live but the Buy button is off, and offers `Open offer` and `Contact support`.
- [ ] The draft panel contains `Draft. Publishing makes it buyable and opens its buy link.` and `Publish offer`.
- [ ] `Pricing versions in use` lists Offer, Current version, Price, Quota, Used by and Updated.
- [ ] No separate Plans, Items, Coupons or Entitlements destination appears.
- [ ] No full payment secret or account token is visible.

### Offer detail

- [ ] The breadcrumb reads `Offers / Starter pack`.
- [ ] `Copy buy link` is primary; `Edit` is secondary.
- [ ] The summary reads `100 requests · 30 days · $5.00 · for Default` and the state pill is present.
- [ ] One amber warning names Paddle, the masked account `acct_7F3Q`, the buyer effect, `No action from you` and the email address.
- [ ] The buy link field shows `https://hummingbird.market/b/starter-pack` with `Copy` and `Preview`.
- [ ] The buyer view contains the sample request, `Sold by Willow Labs`, the title, the description, `$5.00`, `Paddle · secure`, `BUYING IS PAUSED` and a disabled `Buy now · paused`.
- [ ] `Price versions` marks `v1 · current` and offers `New price version`.
- [ ] `What you receive` contains the exact fee sentence and the tax sentence.
- [ ] The three figures `Orders`, `Paid` and `Access in use` are present.
- [ ] Editing is not the primary action.

### Sales

- [ ] The heading is `Sales`; the summary shows both paid and awaiting totals.
- [ ] The ledger columns are Order, Offer, Buyer, Provider, Time, Amount, Status.
- [ ] A day band names the day; a subtotal row reads `Subtotal · 2 paid · 1 awaiting` and shows the day total.
- [ ] Selecting a row opens a fixed right-hand inspector. The table does not shift or change height.
- [ ] The inspector shows offer and version, masked buyer ref, payment, fulfilment, claim, access and provider.
- [ ] The inspector's money block reads `Buyer pays $5.00. Paddle keeps $0.45. You receive $4.55. That is 9.0% of the sale.`
- [ ] The footer says all times are local and day totals include paid and unpaid orders.
- [ ] No buyer email address appears anywhere.

### Access

- [ ] The heading is `Access`; the summary shows access in use and codes not claimed.
- [ ] An active access panel shows the masked ref, offer, order, issue and end dates, `34 / 100 used`, the remaining count, last request and a progress bar.
- [ ] The claims list holds unclaimed codes only and is labelled `Masked · never the code`.
- [ ] A claim ticket shows a mask such as `9F3A ••••`, `Issued`, `starts on claim` and a `Reveal code` button.
- [ ] The audit sentence is visible before any reveal: `Revealing a code is recorded in the audit log and shown only until you close the row.`
- [ ] Aggregate figures for active access, requests used and codes not claimed are visible.
- [ ] The ended-access panel contains the revocation sentence and `Ended` / `Revoked` counts.
- [ ] No full claim code is visible before a reveal.

### Shop

- [ ] The heading is `Shop`; the subtitle is `One service, one payment account, one set of prices.`
- [ ] Store URL shows `hummingbird.market/s/willow-labs`, an `In use` state, the provenance sentence and `Replace` / `Remove`.
- [ ] One amber warning is headed `Payment account not verified`; it names Paddle, `acct_7F3Q`, the attached date, the request date and Hummingbird as owner.
- [ ] The warning ends with `Hummingbird owns this step and no action is needed from you.`
- [ ] Pricing options list currencies, quota units, validity presets and operations, with `Edit pricing options`.
- [ ] Payouts shows `Next payout · 1 Dec`, `$9.10`, the provider rule and one link out to Paddle. No payout editing exists.
- [ ] History entries are plain sentences, with `Open full log`.
- [ ] Alerts states the one-per-type-per-order rule.
- [ ] Notification email shows `willa@willow-labs.dev` and `Change`. It never shows `Set email`.
- [ ] No secret, write key, bearer token or tax control is visible.

### Buyer desktop

- [ ] The header shows `HUMMINGBIRD` and `Secure checkout · Paddle`.
- [ ] The sample request block shows `POST /v1/classify`, `{ "image": "flower.jpg" }`, the arrow, `{ "label": "daisy", "score": 0.97 }` and `SAMPLE REQUEST · 100 PER PACK`.
- [ ] The seller line reads `Sold by Willow Labs` with `Contact` and `Terms`.
- [ ] The title is the offer name; the description names the quota, the claim, the API key and the 30 days from claim.
- [ ] The benefit list contains `100 requests, counted per call`, `Starts when you claim, not when you pay`, `One code, one buyer, no account` and the endpoint with `Docs, limits and error codes`.
- [ ] The price panel shows `Price`, `$5.00` and `One payment · access lasts 30 days from claim`.
- [ ] The email field is labelled `Email · for recovery only` (rendered uppercase) and `Why we ask` is present.
- [ ] `BUYING IS PAUSED` and its reason precede the disabled `Buy now · paused` button.
- [ ] The fine print contains the Paddle/no-account sentence and the seller's-terms sentence.
- [ ] `Have a coupon?` and `Apply` are present.
- [ ] No project, plan version, sidebar or internal state word appears.

### Buyer phone

- [ ] The header shows `HUMMINGBIRD` and `SECURE`.
- [ ] The reading order is sample request, title, description, price, benefits, email, paused box, buy button.
- [ ] The price line shows `$5.00` and `30 days`.
- [ ] The benefit list contains `100 requests, counted per call`, `Starts when you claim`, `No account needed` and `Docs, limits and error codes`.
- [ ] The email label reads `EMAIL · FOR RECOVERY ONLY`.
- [ ] `BUYING IS PAUSED` and its reason are visible.
- [ ] `Buy now · paused` is full width, disabled and 44px high.
- [ ] The footer shows `Sold by Willow Labs` and `Recover purchase`.
- [ ] The receipt screen shows `Payment received.`, `Keep this page. It is your receipt.`, `CLAIM CODE · USE ONCE`, the full code, `Claim this code` at 44px, `Paid` and `Ready to claim`.
- [ ] The access screen shows `Your access is live. Use this key with the endpoint.`, masked `hb_live_••••••7B56` with `Copy`, `Endpoint`, `Requests left`, `Expires`, and the footer `Sold by Willow Labs` / `Receipt`.
- [ ] The Today phone shows the date, `Today`, the paid figure, the waiting warning with `No action from you.`, the buy link with `Copy`, recent sales, and the five-item bottom tab bar.
- [ ] No account, project or plan word appears on any buyer screen.

### Machine-readable block

- [ ] The heading is `The same offer, machine-readable`, with `For agent buyers`.
- [ ] The offer block contains `sku`, `price`, `unit`, `quantity`, `validity_days`, `starts`, `delivery`, `availability` and `reason`.
- [ ] `price` is an object with amount `"5.00"` and currency `"USD"`.
- [ ] `availability` is `"paused"` and `reason` is `"seller_payment_unverified"` in the blocked state.
- [ ] The receipt block contains `order`, `claim_code`, `api_key`, `endpoint`, `requests`, `expires_at` and `state`.
- [ ] `state` is `"ready_to_claim"`; `claim_code` uses the same format as the receipt screen.
- [ ] The footnote says an agent reads availability before it pays and receives a typed credential.
- [ ] The human page and the machine block agree on sku, price, unit, quantity and validity.

## 10. Out of scope

- N/A: **payouts** — no payout engine, schedule editor or balance maths. Shop shows the provider's next payout read-only and one link out to Paddle.
- N/A: **tax** — Paddle collects tax. There is no tax UI and no tax line beyond the fee sentence.
- N/A: **integrations** — connect, do not build. No app store, marketplace or webhook to a creator-chosen endpoint.
- N/A: **refunds and guarantee copy** — not designed. Do not invent a promise.
- N/A: **verification ETA** — cannot be invented. The UI never shows a countdown.
- N/A: **operator console screens** — an internal tool. The creator sees only the wait and its owner.
- N/A: **dark mode**.
- N/A: **teams, roles and multi-user access**.
- N/A: **analytics, forecasts and charts**.
- N/A: **marketing pages**.

## 11. Open items

- The buyer phone header reads only `SECURE`; the truncation is unfixed.
- A pending buy-button state after the click is not drawn.
- What happens to an order stuck in `Awaiting payment` is a product decision, not interface.
- `Contact support` has no destination in the concept.
- Coupon management is not drawn; the buyer's `Have a coupon?` row is the only coupon surface.
- The full enum for `availability`, `reason` and `state` is not frozen; see §7.

## 12. Freshness

- Frozen on 2026-12-05 from the accepted direction.
- Line 1 names the commit that added this file. The stamp changes only through a new acceptance round, never through an edit.
- Evidence: `concept.html`, sha256 `697a30e449d2091ebc9fb28bff105828583bfff14fd45d79c69eed48fe74dceb`; nine PNGs under `design/current/screens/`.
- Re-check when `docs/spec.md` is re-locked, the concept is re-accepted, or a new usability round runs.
- N/A: automatic staleness detection.
