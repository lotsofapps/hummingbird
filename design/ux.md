<!-- design:locked:da7ba99 2026-12-10 -->
# Hummingbird UX (v1)

Status: locked 2026-12-10. Written 2026-12-10, after the owner asked for a simpler UX: interaction, page separation, layout and where functions sit. Structure A (project is a header switch) was chosen by the owner on 2026-12-10; the owner approved the split, the trail and the icon map and locked the document on 2026-12-10. Every page here is drawn in this folder (open `index.html`). The earlier one-page mocks were retired and removed; git history holds them.

## What the console is for

- One creator, a developer, checks it between other work.
- Three jobs: **sell** (set up what people can buy), **watch** (a sale becomes paid, claimed, used), **fix** (act on the one thing stuck).
- The buyer path is separate and is already designed: item page, checkout, purchase status, access page.

## The rule that makes it simple

- One object per page. A page never lists two different things.
- Read pages never edit setup; setup pages never show live data.
- State lives with the object that owns it. A claim belongs to one order. An entitlement belongs to one order. A delivery belongs to one order. None of them is a list of its own.
- Anything that is one-to-one with an order is shown inside that order, not on a page.

## Destinations: 9 → 3

| Before | After |
|---|---|
| Projects (a gate before anything) | A project switch in the header. No project home. |
| Orders | **Sales** |
| Claims | Inside a sale |
| Entitlements | Inside a sale |
| Webhooks | Delivery line inside a sale; connection state in Setup |
| Items | **Offers**, one page per item |
| Plans | Inside its offer |
| Coupons | Inside their offer |
| Connections, Keys, Sign-in | **Setup** |
| Audit log | Activity inside Setup; history inside a sale |

## Pages

### Sales (opens here)

- Head: today's money, the counts that matter (`$140 today · 12 paid · 3 waiting`).
- One strip for what needs a person: `3 need you · 1 failed · 1 held · 1 to resend`, with `Show`.
- One list, newest first, one line per sale: time, item, masked buyer ref, amount, stage (`paid`, `claimed`, `in use`, `failed`, `held`).
- A row opens in place, never a new page. The claim pane holds the code (masked), `Shown once. Reissue it if the buyer lost the code.`, payment (provider, verified, txn), access (budget left, expiry), delivery (delivered, ms), and the actions `Reissue code`, `Revoke access`, `History`.
- The pane is the one glass pane on the page: it holds the thing you act on, the way the buyer page holds the access key.
- Filters: stage. The project is the header switch, not a page.

### Offers

- A short index, not a catalogue: `3 items · 2 live`; one row per item with name, `$12.00 · 500 credits · valid 30 days`, and state (`live`, `waiting for Paddle price`). `New item` sits under the list.
- An item page holds its whole offer: name and state, the price, quota and validity, endpoint, provider (`Paddle · suggested at this price`), coupons, publish state, and the real-money line as three rows (`Buyer pays $12.00 · Paddle keeps $1.10 · You receive $10.90`). It opens with the trail `Offers / xA568`.
- The buy link `hmb.sh/xA568` with `Copy` is the pane: one link for every buyer.
- A quiet sheet beside it shows what the buyer sees: `500 Credits` and the access key, marked `Keep it safe. This is the only time it is shown.`
- On a narrow screen the buy link comes first, then the offer, then the buyer sheet.

### Setup

- A short index of five small pages, one question each, each with its state in plain words: `Project`, `Your service`, `Payments`, `Server keys`, `Activity`. No tables, no routes on the index.
- Every page under Setup opens with the trail `Setup / <page>` above its title; the trail is the way back.
- Project: name, buyer-facing name, `Rename`, `Archive project`.
- Your service: the creator endpoint. Host, which items use it, when it last changed, `Replace`, `Remove`. Saving asks the service for metadata first; reachability is not probed; a refused removal names the item that still holds it.
- Payments: the provider connection, read-only. Account, connected date, which items use it, and `Secrets are never shown here`. The rotation is written once, in four steps (add connection, repoint items, verify one event, retire the old row), because a rotate button would be refused by the database. The operator route is named once, in prose.
- Server keys: keys with last use, `Create key`, `Revoke`.
- Activity: the audit log for the project, `Open log`.
- No pane anywhere in Setup: these are settings, not live objects.

## Navigation

- Three words, always in the same place: `Sales`, `Offers`, `Setup`. A project chip (`Northline`) and an account menu sit in the header.
- Each word carries one icon, always beside the word, never instead of it.
- No submenus, no settings sections.
- Desktop: a slim left rail, the current page marked by a 2px ink bar. At 620 and below: the same three in a bottom bar, the current page marked by a 2px ink line on top.
- Inside a place, a trail above the title answers "where am I" and is the way back: `Setup / Your service`. The place is a link in label ink; the current page is ink at full strength; the slash is faint. One level only: place, then page.
- The trail is not a second navigation. It never lists siblings, and a page that would need a second level is doing two jobs.

## Terms and icons

- One term, one icon, everywhere. The map below is the contract; a term that is not on it gets no icon until it is added here.
- An icon never stands alone: it sits beside its word. The narrow rail may stack the icon above its word.
- Drawn on a 24 grid, 1.5 stroke, round caps, no fill, `currentColor`. Sizes: 16 in the rail, 14 in a row or with an action, 12 inline.
- Idle icons draw at 70% ink; the current place draws at full ink. Icons never take the accent or a colour of their own.

| Term | Icon | Where |
|---|---|---|
| Sales | receipt | rail |
| Offers | tag | rail |
| Setup | sliders | rail |
| Project | folder | Setup row |
| Your service | server | Setup row |
| Payments | card | Setup row |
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

- The icons above are a first sheet; they may be redrawn before implementation. The map is the part that must not drift.

## Interaction rules

- Expand in place. Nothing that a person checks moves them off the list.
- One action per state: a held sale offers nothing but wait; a paid sale offers resend; a claimed sale offers revoke.
- Copy and reveal are the only two-step actions, because both are destructive to repeat.
- Each page has at most one pane, and the pane holds the live object a person acts on: the claim on Sales, the buy link on an Offer. A page with nothing live (Setup) has none.
- No dashboard, no KPI cards, no empty chart.

## Pane placement

- The pane never floats free of its object. On Sales it sits inside the opened row; on an Offer it sits beside the offer.
- Everything that is true of exactly one order (payment, claim, access, delivery) sits in that order's pane, not on a page.
- On a narrow screen the pane comes first, then the object it belongs to.

## Not designed

- Operator surfaces: N/A, internal.
- Tenant provisioning and identity linking: N/A, the operator does it.
- Sign-up and account settings: N/A, one linked identity.

## Open

- Locked by the owner on 2026-12-10 (`<!-- design:locked:da7ba99 2026-12-10 -->`).
- Structure A stands: the project is a header switch. B (a project page first) is dropped.
- The screens are mocked in the v3 style and reviewed at 940 and 390: Sales, Offers, Offer, Setup, plus Setup's Your service and Payments pages.
- The icons are a first sheet and may be redrawn before implementation; the term map is fixed.
- Create and edit sheets (new offer, create key, rename) are named but not drawn yet.
- Change this file only by re-running the design task and overwriting the lock marker.
