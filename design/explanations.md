# Quiet console explanations

Status: approved by Ian Luo on 2026-12-19 and implemented in the dashboard on
2026-12-19. The implementation changes presentation only; it does not change the
product spec or any other locked design decision. On 2026-12-20 the offer edit,
new offer wizard, and coupon sheet moved from the old pill-style `HelpToggle` to
this quiet `?` rule as well. On 2026-12-21 the two Account helper sentences moved
out of `?` onto the Account topic pages: they show under the email on Account /
Notifications and under the Account ID and Sign-in rows on Account / Identity
(owner decision 2026-12-21). Plan and sign-in notices sit in the console
`Messages` popover. On 2026-12-22 Setup / Project and Setup / Your service split
into an index and topic pages; the `?` marks and their texts moved with their rows
onto the topic pages, and the sheet-only field hints became `?` marks on the
inline fields. See [Setup topic pages (2026-12-22)](#setup-topic-pages-2026-12-22). On 2026-12-22 the
offer edit sheet gained Name (slug) and optional Display name labels, the new offer
wizard gained Name, and every quiet `?` mark moved onto the label line, not raised
(item 381).

The creator console currently shows many always-visible explanation sentences.
Those sentences stay in the product. They become quiet: hidden until a person
asks for them.

The approved closed and open mocks are in
[`docs/evidence/console-quiet-explanations/`](../docs/evidence/console-quiet-explanations/).
The open mocks were redrawn so the Services popover does not cover
`Removal is blocked while offers use a service.` The desktop open mock places
that popover below the warning, with the arrow under the `?`. When a kit HTML
page still draws an always-visible note, this document and those images win.

## Problem

Always-visible help clutters the console. The help is still needed. Hide each
explanatory sentence by default, and leave a small mark that a person can open.

## Visual

- Hide each explanatory sentence by default.
- Put a small orange `?` on the same line as the text it explains, immediately
  after it, not raised. Row height does not change.
- The `?` has no box and no border.
- Do not draw a dashed border or a background around the part. Those treatments
  were rejected once the `?` sits on the text itself.
- Orange is `#f26b21` on paper and cream, and `#ff7d2e` on dark panes.
- When the `?` is hovered, or its popover is open, it fills orange so it reads
  as active. The closed state stays quiet.
- The popover uses a paper background, an ink border, a hard offset shadow, and
  square corners, matching the existing Rally console style.
- Do not shrink explanation text below the existing 13 px floor.

## Placement

- The `?` sits on the same line immediately after the text that needs the
  explanation, not at the top right and not in the corner of the card.
- For a grouped part, put the `?` on the heading text.
- On sheets, attach it to the field label, and keep it clear of Close and Back.
- On Plans, attach it to the end of the sentence under the list, not the
  version column.
- On offer detail, attach it to the validity text, the Buy link, and the API
  heading, not the LIVE stamp.

## What stays visible

Never hide status, errors, or archive and consequence warnings. Plan and sign-in notices sit in the console Messages popover.

`Removal is blocked while offers use a service.` stays visible.

State notes stay visible, including `Publish appears on a draft.`

Empty states, counts, placeholders, and the values a person is editing stay
visible. A field placeholder is not an explanation.

## Interaction rule

This is one rule for every quiet `?`, on desktop and on mobile.

The `?` is its own button. Its visible mark is small, but its invisible tap
area extends to the right along the same label row and must not reach into the
input above or below that row. Do not make the whole label tappable. Do not add
extra spacing between fields to enlarge the tap area.

Tap the `?` to open its popover. Tap the `?` again, or tap outside the popover,
to close it. Escape closes it. Keyboard focus shows a visible focus ring. Only
one popover is open at a time.

The popover opens below the `?`. When opening below the `?` would cover a
warning that must stay visible, such as `Removal is blocked while offers use a
service.`, it moves below the warning and keeps its arrow under the `?`. It
flips above or shifts sideways only when there is no room below or it would
leave the screen. Ian kept this rule on 2026-12-19. The open mocks follow it:
the desktop Services popover sits below the warning with its arrow under the
`?`.

The orange tint on
[`mobile-touch-example.png`](../docs/evidence/console-quiet-explanations/mobile-touch-example.png)
is only a diagram of that invisible tap area. Panel 1 draws the whole label as
one button; that is rejected. Panel 3 draws oversized 44 px boxes that overlap
the inputs; that is rejected. Panel 2 shows the open popover placed so the
removal warning stays fully visible. The rule above is the finalized rule.

## Converted HelpToggle screens

Offer edit, the new offer wizard, and the coupon sheet previously used the
pill-style `HelpToggle`, which revealed help inline and allowed more than one
toggle to be open. On 2026-12-20 those screens moved to the quiet `?` popover
above. The old `HelpToggle` is removed. The help copy is unchanged except for the
three new hints added on 2026-12-22: the offer edit Name hint "The offer title in
the console and part of the link. Use lowercase letters, digits, and hyphens.",
the wizard Name hint "The offer title in the console and part of the offer link.
Buyers see this name when Display name is blank.", and the shared Display name
hint "Optional. The buyer sees this name on the offer page. Leave blank to show
the Name." Each `?` sits on the label line.

The three screens carry 29 quiet `?` marks:

| Screen | Marks | `?` sits on |
| --- | --- | --- |
| Offer edit | 11 | `Name`, `Display name`, `Description`, `Image`, `Service`, `Product reference`, `Plan`, `Layout`, `Icon URL`, `Hero URL`, `Gallery` |
| New offer wizard | 13 | `Plan`; `Plan name`, `Price`, `Currency`, `Quota`, `Unit`, `Validity` for a new plan; `Name`, `Display name`, `Description`, `Image`, `Product reference`, `Service` |
| Coupon sheet | 5 | `Code`, `Type`, `Percent`, `Amount`, `Max redemptions` |

Validation errors, required notes, status notes, placeholders, and current
values stay visible on these sheets.

## Setup topic pages (2026-12-22)

Locked in `ux.md` and `design-system.md` (rule 25). The index pages (Project,
Your service) carry no `?`. Each mark sits on the label of the row, field or
list it explains. The texts are the approved ones below; the popover keeps the
title as the label and the body as the text.

| Page | `?` sits on | Popover text |
| --- | --- | --- |
| Project / Name | `Name` | only you see this |
| Project / Name | `Buyer-facing name` | shown on the buy page |
| Project / Payment | `Payment paths` (read view) | `Provider checkout.` Buyers pay on your checkout page — any payment service or link. Clicking Buy sends them there. Needs: the URL. / `Direct sale.` You collect payment your own way; every cent stays with you. We record the sale and hand your buyer a claim code. Needs: nothing. / Each mode chooses its own payment paths. You can turn on one or both for a mode. Saving one mode never copies it to the other. / The platform sends the active mode automatically in the X-Hummingbird-Mode header and mode field, and that mode's params in the X-Hummingbird-Params header and params field. |
| Project / Payment | `Sandbox` or `Live` (edit heading) | The platform sends the active mode automatically in the X-Hummingbird-Mode header and mode field, and that mode's params in the X-Hummingbird-Params header and params field. |
| Project / Payment | `Provider checkout` (checkbox) | Buyers pay on your checkout page. Needs a checkout URL. |
| Project / Payment | `Direct sale` (checkbox) | Buyers pay you directly and get a claim code. Needs nothing. |
| Project / Payment | `Checkout URL` (field label) | HTTPS URL, no credentials. Buy sends buyers to this page. |
| Project / Offer options | `Lists` | Each currency needs three uppercase letters. Offers may use any listed here. / The unit buyers see. Each row is one unit. / Offers pick one of these access lengths. / Each cost comes from the plan. Each row is one operation name. / All four lists are one set that plans and offers draw from. |
| Project / Offer options | `Currencies` | three uppercase letters per row, like USD |
| Project / Offer options | `Units` | the unit buyers see |
| Project / Offer options | `Validity presets` | seconds; each row shows what buyers see |
| Project / Offer options | `Operation names` | optional; each cost comes from the plan |
| Project / Archive | none | The danger sentence and the confirm consequences stay visible. |
| Your service / Endpoint | `Creator endpoint URL` | This is the creator service endpoint URL the platform calls to check offer availability. Every offer in this project uses it. Each offer also picks one service for the buyer's use link. With no endpoint: Add the creator service endpoint URL the platform calls to check offer availability. Every offer in this project uses it. |
| Your service / Endpoint | `Service secret` (row and field label) | Hummingbird sends this secret as `Authorization: Bearer` when it calls your service. Your service checks it. It is not your API token. |
| Your service / Services | `Picked by offers` | When you create or edit an offer, you pick one of these services and the offer uses its current Service URL. Linked offers follow edits to the service path. |
| Your service / Services | `Name` (field label) | shown in the offer service picker |
| Your service / Services | `Path` (field label) | required · starts with / · stays on the Creator endpoint domain |
| Your service / Guide | `Public guide` | The Creator API base URL, API token auth, endpoint contract, curl and paid-notice examples are in the public guide. |

Stays visible on the topic pages: the endpoint actions sentence (`Saving asks
your service for availability first and writes nothing when it does not
answer. Test checks the availability route and each checkout URL with the saved
service secret and reports what each one says. Remove is refused while an
offer still names this endpoint, and the page says which offer.`), the regenerate
note (`Regenerate replaces it in place; the old secret stops working at once.`),
the generate note (`Generate creates the endpoint and its service secret. The
secret is shown once. Copy it now — it will not be shown again.`), `Saving a new
URL keeps the stored service secret.`, `Removal is blocked while offers use a
service.`, the archive and unarchive danger sentences and their confirm
consequences, the read values (paths, URLs, `Not set`, `Not chosen`, `No
endpoint yet`, `No services yet`, `No offer uses this endpoint yet.`, `—`), the
`Saved.` notes, `The project is archived.` hints, and every validation and error
note. The service secret pane shows its two sentences visibly: `Secret stored —
write-only. Copy it now — it will not be shown again.` and `Hummingbird sends
this secret as Authorization: Bearer when it calls your service. Your service
checks it. It is not your API token.`

What moved: the Sandbox / Live config sheet hints (`HTTPS URL, no credentials…`,
the Provider checkout and Direct sale checkbox sentences, the mode delivery
note) are now the `?` marks on the Payment topic page's inline fields; the Offer
options sheet hints are now `Lists` and the four list labels on the Offer
options topic page; the Edit service / Add service hints are now the `Name` and
`Path` field marks on the Services topic page; the Replace endpoint / Add
endpoint `URL` hint is the `Creator endpoint URL` mark on the Endpoint topic
page.

## Inventory

Inventory taken from the creator console on `master` at `c58b822`, and checked
again after `43e8ebd`. The earlier baseline named in the request, `50564c3`,
has the same always-visible explanation set for these surfaces. The approved
reference images still show the earlier header; the quiet `?` design does not
depend on that header.

Offers list and Sales list have no always-visible explanations. Setup index and
Activity have none.

### Setup / Project

Eleven always-visible explanations, grouped as Name; Payment paths;
Buyer-facing name; Offer options. The approved Project mocks show that
grouping.

| Group | `?` sits on | Hidden text today |
| --- | --- | --- |
| Name | `NAME` | `only you see this` |
| Payment paths | `PAYMENT PATHS` | `Provider checkout.` Buyers pay on your checkout page — any payment service or link. Clicking Buy sends them there. Needs: the URL. |
| Payment paths | `PAYMENT PATHS` | `Direct sale.` You collect payment your own way; every cent stays with you. We record the sale and hand your buyer a claim code. Needs: nothing. |
| Payment paths | `PAYMENT PATHS` | Each mode chooses its own payment paths. You can turn on one or both for a mode. Saving one mode never copies it to the other. |
| Payment paths | `PAYMENT PATHS` | The platform sends the active mode automatically in the X-Hummingbird-Mode header and mode field, and that mode's params in the X-Hummingbird-Params header and params field. |
| Buyer-facing name | `BUYER-FACING NAME` | `shown on the buy page` |
| Offer options | `OFFER OPTIONS` | Each currency needs three uppercase letters. Offers may use any listed here. |
| Offer options | `OFFER OPTIONS` | The unit buyers see. Each row is one unit. |
| Offer options | `OFFER OPTIONS` | Offers pick one of these access lengths. |
| Offer options | `OFFER OPTIONS` | Each cost comes from the plan. Each row is one operation name. |
| Offer options | `OFFER OPTIONS` | All four lists are one set that plans and offers draw from. |

Stays visible on Project: the status sentence (`Live buyers can open its
offers` and the other status notes), the chosen payment paths and checkout
URLs, the option rows, and the archive warning `This stops selling the
service. Buyers can no longer open the project or its offers.`

### Setup / Your service

Four notes today: endpoint URL, actions, services, public guide.

Grouping recorded from the approved Your service mocks:

- **Creator endpoint URL.** The endpoint note hides behind `CREATOR ENDPOINT URL?`.
- **Actions note stays visible.** It is not folded into the endpoint `?`. The
  page keeps this sentence visible: `Saving asks your service for availability
  first and writes nothing when it does not answer. Test checks the
  availability route and each checkout URL with the saved service secret and
  reports what each one says. Remove is refused while an offer still names this
  endpoint, and the page says which offer.` The last clause is a remove
  consequence, so the whole actions note stays visible.
- **Services.** The services explanation hides behind `SERVICES?`. The current
  combined note is split: the popover holds `When you create or edit an offer,
  you pick one of these services and the offer uses its current Service URL.
  Linked offers follow edits to the service path.` The warning
  `Removal is blocked while offers use a service.` stays visible under the
  list.
- **Public guide.** The guide note hides behind `PUBLIC GUIDE?`.

| `?` sits on | Hidden text today |
| --- | --- |
| `CREATOR ENDPOINT URL` | This is the creator service endpoint URL the platform calls to check offer availability. Every offer in this project uses it. Each offer also picks one service below for the buyer's use link. |
| `CREATOR ENDPOINT URL` | When no endpoint is set: Add the creator service endpoint URL the platform calls to check offer availability. Every offer in this project uses it. |
| `SERVICES` | When you create or edit an offer, you pick one of these services and the offer uses its current Service URL. Linked offers follow edits to the service path. |
| `PUBLIC GUIDE` | The Creator API base URL, API token auth, endpoint contract, curl and paid-notice examples are in the public guide. |

### Setup / API tokens

Two notes today.

| `?` sits on | Text | Treatment |
| --- | --- | --- |
| `Where it goes` | set it in your service; your service sends it to the platform. It is not the service secret. | Hide behind `?` |
| (none) | A token is shown once, when it is issued. Revoking it stops your service at the next call; there is no grace period. | Stays visible. This is a consequence warning. |

The issue sheet names `HUMMINGBIRD_API_TOKEN`, says `It is not the service secret.`,
and offers `Copy` and `Copy env line`.

### Offer detail

Three visible explanations. State notes stay visible.

| `?` sits on | Hidden text today |
| --- | --- |
| the validity text beside the price, such as `500 credits · 30 days` | Valid from the day the buyer redeems the code. |
| the Buy link | same link for every buyer |
| the `API` heading | Call the claim code route from your server with an API token, or give an outside system an item-scoped integration link. Each call records one Direct sale and returns one claim code. |

Do not put a `?` on the LIVE stamp.

Stays visible: `Publish appears on a draft.`, draft and archive refusals,
errors, and the API route facts.

### Plans

One always-visible explanation under the list:

`Each plan has one active version. Adding a version or rolling back moves every
offer using the plan. No offer pins its own version.`

Hide that sentence by default. Put the `?` under the list, at the end of the
line that sentence occupies. Do not put the `?` on the version column. The
version-change confirm and the note that names which offers move stay visible:
those are consequence warnings.

### Sheets with always-visible field hints

On every sheet below, hide the hint behind a `?` on the field label. Keep the
`?` clear of Close and Back. Placeholders stay in the inputs.

**Record a sale**

| `?` sits on | Hidden text today |
| --- | --- |
| `PAYMENT` | Mint a one-time link for a buyer who paid you outside checkout. The link issues a code when the buyer opens it; it is not a reissue of an existing code. |
| `AMOUNT` | optional; leave blank when the offer price applies |
| `PAYMENT CODE` | optional; the other platform's transaction or receipt number |
| `CHANNEL` | where the payment happened; only you see this |

`OFFER` has no hint, so it gets no `?`. After mint, `Send it to the buyer once.
The link expires on its own.` stays visible: the link is shown once.

**Replace endpoint / Add endpoint**

| `?` sits on | Hidden text today |
| --- | --- |
| `URL` | the creator service endpoint URL the platform calls |
| `Service secret` | Hummingbird sends this secret as Authorization: Bearer when it calls your service. Your service checks it. It is not your API token. |

The generate / regenerate notes stay visible. They say the secret is shown
once, or that the old secret stops working at once. The shown-once pane names
`HUMMINGBIRD_SERVICE_SECRET`, shows `Copy env line`, and says `It is not your API
token.`

**Edit service / Add service**

| `?` sits on | Hidden text today |
| --- | --- |
| `Name` | shown in the offer service picker |
| `Path` | required · starts with / · stays on the Creator endpoint domain |

Inline validation errors stay visible.

**Sold elsewhere**

| `?` sits on | Hidden text today |
| --- | --- |
| `Payment code` | optional; the other platform's transaction or receipt number |
| `Where did you sell it?` | optional; for your own records |
| `Amount paid` | optional; the item price when blank |

After issue, the shown-once claim-code note and the payment-code binding note
stay visible.

### Other console sheets and notes

These places also show always-visible explanation or hint text. The same quiet
`?` rule applies, except where the text is status or a consequence.

| Place | Text today | Treatment |
| --- | --- | --- |
| Rename project | only you see this name | Hide behind `?` on the Name label |
| Buyer-facing name sheet | shown on the buy page; one name for your account | Hide behind `?` on the Name label |
| Sandbox / Live config | HTTPS URL, no credentials. Buy sends buyers to this page. | Hide behind `?` on Checkout URL |
| Sandbox / Live config | Provider checkout / Direct sale checkbox sentences | Hide behind `?` on each path name |
| Sandbox / Live config | Mode delivery note | Hide behind `?` on the sheet's mode heading |
| Offer options sheet | Each list is a set of choices. Add one row per option; remove a row to take it off future plans and offers. | Hide behind `?` on `Lists` |
| Offer options sheet | three uppercase letters per row, like USD; the unit buyers see; seconds; each row shows what buyers see; optional; each cost comes from the plan | Hide behind `?` on each list label |
| Issue token sheet | your service · no offer edits | Hide behind `?` on Scope |
| Issue token sheet | the console never shows it again | Stays visible. Shown once. |
| Account / Notifications | platform alerts go here, never to buyers | Stays visible under the email. |
| Account / Identity | linked by the operator | Stays visible under the ID. |
| New project sheet | New projects start in Sandbox. Creating one switches the console to Sandbox view. | Hide behind `?` on the name field label |
| Switch project sheet | Showing Live/Sandbox projects only… | Stays visible. This is view status. |
| Plan sheet | credits per call | Hide behind `?` on Operation costs |
| Plan sheet | N offers on this plan; adding a version or rolling back moves every one… | Stays visible. Consequence of a version change. |
| Plan sheet | Adding vN moves … | Stays visible. Consequence warning. |
| Integration link sheet | This link is shown only once… | Stays visible. Shown once. |
| Buyer preview sheet | This offer is a draft, so the public buyer page is not open yet. | Stays visible. State note. |
| Buyer preview sheet | The use link is issued on the buyer page… | Hide behind `?` on Use link |
| Sale pane | One confirmed action… / Resend paid notice shows only… / No reissue, no revoke… | The first two hide behind `?` on the action. `No reissue, no revoke; the claim rules are final` stays visible: it is a consequence. |
| Go live row | set up and test it; it cannot sell until it is live | Stays visible. Status. |
| Service plan | pending change, period end, grace, upgrade and downgrade sentences | Stays visible. Status and billing consequence. |
| Setup / Project mode switch | These offers stop selling immediately… | Stays visible. Consequence warning. |

Offer edit, the new offer wizard, and the coupon sheet now use the quiet `?`
like the rest; see [Converted HelpToggle screens](#converted-helptoggle-screens).

## Reference images

| File | What it shows |
| --- | --- |
| `01-your-service-quiet-closed-1440.png` | Your service, desktop, closed |
| `02-your-service-quiet-open-services-1440.png` | Your service, desktop, Services popover open below the warning, arrow under the `?` |
| `03-project-quiet-closed-1440.png` | Setup / Project, desktop, closed |
| `04-record-sale-quiet-closed-1440.png` | Record a sale, desktop, closed |
| `01-your-service-quiet-closed-390.png` | Your service, phone, closed |
| `03-project-quiet-closed-390.png` | Setup / Project, phone, closed |
| `04-record-sale-quiet-closed-390.png` | Record a sale, phone, closed |
| `mobile-touch-example.png` | Tap-area diagram. Orange tint is the invisible hit area only. Panel 2 keeps the removal warning fully visible. Panel 3 is the rejected overlapping 44 px boxes. |

## Out of scope

- No change to `docs/spec.md` behavior from the 2026-12-19 quiet-explanation
  record; the 2026-12-22 offer edit and quiet `?` placement changes are recorded
  in the spec.
- Kit HTML pages were not redrawn for the 2026-12-19 record; the images above
  are the approved quiet mocks. On 2026-12-22 the nine Setup / Project and
  Setup / Your service kit pages were redrawn to the topic pages with these
  marks; their screenshots are in `docs/evidence/design-kit-project/` and
  `docs/evidence/design-kit-your-service/`.
