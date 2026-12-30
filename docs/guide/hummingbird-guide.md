# Hummingbird guide

Hummingbird is a digital-product platform for creator-run AI services. The
creator sells a prepaid plan through Provider checkout (buyer pays on the checkout page via a checkout URL) or a Direct sale (creator collects payment directly),
the buyer gets a claim code or access secret, and the creator's own service
meters usage against the purchased budget through the Usage API. The platform
keeps the books; it does not run the AI model, hold payment secrets, or rely on
a browser redirect as proof of payment.

This is the canonical guide. It is published as raw Markdown at `/guide.md`;
the shorter human guide is at `/guide`, and `/llms.txt` is the agent index.

## For agents

This section is the quick machine-readable contract. Read `/guide.md` for the
full text, examples, and endpoint details.

- **System:** prepaid entitlements for creator-run AI services. Creator setup,
  buyer checkout, signed payment notice, one-time claim redemption, and an
  atomic usage budget ledger.
- **Authoritative store:** PostgreSQL. The ledger is append-only. Usage
  decisions fail closed and never overspend.
- **Data format:** JSON UTF-8 on every API route. Amounts are integers in minor
  units (for example cents). Currency is three uppercase letters (`USD`).
  Identifiers and path ids are usually UUIDs unless noted.
- **Errors:** every error body is `{"code": "...", "message": "...",
  "request_id": "..."}`. Codes and remedies are in
  [Errors and remedies](#errors-and-remedies).
- **Auth:** creator routes take `Authorization: Bearer <API token>` or the
  dashboard session cookie. Usage API routes take only the Bearer API token.
  Public buyer routes need no auth. API token management routes require the session
  cookie. Operator routes require `OPERATOR_TOKEN`.
- **No-store:** all `/v1/*` and `/auth/*` responses carry `Cache-Control:
  no-store`. Never cache them in a shared cache.
- **Run ids:** send `X-Run-Id` when you have one; the platform echoes it and
  writes it on every log and money-path step for that buyer run.
- **Use link:** when the order snapshot has an offer service URL, claim
  redemption and purchase status return a use link shaped
  `<service_url>?hb_use=<secret>` (or `&hb_use=<secret>` when the service URL
  already has a query). The snapshot captures the resolved offer service URL at
  sale or ticket mint, so editing or deleting a service does not remove buyer
  access. The
  creator's server reads `hb_use` from the buyer request and calls
  `POST /v1/usage/hold` with `access_secret` from `hb_use`, `operation`, a
  block of `units`, and `ttl_seconds`. It counts units locally per request,
  settles actual units at the end, or releases the hold if nothing ran. Unused
  units return at settle or when the hold's TTL expires.
- **Never log:** API tokens, service secrets, access secrets, claim codes,
  purchase handles, ticket tokens or links, integration links or tokens,
  recovery sessions or codes, checkout keys, payment webhook secrets, use
  links or their `hb_use` code, `Authorization` or cookie headers, or buyer
  emails.
- **Public publish locations:** `/guide`, `/guide.md`, `/llms.txt` — all public,
  no sign-in route gate, served from the dashboard origin.

### Base URLs

All paths below are relative to the platform origin.

| Environment | Base URL | Notes |
| --- | --- | --- |
| Production | `https://flea-market-dashboard.onrender.com` | Public dashboard origin; `/v1/*` and `/auth/*` are routed to the APIs. |
| Staging | `https://flea-market-dashboard.onrender.com` | Staging public origin for the staging fleet. Free Render instances sleep when idle; wake them before a timed call. |
| Development | `http://127.0.0.1:8080` | Local stack default. |

The Creator API and Usage API are separate deployables behind the same public
origin. Use the origin your setup was provisioned with. In development the
dashboard proxies `/v1` and `/auth` to the local Creator API.

Raw guide files:

```text
/guide             human guide page, public
/guide.md          full canonical Markdown, public
/llms.txt          this agent section plus guide section index, public
```

### Endpoint index

| Area | Methods and paths |
| --- | --- |
| Auth | `GET /auth/providers`, `GET /auth/login`, `GET /auth/login/<provider>`, `GET /auth/me`, `POST /auth/logout`, provider callback `GET /auth/<provider>/callback` (OIDC also `/auth/callback`) |
| API tokens | `GET /v1/api-tokens`, `POST /v1/api-tokens`, `DELETE /v1/api-tokens/:tokenId` (session cookie only) |
| Projects | `GET /v1/projects`, `POST /v1/projects`, `PATCH /v1/projects/:id`, `PUT /v1/projects/:id/config/:mode`, `PUT /v1/projects/:id/marketplace`, `POST /v1/projects/:id/archive`, `POST /v1/projects/:id/unarchive`, `GET /v1/projects/:id/offer-options`, `PUT /v1/projects/:id/offer-options` |
| Project services | `GET /v1/services?project_id=`, `POST /v1/services`, `PUT /v1/services/:id`, `DELETE /v1/services/:id?project_id=` |
| Service plan | `GET /v1/service-plan`, `POST /v1/service-plan/checkout`, `POST /v1/service-plan/change`, `POST /v1/projects/:id/promote`, `POST /v1/projects/:id/demote`, `POST /v1/billing/waffo/webhook` |
| Plans | `POST /v1/plans`, `GET /v1/plans?project_id=`, `GET /v1/plans/:id?project_id=`, `PATCH /v1/plans/:name`, `DELETE /v1/plans/:name?project_id=`, `POST /v1/plans/:name/versions`, `POST /v1/plans/:name/rollback` |
| Offers and items | `POST /v1/offers`, `POST /v1/items`, `GET /v1/items?project_id=`, `GET /v1/items/:id`, `GET /v1/items/:id/preview?project_id=`, `PATCH /v1/items/:id`, `POST /v1/items/:id/publish?project_id=` |
| Creator endpoint | `GET /v1/connections?project_id=`, `POST /v1/connections`, `PUT /v1/connections/:id`, `DELETE /v1/connections/:id?project_id=`, `POST /v1/connections/:id/test?project_id=`, `POST /v1/connections/:id/secret?project_id=` |
| Profile and notifications | `PUT /v1/profile`, `GET /v1/notifications`, `PUT /v1/notifications` |
| Coupons | `GET /v1/coupons`, `POST /v1/coupons`, `PATCH /v1/coupons/:id`, `POST /v1/coupons/:id/deactivate` |
| Direct sale | `POST /v1/tickets`, `POST /v1/items/:id/claim-code`, `POST /v1/items/:id/integration-links`, `GET /v1/items/:id/integration-links?project_id=`, `DELETE /v1/integration-links/:id?project_id=` |
| Paid notice | `POST /v1/orders/:id/paid-notice` |
| Orders and creator reads | `GET /v1/orders?project_id=&limit=`, `GET /v1/orders/:id?project_id=`, `GET /v1/entitlements?project_id=&limit=`, `GET /v1/claims?project_id=&limit=`, `POST /v1/claims/:id/reveal?project_id=`, `GET /v1/entitlements/:id/balance?project_id=`, `GET /v1/audit?project_id=&limit=`, `GET /v1/alerts?project_id=&limit=` |
| Public buyer | Static buyer pages served by the buyer server on Render now and later from Cloudflare Pages (`/p/:publicId`, `/buy/:linkId`, `/purchase`, `/purchases`, `/recover`, `/redeem`, `/ticket/:token`) reading live data through the same-origin proxy (the buyer server now, the Pages Function later); API `GET /v1/public/config`, `GET /v1/public/projects/:publicId`, `GET /v1/public/items/:linkId`, `POST /v1/public/coupons/quote`, `POST /v1/public/checkouts`, `GET /v1/public/purchase`, `GET /v1/public/purchases`, `POST /v1/public/claims/preview`, `POST /v1/public/claims/redeem`, `GET /v1/public/tickets/:token`, `POST /v1/public/tickets/:token/redeem`, `POST /v1/public/tickets/:token/claim-code`, `POST /v1/public/integrations/:token/claim-code` |
| Purchase recovery | `POST /v1/public/purchase-recovery`, `POST /v1/public/purchase-recovery/verify`, `GET /v1/public/purchase-recovery/orders`, `POST /v1/public/purchase-recovery/handle` |
| Usage API | `POST /v1/usage/hold`, `POST /v1/usage/settle`, `POST /v1/usage/release`, `GET /v1/entitlements/:id/balance` |
| Operator | `/v1/operator/creators`, `/v1/operator/creators/:creatorId/verified-email`, `/v1/operator/creators/:creatorId/api-tokens`, `/v1/operator/creators/:creatorId/endpoint`, `/v1/operator/creators/:creatorId/api-tokens/:tokenId`, `/v1/operator/entitlements/:entitlementId/revoke`, `/v1/operator/requests`, `/v1/operator/orders/:orderId/support-handle` |
| Health | `GET /healthz`, `GET /readyz`, `GET /version` (Creator API), `GET /metrics` |

The [Main workflows](#main-workflows) section walks the full paths with these
calls.

### First calls to make

1. Read `GET /v1/public/items/<link_id>` to see what a buyer sees.
2. For a creator service, send `Authorization: Bearer $HUMMINGBIRD_API_TOKEN`
   and a project id from `GET /v1/projects`.
3. For usage, call `POST /v1/usage/hold` with a block of `units` and
   `ttl_seconds` before doing work. Treat every non-`allowed` answer, timeout,
   or transport error as refusal.
4. For a Direct sale, call `POST /v1/items/<item_id>/claim-code` with a
   fresh `idempotency_key` (a retry key) and, when you have one, the other
   channel's transaction number in `payment_code`. Keep the two separate: the
   key makes retries safe, and the payment code names the external payment.
5. On a timeout, retry with the same idempotency key and the same body. A hold
   with the same key and same body replays the saved response; a changed body
   with the same key is `409`. Use a new key for a new block.

## What Hummingbird is

The platform sells prepaid entitlements for creator-run AI services. It does
not run the AI models and it does not store payment credentials. A creator
sets up an offer and a service endpoint; the buyer pays through the creator's
checkout page or through a Direct sale channel; the platform records the
sale, issues a one-time claim, and tracks the purchased quota in a budget
ledger.

| Term | Meaning |
| --- | --- |
| Creator account | A tenant provisioned by the platform operator. One creator can link several sign-in identities that share a verified email. |
| Project | A creator-owned grouping of plans, offers, one status (`sandbox` | `live` | `archived`), one config per mode (`service_url`, enabled payment paths, checkout URL, params), a service list, a random public `public_id`, and marketplace settings (`theme`, `accent`, `list_layout`, `cover_style`, `mark_url`, `cover_url`, `intro_video_url`). A live project has one unlisted buyer page at `/p/<public_id>`, listing its offers in console order; sandbox and archived projects have no public page. The project name is the buyer-facing seller title on that page and the seller context elsewhere. |
| Plan and plan version | A price, currency, quota, quota unit, validity, and operation-cost map. A plan can be renamed across all its versions; a version's terms are immutable. Adding a version or rolling back moves every offer on the plan to the new current version, while existing orders keep the version they bought. A plan with no offers or stored records referencing its versions can be deleted. |
| Offer / item | A sellable item with its own stage (`draft` | `published` | `archived`) that names a plan version, product reference, linked project service (`service_id`), display metadata, and optional media links (`cover_url`, `video_url`, `gallery_urls` up to 6, and `gallery_layout` `grid` | `large`). Its `slug` is its console name and title and is unique per project; `display_metadata.name` is the optional buyer-facing name, and a blank name shows the slug to buyers. One definition, no per-mode copies; it inherits the project status, enabled payment paths, and marketplace theme. Each item has a public `link_id`. |
| Buyer checkout | The public flow that checks availability each time the offer page loads; an unavailable offer shows the paused state, an unknown one keeps the form with `Try again`, and an available one creates an order with a 30-minute payment window and sends the buyer to the checkout page URL. The platform makes no reservation for public checkout. |
| Buy link and purchase page | `/p/<public_id>` is the project's unlisted storefront page for a live project, and `/buy/<link_id>` is the offer's buy page in the project's theme (Slip, Exhibit, Index, Pillow, Prompt or Stamp). Both are static client-rendered React pages; the browser fetches live public data through the same-origin proxy (the buyer server on Render now, the Pages Function later), and `/buy/<link_id>` posts Buy now to `/v1/public/checkouts` and redirects to `checkout_url`. `/purchase` shows the buyer's order status and, after fulfillment, the claim code; `/purchase?order_id=<uuid>` selects one purchase from the remembered list. `/purchases` lists the purchases remembered on this browser and links each to its purchase page, with the use link while active. `/redeem` takes a claim code alone, shows the item it redeems, and shows the same receipt after claiming. |
| Claim code | A one-time code that redeems into an entitlement. It can come from a card sale or a Direct sale. Redeem it on `/redeem`, on `/purchase`, or through `POST /v1/public/claims/redeem`. |
| Claim link / ticket | A Direct sale that gives the buyer a one-time `/ticket/<token>` link instead of a code. The buyer spends it for an access key or a claim code. |
| Entitlement | The redeemed access right: quota, validity window, budget ledger, and state. Redemption returns an `entitlement_id`, an `access_secret`, `expires_at`, and, when the order snapshot has an offer service URL, a `use_link`. |
| Use link | A buyer's link to the creator's own service. Its shape is `<service_url>?hb_use=<access_secret>`, or `<service_url>&hb_use=<access_secret>` when `service_url` already has a query string. The URL comes from the order snapshot captured at sale or ticket mint, so editing or deleting a service does not remove buyer access. The creator's server reads `hb_use` and validates it with the Usage API. |
| Usage API | The service that holds blocks of units and records spending against an entitlement's budget with atomic holds. |
| Paid notice | The creator service's authenticated statement that a payment completed. The platform checks the stored order key, tenant, pending state, and 30-minute payment window, then records the reported amount and currency as the actual paid amount and currency, commits any coupon use, and issues the claim code at once. |
| Service URL | The resolved HTTPS page a paid buyer's use link opens: `<service_url>?hb_use=<secret>`, or `<service_url>&hb_use=<secret>` when the service URL already has a query. It is computed from the linked project service path and the project's current Creator endpoint origin; an offer requires a linked service and a resolvable URL to publish. |
| Service plan | The account-bound platform subscription: Free (USD 0, 0 live services, 1 sandbox project), Starter (USD 5, 1 live service, 2 sandbox projects), Builder (USD 10, 3 live services, 4 sandbox projects) or Studio (USD 20, 10 live services, 6 sandbox projects), plus optional Studio-only extra blocks at USD 5 per month each adding 5 live services and 1 sandbox project. Live services are every service row of a live non-archived project, counted even when no offer uses it. Capacity applies while active or past_due inside the 7-day grace; restricted or canceled falls back to Free capacity. |
| Creator endpoint | The HTTPS host the platform calls to check offer availability through `POST /v1/availability`. Direct sale ticket routes make no creator call. |
| Direct sale | The sales mode where the creator collects payment directly (bank transfer, chat payment, invoice, cash, or any other channel). Hummingbird records the sale and issues a claim code; no platform cut, no checkout URL needed, and it joins the same order, claim, and ledger path. Never called "off platform". Provider checkout is the other mode: the buyer pays on the checkout page via a checkout URL. |

Two paths meet at entitlement redemption:

```text
Buyer → Creator API public purchase routes → write pending order (30-minute window)
       → redirect to checkout page
       → payment webhook to creator service (creator verifies signature)
       → creator service posts paid notice with API token inside the window
       → claim code issued at once → buyer redeems → entitlement + access secret + use link

Buyer → use link (`hb_use`) → Creator service → Usage API → PostgreSQL budget ledger (hold / settle / release)

Direct sale → creator mints ticket or claim code (mode on every creator request)
           → claim code / link spend
           → buyer gets entitlement + access secret
```

## Main workflows

These are the end-to-end paths. Each step names the API and the value the next
step needs; full request and response shapes are in the linked sections.

### Workflow 1: Set up a creator and publish a card offer

1. **Sign in and get an API token.** The creator signs in through `/auth/*`
   (see [Creator account and sign-in](#1-creator-account-and-sign-in)). For a
   headless service, issue an API token with `POST /v1/api-tokens` from the dashboard
   session, or receive one from the operator (`POST /v1/operator/creators`).
   Next: `Authorization: Bearer <API token>`.
2. **Create a project.** `POST /v1/projects` with `{"name":"..."}` returns a
   `project_id`; `GET /v1/projects` lists projects. A new project starts in
   `sandbox` status: set it up and test it, but it cannot sell until you Go
   live with `POST /v1/projects/:id/promote` (and its live mode config enables
   at least one payment path, with a checkout URL when Provider checkout is
   enabled). Switch a live project back with
   `POST /v1/projects/:id/demote`. The sandbox project limit follows the plan
   tier: Free 1,
   Starter 2, Builder 4, Studio 6 plus one per Studio extra block; restricted
   or canceled accounts keep 1. Optionally set pick lists with
   `PUT /v1/projects/:id/offer-options`, each mode config with
   `PUT /v1/projects/:id/config/sandbox` or `/config/live` (or Settings →
   Project), the marketplace theme, accent and media links with
   `PUT /v1/projects/:id/marketplace` (or Setup → Project → Marketplace), and
   the seller name with `PUT /v1/profile`. Next: `project_id`.
3. **Connect the service endpoint.** `POST /v1/connections` with
   `{project_id, endpoint_url}` returns `connection_id` and `service_secret`
   once. The platform generates the service secret and sends it as
   `Authorization: Bearer` when it calls your service; copy it into your
   service now because it is not shown again. It is not your API
   token. The endpoint answers `POST /v1/availability`; verify it with
   `POST /v1/connections/:id/test?project_id=`. Test calls the availability
   route with the stored service secret and active mode context, also checks
   each checkout URL enabled for Provider checkout the way a buyer handoff
   does (same query parameters with fixed probe values), and reports one
   passed or failed result per call. Replace the URL with
   `PUT /v1/connections/:id` and `{project_id, endpoint_url}` (the stored
   service secret stays); `POST /v1/connections/:id/secret?project_id=`
   generates a new service secret and returns it once. Next:
   `creator_connection_id`.
4. **Create a plan, service and offer.** `POST /v1/services` with
   `{project_id, name, path}` adds a project service; its resolved
   `service_url` comes from the path and the project's current Creator endpoint
   origin. `POST /v1/plans` returns the plan version, or `POST /v1/offers`
   creates the first plan version and the item in one call. The item names
   `plan_version_id`, `service_id`, and display metadata. Its `slug` is the
   console name and title; `display_metadata.name` is optional and a blank or
   omitted value shows the slug to buyers. The server derives
   `endpoint_url` and `creator_connection_id` from the project's latest
   Creator endpoint, and a blank `product_ref` defaults to the item slug.
   `POST /v1/items` adds an item to an existing plan version;
   `PATCH /v1/items/:id` edits one, including changing `slug` or clearing the
   optional display name. The item also takes optional HTTPS media links:
   `cover_url`, `video_url` (a direct `.mp4` or `.webm` file),
   `gallery_urls` (up to 6), and optional `gallery_layout` (`grid` default or
   `large`). Optional discounts use `POST /v1/coupons`.
   Next: item `id`, `plan_version_id`, and public `link_id`.
5. **Publish the item.** `POST /v1/items/:id/publish?project_id=` sets the
   item stage to `published` using the display metadata saved on the item; it
   does not call the creator endpoint. The public buy link is `/buy/<link_id>`,
   read by `GET /v1/public/items/:linkId`, which asks the creator endpoint for
   availability on each load. A live project also has one unlisted page at
   `/p/<public_id>` that lists its published offers in console order; an
   explicitly unavailable (paused) offer stays listed as unavailable, an offer
   with unknown availability stays a normal link, and a sandbox or archived
   project has no public page. A sandbox item stays unavailable to buyers.
   Next: a published item with a buy link.
6. **Enable live payment paths.** Set the live mode config with
   `PUT /v1/projects/:id/config/live`: enable Provider checkout (needs an HTTPS
   `checkout_url`), Direct sale (no URL), or both in one mode. Sandbox values
   never carry over to live. A mode with no payment path enabled, or Provider
   checkout without its checkout URL, leaves the project not on sale with
   `payment_path_missing`.
7. **Choose a plan tier and Go live.** `GET /v1/service-plan` shows
   the account plan, tier, live services used and limit, sandbox limit and
   restricted services. `POST /v1/service-plan/checkout` with
   `{"tier":"starter|builder|studio"}` returns a platform Waffo `checkout_url`.
   After Waffo sends a verified signed subscription webhook, the account has
   that tier's live-service capacity. `POST /v1/service-plan/change` changes an
   active subscribed plan and starts the hosted change checkout; Studio extra
   blocks are added and removed one at a time after Studio is active. `POST
   /v1/projects/:id/promote` Goes live when the plan is
   active and enough live services are available for every service on the
   project; otherwise it refuses with `over_live_slots`, a reason and a plan
   fix link. A project with no services Goes live using 0 capacity. No project
   stores a paid flag, and config is never copied between modes. The project is
   on sale when its status is `live`, the live config enables at least one
   payment path (with a checkout URL when Provider checkout is enabled), the
   account plan is active and the offer's live service is unrestricted, and
   the offer stage is `published`. To switch a
   live project back to sandbox, call `POST /v1/projects/:id/demote`: its status
   becomes `sandbox`, its offers stop selling with `project_sandbox`, its live
   services are freed, both mode configs stay as they are, and one
   `project_demoted` audit row is written. Switch to sandbox answers `409 sandbox_limit`
   with a reason and plan fix link when the account has no free sandbox project
   slot. Archived projects answer `project_archived`; unarchive always returns
   a project to `sandbox`, so you must Go live again. Past live orders and claims stay stored and redeemable, but the sales
   list filters by the project's current status and shows only orders whose stored
   mode matches the console view, so past live sales do not show in Sales while
   the project is in sandbox. Switching the console view changes nothing about a
   project, config, offer, order or live slot. Next: a live project whose
   published item can sell.

### Workflow 2: Buyer purchase, claim, use link, and usage

1. **Open the offer and quote a coupon.** The buyer page reads
   `GET /v1/public/items/:linkId`; optional discounts use
   `POST /v1/public/coupons/quote` with `{sellable_item_link_id, code}`. Next:
   `link_id` and optional `coupon_code`.
2. **Start checkout.** `POST /v1/public/checkouts` with
   `{sellable_item_link_id, idempotency_key, coupon_code?, recovery_email?}`
   runs the derived on-sale check, creates no reservation, writes the order
   with a 30-minute payment window (`payment_due_at`), the mode, the resolved
   offer service URL from the linked service as `offerServiceUrl`, and resolved
   handoff, adds the purchase handle to the `hb_purchase` cookie list
   (newest first, no duplicates, at most five), and returns
   `{order_id, checkout_url}`. Next: the buyer pays on `checkout_url`. A project
   that is not on sale refuses with its reason code and never falls back to
   `/purchase`.
3. **Pay and send the paid notice.** The payment webhook reaches the creator
   service, which verifies the signature and calls
   `POST /v1/orders/:id/paid-notice` with
   `{checkout_key, amount_minor, currency, mode}`. Callbacks carry the same mode
   as the order; a different mode is refused. The platform records the reported
   amount and currency as the order's actual paid amount and currency, even if
   they differ from the order snapshot. Inside the 30-minute window, the same
   transaction commits any coupon use, marks the order paid and `fulfilled`,
   and issues the claim code at once. A notice at or after the payment due time
   answers `409 conflict` with `the payment window has closed` and changes
   nothing. Next: `GET /v1/public/purchase` (cookie or handle) or
   `GET /v1/orders/:id?project_id=` for the creator.
4. **Read status and redeem the claim.** `GET /v1/public/purchase` returns
   payment and fulfillment state, `claim_code` while unredeemed,
   `access_active`, and `use_link` when access is active. The buyer redeems
   with `POST /v1/public/claims/redeem` and `{claim_code}`; the response has
   `entitlement_id`, `access_secret`, `expires_at`, and `use_link` when the
   order snapshot has an offer service URL. Redemption also adds the order's
   purchase handle to the `hb_purchase` cookie list and extends its 30-day life.
   A buyer who only has the code can open `/redeem`: `POST
   /v1/public/claims/preview` shows the item before claiming. Next:
   `access_secret` (and `entitlement_id` if stored).
5. **Serve the use link and meter usage.** The use link is
   `<service_url>?hb_use=<secret>` (or `&hb_use=<secret>` when the service URL
   already has a query). The creator service reads `hb_use` on the server and
   calls `POST /v1/usage/hold` once per buyer session with `access_secret` from
   `hb_use`, `operation`, a block of `units`, `ttl_seconds`, and a fresh
   `idempotency_key`. It counts units locally per request, stops when the
   block runs low, and calls `POST /v1/usage/settle` with the actual units at
   the end, or `POST /v1/usage/release` if nothing ran. Unused units return at
   settle or when the hold expires. Time-based access needs no hold; one-time
   use is a block of 1. `GET /v1/entitlements/:id/balance` reads remaining
   budget. Next: metered work runs only on `decision: "allowed"`. See
   [Serve the buyer's use link](#serve-the-buyers-use-link)
   and [Usage API and budget ledger](#usage-api-and-budget-ledger).
6. **Read creator records.** `GET /v1/orders`, `GET /v1/orders/:id`,
   `GET /v1/entitlements`, `GET /v1/claims`, `POST /v1/claims/:id/reveal`,
   `GET /v1/entitlements/:id/balance`, `GET /v1/audit`, and `GET /v1/alerts`
   are in
   [Orders, entitlements, and claims API](#orders-entitlements-and-claims-api).

### Workflow 3: Recover a purchase

When a buyer has no purchase cookie, `POST /v1/public/purchase-recovery` with
`{email}` sends a one-time code; `POST /v1/public/purchase-recovery/verify`
with `{email, code}` returns `recovery_session`;
`GET /v1/public/purchase-recovery/orders` with the session Bearer lists
recoverable orders; `POST /v1/public/purchase-recovery/handle` with
`{order_id}` adds the order's purchase handle to, and extends, the
`hb_purchase` cookie list so `/purchase` and `/purchases` can read status and
the use link. See [Recover a purchase](#6-recover-a-purchase).

### Workflow 4: Direct sale

1. **Record the sale.** `POST /v1/tickets` with
   `{project_id, sellable_item_id, idempotency_key, payment_code?, channel?,
   amount_minor?}` returns a one-time ticket link; alternatively
   `POST /v1/items/:id/claim-code` with `{project_id, idempotency_key,
   payment_code?, ...}` returns `{claim_code}` directly. Neither makes a
   creator call or reserves a unit, and both appear in `GET /v1/orders` with
   `source: "direct_sale"`. For an
   outside system that should record sales for one item without a creator API
   key, create an item-scoped integration link first. Next: link or code.
2. **Deliver access.** For a ticket link the buyer opens `/ticket/<token>` and
   chooses `POST /v1/public/tickets/:token/redeem` (returns
   `{entitlement_id, access_secret, expires_at}`) or
   `POST /v1/public/tickets/:token/claim-code` (returns `{claim_code}`); both
   add the order's purchase handle to, and extend, the `hb_purchase` cookie
   list. For a claim code the buyer opens `/redeem` or calls
   `POST /v1/public/claims/redeem` (returns
   `{entitlement_id, access_secret, expires_at, use_link}`), which also adds
   and extends the cookie list. Next: the service calls the Usage API as in
   Workflow 2. See [Direct sales and claim codes](#direct-sales-and-claim-codes).

## Environments and base URLs

| Environment | Base URL | What to know |
| --- | --- | --- |
| Production | `https://flea-market-dashboard.onrender.com` | Public dashboard origin. Never guess the production origin; use one you checked against an allowlist. |
| Staging | `https://flea-market-dashboard.onrender.com` | Staging dashboard fronting the staging fleet. Test sales here. Free Render services stop after 15 idle minutes and take up to about a minute to wake. |
| Development | `http://127.0.0.1:8080` | Local stack. The dashboard proxies `/v1` and `/auth` to the local Creator API. |

All API paths in this guide are relative to the environment's base URL. The
Creator API and Usage API are separate deployables, but the public origin routes
`/v1/usage/*` and `/v1/entitlements/*` to the Usage API and the other `/v1/*`
and `/auth/*` paths to the Creator API. A split deployment may give you a
different API origin; use the base URL your setup names.

In production, never let a client choose the platform target implicitly. Use an
explicit origin you already checked against an allowlist.

## Authentication and credentials

| Caller | Credential | Header or storage | Scope |
| --- | --- | --- | --- |
| Creator service | API token | `Authorization: Bearer <API token>` | Creator routes except `/v1/api-tokens`; Usage API. |
| Platform calling creator service | Service secret (generated by the platform) | `Authorization: Bearer <service secret>` | Outbound calls to the creator service endpoint; the creator service checks it. It is separate from the API token. |
| Signed-in creator browser | Session cookie `hb_session` | `Cookie` (HttpOnly, server-managed) | Creator routes including `/v1/api-tokens`. |
| Public buyer | None, or purchase cookie / handle, or ticket / integration-link token | `hb_purchase` HttpOnly cookie scoped to `/v1/public`, holding up to five purchase handles newest first; token in the ticket or integration-link path | Public item, checkout, purchase status and list, ticket, claim preview and redemption, recovery; an integration-link token authorizes sales for its one item only. |
| Operator | `OPERATOR_TOKEN` | `Authorization: Bearer <token>` | `/v1/operator/*` only. |
| Checkout page | Payment webhook signed with the creator's own checkout secret | Sent to the creator service, not to Hummingbird | The creator service verifies it and sends a paid notice. |

Creator scope comes from the validated API token or session, mapped to the
operator-provisioned creator. Never trust a caller-supplied creator id or
project id as tenant proof. A `project_id` in a request only selects among the
authenticated creator's projects; a missing, foreign, archived, or unknown
project answers the same `404`.

### Issue and store API tokens

In the console: **Setup → API tokens → Issue token**. An API token is shown once and
never again. Set it in your service as `HUMMINGBIRD_API_TOKEN`. The API token
is only for your service's calls into Hummingbird:

- Your service sends it as `Authorization: Bearer` on paid notices, claim-code
  calls, reads, and Usage API calls.

It is not the credential Hummingbird sends when it calls your service. That
credential is the service secret on your creator endpoint (Setup → Your
service). The platform generates the service secret, shows it once, and sends
it as `Authorization: Bearer` when it calls your service endpoint. The two
secrets are separate, have different values, and neither substitutes for the
other: the service secret is not your API token.

Revoking an API token stops service at the next call; there is no grace period.
API token management routes accept only the dashboard session cookie, never an API token,
so a leaked API token cannot mint or revoke API tokens.

### Never log or expose

Never log or cache:

- API tokens, `HUMMINGBIRD_API_TOKEN`, or creator service secrets;
- access secrets from claim or ticket redemption;
- use links or their `hb_use` query code;
- claim codes;
- purchase handles or the `hb_purchase` cookie;
- ticket links or tokens;
- integration links or their tokens (the link is shown once; do not log or share it);
- recovery sessions or six-digit recovery codes;
- checkout keys (`checkout_nonce` / `checkout_key`);
- payment webhook secrets, signatures, or full payment payloads;
- buyer or recovery email addresses;
- `Authorization`, `Cookie`, and raw headers.

Use ids (`order_id`, `claim_id`, `entitlement_id`, `hold_id`, `ticket_id`,
`connection_id`) for correlation. Access secrets and claim codes are shown once
at redemption. While the entitlement is active and unrevoked and the order
snapshot has an offer service URL, the purchase page can re-display the same
buyer's use link to
the holder of a valid purchase handle or a recovered handle for that order.
Otherwise the platform stores only hashes or ciphertext and cannot show an
access secret again. After expiry or revocation the purchase status returns no
use link, and revocation purges both the secret hash and the encrypted copy.

## Buyer journey

Buyers do not have platform accounts. A buyer can buy a card sale from a public
buy link, redeem a claim code on `/redeem` or `/purchase`, or spend a
Direct sale ticket link. Buyer pages are a static React + Vite build served by
the buyer server on Render now and later from Cloudflare Pages
(`https://<buyer-host>` in staging and production;
`http://buyer.localhost:8080` is the local buyer host), separate from the
dashboard origin used for API calls below. The static bundle holds no secret;
the browser fetches live data through the same-origin proxy (the buyer server
on Render now, the Pages Function later), which forwards cookies and
`x-forwarded-*` headers so `hb_purchase` stays first-party, and availability
remains a server-side check inside the public item read.

### Project page and themes

A live project's buyer page is at `/p/<public_id>`, where `public_id` is the
project's random 12-character public id. It is unlisted: there is no directory,
search or discovery surface. The page lists the project's published offers in
console order with each offer's name, cover, quota and validity, and price. An
explicitly unavailable (paused) offer stays in the list marked unavailable and
is not a link; an offer with unknown availability stays a normal link to its
buy page. An empty live project shows `0 offers` and its empty message.
Sandbox, archived and unknown project links return the same neutral
not-available page.

Each project picks one of six themes and one accent. Slip (default) uses warm paper, serif titles and a quiet list; Exhibit uses a dark ground, bold uppercase titles, an optional intro video and offer video; Index uses a cool white catalogue; Pillow uses a blush ground, rounded cards and pill buttons; Prompt uses a dark terminal look, monospace type and square corners; Stamp uses poster type, hard shadows and accent blocks. Each theme offers three closed accent options: Slip `rust` (default), `pine`, `navy`; Exhibit `amber` (default), `sky`, `lime`; Index `cobalt` (default), `green`, `plum`; Pillow `bubblegum` (default), `grape`, `sea`; Prompt `phosphor` (default), `ice`, `ember`; Stamp `tomato` (default), `acid`, `bubblegum`. Switching theme resets the accent to the new theme's default.

Three closed toggles adjust the theme without changing its fonts or layout: the project Offer list (`cards` | `rows`; defaults rows for Slip, Index and Prompt, cards for Exhibit, Pillow and Stamp), the project Cover style (`image` | `art` | `type`; default `image`), and each offer's Gallery layout (`grid` | `large`; default `grid`). A null toggle uses the theme default. The project mark, cover, intro video, offer cover, video and gallery slots appear in the themes listed in [Media slots](#media-slots). The buyer site is a static React + Vite build served by the buyer server on Render now and later from Cloudflare Pages. The browser fetches live public data through the same-origin proxy (the buyer server now, the Pages Function later), shows plain loading and error states, hides or swaps media that fails to load, re-checks availability on `Try again`, validates email on submit, and posts Buy now to `/v1/public/checkouts`.

The platform serves 36 bundled theme SVGs under `/media/defaults/`: one `<theme>-cover.svg`, four `<theme>-offer-1..4.svg` and one optional `<theme>-mark.svg` for each theme. They count zero creator quota. There are no default marks or galleries. A valid saved creator cover always wins; an empty or failed project cover falls back to `<theme>-cover.svg` for `image` and `art`, or to the theme's typographic cover for `type`; an empty or failed offer cover falls back to `<theme>-offer-N.svg`, where N cycles by 1-based offer position as `((position - 1) mod 4) + 1`.

### Media slots

Every buyer media slot takes one pasted `https://` URL of at most 2000 characters. Hidden slots stay saved, and a slot the current theme does not show is marked `Not shown in this theme` in the console. The display matrix is:

| Slot | Slip | Exhibit | Index | Pillow | Prompt | Stamp |
| --- | --- | --- | --- | --- | --- | --- |
| Project mark | Project header, 28px | Project and buy headers, 28px | Project header, 32px | Project header, 36px round | Project header, 32px | Project header, 44px |
| Project cover | 16:9 top of project page | Full-bleed hero (at least 600px tall, 480px on phones) | 3:1 banner (2.4:1 on phones) | 16:10 rounded cover | 16:9 top of project page | 16:9 top of project page |
| Project intro video | Hidden | Project page, direct movie file only | Hidden | Hidden | Hidden | Hidden |
| Offer cover | 16:9 buy page; 3:2 cards | 3:2 card and buy-page hero (520px tall, 440px on phones) | 1:1 56px list thumb; 4:3 buy cover | 4:3 cards; 16:10 buy page | 3:2 cards; 16:9 buy page | 3:2 cards; 16:9 buy page |
| Offer video | Hidden | Buy page, direct movie file only | Hidden | Hidden | Hidden | Hidden |
| Offer gallery | Up to 4 square tiles | Up to 6, 4:3, two columns | Up to 4, 4:3, two columns | Up to 4, 4:3, two columns | Up to 4, 4:3, two columns | Up to 4, 4:3, two columns |

Gallery layout `large` shows one column of wider tiles (16:10 in Slip, Exhibit and Pillow; 4:3 kept in Index, Prompt and Stamp); fewer images fill fewer tiles. All buyer media is decorative (`alt=""`). A failed gallery image is removed with no placeholder; a missing mark is hidden; a failed video is hidden; a failed cover swaps to the theme art (or type cover). Cover style `art` always shows the bundled theme cover art and keeps any saved link. Cover style `type` renders the project title in the theme's display face on its own ground with no image; the decorative duplicate is `aria-hidden="true"`, except Exhibit where the hero itself is the typographic cover and the real `<h1>` stays. A video renders only from a direct `.mp4` or `.webm` URL with a native player (no autoplay; the offer cover is its poster).

### 1. Open the offer

The creator shares `/buy/<link_id>`, where `link_id` is the item's public link
id, not its internal UUID. In the project's theme, the page reads:

```bash
curl -s https://flea-market-dashboard.onrender.com/v1/public/items/<link_id>
```

Response:

```json
{
  "slug": "starter",
  "name": "Starter",
  "description": "One hundred requests.",
  "image_url": "https://creator.example/cover.png",
  "cover_url": "https://creator.example/offer-cover.png",
  "video_url": "https://creator.example/demo.mp4",
  "gallery_urls": ["https://creator.example/gallery-1.png"],
  "price_minor": 2000,
  "currency": "USD",
  "quota": 100,
  "quota_unit": "requests",
  "validity_seconds": 2592000,
  "endpoint_url": "https://creator.example",
  "seller_name": "Northline",
  "operations": { "generate": 1, "analyze": 2 },
  "availability": "available",
  "available": true,
  "unavailable_reason": null,
  "purchasable": true,
  "offer_state": "published",
  "project": {
    "public_id": "aBcDeFgHiJkL",
    "name": "Northline",
    "status": "live",
    "theme": "slip",
    "accent": "rust",
    "mark_url": null,
    "cover_url": null,
    "intro_video_url": null
  }
}
```

On each load the platform asks the creator endpoint `POST /v1/availability`
with the item's `product_ref`. The response also carries `availability` and
`unavailable_reason`. `availability` is `available` when the creator answers
true, `unavailable` when it explicitly answers false, and `unknown` when the
call times out, fails or returns an invalid answer. `available` is true only for
`available`; `unavailable_reason` is set only for `unavailable` and carries the
creator's trimmed reason or `the seller's service is not answering` when empty.
An unavailable offer shows the paused state with its reason; an unknown offer
keeps the form with `Try again`, which re-checks availability without starting
checkout. `purchasable` is false unless availability is `available`, the offer
is on sale and Provider checkout is enabled. Unknown links answer `404` with
`{"code":"not_found"}`.

### 2. Apply a coupon, optionally

Quotes do not reserve or redeem; they only calculate the discount.

```bash
curl -s -X POST https://flea-market-dashboard.onrender.com/v1/public/coupons/quote \
  -H 'content-type: application/json' \
  -d '{"sellable_item_link_id":"<link_id>","code":"SAVE10"}'
```

Response:

```json
{ "valid": true, "discount_minor": 200, "final_price_minor": 1800 }
```

Invalid or inactive codes return `{"valid": false}`.

### 3. Start checkout

`POST /v1/public/checkouts` accepts:

```json
{
  "sellable_item_link_id": "<link_id>",
  "idempotency_key": "<uuid>",
  "coupon_code": "SAVE10",
  "recovery_email": "buyer@example.com"
}
```

`recovery_email` and `coupon_code` are optional. `idempotency_key` must be a
UUID and is how a retried checkout avoids a second order. The request makes no
creator call and no reservation; it writes the order with a 30-minute payment
window (`payment_due_at`), sets the `hb_purchase` HttpOnly cookie and returns:

```json
{ "order_id": "<uuid>", "checkout_url": "https://creator.example/checkout?..." }
```

```bash
curl -s -X POST https://flea-market-dashboard.onrender.com/v1/public/checkouts \
  -H 'content-type: application/json' \
  -c purchase.cookies \
  -d '{
    "sellable_item_link_id": "<link_id>",
    "idempotency_key": "3f2a7d1e-5c5b-4b8e-9c4d-2a1e7f6b8c9d"
  }'
```

The browser is sent to `checkout_url`. The checkout page receives the order,
creator, amount, currency, and custom data including `order_id`,
`checkout_nonce` (the checkout key), and `creator_id` as query parameters. The
handoff uses the live mode config's Provider checkout URL and carries the
mode, offer and plan detail, order id, checkout key, quota, validity, and live
mode params. If
the live mode has no payment path enabled, checkout refuses with
`payment_path_missing`; if only Direct sale is enabled, on-site checkout
refuses with no order. When both paths are enabled, on-site checkout uses
Provider checkout and Direct sale stays available. There is no fallback to
`/purchase`.

The `hb_purchase` cookie is an HttpOnly list of purchase handles, not access
keys or secrets. A new purchase adds its handle at the front instead of
replacing earlier ones; duplicates are removed and the list holds at most five
handles. The server stays the source of the purchase and looks every handle up.
The cookie has path `/v1/public`, life 30 days, `SameSite=Lax` on same-site
flows or `SameSite=None; Secure` on cross-site HTTPS flows. It is HttpOnly and
page script never reads it. Checkout, recovery, claim redemption, and spending
a ticket link or its claim code all set or extend the list. A pre-list
single-handle cookie, or a cookie under the legacy `fm_purchase` name, is read
as one handle and merged into the list; a status or list read that resolves a
valid handle writes the list to `hb_purchase` and clears the legacy cookie at
`/v1/public` and `/v1/public/purchase`.

### 4. Pay and receive the claim

The checkout page sends its completion webhook to the creator's own service.
The creator service verifies the signature, reads the order id, checkout key,
amount, and currency, and posts a paid notice to the platform. The platform
records the reported amount and currency as the actual paid amount and
currency; they may differ from the order price, for example after currency
conversion. The order snapshot stays as sold. A browser redirect is never
proof of payment.

The platform accepts the notice only while the order is pending and the
arrival time is before `payment_due_at`, the 30-minute payment window. In one
transaction it records the notice, marks the order paid and `fulfilled`,
commits any coupon use, and issues the claim code at once. The purchase status
endpoint then reports payment `paid`, fulfillment `fulfilled`, and the claim
code. A notice at or after the payment due time, or for an expired order,
answers `409 conflict` with `the payment window has closed` and changes
nothing. The sweep marks due unpaid orders `expired` after 30 minutes; legacy
`pending_confirmation` orders keep their retry path until drained.

### 5. View purchase status and redeem the claim

The buyer's browser can read its most recent purchase with the cookie:

```bash
curl -s https://flea-market-dashboard.onrender.com/v1/public/purchase \
  -b purchase.cookies
```

Add `?order_id=<uuid>` to select a purchase from the cookie list. Or a service
can send the purchase handle as `Authorization: Bearer <handle>`. If both a
cookie and a header are sent and the header is not in the list, the request is
refused with `404`. `GET /v1/public/purchases` returns
`{purchases:[{order_id, offer_name, created_at, payment_status,
fulfillment_status, claimed_at, access_active, use_link}]}` for every handle
in the cookie, newest first, skipping unknown handles; `use_link` is present
only while access is active. Response:

```json
{
  "payment_status": "paid",
  "fulfillment_status": "fulfilled",
  "claim_code": "ABC123...",
  "order_id": "<uuid>",
  "offer_name": "Starter",
  "endpoint_url": "https://creator.example",
  "price_minor": 2000,
  "currency": "USD",
  "quota": 100,
  "quota_unit": "requests",
  "validity_seconds": 2592000,
  "created_at": "2026-12-15T10:00:00.000Z",
  "payment_due_at": "2026-12-15T10:30:00.000Z",
  "offer_link_id": "ab12cd34ef56",
  "claimed_at": null,
  "service_url": "https://creator.example/use",
  "access_active": false,
  "use_link": null
}
```

`payment_due_at` is the end of the 30-minute payment window, or null for an
order stored without one. `offer_link_id` lets an expired order link back to
the offer page. An expired order shows `The payment window closed` and the
buy-a-again link, and issues no claim. `claim_code` is present only after
payment and fulfillment while the claim is unredeemed. `service_url` is the
resolved offer service URL captured in the
order snapshot at sale or ticket mint, or null for an older order stored
without one. `access_active` is true while a redeemed entitlement is
unrevoked and unexpired. `use_link` is present only while `access_active` is
true and the order snapshot has an offer service URL. The `/purchase` page shows the code
and a "Claim this code" button. A buyer who only has a claim code can open
`/redeem`: the page takes the code in a form (not the URL), shows the item the
code redeems, and asks the buyer to confirm before claiming. The code never
appears in the URL or logs. Creator-side order and claim reads are in
[Orders, entitlements, and claims API](#orders-entitlements-and-claims-api).

To show the item without spending the code, call:

```bash
curl -s -X POST https://flea-market-dashboard.onrender.com/v1/public/claims/preview \
  -H 'content-type: application/json' \
  -d '{"claim_code":"<claim_code>"}'
```

The response is `ClaimPreview`: `{name, description, image_url, price_minor,
currency, quota, quota_unit, validity_seconds, seller_name, endpoint_url,
created_at}`. The item facts come from the paid order's snapshot, so a later
item edit, unpublish or archive does not hide an issued code. The route writes
nothing, never returns the code, its hash, the order id, or the item id, and answers an unknown, redeemed or malformed-lookup code with one
generic `404 {"code":"not_found","message":"claim not found"}`. Like the
ticket routes, it shares a limit of 60 requests per minute per client IP and
sends `Referrer-Policy: no-referrer` and no-store cache headers.

Redeem with:

```bash
curl -s -X POST https://flea-market-dashboard.onrender.com/v1/public/claims/redeem \
  -H 'content-type: application/json' \
  -d '{"claim_code":"<claim_code>"}'
```

Response:

```json
{
  "entitlement_id": "<uuid>",
  "access_secret": "<secret>",
  "expires_at": "2027-01-14T10:00:00.000Z",
  "use_link": "https://creator.example/use?hb_use=<secret>"
}
```

Give the buyer the `entitlement_id` and `access_secret`, and tell them to store
the secret safely. When the order snapshot has an offer service URL,
`use_link` is the buyer's direct link to the creator's service:
`<service_url>?hb_use=<secret>`, or `&hb_use=<secret>` when `service_url`
already has a query string. The purchase page shows **USE LINK** with a copy
button while access is active and tells the buyer to copy and save the link; the
cookie is only a reminder, not a copy. `/purchases` lists the purchases
remembered on this browser, newest first, with each entry's `/purchase` link
and the use link while active. The same link is returned by
`GET /v1/public/purchase` to a valid purchase handle or recovered handle until
expiry or revocation. The validity window starts at redemption, not at
purchase. While the entitlement is active and unrevoked, the purchase page can
re-display the same use link; otherwise the platform stores only hashes or
ciphertext and cannot show the access secret again. The use-link contract is in
[Serve the buyer's use link](#serve-the-buyers-use-link).

### 6. Recover a purchase

Checkout email is optional and is used only for disclosed purchase recovery. It
is deleted no later than 30 days after checkout. Buyers without the purchase
cookie can recover a paid, unredeemed purchase at `/recover`:

1. `POST /v1/public/purchase-recovery` with `{"email":"..."}` returns `202
   {"received":true}` whether or not the email matches, to avoid disclosing
   accounts. If it matches, a six-digit code is emailed.
2. `POST /v1/public/purchase-recovery/verify` with
   `{"email":"...","code":"123456"}` returns `{"recovery_session":"..."}`. The
   code expires in 15 minutes, is single-use, and allows five attempts. The
   recovery session expires in 10 minutes.
3. `GET /v1/public/purchase-recovery/orders` with
   `Authorization: Bearer <recovery_session>` returns
   `{"orders":[{"order_id":"...","item_slug":"...","purchased_at":"..."}]}`.
4. `POST /v1/public/purchase-recovery/handle` with the session Bearer and
   `{"order_id":"<uuid>"}` adds the order's purchase handle to the `hb_purchase`
   cookie list, extends its 30-day life, and returns `{"received":true}`. The
   browser can then open `/purchase` or `/purchases`.

Recovery by email at `/recover` remains the way back when the cookie is gone or
the purchase is older than 30 days. Recovery only returns orders that still
have access to recover. After the 30-day email window, support can issue a
fresh purchase handle through the operator route if the claim is unredeemed.

## Creator and service setup

This is the full path from an empty creator account to a live offer and a
working usage ledger.

### Creator API base URL and auth

The Creator API and Usage API share the platform origin listed in
[Base URLs](#base-urls). Use the origin your setup was provisioned with. In
development the dashboard proxies `/v1` and `/auth` to the local Creator API.

Send the API token from API tokens as
`Authorization: Bearer <API token>` on Creator API and Usage API calls unless
a route says it takes the dashboard session cookie only.

Start with these calls:

```bash
export PLATFORM=https://flea-market-dashboard.onrender.com
export KEY="$HUMMINGBIRD_API_TOKEN"

curl -s -X POST "$PLATFORM/v1/usage/hold" \
  -H "authorization: Bearer $KEY" \
  -H 'content-type: application/json' \
  -d '{"access_secret":"<access_secret or hb_use>","operation":"generate","units":1,"ttl_seconds":300,"idempotency_key":"job:1"}'

curl -s -X POST "$PLATFORM/v1/items/<item_id>/claim-code" \
  -H "authorization: Bearer $KEY" \
  -H 'content-type: application/json' \
  -d '{"idempotency_key":"sale:123"}'
```

The platform calls your service endpoint for `POST /v1/availability`; every
request carries the mode in `X-Hummingbird-Mode` and the JSON body plus the
active mode params in `X-Hummingbird-Params` and the body; see
[Your service endpoint contract](#your-service-endpoint-contract). Your service
calls `POST /v1/orders/:id/paid-notice` for payment proof,
`POST /v1/items/:id/claim-code` for a Direct sale, and
`POST /v1/usage/hold` before metered work.

Creators call these HTTP routes directly; the examples in this guide are the
integration.

### 1. Creator account and sign-in

A platform operator provisions the creator with an issuer, subject, and
verified email. Sign-in is OIDC or GitHub; the provider must return a verified
email. An identity that matches the creator's verified email links to the same
creator. The console is at `/`; it reads `GET /auth/providers` and offers one
button per configured provider.

Auth routes:

| Method and path | Request | Response | Errors and remedies |
| --- | --- | --- | --- |
| `GET /auth/providers` | None | `{"providers":[{"id","label","login_path"}]}` | Empty list means sign-in is not configured; ask the operator. |
| `GET /auth/login/<provider>` | None | `302` to provider | `503 unavailable` when sign-in cannot start; retry or check provider configuration. |
| `GET /auth/login` | None | `302` if exactly one provider | `400 invalid_request` names provider paths when several exist. |
| `GET /auth/<provider>/callback` | Provider `code` and `state` query | `302` to dashboard, sets `hb_session` | Missing state/code redirects with `invalid_request`, failed exchange with `signin_failed`, unverified email with `email_unverified`, unprovisioned identity with `unprovisioned`. |
| `GET /auth/me` | Session cookie | `{"creator_id":"<uuid>"}` | `401 unauthorized` when not signed in. |
| `POST /auth/logout` | Session cookie | `204` and clears session | None. |

API tokens authenticate headless creator services. The dashboard session
cookie is for the creator's browser. API token management routes require the session
cookie only.

### 2. Create a project

```bash
export PLATFORM=https://flea-market-dashboard.onrender.com
export KEY="$HUMMINGBIRD_API_TOKEN"

curl -s -X POST "$PLATFORM/v1/projects" \
  -H "authorization: Bearer $KEY" \
  -H 'content-type: application/json' \
  -d '{"name":"Northline"}'
```

The response is a project view:

```json
{
  "id": "<uuid>",
  "name": "Northline",
  "public_id": "aBcDeFgHiJkL",
  "status": "sandbox",
  "theme": "slip",
  "accent": "rust",
  "list_layout": null,
  "cover_style": null,
  "mark_url": null,
  "cover_url": null,
  "intro_video_url": null,
  "config": {
    "sandbox": { "service_url": null, "payment_paths": [], "checkout_url": null, "params": {} },
    "live": { "service_url": null, "payment_paths": [], "checkout_url": null, "params": {} }
  },
  "on_sale": { "on_sale": false, "reason_code": "project_sandbox", "reason": "This project is in Sandbox, so it cannot sell. Go live before selling.", "fix_url": "/setup/project" },
  "restricted": false,
  "endpoint_count": 0,
  "plan_count": 0,
  "item_count": 0,
  "created_at": "...",
  "updated_at": "..."
}
```

A project stores one `status` (`sandbox` | `live` | `archived`) and one config per mode side by side. Each mode config holds `service_url`, `payment_paths` (none, `provider_checkout`, `direct_sale`, or both), `checkout_url`, and `params`. A legacy stored single `payment_path` is read as a one-item list. Edit one mode at a time in Settings → Project or with `PUT /v1/projects/:id/config/{sandbox|live}`; saving one mode never copies or changes the other. Provider checkout needs an HTTPS `checkout_url` without credentials ("Buyers pay on your checkout page — any payment service or link. Clicking Buy sends them there."). Direct sale needs no URL and is always available ("You collect payment your own way; every cent stays with you. We record the sale and hand your buyer a claim code."). Settings → Project has checkboxes for the payment paths and a separate Checkout URL field. It does not ask for a Service URL or params; the page notes that the platform sends the active mode in `X-Hummingbird-Mode` and the mode's params in `X-Hummingbird-Params`. A mode with no payment path enabled, or Provider checkout enabled without a checkout URL, cannot be public or sell. Go live moves a sandbox project to `live` with `POST /v1/projects/:id/promote`; Switch to sandbox moves a live project to `sandbox` with `POST /v1/projects/:id/demote`. Archiving works from either status and stops selling; reads still work.

Each project has one random 12-character `public_id` and marketplace settings: `theme` (`slip` default, `exhibit`, `index`, `pillow`, `prompt` or `stamp`), `accent` from that theme's three choices (Slip: `rust` default, `pine`, `navy`; Exhibit: `amber` default, `sky`, `lime`; Index: `cobalt` default, `green`, `plum`; Pillow: `bubblegum` default, `grape`, `sea`; Prompt: `phosphor` default, `ice`, `ember`; Stamp: `tomato` default, `acid`, `bubblegum`), optional closed toggles `list_layout` (`cards` | `rows` | null; null uses the theme default — rows for Slip, Index, Prompt; cards for Exhibit, Pillow, Stamp) and `cover_style` (`image` | `art` | `type` | null; null is `image`), and optional `mark_url`, `cover_url` and `intro_video_url` media links. Edit them in Setup → Project → Marketplace or with `PUT /v1/projects/:id/marketplace`. Media URLs must start with `https://` and be at most 2000 characters; blank values clear a slot. Switching theme resets the accent unless the new accent is saved with the request; toggles and hidden media stay saved. The saved theme, accent and toggles dress the project's buyer page `/p/<public_id>` and its offer buy pages `/buy/<link_id>`; the project link does not change and only a `live` project serves it. A sandbox, archived or unknown project page shows one neutral not-available page.

A new project starts in `sandbox` status. A sandbox project can
be set up and tested, but it never sells: its public item view answers
unavailable with `project_sandbox`, and checkout, ticket mint and claim-code calls
are refused. An archived project answers `project_archived`. The plan tiers set the limits: Free has 0 live services and 1
sandbox project; Starter (USD 5/month) has 1 live service and 2 sandbox
projects; Builder (USD 10/month) has 3 live services and 4 sandbox projects;
Studio (USD 20/month) has 10 live services and 6 sandbox projects. Studio can
add any number of extra blocks at USD 5/month each, adding 5 live services and
1 sandbox project per block; blocks are refused on other tiers. A live service
is every project service row of a live non-archived project, even with no
offer; archiving a live project frees its live services. Capacity applies
while the plan is `active` or `past_due` inside the 7-day grace; `restricted`
and `canceled` fall back to Free capacity.

#### Switch the console view between sandbox and live projects and orders

The console header on every console page has an always-visible Sandbox / Live
env picker directly beside the brand. Its button shows the current view with a
matching colour swatch; opening it shows both rows with a short description and
marks the current one `Current`. Choosing the other row switches the view; the
current row only closes the menu. This is a view switch, not a project change: it
sends no write and changes no project, config, offer, order or live slot, and
each project keeps its own status. The default view is **Live** when the account
has any live project, otherwise **Sandbox**.

- The Projects sheet and project list show only active projects whose status
  matches the current view. Archived projects are folded and dimmed. A new
  project starts in Sandbox status and the console switches to Sandbox view.
- **Sales** shows only orders whose stored mode matches the current view, so
  past live orders stay hidden in Sandbox view and sandbox orders stay hidden in
  Live view. Past live orders and claims stay stored and valid for buyers.
- The selected project is always in the current view. If switching view leaves
  the selected project out, the console selects a project in the new view or
  shows an empty state with a button to switch back. Project-scoped tabs never
  show a project of the other view.
- An offer link by item id opens in the item project's view and switches the
  view to match.
- Account-level pages (Account index and its Plan, Notifications and Identity
  topic pages, Settings, Plans, Connections) are not filtered by view.
- Unarchiving a project returns it to Sandbox and the console switches to
  Sandbox view.

#### Switch a project between sandbox and live

A project can move between `sandbox` and `live` status in both directions. This
is a project action, separate from the console view picker beside the brand. The dashboard
**Setup / Project mode** page shows one status badge (Sandbox, Live or Archived) beside a
status switch, with an on-sale line and a paused notice when selling is paused:

- In sandbox status, **Go live** switches the project directly. It is disabled
  with the reason and a **Choose a plan** link when the service plan is not
  active or has too few available live services.
- In live status, **Switch to sandbox** opens a confirmation dialog with the
  warning alarm **Warning: live sales stop now**. It says the change applies to
  the project status only, not the console view, and that other projects keep
  their own statuses. It lists every offer selling now with its name, price and
  slug or buy link and a count, and says that those offers stop selling
  immediately, the project's live service slots are freed, and past live sales
  will not show in Sales while the project is in sandbox. Check the
  acknowledgement box, then click **Switch to sandbox**; the final button stays
  disabled until the box is checked. A `sandbox_limit` refusal shows the reason
  and a plan fix link.
- An archived project shows no status switch.

Switch a live project back to sandbox:

```bash
curl -s -X POST "$PLATFORM/v1/projects/<project_id>/demote" \
  -H "authorization: Bearer $KEY"
```

Switch to sandbox sets the status to `sandbox`, keeps both mode configs
untouched, frees the project's live services, and stops its offers selling with
`project_sandbox` in the public item view and checkout. It checks the same sandbox
project limit as project creation and unarchive; when no slot is free it
answers `409 sandbox_limit` with a reason and plan fix link and leaves the
project live and unchanged. An archived project answers `project_archived`, and
switching an already sandbox project is an idempotent
no-op with no audit row. One `project_demoted` audit row records a real
transition. Past live orders keep their stored mode, stay stored and valid for
buyers, and their claims still redeem; the sales list filters by the project's
current status and shows only orders whose stored mode matches the console view,
so past live sales do not show in Sales while the project is in sandbox.
Switching to sandbox or Going live never changes the console view.

Start a new subscription through platform Waffo checkout:

```bash
curl -s "$PLATFORM/v1/service-plan" \
  -H "authorization: Bearer $KEY"

curl -s -X POST "$PLATFORM/v1/service-plan/checkout" \
  -H "authorization: Bearer $KEY" \
  -H 'content-type: application/json' \
  -d '{"tier":"studio"}'
```

The checkout stores the chosen tier as the account's pending choice, appends an
audit row, and returns a Waffo hosted `checkout_url`. A verified signed Waffo
webhook grants the tier; a browser return alone grants nothing. To change an
existing active subscription, use `POST /v1/service-plan/change` with
`{"tier":"starter|builder|studio","studio_extra_blocks":n}`. A tier change
starts a hosted Waffo plan-change checkout (`checkout_url`): upgrades estimate
the prorated charge from the stored period and use immediate timing when the
estimate is at least 70 minor units and at least 24 hours remain before the
period ends, otherwise next-period timing; downgrades use next-period timing.
A next-period change must start at least one hour before the period ends and is
recorded as pending only when its signed webhook arrives, keeping current
capacity until then. A Studio extra block is its own Waffo subscription: adding
one (one block per request) returns a checkout URL and grants it only from a
signed webhook; removing one cancels that block order and records a pending
removal for the period end, returning `{"checkout_url":null}`. Remove all
Studio extra blocks before changing to another tier, and choose Studio before
adding blocks. The same target is refused without a Waffo call. Waffo needs
these eight required variables: `PLATFORM_WAFFO_MERCHANT_ID`,
`PLATFORM_WAFFO_PRIVATE_KEY`, `PLATFORM_WAFFO_WEBHOOK_PUBLIC_KEY`,
`PLATFORM_WAFFO_STORE_SLUG`, `PLATFORM_WAFFO_PRODUCT_STARTER`,
`PLATFORM_WAFFO_PRODUCT_BUILDER`, `PLATFORM_WAFFO_PRODUCT_STUDIO` and
`PLATFORM_WAFFO_PRODUCT_STUDIO_EXTRA_BLOCK`; optional
`PLATFORM_WAFFO_ENVIRONMENT` is `test` or `prod` (blank means `prod`), and an
invalid value makes billing unavailable. Waffo sends signed webhooks to
`POST /v1/billing/waffo/webhook` with `X-Waffo-Signature` carrying
`t=<unix ms>,v1=<base64 RSA-SHA256 signature over t.rawBody>`; a missing or
invalid required value makes billing unavailable.

Go live when the plan is active and enough live services are
available for every service on the project:

```bash
curl -s -X POST "$PLATFORM/v1/projects/<project_id>/promote" \
  -H "authorization: Bearer $KEY"
```

Go live over capacity answers `409 over_live_slots` with a reason and plan
fix link, and the project stays sandbox; a project with no services Goes live
using 0 capacity. Creating a live service also checks available live capacity
(`over_live_slots`) or active plan (`service_plan_restricted`). Switch a live
project back to sandbox with `POST /v1/projects/:id/demote`; it frees the
project's live services, stops its offers selling with `project_sandbox`, keeps
both configs, and answers `409 sandbox_limit` when the sandbox project slots are
full.

Archiving a project works from sandbox or live and stops selling while reads,
orders, claims and entitlements stay available. Unarchive with
`POST /v1/projects/:id/unarchive` always returns the project to `sandbox`, clears
`made_live_at`, and checks the sandbox project limit; use Go live again before it
sells.

`GET /v1/service-plan` returns `status`, `tier`, `studio_extra_blocks`,
`price_minor`, `currency`, `live_service_limit`, `live_services`,
`available_live_services`, `sandbox_limit`, `sandbox_projects`,
`restricted_service_count`, `restricted_services`, `pending_change`, `notices`
and, when present, `waffo_order_id`, `current_period_start`,
`current_period_end`, `grace_ends_at` and `launch_grace_ends_at`. A restricted
live service pauses new sales on every offer that references it, while
existing buyers keep access. If a renewal stays unpaid after 7 days past due,
the account becomes `restricted`: live services stop new sales, extra sandbox
projects are read-only, and existing buyers keep access. A later verified
payment restores the plan.

Optionally set the short pick lists used by editors:

```bash
curl -s -X PUT "$PLATFORM/v1/projects/<project_id>/offer-options" \
  -H "authorization: Bearer $KEY" \
  -H 'content-type: application/json' \
  -d '{
    "currencies":["USD"],
    "quota_units":["requests"],
    "validity_presets":[86400,2592000],
    "operation_names":["generate","analyze"]
  }'
```

### 3. Set the creator seller name

The buyer page shows `seller_name`. Set it once per creator:

```bash
curl -s -X PUT "$PLATFORM/v1/profile" \
  -H "authorization: Bearer $KEY" \
  -H 'content-type: application/json' \
  -d '{"display_name":"Northline Studio"}'
```

`display_name` is trimmed, max 120 characters; `null` or blank clears it.

### 4. Connect your service endpoint

Your service is an HTTPS endpoint that answers the platform's availability
check. It is scoped to a project. The service secret is generated by the
platform; you never type it. When you save a new endpoint, the platform probes
it by sending `POST <endpoint>/v1/availability` with `product_ref: "probe"` and
the new service secret as `Authorization: Bearer`. A 401 or 403 answer fails
with `422 service_secret_rejected` and message `service secret rejected`; any
other HTTP answer counts as reachable. No answer within the deadline fails with
`422 endpoint_unreachable` and writes nothing.

```bash
curl -s -X POST "$PLATFORM/v1/connections" \
  -H "authorization: Bearer $KEY" \
  -H 'content-type: application/json' \
  -d '{
    "project_id":"<project_id>",
    "endpoint_url":"https://creator.example"
  }'
```

Response `201 {"connection_id":"<uuid>","service_secret":"<generated>"}`. The
service secret is shown only in this response; copy it into your service now
because it will not be shown again. It is stored encrypted at rest and never
returned by any read. Your service checks it as `Authorization: Bearer` on
calls from the platform. It is not your account API token
(`HUMMINGBIRD_API_TOKEN`); the API token is only for your service's calls
into Hummingbird.

Use `PUT /v1/connections/:id` with `{project_id, endpoint_url}` to replace the
URL. The stored service secret stays and is never accepted in the body.
`POST /v1/connections/:id/secret?project_id=<project_id>` generates a new
service secret in place, returns the new secret once, and the old secret
stops being sent at once; no probe runs. The platform calls this endpoint with
`Authorization: Bearer <service secret>` and `X-Run-Id`.

`POST /v1/connections/:id/test?project_id=<project_id>` checks every call the
platform makes for the project and writes nothing. It sends
`POST <endpoint>/v1/availability` (using the active mode's `service_url`
override when set) with the stored service secret as `Authorization: Bearer`,
`product_ref: "probe"`, and the active mode context in `mode`, `params` and the
mode headers. When Provider checkout is enabled in a mode config with a
`checkout_url`, it also sends one GET to that URL built the same way as the
buyer checkout handoff, with fixed fake probe values for the order, key,
amount, offer and plan and that mode's stored `params`: the query parameters
are `order_id`, `creator_id`, `checkout_key`, `amount_minor`, `currency`,
`custom_data[order_id]`, `custom_data[checkout_nonce]`,
`custom_data[creator_id]`, `mode`, `offer_id`, `offer_slug`, `offer_name`,
`plan_version_id`, `quota`, `quota_unit`, `validity_seconds`, `params` (JSON of
the mode's stored params) and `platform_base_url` when set. Both the buyer
handoff and this check use one helper, so the names and encoding cannot drift.
The probe writes nothing. Every call uses the creator client's 5-second
deadline. The response is `200 {"checks":[...]}`; each check has `kind`
(`availability` or `checkout`), `mode`, `passed`, `outcome`, a plain `message`,
optional `diagnosis`, `serviceMessage` and `cause`, and `status` or `reason`
when present.

- Availability passes only for a 2xx JSON body `{"available": true}`.
- `{"available": false, "reason"}` reports `unavailable` with the seller's
  reason, and says the endpoint is reachable but the offer is not on sale.
- No answer reports `not_answering`, with `cause` naming a timeout, DNS
  failure, connection failure, TLS failure, blocked host or unknown.
- A 401 or 403 reports `service_secret_rejected`. The diagnosis says the
  creator service's `HUMMINGBIRD_SERVICE_SECRET` is unset or differs from the
  saved secret, and how to make them match.
- Other non-2xx answers report `wrong_status` with the code, for example 404
  for no availability route (check the endpoint URL path) or 5xx for a service
  error.
- A 2xx body that is not a valid availability answer reports
  `invalid_response` and says the body is not an availability answer.
- A checkout URL passes for HTTP 200-399 because the page accepted the handoff
  parameters and opened checkout for the test order.
- A 4xx that complains about missing or required order details, or about
  missing, invalid or unknown parameters, fails: the diagnosis says the page
  did not receive or does not read the handoff parameters and to check how the
  page reads the query parameters.
- A 4xx that clearly rejects only the test order (for example `Order not
  found`, `Order does not exist`, `Unknown order` or `Invalid order`) passes:
  the message says the page read the handoff parameters and rejected only the
  fake test order. A bare 404 missing page or a login wall does not pass under
  this rule.
- 401 or 403 fails: the page needs a login and buyers cannot open it.
- A 404 without test-order meaning fails: no checkout page exists at that URL.
- 5xx fails: the checkout service answered with a server error.
- A checkout URL that does not answer reports `not_answering` with its cause
  (`timeout`, `dns`, `connection`, `tls`, `unsafe_host` or `unknown`), with a
  diagnosis.
- When the service sent a readable message, the check carries it as
  `serviceMessage` in the console as `Service said: “…”`. The read is bounded
  to 16 KiB, HTML is reduced to text, JSON error fields are read, and query
  values, the Authorization header, the service secret and secret-looking
  values are removed.

Failures are reported in `checks`, not as an HTTP error.
`DELETE /v1/connections/:id?project_id=<project_id>` is refused with `409` and
`item_slugs` if any item still names the endpoint.

A project also lists the services it provides. Each project service has a name
and a Path on the project's Creator endpoint URL. The Creator endpoint URL
supplies the fixed base origin (scheme, host and port), so every service of a
project shares one domain. Enter only the path, such as `/lookup` or
`/use?plan=pro`; the platform stores the path and normalized path and computes
the resolved Service URL at read or sale time from the project's current
Creator endpoint origin. If the project has no Creator endpoint URL, adding or
editing a service is refused: set the Creator endpoint URL first. Manage the
list in the console under Setup -> Your service or with `/v1/services`. Each
service shows its resolved URL and linked-offer count (for example `3
offers`). Duplicate normalized paths in one project answer `409`. When you
create or edit an offer, pick one project service by `service_id`; the offer
references that service. Changing the Creator endpoint URL changes resolved
URLs without rewriting rows, and a service cannot be deleted while a
non-archived offer uses it: archive those offers first. Existing buyers keep
access through the offer service URL captured in their order snapshot.

### 5. Create plans and offers

A plan defines price, currency, quota, quota unit, validity, and operations.
Plan versions are immutable. Adding a new version or rolling back makes that
version current and moves every offer on the plan to it in the same
transaction; existing orders keep the plan version, price and quota they
bought. A plan can be renamed across all its versions, and deleted only when no
offer or stored record references any version. The checkout URL is set once on
the project in Setup, not on a plan version.

Create a plan:

```bash
curl -s -X POST "$PLATFORM/v1/plans" \
  -H "authorization: Bearer $KEY" \
  -H 'content-type: application/json' \
  -d '{
    "project_id":"<project_id>",
    "name":"Starter",
    "price_minor":2000,
    "currency":"USD",
    "quota":100,
    "quota_unit":"requests",
    "validity_seconds":2592000,
    "operations":{"generate":1,"analyze":2}
  }'
```

Or create a first plan version and its item in one confirmed step:

```bash
curl -s -X POST "$PLATFORM/v1/offers" \
  -H "authorization: Bearer $KEY" \
  -H 'content-type: application/json' \
  -d '{
    "project_id":"<project_id>",
    "plan":{
      "name":"Starter",
      "price_minor":2000,
      "currency":"USD",
      "quota":100,
      "quota_unit":"requests",
      "validity_seconds":2592000,
      "operations":{"generate":1}
    },
    "item":{
      "slug":"starter",
      "product_ref":"prod_starter",
      "service_id":"<service_id>",
      "display_metadata":{
        "name":"Starter",
        "description":"One hundred requests.",
        "image_url":"https://creator.example/cover.png"
      }
    }
  }'
```

Response `201 {"plan":{...},"item":{...}}`. The item has a random 12-character
`link_id`; its public buy link is `/buy/<link_id>`. The server derives
`endpoint_url` and `creator_connection_id` from the project's latest Creator
endpoint and refuses with `Set the Creator endpoint URL first.` when none is
set. `product_ref` is optional; a blank value defaults to the item slug.
`slug` must match `^[a-z0-9][a-z0-9-]{0,127}$` and is unique within the project;
a duplicate slug is refused with `409` and the message `an item with this name
already exists in this project`. `PATCH /v1/items/:id` may change `slug` under
the same rule. `display_metadata.name` is optional and at most 200 characters;
when blank or omitted, buyers and console reads show the offer's slug, and an
order snapshot records that fallback as its offer name. Existing orders keep
their stored name. `display_metadata.description` may be empty; `image_url` is
a URL up to 2000 characters. Optional item media links are HTTPS `cover_url`,
`video_url` (a direct `.mp4` or `.webm` file), `gallery_urls` (up to 6,
kept in array order), and `gallery_layout` (`grid` default or `large`; null
uses the theme default). Edit them in the offer's Edit sheet or with
`PATCH /v1/items/:id`; the sheet follows the project's marketplace theme,
shows which slots that theme hides, and offers theme art fill for the cover.

`service_id` is required on create and cannot be cleared by an update. It must
reference a project service in the same project. The item view returns
`service_id`, `service_name` and the resolved current `service_url`. The
resolved URL is the buyer-facing page that serves the use link; the platform
appends the `hb_use` query parameter (`?` or `&` as needed). It is separate
from the creator endpoint the platform calls for availability. A
legacy item stored without a service may remain, and an update may set a
service on it.

Create an item for an existing plan version with `POST /v1/items`, which takes
the same item fields plus `project_id` and `plan_version_id`.

Plan version operations:

- `POST /v1/plans/<name>/versions` with `{project_id, ...planFields}` adds and
  makes current a new immutable version. Every offer on that plan moves to the
  new current version in the same transaction. Response `201` plan view.
- `POST /v1/plans/<name>/rollback` with `{project_id, version}` makes an
  existing version current again and moves every offer on that plan to it in
  the same transaction. Rolling back to the current version is
  `400 invalid_request`.
- `PATCH /v1/plans/<name>` with `{project_id, name}` renames the whole plan:
  every version and the current pointer move to the new name. The name is
  trimmed; an empty name, a name over 200 characters, or a name another plan in
  the project already uses is refused. Offers keep pointing to the same version
  ids.
- `POST /v1/plans/<name>/versions` and `POST /v1/plans/<name>/rollback` do not
  edit or delete any version row.
- `DELETE /v1/plans/<name>?project_id=` removes the plan, every version and its
  current pointer. It is refused with `409` when any offer names a version (the
  message lists the offer slugs) or when orders, entitlements, or other stored records reference a version;
  nothing is deleted.
- Existing orders, claims and entitlements always keep the plan version, price
  and quota they bought.

### 6. Publish

Publishing uses the display metadata saved on the item and sets the item
stage to `published` without calling the creator endpoint:

```bash
curl -s -X POST "$PLATFORM/v1/items/<item_id>/publish?project_id=<project_id>" \
  -H "authorization: Bearer $KEY"
```

Display metadata lives only in the platform. It is never fetched from the
creator endpoint, and publish does not fetch it.

### 7. Receive the payment and send the paid notice

Your service receives the payment webhook from your checkout page. Verify the
signature against the raw request body and your checkout webhook secret, then
post the paid notice with your API token.

Node.js handler sketch:

```js
const PLATFORM = 'https://flea-market-dashboard.onrender.com'; // your platform origin

export async function handlePaymentWebhook(rawBody, signature) {
  // Verify the signature with your checkout webhook secret before trusting the body.
  if (!verifySignature(rawBody, signature, process.env.CHECKOUT_WEBHOOK_SECRET)) {
    return { status: 401 };
  }

  const event = JSON.parse(rawBody);
  if (!isPaymentCompleted(event)) return { status: 200 };

  const { order_id, checkout_nonce } = event.custom_data;
  const response = await fetch(
    `${PLATFORM}/v1/orders/${encodeURIComponent(order_id)}/paid-notice`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${process.env.HUMMINGBIRD_API_TOKEN}`,
      },
      body: JSON.stringify({
        checkout_key: checkout_nonce,
        amount_minor: Number(event.amount_minor),
        currency: event.currency,
      }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `paid notice failed: ${response.status} ${await response.text()}`,
    );
  }
  return { status: 200, body: await response.json() };
}
```

The same paid notice endpoint also accepts a direct HTTP call:

```bash
curl -s -X POST "$PLATFORM/v1/orders/<order_id>/paid-notice" \
  -H "authorization: Bearer $KEY" \
  -H 'content-type: application/json' \
  -d '{
    "checkout_key":"<checkout_nonce from checkout handoff>",
    "amount_minor":2000,
    "currency":"USD"
  }'
```

Response `200 {"outcome":"paid"}` on the first valid notice, or
`200 {"outcome":"duplicate"}` for a repeated valid notice. Treat both as
success. Retry any other answer with the same values; the order stays pending.
A dashboard resend may omit `checkout_key`; the server then uses the stored key.
A paid notice is accepted only while the order is pending and the arrival time
is before `payment_due_at`, 30 minutes after checkout start. The platform
records its `amount_minor` and `currency` as the order's actual paid amount and
currency, even when they differ from the order snapshot, commits any coupon
use, and issues the claim code at once. A notice at or after the due time, or
for an expired order, answers `409 conflict` with `the payment window has
closed`. Send the amount and currency from your verified payment event.

### 8. Serve usage requests

After the buyer redeems a claim, the response returns an `entitlement_id`, an
`access_secret`, and, when the order snapshot has an offer service URL, a
`use_link`. The use
link is how a buyer reaches your own service. For non-URL flows, the buyer can
give your service the `entitlement_id` and `access_secret` directly. Your
service never sends the access secret to the buyer-facing model. It uses the
secret only on the server when calling the Usage API with your API token.

### Serve the buyer's use link

A paid buyer's use link has this shape:

```text
<service_url>?hb_use=<access_secret>
```

If `service_url` already has a query string, the platform appends with `&`:

```text
https://creator.example/use?channel=web&hb_use=<access_secret>
```

The platform builds this link in the claim redemption response and in
`GET /v1/public/purchase`. Repeated reads while the entitlement is active and
unrevoked return the same link. The URL is the resolved offer service URL
captured in the order snapshot at sale or ticket mint; editing or deleting a
service does not change it. It is HTTPS with no username, password, or
fragment.

The buyer opens the use link. The request to your service URL carries `hb_use`
in its query string. Read `hb_use` on your server and call
`POST /v1/usage/hold` with the value as `access_secret` in the JSON request
body. Do this before metered work. A browser-only check is not validation.

Rules for the code:

- Treat `hb_use` as a bearer secret for the whole request. Do not log the
  request URL, the query string, the code, or an error that contains them.
- Do not echo the code in HTML, set it in a cookie, put it in a redirect URL,
  send it to analytics or a third party, or copy it into an outbound URL. Set
  `Referrer-Policy: no-referrer` on the response, or redirect to your clean
  service URL after you read the code.
- Never put the code in a URL sent to Hummingbird. The Usage API receives it
  only in the JSON body of `hold`, authenticated with your API token.
- Reject a missing or empty `hb_use` before calling the Usage API, for example
  with HTTP 400.

#### The hold model

The Usage API holds a block of units, not one operation. The creator service
owns the block for one buyer session:

1. **Hold once per buyer session.** Call `POST /v1/usage/hold` with
   `access_secret`, `operation`, `units` (the block size), `ttl_seconds`, and a
   fresh `idempotency_key`. An `allowed` answer returns `hold_id`, `units_held`,
   `remaining`, and `expires_at`. Use one hold per buyer session; do not hold
   again for each request.
2. **Count units locally per request.** Before each metered request, check that
   the block still has units left, count the units the request will use
   locally, and stop when the block runs low. If the session needs more than
   the block, either settle the used units and finish, or hold another block
   with a new `idempotency_key`.
3. **Settle actual units at the end.** Call `POST /v1/usage/settle` with
   `hold_id` and `actual_units` (a positive integer, the units actually used).
   Unused units in the block return to the balance at once. If nothing ran,
   call `POST /v1/usage/release` with `hold_id` instead.
4. **Expiry returns unused units.** A hold expires at `expires_at`, which is
   `ttl_seconds` after creation (`ttl_seconds` is 1 to 3600, default 300).
   Unused units return when the hold expires. Do not rely on expiry for
   accounting; settle or release explicitly when the session ends.

Time-based access needs no hold: validate the access secret and serve the
page, and no units are reserved. One-time use is a block of 1: hold `units: 1`,
run the one use, and settle `actual_units: 1`.

`operation` must be a key in the purchased plan version's `operations` map. It
labels the use and is checked against the plan; it does not set the held
amount. `units` sets the block held.

#### Idempotency and decisions

- **Idempotency key:** your creator service makes one fresh key per call, for
  example `crypto.randomUUID()`. The same key with the same body replays the
  saved response (the same `hold_id`, `units_held`, and `expires_at`) and
  creates no second hold. The same key with a changed body returns `409
  conflict: idempotency key reused with different input`. A new key creates a
  new hold. Retry a timed-out hold with the same key and the same body; use a
  new key for a new block.
- **`allowed` (HTTP 200, with `hold_id`):** the block is held until
  `expires_at`. Count units locally, do the work, then settle the units used or
  release the hold if work did not start. Settle and release are idempotent by
  `idempotency_key`.
- **`denied` (HTTP 200, `hold_id: null`, `units_held: 0`, `expires_at: null`):**
  quota is exhausted, or the entitlement has expired or was revoked (with an
  explicit `entitlement_id`). Refuse the work. `remaining` may be 0. Do not
  retry in a loop.
- **HTTP 403 `forbidden`:** the access secret is invalid or revoked, or
  `operation` is not in the purchased plan. Refuse the work. Revocation purges
  the stored secret, so a revoked code no longer resolves and returns 403.
- **HTTP 401, 404, 409, 500, 503, or a timeout:** fail closed. Do not do
  metered work. The Usage API has a 250 ms hard budget; past it the call fails
  closed. Retry `hold` with the same `idempotency_key` and the same body after
  backoff. On `409`, check whether the key was reused with a different body;
  use a new key for a new block.

A short server-side handler for the use link:

```js
const PLATFORM = 'https://flea-market-dashboard.onrender.com'; // your platform origin
const BLOCK_UNITS = 5;
const HOLD_TTL_SECONDS = 300;

export async function handleUse(request, response) {
  // Do not log request.url or the hb_use value.
  const url = new URL(request.url, 'https://creator.example');
  const secret = url.searchParams.get('hb_use');
  if (!secret) {
    response.writeHead(400, { 'content-type': 'text/plain' });
    response.end('Open this page from the use link in your purchase page.');
    return;
  }

  const headers = {
    'content-type': 'application/json',
    authorization: `Bearer ${process.env.HUMMINGBIRD_API_TOKEN}`,
  };
  const holdResponse = await fetch(`${PLATFORM}/v1/usage/hold`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      access_secret: secret,
      operation: 'answer',
      units: BLOCK_UNITS,
      ttl_seconds: HOLD_TTL_SECONDS,
      idempotency_key: crypto.randomUUID(),
    }),
  }).catch(() => null);

  if (!holdResponse || holdResponse.status >= 500) {
    response.writeHead(503, { 'content-type': 'text/plain' });
    response.end('Usage is unavailable. Try again shortly.');
    return;
  }
  if (holdResponse.status === 403) {
    response.writeHead(403, { 'content-type': 'text/plain' });
    response.end('Access denied: this use link is not valid.');
    return;
  }
  if (!holdResponse.ok) {
    response.writeHead(502, { 'content-type': 'text/plain' });
    response.end('Could not check access.');
    return;
  }
  const hold = await holdResponse.json();
  if (hold.decision !== 'allowed' || !hold.hold_id) {
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.end('Access denied: quota is exhausted or access has expired.');
    return;
  }

  let blockLeft = hold.units_held;
  let used = 0;
  try {
    for (const prompt of requestsForThisSession) {
      if (blockLeft < 1) {
        // Stop when the block runs low. Settle actual units below, or hold
        // another block here with a new idempotency_key.
        throw new Error('hold block is used up');
      }
      blockLeft -= 1; // count units locally per request
      await runModelWork(prompt);
      used += 1;
    }

    if (used === 0) {
      await fetch(`${PLATFORM}/v1/usage/release`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          hold_id: hold.hold_id,
          idempotency_key: crypto.randomUUID(),
        }),
      });
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end('Nothing ran. The hold was released.');
      return;
    }

    const settled = await fetch(`${PLATFORM}/v1/usage/settle`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        hold_id: hold.hold_id,
        actual_units: used,
        idempotency_key: crypto.randomUUID(),
      }),
    }).then((r) => r.json());
    response.writeHead(200, {
      'content-type': 'text/plain',
      'referrer-policy': 'no-referrer',
    });
    response.end(`Done. Remaining quota: ${settled.remaining}.`);
  } catch (error) {
    await fetch(`${PLATFORM}/v1/usage/release`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        hold_id: hold.hold_id,
        idempotency_key: crypto.randomUUID(),
      }),
    });
    throw error;
  }
}
```

`GET /v1/public/purchase` and `GET /v1/public/purchases` return the same
`use_link` to a valid purchase handle or recovered handle while access is
active. The Usage API accepts
`access_secret` alone; `entitlement_id` in `hold` is optional.

### Hold, settle, and release directly

When your service already has the `access_secret`, hold a block before metered
work, count units locally per request, settle actual usage at the end, or
release the hold if work never started:

```js
const base = 'https://flea-market-dashboard.onrender.com';
const headers = {
  'content-type': 'application/json',
  authorization: `Bearer ${process.env.HUMMINGBIRD_API_TOKEN}`,
};

const hold = await fetch(`${base}/v1/usage/hold`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    entitlement_id,
    access_secret,
    operation: 'generate',
    units: 5,
    ttl_seconds: 300,
    idempotency_key: `job:${jobId}:hold`,
  }),
}).then((r) => r.json());

if (hold.decision !== 'allowed') {
  throw new Error(`denied: remaining ${hold.remaining}`);
}

try {
  const result = await runModelWork();
  if (result.units === 0) {
    return await fetch(`${base}/v1/usage/release`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        hold_id: hold.hold_id,
        idempotency_key: `job:${jobId}:release`,
      }),
    }).then((r) => r.json());
  }
  const settled = await fetch(`${base}/v1/usage/settle`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      hold_id: hold.hold_id,
      actual_units: result.units,
      idempotency_key: `job:${jobId}:settle`,
    }),
  }).then((r) => r.json());
  return settled;
} catch (error) {
  await fetch(`${base}/v1/usage/release`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      hold_id: hold.hold_id,
      idempotency_key: `job:${jobId}:release`,
    }),
  });
  throw error;
}
```

`entitlement_id` is optional. With `access_secret` alone, the Usage API
resolves the entitlement from the secret hash; pass `entitlement_id` too when
your service already has it. A new block needs a new `idempotency_key`; a retry
of the same hold sends the same key and the same body. If quota is denied, the
entitlement is expired, or a use link is revoked, the buyer must buy again. See
the [Usage API and budget ledger](#usage-api-and-budget-ledger) section for
exact response fields and timeout rules.

## Your service endpoint contract

When the platform calls your service endpoint, it sends:

- `Authorization: Bearer <service secret generated for the connection>`;
- `X-Hummingbird-Mode: sandbox | live` and `X-Hummingbird-Params: <JSON>`; the same `mode` and `params` are in every JSON body, so one endpoint can branch test and real;
- `X-Run-Id` when a run id is available;
- `Content-Type: application/json`;
- a 5 second deadline and a 16 KiB response cap.

The service secret is generated by Hummingbird when you add the endpoint or
regenerate it, shown once, and separate from your account API token
(`HUMMINGBIRD_API_TOKEN`). Your service checks the service secret on calls
from Hummingbird; you send the API token the other way on calls into
Hummingbird.

The endpoint must be HTTPS on a public host. Private and loopback addresses are
refused outside development, where an allowlist can permit local fixtures.

Your service answers one route under the base URL you saved:

### `POST /v1/availability`

Request: `{"product_ref":"<ref>","mode":"sandbox|live","params":{...}}`. The
mode and params match the active mode config (`service_url` overrides the
connection base URL when set). Response: `{"available": true}` or
`{"available": false, "reason": "<short text>"}`. The optional reason is at
most 200 characters; an explicit false answer shows the paused buy state with
the trimmed reason, or `the seller's service is not answering` when it is
empty. The platform asks on each offer page load with no cache. Any timeout,
transport error, non-2xx answer, or invalid body makes availability `unknown`
with no reason and keeps the buy form with `Try again`; pressing it re-checks
without starting checkout. The platform also uses this route as the
reachability probe with `product_ref: "probe"`.

Public checkout and Direct sale tickets make no reservation. `POST /v1/availability`
is the only creator check for the ticket-link path, made on each offer page
load. Legacy `POST /v1/reservations` and `POST /v1/reservations/confirm` calls
remain only for orders already in `pending_confirmation`.

### Endpoint errors and remedies

- Any HTTP answer other than 401 or 403 proves reachability on save; a 401 or
  403 returns `422 service_secret_rejected` with message `service secret
  rejected`, and a timeout or connection failure returns `422 endpoint_unreachable`.
  Both write nothing. Check the public HTTPS URL, TLS certificate, endpoint
  secret, and wake a sleeping staging service.
- Test reports each call as its own check; a failed check does not make the
  route fail. Each failed check shows a plain diagnosis and what to do, plus
  the service's own words when readable. Availability 401/403 means the saved
  secret and the service's `HUMMINGBIRD_SERVICE_SECRET` differ; 404 means no
  availability route at that URL; 5xx means a service error; `invalid_response`
  means the body is not an availability answer; `not_answering` names the cause
  when known. Checkout 404 means no checkout page at that URL; 401/403 means
  the page needs a login; 5xx means a service error. A checkout 4xx that asks
  for the order details or complains about parameters fails with a diagnosis to
  check how the page reads the query parameters; a 4xx that clearly says only
  the test order does not exist passes because the page read the handoff. Save
  refuses only a rejected service secret or no answer and does not check
  availability, other statuses, or checkout URLs.
- A response larger than 16 KiB or slower than 5 seconds fails the call. Keep
  the answer small and answer quickly.
- Return valid JSON with `available`. Any invalid body leaves availability
  unknown; the buy page keeps the form with `Try again` and never starts
  checkout from that state.
- Do not log the service secret or full request bodies.

## Paid notice

`POST /v1/orders/:id/paid-notice` is the creator service's authenticated
statement that a payment completed. The platform still
validates the order, tenant, stored checkout key, pending state, and the
30-minute payment window. It records the notice's `amount_minor` and `currency`
as the order's actual paid amount and currency, even when they differ from the
order snapshot (for example after currency conversion); the snapshot
price and currency stay unchanged. A notice inside the window marks the order
`fulfilled` and issues the claim code at once.
Read the order with `GET /v1/orders/:id` in
[Orders, entitlements, and claims API](#orders-entitlements-and-claims-api).

Request (strict; no extra fields):

```json
{
  "checkout_key": "<16-512 characters; optional only for dashboard resend>",
  "amount_minor": 2000,
  "currency": "USD",
  "mode": "live"
}
```

Auth: `Authorization: Bearer <API token>` from the creator service, or the
dashboard session cookie for a resend. Response:

```json
{ "outcome": "paid" }
```

or `{"outcome":"duplicate"}` for a repeated notice. Outcomes:

| Status | Code or meaning | Remedy |
| --- | --- | --- |
| `200 paid` | First valid notice | Continue; the platform has issued the claim. |
| `200 duplicate` | Already recorded | Treat as success. |
| `400 invalid_request` | Bad body or invalid values | Send positive integer minor units and three uppercase currency letters from the payment event. |
| `409 conflict` | Order mode does not match the supplied `mode` | Read the order's mode and send the same mode it was created with. |
| `403 forbidden` | Checkout key does not match | Use `custom_data.checkout_nonce` from the same handoff. Never reuse a key across orders. |
| `404 not_found` | Order id unknown to this creator or malformed | Check the order id and that the API token belongs to the same tenant. |
| `409 conflict` | Order is not pending, the payment window has closed, or the notice is later than `payment_due_at` | Message `the payment window has closed` for a late notice or an expired order. Read `GET /v1/orders/:id`; an expired or closed order needs a refund or a new purchase, not a retry loop. |
| `401 unauthorized` | Missing or revoked API token | Check `HUMMINGBIRD_API_TOKEN`. |
| `503 unavailable` | Temporary failure | Retry with the same values; the order remains pending. |

A browser redirect or buyer claim never marks an order paid.

For a checkout webhook:

1. Subscribe your service to your checkout page's completed-payment webhook.
2. Verify the signature with your checkout webhook secret, then read the
   order id, checkout key, amount, and currency from the event.
3. POST those values to `/v1/orders/<order id>/paid-notice` with
   `HUMMINGBIRD_API_TOKEN` as the bearer.
4. Treat `{"outcome":"paid"}` and `{"outcome":"duplicate"}` as success. Retry
   any other answer; the order stays pending.

Direct HTTP example:

```ts
const { HUMMINGBIRD_API_TOKEN } = process.env;

export async function notifyPaid(event) {
  const custom = event.custom_data;
  const response = await fetch(
    `https://flea-market-dashboard.onrender.com/v1/orders/${encodeURIComponent(custom.order_id)}/paid-notice`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${HUMMINGBIRD_API_TOKEN}`,
      },
      body: JSON.stringify({
        checkout_key: custom.checkout_nonce,
        amount_minor: Number(event.amount_minor),
        currency: event.currency,
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`paid notice failed: ${response.status}`);
  }
  return response.json();
}
```

## Usage API and budget ledger

The Usage API is a separate deployable reachable at the same public origin.
It requires `Authorization: Bearer <API token>`. It writes the append-only
PostgreSQL ledger and enforces no-overspend atomically. Its hard budget is
250 ms; past that it denies and fails closed. Never cache a hold decision.
Creator-side order, entitlement, and claim reads are in
[Orders, entitlements, and claims API](#orders-entitlements-and-claims-api).

The Usage API has four calls:

| Call | Purpose |
| --- | --- |
| `POST /v1/usage/hold` | Hold a block of `units` for up to `ttl_seconds` and return a `hold_id`. |
| `POST /v1/usage/settle` | Record the actual units used and return the unused part of the hold. |
| `POST /v1/usage/release` | Release an open hold and return all its units when nothing ran. |
| `GET /v1/entitlements/:id/balance` | Read `remaining`, `held`, and `state`. |

A creator service holds one block per buyer session, counts units locally per
request, stops when the block runs low, and settles the actual units at the
end. Time-based access needs no hold; one-time use is a block of 1. Unused
units return at settle or when the hold's TTL expires. All four calls fail
closed: on a timeout, transport error, or `5xx`, do not run metered work.

### Hold

`POST /v1/usage/hold`

```json
{
  "entitlement_id": "<uuid, optional when access_secret is present>",
  "access_secret": "<secret from redemption or hb_use from the use link>",
  "operation": "generate",
  "units": 5,
  "ttl_seconds": 300,
  "idempotency_key": "session:123:hold:1"
}
```

Request fields:

- `entitlement_id` is optional; `access_secret` alone resolves the entitlement.
- `access_secret` is the secret from redemption or `hb_use` from the use link.
- `operation` must be a key in the purchased plan version's `operations` map.
  It labels the use and is checked against the plan; it does not set the held
  amount.
- `units` is a required positive integer: the block of units to hold.
- `ttl_seconds` is an optional integer from 1 to 3600, default 300. The hold
  expires `ttl_seconds` after creation; unused units return at expiry.
- `idempotency_key` is made by your creator service, one fresh key per call.
  The same key with the same body replays the saved response (the same
  `hold_id`, `units_held`, and `expires_at`) and creates no second hold. The
  same key with a changed body returns `409 conflict: idempotency key reused
  with different input`. A new key creates a new hold.

Response:

```json
{
  "decision": "allowed",
  "hold_id": "<uuid>",
  "units_held": 5,
  "remaining": 95,
  "expires_at": "2026-12-15T10:05:00.000Z"
}
```

The hold call checks and reserves the block in one transaction. Use one hold
per buyer session and count units locally per request; hold another block with
a new `idempotency_key` only when the block runs low and more work is needed.
With `access_secret` alone, the entitlement is resolved from the secret hash,
so a creator service that only received the buyer's use link can hold without
knowing `entitlement_id`. Pass `entitlement_id` too when you have it.

- A bad, missing, or revoked access secret, or an operation not in the plan,
  returns `403 forbidden`.
- An entitlement outside the creator or an unknown id returns `404 not_found`.
- Exhausted budget and an expired entitlement return `200` with
  `decision: "denied"`, `hold_id: null`, `units_held: 0`, and
  `expires_at: null`, so callers can read `remaining`. A revoked entitlement
  presented with its explicit `entitlement_id` may also return `200 denied`; a
  revoked code alone returns `403` because revocation purges its stored hash.
  Do not treat a denied decision as an error response; refuse the work.
- A malformed body, including invalid `units` or `ttl_seconds`, returns
  `400 invalid_request`; a missing or revoked API token returns `401 unauthorized`; a
  ledger timeout or unavailable store answers `503` or `500` and must be
  treated as denial.
- Retry a timed-out hold with the same `idempotency_key` and the same body; the
  saved response replays. Use a new key for a new block.

### Settle

`POST /v1/usage/settle`

```json
{
  "hold_id": "<uuid>",
  "actual_units": 1,
  "idempotency_key": "session:123:settle"
}
```

`actual_units` is a positive integer. If the work used less than the held
block, the difference returns to the balance. Response:

```json
{ "settled": 1, "units_returned": 4, "remaining": 99 }
```

Settle is idempotent by `idempotency_key`. Repeating with the same key returns
the same result. A missing, expired, or already-settled hold returns an error;
do not retry with a new key. Use `release` if no work ran.

### Release

`POST /v1/usage/release`

```json
{
  "hold_id": "<uuid>",
  "idempotency_key": "session:123:release"
}
```

Response includes `released` (boolean) and `remaining`. Repeating with the same
key is safe. Release a hold when work did not start; an expired hold releases
itself and returns its unused units.

### Balance

`GET /v1/entitlements/:id/balance` on the Usage API (Bearer API token) returns:

```json
{ "remaining": 99, "held": 0, "state": "active" }
```

`state` is `active`, `exhausted`, `expired`, or `revoked`. The Creator API also
has `GET /v1/entitlements/:id/balance?project_id=<project_id>` for the console
and creator reads; it accepts either an API token or session and checks project scope.
See [Orders, entitlements, and claims API](#orders-entitlements-and-claims-api).

### Usage errors and remedies

| Status | Code | Remedy |
| --- | --- | --- |
| `200` | `decision: "denied"` | Refuse the work. Read `remaining` and ask the buyer to purchase or wait for held units to settle or expire. |
| `400` | `invalid_request` | Send UUID ids, non-empty operation/key, positive integer `units`, and `ttl_seconds` 1-3600. |
| `401` | `unauthorized` | Use the creator API token as Bearer. |
| `403` | `forbidden` | Check the access secret, entitlement ownership, and that `operation` exists in the purchased plan version. |
| `404` | `not_found` | Check entitlement id and that it belongs to this creator. |
| `409` | `conflict` | The idempotency key was reused with a different body, or the hold is expired or already settled/released. Read balance; start a new hold with a new key if the buyer still has budget. |
| `500` | `misconfigured` | Fail closed; report the `request_id` to the operator. |
| `503` | `unavailable` | Fail closed. Retry the same idempotency key and same body after a short backoff; never do metered work on a timeout. |

## Direct sales and claim codes

Use Direct sale when the creator collects payment directly, such as a bank
transfer, chat payment, invoice, cash, or another channel; no platform cut and
no checkout URL is needed. The platform does not see the money and does not
verify a payment. Choosing Provider checkout names only the on-site checkout
path, so Direct sale is always available alongside it. The authenticated
creator's action is recorded as a Direct sale attestation, marked `source:
"direct_sale"` in the creator's orders, and uses the same order, claim,
entitlement, and ledger path, storing the mode at creation. Ticketing and
claim-code issue require the derived on-sale check to pass.

There are two ways to deliver the sale.

### Ticket link

`POST /v1/tickets` records the sale and returns a one-time link:

```json
{
  "project_id": "<uuid>",
  "sellable_item_id": "<uuid>",
  "idempotency_key": "<uuid>",
  "payment_code": "WX-2026-000123",
  "channel": "bank-transfer",
  "amount_minor": 2000
}
```

`channel` (trimmed 1-100), `amount_minor` (positive integer) and `payment_code`
(trimmed 1-128 printable ASCII characters, the other platform's transaction or
receipt reference) are optional; the amount defaults to the item's price.
`idempotency_key` must be a UUID and is only the retry key. `payment_code` is
kept on the order and ticket and returned in the response; it is never used as
the idempotency key. Response:

```json
{
  "ticket_id": "<uuid>",
  "order_id": "<uuid>",
  "link": "https://<buyer-host>/ticket/<token>",
  "state": "active",
  "amount_minor": 2000,
  "currency": "USD",
  "payment_code": "WX-2026-000123",
  "channel": "bank-transfer",
  "expires_at": "2027-01-14T10:00:00.000Z"
}
```

The link is shown once; the platform stores only its hash. It lasts 30 days.
The ticket makes no creator call and reserves no unit; the offer page's
`POST /v1/availability` check is the only creator check in the ticket-link path.
Repeating the same idempotency key returns the same ticket and link unless it
was already spent or expired, in which case it answers `409`. A token is a
bearer secret, so do not log it.

The buyer opens `/ticket/<token>`. That page can:

- use the ticket for an access secret (`POST /v1/public/tickets/:token/redeem`,
  returning `{entitlement_id, access_secret, expires_at}`), or
- get a claim code (`POST /v1/public/tickets/:token/claim-code`, returning
  `{claim_code}`).

Either choice spends the ticket exactly once and adds the order's purchase
handle to, and extends, the `hb_purchase` cookie list; the other choice and
later reads answer a generic `404 {"code":"not_found","message":"ticket not found"}`.
The buyer can then redeem the claim code on `/redeem`, on `/purchase`, or via
`POST /v1/public/claims/redeem`, which also adds and extends the cookie list.
The public claim preview and ticket routes are limited to 60 requests per
minute per client IP and answer `429 rate_limited` when exceeded; they also
send `Referrer-Policy: no-referrer` and no-store cache headers.

### Claim code

`POST /v1/items/:id/claim-code` is the direct helper: it records the sale,
immediately spends the ticket as a claim code without calling the creator or
reserving a unit, and returns only the code. There is no ticket link or token
in the response.

Request body (strict):

```json
{
  "project_id": "<uuid>",
  "idempotency_key": "shop-sale-2026-000123",
  "payment_code": "WX-2026-000123",
  "channel": "wechat",
  "amount_minor": 2000
}
```

- `project_id` is required.
- `idempotency_key` is required, 8-128 printable ASCII characters. Use a
  fresh value per sale or a retry key for this request. Repeating the same key
  returns the same claim code and creates no second order or spend.
- `payment_code` is optional, trimmed 1-128 printable ASCII characters, for
  example the other platform's transaction id or receipt number. It is stored
  on the order and ticket and returned on the Direct sale order and claim
  views. It binds the claim code to the external payment and is separate from
  `idempotency_key`; changing it does not change retries.
- `channel` is optional, trimmed 1-100 characters.
- `amount_minor` is optional positive integer; omit to use the item's price.
- The item id is a UUID in the path. The item must belong to the creator and
  project, belong to a live project, be published with known display metadata,
  and use a current plan version with a creator endpoint.

Response `200`:

```json
{ "claim_code": "..." }
```

Errors and remedies:

| Status | Meaning | Remedy |
| --- | --- | --- |
| `400 invalid_request` | Key outside 8-128 printable ASCII, bad project id, bad `payment_code`, channel or amount, or strict body has extra fields | Fix the body; remove extra fields. |
| `401 unauthorized` | Missing or revoked API token or session | Check auth. |
| `404 not_found` | Item missing, foreign, archived, or not on sale; path id not a UUID | Use the published item's UUID in the item's project and make sure the derived on-sale check passes. |
| `409 conflict` | Same idempotency key was already spent or expired, or item state changed | Use a fresh key for a new sale; for an old sale look up the order or claim. |

A retry with the same idempotency key returns the stored result.

### Item integration links

An item-scoped integration link lets an outside system record Direct sale
sales for one item without an API token. Create, list and revoke links
with creator auth:

- `POST /v1/items/:id/integration-links` with strict `{project_id}` returns
  `201 {id, link, created_at}`. `link` is the full callable endpoint
  `<platform-origin>/v1/public/integrations/<token>/claim-code`. The token is
  256 random bits, is shown only in this response, and is stored as its SHA-256
  hash. The item must be live, ready and in the selected project.
- `GET /v1/items/:id/integration-links?project_id=` returns
  `{integration_links: [{id, created_at, revoked_at}]}` newest first. No read
  returns a token, hash or link.
- `DELETE /v1/integration-links/:id?project_id=` revokes a link with `204`;
  repeats answer `404 not_found`.

The outside system calls the link as a public endpoint:

```json
{
  "idempotency_key": "shop-sale-2026-000123",
  "payment_code": "WX-2026-000123",
  "channel": "wechat",
  "amount_minor": 2000
}
```

`POST /v1/public/integrations/:token/claim-code` takes this strict body (no
`project_id` or item id) and returns only `{claim_code}`. The token alone
selects the creator, project and item, so send no API token and give the link
only to the system that needs it. Retry keys are namespaced by the link id, so
the same key through a link and through the creator API are different sales.
Unknown, malformed and revoked links all answer the generic
`404 {"code":"not_found","message":"integration link not found"}`. The route
is limited to 60 requests per minute per client IP and answers `Cache-Control:
no-store` and `Referrer-Policy: no-referrer`. Revoke a link as soon as the
outside system should stop; calling the link needs no API token, while
revoking it needs creator auth.

### Console button and API choice

In the console, open an offer and click **Issue claim code** ("Sold elsewhere?").
Enter an optional **Payment code** (the other platform's transaction or
receipt number), channel and amount, then generate. The issued code shows the
bound payment code, the sale pane and order read include it, and reopening the
sheet starts with empty fields. The console reuses one idempotency key for
retries of the same attempt, shows the code once, and gives a Copy code
control. The console calls the same `POST /v1/items/:id/claim-code` route.

The offer page also has an **API** section for the selected item. It shows the
item and project ids, the creator-auth `POST /v1/items/{id}/claim-code` route,
the public item route, and the item's integration links. **New integration
link** creates one link and shows the complete callable request once: method
`POST`, the real link URL, the header `Content-Type: application/json` (send no
API token or Authorization header), and a JSON body with a fresh
`idempotency_key` and the offer's `amount_minor` price when known. Reusing the
key retries the same sale; a new key is a new sale. `payment_code` and
`channel` are marked optional with example placeholders; the shown body and
`Copy curl` contain only valid strict JSON, so add them yourself when needed.
The sheet offers `Copy curl` and `Copy link`, says the link is shown only once
and is scoped to this item, and the API section lists each link's short id,
creation or revocation date and **Revoke** control. The link is a capability
for that one item, not an API token. The call answers
`200 {"claim_code":"…"}`.

Use a **claim code** when you will send the buyer one code directly (for
example in a chat or invoice) and the buyer will redeem it on `/redeem`, on
`/purchase`, or through `POST /v1/public/claims/redeem`. Use a **ticket link**
when you want to send the buyer a single link where they choose between an
access secret and a claim code, or when you want the link to be usable once
without minting the code yourself.

Neither method calls the creator or reserves a unit before issuing; both
produce the same entitlement after redemption and appear in the creator's
orders with the Direct sale source and optional channel.

### Buyer redemption

The buyer can redeem a claim code on `/redeem` (which previews the item before
claiming), with `/purchase`'s claim form, or through the API:

```bash
curl -s -X POST https://flea-market-dashboard.onrender.com/v1/public/claims/redeem \
  -H 'content-type: application/json' \
  -d '{"claim_code":"<claim_code>"}'
```

Response: `{entitlement_id, access_secret, expires_at, use_link}`. Codes are
one-time. `use_link` is the buyer's direct link `<service_url>?hb_use=<secret>`
(or `&hb_use=<secret>` when the service URL already has a query) when the order
snapshot has an offer service URL, and null otherwise. The plan's validity window starts at
redemption. The buyer can open the use link, and the creator's server reads
`hb_use` and validates it with the Usage API. For non-URL flows the buyer gives
the creator service both values, which it stores and uses only on the server.
The `/redeem` page shows the same receipt and access controls as `/purchase`
after a successful claim; the code is shown once in the form and is not kept
in the URL.

## Orders, entitlements, and claims API

These creator routes return the orders, entitlements, claims, and activity
that the console shows. Every route accepts `Authorization: Bearer <API
token>` or the dashboard session cookie. Project-scoped routes require a
`project_id` query parameter; list routes accept `limit` 1-100 (default 50).
A missing, foreign, or unknown project or entity answers `404 not_found`; a
missing or malformed `project_id` or `limit` query parameter answers `400
invalid_request`.
All responses are `Cache-Control: no-store`; never log a claim code or access
secret from these responses.

### Orders

`GET /v1/orders?project_id=<uuid>&limit=<1-100>`

Returns order rows newest first as an `[OrderView]` array. Response `200`:

```json
[
  {
    "id": "<uuid>",
    "project_id": "<uuid>",
    "sellable_item_id": "<uuid>",
    "slug": "starter",
    "plan_version_id": "<uuid>",
    "payment_status": "paid",
    "fulfillment_status": "fulfilled",
    "price_minor": 2000,
    "currency": "USD",
    "paid_amount_minor": 2000,
    "paid_currency": "USD",
    "quota": 100,
    "quota_unit": "requests",
    "validity_seconds": 2592000,
    "product_ref": "prod_starter",
    "display_metadata": {
      "name": "Starter",
      "description": "One hundred requests.",
      "image_url": "https://creator.example/cover.png"
    },
    "created_at": "2026-12-15T10:00:00.000Z"
  }
]
```

`GET /v1/orders/:id?project_id=<uuid>` returns one `OrderView` with the same
fields, or `404 not_found` when the id is malformed, missing, or outside the
project.

Field meanings:

| Field | Values |
| --- | --- |
| `payment_status` | `pending`, `paid`, or `failed`. |
| `fulfillment_status` | `awaiting_payment`, `expired`, `pending_confirmation`, `fulfilled`, or `resolution_required` (`awaiting_reservation` is legacy). A paid notice inside the 30-minute window sets `fulfilled` at once; the sweep sets due unpaid orders `expired`. A Direct sale ticket order starts `awaiting_reservation` until the ticket is spent, then becomes `fulfilled`. |
| `price_minor`, `currency` | Order snapshot price and currency at checkout; a paid notice never changes them. |
| `mode` | `sandbox` or `live`, stored at order creation. While the project is active, `GET /v1/orders` filters by the project's current status; an archived project's reads include all stored modes; the console further shows only orders matching the current Sandbox or Live view. Past live sales do not show while the project is in sandbox; those orders and their claims stay stored and redeemable. Switching the console view changes no order. |
| `paid_amount_minor`, `paid_currency` | Actual paid amount and currency reported when the order became paid (for a card sale, by the paid notice; for a Direct sale, by the attested sale). `null` while pending; may differ from `price_minor` and `currency`. |
| `source` | Present only on a Direct sale, with value `direct_sale`. |
| `payment_code` | Direct sale external payment reference (transaction or receipt code), or `null`. |
| `channel` | Direct sale channel text, or `null`. |
| `ticket_state` | Direct sale ticket state: `active`, `spent`, `expired`, or `null`. |
| `display_metadata` | Offer name, description, and image URL snapshot. When the display name was blank or omitted at purchase, `name` carries the offer slug. |

`OrderView` carries no buyer email. For a Direct sale, `source`,
`payment_code`, `channel`, and `ticket_state` are present; a card sale omits
them.

### Entitlements

`GET /v1/entitlements?project_id=<uuid>&limit=<1-100>` returns
`[EntitlementView]`:

```json
[
  {
    "id": "<uuid>",
    "project_id": "<uuid>",
    "order_id": "<uuid>",
    "plan_version_id": "<uuid>",
    "quota": 100,
    "expires_at": "2027-01-14T10:00:00.000Z",
    "revoked_at": null,
    "created_at": "2026-12-15T10:00:00.000Z",
    "slug": "starter",
    "buyer_ref": "buyer ••••a1b2c3d4",
    "used": 0,
    "held": 0,
    "remaining": 100,
    "state": "issued"
  }
]
```

`state` is `issued` (redeemed but no usage yet), `active`, `nearly_spent`,
`spent`, `expired`, or `revoked`. `buyer_ref` is a masked handle reference,
never an email; it is null when there is no checkout session. `remaining` is
`quota - used - held`, never negative.

`GET /v1/entitlements/:id/balance?project_id=<uuid>` returns the same budget
view as the Usage API route:

```json
{ "remaining": 99, "held": 0, "state": "active" }
```

`state` is `active`, `exhausted`, `expired`, or `revoked`. An unknown or
foreign entitlement, or a malformed path id, answers `404 not_found`; a bad or
missing `project_id` answers `400 invalid_request`.

### Claims

`GET /v1/claims?project_id=<uuid>&limit=<1-100>` returns `[ClaimView]` without
the claim code:

```json
[
  {
    "id": "<uuid>",
    "project_id": "<uuid>",
    "order_id": "<uuid>",
    "slug": "starter",
    "issued_at": "2026-12-15T10:00:00.000Z",
    "redeemed_at": null,
    "valid_until": null,
    "remaining": null,
    "total": null,
    "state": "issued"
  }
]
```

`state` is `issued`, `redeemed`, `expired`, or `void`. `remaining` and `total`
are null until the buyer redeems the code; after redemption they mirror the
entitlement's budget. `void` means the order never completed. A Direct sale
claim also carries `payment_code` (the external payment reference, or `null`);
a card-sale claim omits it.

`POST /v1/claims/:id/reveal?project_id=<uuid>` returns the only response that
contains a claim code:

```json
{ "id": "<uuid>", "claim_code": "ABC123..." }
```

The response is sent with `Cache-Control: no-store`, and every reveal appends
an audit row naming the claim and the actor, never the code. Use it only when
a creator must resend a code. Errors: `400 invalid_request` for a bad or
missing query, `401 unauthorized`, and `404 not_found` for a malformed,
unknown, or foreign claim.

### Audit, alerts, and notifications

`GET /v1/audit?project_id=<uuid>&limit=<1-100>` returns `[AuditEntryView]`:

```json
[
  {
    "id": "<uuid>",
    "project_id": "<uuid>",
    "actor_type": "creator_service",
    "actor_id": "<uuid>",
    "entity_type": "claim",
    "entity_id": "<uuid>",
    "action": "claim_code_revealed",
    "before_state": {},
    "after_state": { "revealed": true },
    "occurred_at": "2026-12-15T10:00:00.000Z"
  }
]
```

`actor_id` is `buyer` for buyer actions, otherwise the actor id. Audit rows
carry no secrets.

`GET /v1/alerts?project_id=<uuid>&limit=<1-100>` returns:

```json
{
  "alerts": [
    {
      "type": "confirmation_pending",
      "order_id": "<uuid>",
      "created_at": "2026-12-15T10:00:00.000Z",
      "attempts": 1,
      "delivered_at": null,
      "last_error": null
    }
  ]
}
```

Alert `type` is `confirmation_pending`, `replacement_unavailable`,
`resolution_required`, or `payment_amount_mismatch` (retained for existing
records; a differing paid amount is recorded as an actual, not alerted).

`GET /v1/notifications` returns `{"email":"o****@example.com"}` (a masked
address) or `{"email":null}` for the creator account. `PUT /v1/notifications`
with `{"email":"owner@example.com"}` or `{"email":null}` sets or clears the
creator account email used for alerts and returns the same masked form, never
the stored address. `PUT` returns `400 invalid_request` for a bad email; both
routes return `401 unauthorized` without a creator session or API token. This is not
a buyer email list and is not used for buyer recovery.

### Errors and remedies

| Status | Code | When | Remedy |
| --- | --- | --- | --- |
| `400` | `invalid_request` | Missing or malformed `project_id`, `limit`, path id, or body. The `message` names the field and rule. | Send a UUID `project_id`, `limit` 1-100, and the exact query or body shape; read `message` for the exact problem. |
| `401` | `unauthorized` | Missing, malformed, or revoked API token or session. | Check `Authorization: Bearer` or sign in again. |
| `404` | `not_found` | Project missing or foreign; order, entitlement, claim, or balance unknown or outside the project; malformed path UUID. | Verify the id and project under the same creator; re-read the list. |
| `500` | `misconfigured` | Server configuration is missing or a fail-closed guard refused the operation. | Treat as fail closed; report the `request_id` to the operator. |
| `503` | `unavailable` | Store temporarily unavailable, feature unavailable, or an unexpected failure (generic message). | Retry with backoff; reads are safe to retry. Report the `request_id` for an unexpected failure. |

## API reference

Every path is relative to the environment base URL. JSON request and response
bodies are UTF-8. Creator routes accept either `Authorization: Bearer <API
token>` or the dashboard session cookie unless stated. Public routes require no
auth except where they require a purchase cookie, recovery session Bearer, or
ticket token. Errors use the envelope described in
[Errors and remedies](#errors-and-remedies).

### Errors and remedies

Error responses have `code`, `message`, and `request_id`:

```json
{
  "code": "invalid_request",
  "message": "Offer name can use only lowercase letters, numbers, and hyphens, and must start with a letter or number.",
  "request_id": "req-..."
}
```

`message` is one plain sentence about the refusal. A Creator API validation
failure names the field and the rule, such as `Offer name can use only lowercase
letters, numbers, and hyphens, and must start with a letter or number.`,
`Price must be at least 0.`, or `The request includes an unknown field: extra.
Remove it.`. A business refusal keeps its code and reason, such as `409
conflict` with `an item with this name already exists in this project`. A body
that cannot be read answers `400 invalid_request` with `The request body is
required.`, `The request body is not valid JSON.`, or `The request body must be
a JSON object.`; an unsupported content type answers `415 invalid_request`
with `The request body must be JSON.`; and an oversized body answers `413
invalid_request` with `The request body is too large.`. Unexpected failures
answer `503 unavailable` with `Service unavailable`. The console shows `message`
and appends `(request <request_id>)`, and it never shows a stack trace, SQL, or
a secret. Keep the `request_id` when reporting a failure.

| Status | Typical code | Meaning | Remedy |
| --- | --- | --- | --- |
| `400` | `invalid_request` | Body or query failed validation, strict route saw extra fields, or a business rule refused the input. `message` names the field and rule or the business reason. | Read `message`, match the schema, use minor-unit integers and three-letter uppercase currency. Do not send extra fields to strict routes. |
| `400` | `endpoint_not_allowed` | Operator attach endpoint is not HTTPS or includes a username or password. | Use a public HTTPS URL with no credentials. |
| `401` | `unauthorized` | Missing, malformed, or revoked API token or session. | Recheck `Authorization: Bearer` or sign-in cookie; issue a new API token in the console if revoked. |
| `403` | `forbidden` | Cross-origin unsafe request, wrong checkout key, bad access secret, unknown operation, or session-only route called with an API token. | Use same-origin browser calls, the correct checkout key, valid access secret and operation, or the dashboard session for API token management. |
| `404` | `not_found` | Resource does not exist in this tenant, project is foreign/archived, or token/handle/ticket/integration link/claim is unknown, revoked, spent or redeemed (often deliberately generic). | Verify ids and tenant, use the item's `link_id` for buy links, do not guess expired tokens. Refresh reads. |
| `409` | `conflict` | State conflict: order already closed, late paid notice, spent/expired ticket, hold already closed, duplicate service path or name, deleting a service with linked offers, or deleting a plan that offers or stored records still reference. Service-plan refusals use `over_live_slots`, `service_plan_restricted` or `sandbox_limit` with a reason and fix link where applicable. | Read current state and `message`; reuse the same idempotency key when retrying the original operation; follow the plan fix link to upgrade. |
| `413` | `invalid_request` | Request body is larger than the route allows. | Send a smaller body. |
| `415` | `invalid_request` | Request content type is not JSON. | Send `Content-Type: application/json`. |
| `422` | `endpoint_unreachable` | Creator endpoint did not answer the save-time probe within the deadline. | Check HTTPS public host, DNS/TLS, route and service secret; wake a sleeping staging service; then retry save. For Test, read the failed check in `checks`. |
| `422` | `service_secret_rejected` | Creator endpoint answered the save-time probe with 401 or 403. | Copy the current service secret from Setup → Your service into the service (Regenerate if lost), then retry save. For Test, read the failed check in `checks`. |
| `429` | `rate_limited` | Public claim preview, ticket or integration-link route exceeded 60 requests per minute per IP, or a locked operation rained in. | Wait and retry with backoff. Do not parallelize guesses. |
| `500` | `misconfigured` | Server configuration is missing or a fail-closed guard refused the operation. | Treat as fail closed; retry only after backoff for transient paths, and report the `request_id` to the operator. |
| `503` | `unavailable` | Dependency unavailable, ledger timeout, feature disabled in this build, or an unexpected failure with generic message `Service unavailable`. | Retry idempotently; for usage and endpoint calls fail closed. Report the `request_id` for an unexpected failure. |

The platform also rejects unsafe browser requests without a Bearer token when
the request has a cookie and is not same-origin, answering `403 forbidden
cross-origin request rejected`.

### Auth endpoints

See [Creator account and sign-in](#1-creator-account-and-sign-in) for the table
of `GET /auth/providers`, `GET /auth/login/<provider>`, `GET /auth/login`,
`GET /auth/<provider>/callback`, `GET /auth/me`, and `POST /auth/logout`.
Auth routes return no-store headers. A sign-in callback exchange never logs the
authorization code or state.

### API tokens

Session cookie only; an API token cannot call these routes.

| Method and path | Request | Response | Errors and remedy |
| --- | --- | --- | --- |
| `GET /v1/api-tokens` | None | `{"api_tokens":[{"id","created_at","revoked_at"}]}`, secrets never shown | `401` without session; sign in. |
| `POST /v1/api-tokens` | No body | `201 {"token_id","api_token"}`, shown once | `401` without session. Store the secret securely; it is not recoverable. |
| `DELETE /v1/api-tokens/:tokenId` | None | `204` | `404` unknown/foreign/malformed id; `401` without session. Revocation takes effect on the next call. |

### Projects and offer options

Creator auth. Project-scoped routes resolve the project within the authenticated
creator. Unknown, foreign, or malformed project ids answer `404`.

| Method and path | Request | Response | Errors and remedy |
| --- | --- | --- | --- |
| `GET /v1/projects` | None | `[ProjectView]` | `401` auth. |
| `POST /v1/projects` | `{"name":"1-200 chars trimmed"}` | `201 ProjectView` starting in `status: "sandbox"` | `400` bad name; `401` auth; `409 sandbox_limit` when the sandbox quota is full. |
| `PATCH /v1/projects/:id` | `{"name":"..."}` | `200 ProjectView` | `404` project; `400` bad name. |
| `PUT /v1/projects/:id/config/:mode` | `{service_url?, payment_paths?: ("provider_checkout"\|"direct_sale")[], checkout_url?, params?}` for `mode` `sandbox` or `live` | `200 ProjectView` with the saved mode config (paths returned in canonical order) | `400` not HTTPS, credentials, bad URL, Provider checkout without URL, or a checkout URL without Provider checkout; `404` project; `409 project_archived` while archived. |
| `PUT /v1/projects/:id/marketplace` | `{theme: "slip"\|"exhibit"\|"index"\|"pillow"\|"prompt"\|"stamp", accent: <one of that theme's three options>, list_layout?: "cards"\|"rows"\|null, cover_style?: "image"\|"art"\|"type"\|null, mark_url?: HTTPS URL\|null, cover_url?: HTTPS URL\|null, intro_video_url?: HTTPS URL\|null}` | `200 ProjectView` with the saved theme, accent, toggles and media links | `400` unknown theme, an accent outside the theme (`Accent is not available for this theme.`), an unknown toggle value, or a link that is not `https://` or is over 2000 characters (`Enter an HTTPS URL.`); `404` project; `409 project_archived` while archived. Blank links save as `null`; null toggles use the theme default. |
| `POST /v1/projects/:id/promote` | None | `200 ProjectView` with `status: "live"` (no config copied; live project is a no-op) | `404` project; `409 project_archived` for an archived project; `409 over_live_slots` when the plan is not active or lacks enough available live services for the project's services, with a reason and plan fix link; `409 service_plan_restricted` when the plan is restricted. |
| `POST /v1/projects/:id/demote` | None | `200 ProjectView` with `status: "sandbox"` (configs unchanged; offers stop selling with `project_sandbox`; live services freed; `made_live_at` cleared; no config copied; sandbox project is a no-op) | `404` project; `409 project_archived` for an archived project; `409 sandbox_limit` when no sandbox project slot is free, with a reason and plan fix link. |
| `POST /v1/projects/:id/archive` | None | `200 ProjectView` with `status: "archived"` | `404` project. Selling writes answer `409 project_archived`; reads remain available. Archiving a live project frees its live services. |
| `POST /v1/projects/:id/unarchive` | None | `200 ProjectView` with `status: "sandbox"` (`made_live_at` cleared) | `404` project; `409 sandbox_limit` when no sandbox project slot is free. Returns to sandbox only; Go live again to sell. |
| `GET /v1/service-plan` | None | `ServicePlanView` | `401` auth. |
| `POST /v1/service-plan/checkout` | `{"tier":"starter\|builder\|studio"}` (`studio_extra_blocks` optional; blocks must be 0 when starting) | `200 {"checkout_url": "..."}` | `400` schema, blocks on a non-Studio tier, or starting with blocks; `401` auth; `409 service_plan_restricted`; `503` Waffo unavailable. |
| `POST /v1/service-plan/change` | `{"tier":"starter\|builder\|studio","studio_extra_blocks":0}` (one Studio block change per request) | `200 ServicePlanChangeView` with `checkout_url` (`string` or `null` for a block removal) | `400` schema, no current subscription, unknown period, blocks on a non-Studio tier, blocks before Studio, leaving Studio with blocks, more than one block change, or period ending within one hour; `401` auth; `409 service_plan_restricted`, same target, or no removable block; `503` Waffo unavailable. |
| `GET /v1/projects/:id/offer-options` | None | `OfferOptionsView`: `{currencies, quota_units, validity_presets, operation_names, updated_at}` | `404` project. |
| `PUT /v1/projects/:id/offer-options` | All four arrays: `currencies` 1-12, `quota_units` 1-20, `validity_presets` 1-20 positive ints, `operation_names` up to 50 | `200 OfferOptionsView` | `400` schema; `404` project; `503` options unavailable. |

### Project services

Creator auth. A project service is a name and a path on the project's Creator
endpoint URL origin that offers in the project can pick. The platform stores
the path and normalized path, and resolves `service_url` at read or sale time
as the current Creator endpoint origin plus the path, so all services of a
project share one domain. Offers reference a service by `service_id`; changing
the Creator endpoint URL later changes resolved URLs without rewriting rows.

| Method and path | Request | Response | Errors and remedy |
| --- | --- | --- | --- |
| `GET /v1/services?project_id=` | Query `project_id` | `200 [ProjectServiceView]`: `{id, project_id, name, path, normalized_path, service_url, linked_offers, created_at, updated_at}` | `404` project. |
| `POST /v1/services` | `{project_id, name, path}` | `201 ProjectServiceView` | `400` validation or project has no Creator endpoint URL; `404` project; `409` duplicate name or normalized path, or `over_live_slots` / `service_plan_restricted` in a live project. |
| `PUT /v1/services/:id` | `{project_id, name, path}` | `200 ProjectServiceView` | `400` validation or project has no Creator endpoint URL; `404` service/project; `409` duplicate name or normalized path. |
| `DELETE /v1/services/:id?project_id=` | Query `project_id` | `200 {id}` | `404` service/project; `409` while a non-archived offer references the service, with a message that shows the actual number of offers: `1 offer uses this service. Archive that offer first.` for one offer, and `N offers use this service. Archive those offers first.` with the real count (for example `2 offers use this service. Archive those offers first.`) for more than one |

`name` is 1-200 trimmed characters and unique within the project. `path`
follows the project service rule: a shared normalization helper resolves it
against a dummy origin, collapses dot segments, strips a trailing slash except
root, keeps an optional query string, and rejects a path that does not start
with `/` or has a scheme or host, credentials, a `#` fragment or whitespace
(for example `/use?plan=pro`). Duplicate normalized paths in one project answer
`409`. The response `service_url` is the resolved absolute HTTPS URL on the
endpoint origin (scheme, host and port only; the endpoint's own path is
ignored), or null when no endpoint is set. `linked_offers` counts non-archived
offers on the service. A project with no Creator endpoint URL returns `400
invalid_request` with the message `Set the Creator endpoint URL first.`; set
one with `POST /v1/connections` before adding or editing a service. Creating a
service in a live non-archived project checks an active plan and available
live-service capacity. Project writes answer `409 project_archived` while the
project is archived. Archived offers may keep or lose their link; unarchiving
or publishing an offer requires a linked service.

### Plans

Creator auth. Plan fields:

```json
{
  "project_id": "<uuid>",
  "name": "Starter",
  "price_minor": 2000,
  "currency": "USD",
  "quota": 100,
  "quota_unit": "requests",
  "validity_seconds": 2592000,
  "operations": { "generate": 1 }
}
```

`price_minor`, `quota`, and every operation cost are positive safe integers.
`currency` is three uppercase letters. `quota_unit` is 1-64 characters.
`validity_seconds` is a positive integer; the window starts at redemption.
Operation names are 1-64 characters. A plan version has no checkout URL; the
project's live mode config `checkout_url` applies to every offer in the project
when Provider checkout is enabled in the live payment paths.

| Method and path | Request | Response | Errors and remedy |
| --- | --- | --- | --- |
| `POST /v1/plans` | Plan fields including `project_id` and `name` | `201 PlanView` | `400` validation; `404` project. |
| `GET /v1/plans?project_id=` | Query `project_id` | `200 [PlanView]` | `400` missing project; `404` project. |
| `GET /v1/plans/:id?project_id=` | Query `project_id` | `200 PlanDetailView`: `{plan, versions}` newest first | `404` plan/project. |
| `POST /v1/plans/:name/versions` | `{project_id, ...planFields}` without `name` | `201 PlanView`: new current version; every offer on the plan moves to it | `400` validation; `404` project/plan name unknown. |
| `POST /v1/plans/:name/rollback` | `{project_id, version: positive int}` | `200 PlanView`: now current; every offer on the plan moves to it | `400` version already current or bad body; `404` plan/version. |
| `PATCH /v1/plans/:name` | `{project_id, name}` | `200 PlanView` renamed across all versions | `400` empty or over-long name; `404` plan/project; `409` name already used in the project. |
| `DELETE /v1/plans/:name?project_id=` | Query `project_id` | `200 {name, versions}` | `404` plan/project; `409` offers still name a version (`item_slugs`) or stored records still reference one; nothing is deleted. |

`PlanView` includes `id`, `project_id`, `name`, `version`, `price_minor`,
`currency`, `quota`, `quota_unit`, `validity_seconds`, `operations`,
`created_at`, `current`, and `items`.

### Offers and items

Creator auth.

| Method and path | Request | Response | Errors and remedy |
| --- | --- | --- | --- |
| `POST /v1/offers` | `{project_id, plan:{name,...planFields}, item:{slug,product_ref?,service_id,display_metadata}}` | `201 {plan, item}` | `400` validation or no Creator endpoint; `404` project or service; `409` duplicate slug or bad references. Fix the named field. |
| `POST /v1/items` | Item fields plus `project_id`, `plan_version_id` | `201 ItemView` | `400` validation; `404` project/plan version outside project. |
| `GET /v1/items?project_id=` | Query `project_id` | `200 [ItemView]` | `404` project. |
| `GET /v1/items/:id` | Query `project_id` optional | `200 ItemDetailView`: `{item, plan_version}` | `404` item/project. Without `project_id`, the item resolves within the creator's tenant and `item.project_id` names its project. |
| `GET /v1/items/:id/preview?project_id=` | Query `project_id` | Public item preview view | `404` item/project. |
| `PATCH /v1/items/:id` | `{project_id, optional: slug, plan_version_id, product_ref, service_id, display_metadata, cover_url, video_url, gallery_urls, gallery_layout}` | `200 ItemView` | `400` validation, gallery over 6, unknown gallery layout, non-HTTPS media URL, URL over 2000 characters, or no Creator endpoint; `404` item/project/service; `409` duplicate slug or archived offer (`The offer is archived.`). `service_id` may be replaced but not null. |
| `POST /v1/items/:id/publish?project_id=` | Query `project_id` | Published `ItemView` | `400` draft needs a creator connection, saved display metadata and a linked service with a resolved URL; `404`. Publish does not call the creator endpoint. |

Item fields: `slug` matches `^[a-z0-9][a-z0-9-]{0,127}$` and is unique per
project; `PATCH` may change it, and a colliding slug answers `409` with the
per-project message `an item with this name already exists in this project`.
`product_ref` is optional and a blank value defaults to the slug on create or
resets to the slug on update (the new slug when the same update renames it);
`endpoint_url` and `creator_connection_id` are derived from the project's
latest Creator endpoint; `service_id` references a project service in the same
project and is required on create. `PATCH` may replace `service_id` but cannot
set null, and publish refuses an item without a linked service. An archived
offer refuses every update except `service_id`. Item views return `service_id`,
`service_name` and the resolved current `service_url` (null when no endpoint is
set). A legacy item stored before this rule keeps its existing buyer page until
its creator sets a Service URL. Creator connection ids are UUIDs;
`display_metadata` is `{name? 0-200, description 0-4000, image_url URL}`; a
blank or omitted `name` shows the slug to buyers and in console reads.
`cover_url` and `video_url` are `https://` URLs up to 2000 characters or null
(blank trims to null); `gallery_urls` is an array of up to 6 such URLs and
keeps array order; `gallery_layout` is `grid`, `large` or null (default
`grid`). An item's `link_id` is public; its `id` is internal. Item views
return the saved `cover_url`, `video_url`, `gallery_urls`, `gallery_layout`,
`stage` and `on_sale`; offers without media return null or an empty list.

### Connections (creator endpoint)

Creator auth. `GET` and `DELETE` require `project_id` query; `PUT` and `POST`
carry `project_id` in the body. `GET` returns:

```json
{
  "display_name": "Northline Studio",
  "creator_connections": [
    {
      "id": "<uuid>",
      "project_id": "<uuid>",
      "endpoint_url": "https://creator.example",
      "created_at": "...",
      "updated_at": "..."
    }
  ]
}
```

| Method and path | Request | Response | Errors and remedy |
| --- | --- | --- | --- |
| `GET /v1/connections?project_id=` | Query `project_id` | creator and endpoint list above | `404` project. |
| `POST /v1/connections` | `{project_id, endpoint_url}` | `201 {connection_id, service_secret}` (secret shown once) | `400` URL; `404` project; `422 endpoint_unreachable` no answer; `422 service_secret_rejected` 401/403; nothing written. |
| `PUT /v1/connections/:id` | `{project_id, endpoint_url}` | `200 {connection_id}` | `400`, `404`; `422 endpoint_unreachable` or `service_secret_rejected`, nothing written. Replaces the URL; the stored service secret stays. |
| `POST /v1/connections/:id/secret?project_id=` | Query `project_id` | `200 {connection_id, service_secret}` (new secret shown once) | `404` unknown or foreign endpoint; no probe. Replaces the stored service secret in place; the old one stops being sent at once. |
| `DELETE /v1/connections/:id?project_id=` | Query `project_id` | `200` removal result | `404`; `409` with `item_slugs` while items reference it. Repoint items first. |
| `POST /v1/connections/:id/test?project_id=` | Query `project_id` | `200 {"checks":[EndpointTestCheck]}` (one check per availability and enabled Provider checkout call) | `404`; `503` unavailable. Failures are reported in `checks`, not as a route error. Nothing is written. |

### Coupons

Creator auth. Coupons are optional discounts attached to an item.

| Method and path | Request | Response | Errors and remedy |
| --- | --- | --- | --- |
| `GET /v1/coupons` | None | `{coupons:[CouponView]}` | `401` auth. |
| `POST /v1/coupons` | `{sellable_item_id, code, discount_type:"percent"|"fixed", percent?, amount_minor?, starts_at?, ends_at?, max_redemptions?}` | `201 CouponView` | `400` validation (percent 1-99 for percent; positive amount for fixed; code 1-64); `404` item; `409` duplicate code. |
| `PATCH /v1/coupons/:id` | Any create fields except `sellable_item_id` | `200 CouponView` | `400`, `404`, `409`. |
| `POST /v1/coupons/:id/deactivate` | None | `200 CouponView` inactive | `404`. Deactivated coupons no longer quote valid. |

### Direct sale endpoints

Creator auth for mint and claim-code; public routes need no auth unless they
carry the ticket token or claim code.

| Method and path | Request | Response | Errors and remedy |
| --- | --- | --- | --- |
| `POST /v1/tickets` | Strict `{project_id, sellable_item_id, idempotency_key (uuid), payment_code?, channel?, amount_minor?}` | `200 MintedTicket` with one-time link, `state:"active"`, `expires_at`, `payment_code` | `400` body/key; `401`; `404` item/project; `409` spent/expired repeat. Retry same key. |
| `POST /v1/items/:id/claim-code` | Strict `{project_id, idempotency_key (8-128 printable ASCII), payment_code?, channel?, amount_minor?}` | `200 {"claim_code"}` | `400`, `401`, `404`, `409` as detailed in [Claim code](#claim-code). Retry same key. |
| `POST /v1/items/:id/integration-links` | Strict `{project_id}` | `201 {id, link, created_at}`; link shown once | `400` body/item not ready, `401`, `404` item/project. |
| `GET /v1/items/:id/integration-links?project_id=` | Query `project_id` | `{integration_links:[{id, created_at, revoked_at}]}`; never a token or link | `400`, `401`, `404`. |
| `DELETE /v1/integration-links/:id?project_id=` | Query `project_id` | `204` | `400`, `401`, `404` unknown/foreign/already revoked. |
| `POST /v1/public/integrations/:token/claim-code` | Strict `{idempotency_key (8-128 printable ASCII), payment_code?, channel?, amount_minor?}`; no key | `200 {"claim_code"}` | Generic `404 not_found integration link not found` for unknown/malformed/revoked token; `400`; `429` over 60/min/IP. Retry same key. |
| `GET /v1/public/tickets/:token` | Path token | `TicketView`: `{name, description, image_url, price_minor, currency, quota, quota_unit, validity_seconds, seller_name, channel, expires_at}` | Unknown/spent/expired/invalid token: `404 not_found ticket not found` with no-store and no-referrer. `429 rate_limited` over 60/min/IP. |
| `POST /v1/public/tickets/:token/redeem` | None | `{entitlement_id, access_secret, expires_at}`; no `use_link`; sets/extends the `hb_purchase` cookie list | Same generic `404` after spend/expiry; `429`. One spend wins. |
| `POST /v1/public/tickets/:token/claim-code` | None | `{claim_code}`; sets/extends the `hb_purchase` cookie list | Same generic `404` after spend/expiry; `429`. One spend wins. |
| `POST /v1/public/claims/preview` | `{claim_code}` | `ClaimPreview`: `{name, description, image_url, price_minor, currency, quota, quota_unit, validity_seconds, seller_name, endpoint_url, created_at}` | `400` invalid body; generic `404 not_found claim not found` for unknown/redeemed code; `429` over 60/min/IP. No write. No-store and no-referrer. Never log the code. |
| `POST /v1/public/claims/redeem` | `{claim_code}` | `{entitlement_id, access_secret, expires_at, use_link}` (`use_link` is `<service_url>?hb_use=<secret>` or `&hb_use=<secret>` when present); sets/extends the `hb_purchase` cookie list | `400` invalid body; `404` unknown/invalid code (generic); `409` claim not redeemable; `429` rate limit. Never log the code or the use link. Show secret once. |

### Paid notice

`POST /v1/orders/:id/paid-notice` — see the [Paid notice](#paid-notice)
section for body, outcome, and every error. Creator auth; strict body.

### Orders and creator reads

See [Orders, entitlements, and claims API](#orders-entitlements-and-claims-api)
for `GET /v1/orders`, `GET /v1/orders/:id`, entitlements, claims, claim
reveal, balance, audit, alerts, and notifications with request and response
shapes and errors. `GET /v1/notifications` reads the masked address or null;
`PUT /v1/notifications` sets or clears it and returns the masked form.

### Public buyer endpoints

No auth unless noted.

| Method and path | Request | Response | Errors and remedy |
| --- | --- | --- | --- |
| `GET /v1/public/config` | None | `{"buyer_url": string or null}` | `200`; buyer site host for building ticket links. |
| `GET /v1/public/projects/:publicId` | Path random 12-character project public id | `PublicProject`: `{public_id, name, seller_name, theme, accent, list_layout, cover_style, mark_url, cover_url, intro_video_url, offers}` with published offers in console order, each carrying `link_id`, `slug`, `name`, `cover_url`, `offer_position`, price, quota, validity, `availability` (`available`, `unavailable` or `unknown`) and `purchasable` | `404` unknown, sandbox or archived project; `401` never required. |
| `GET /v1/public/items/:linkId` | Path public link id | `PublicItem` with `cover_url`, `video_url`, `gallery_urls`, `gallery_layout`, `offer_position`, `availability` (`available`, `unavailable` or `unknown`), `available`, `unavailable_reason`, `on_sale` and derived reason when not on sale, `offer_state` (`published` or `removed`), `project` marketplace metadata (including `list_layout` and `cover_style`), and `purchasable` true only when availability is `available`, on sale and the live path is Provider checkout | `404` unknown item; `401` never required. `purchasable: false` means checkout will refuse with the derived reason; the buy page keeps the form with `Try again` when availability is `unknown`. |
| `POST /v1/public/coupons/quote` | `{sellable_item_link_id, code}` | `{valid:true, discount_minor, final_price_minor}` or `{valid:false}` | `400` bad body; `404` unknown item; `409` unavailable coupon state. |
| `POST /v1/public/checkouts` | `{sellable_item_link_id, idempotency_key (uuid), coupon_code?, recovery_email?}` | `{order_id, checkout_url}` (live config URL), adds the handle to the `hb_purchase` cookie list (newest first, no duplicates, cap 5) | `400` schema; `404` item; `409` not on sale (with reason code) or idempotency conflict. Makes no creator call or reservation. Never falls back to `/purchase`. Retry same idempotency key; never log recovery email. |
| `GET /v1/public/purchase?order_id=` | Cookie list or `Authorization: Bearer <purchase handle>`; optional `order_id` selects an entry from the list | `PurchaseStatus` including `payment_due_at`, `offer_link_id`, `service_url`, `access_active`, and `use_link` | `404` missing/unknown/mismatched handles or order not in list; `401` never; a cookie read clears the cookie when every handle is stale, but a request that uses an authorization header or a list that still holds a valid handle does not clear it. |
| `GET /v1/public/purchases` | Cookie list (`hb_purchase`) | `{purchases:[{order_id, offer_name, created_at, payment_status, fulfillment_status, claimed_at, access_active, use_link}]}` newest first, skipping unknown handles; `use_link` only while active | `200 {purchases:[]}` when empty; clear cookie if every handle is stale. |
| `POST /v1/public/claims/preview` | `{claim_code}` | `ClaimPreview`: item, price, quota, validity, seller and endpoint facts from the order snapshot | `400` bad body; generic `404 not_found` for unknown/redeemed code; `429` over 60/min/IP. No-store and no-referrer. |
| `POST /v1/public/claims/redeem` | `{claim_code}` | `{entitlement_id, access_secret, expires_at, use_link}`; sets/extends the `hb_purchase` cookie list | `400`, `404` unknown/spent, `409` claim not redeemable, `429`. Never log the code or use link. Show secret once. |

### Purchase recovery

No auth for request/verify; Bearer recovery session for orders/handle.

| Method and path | Request | Response | Errors and remedy |
| --- | --- | --- | --- |
| `POST /v1/public/purchase-recovery` | `{email}` | `202 {received:true}` always on valid email | `400` invalid email; `429` throttled. Do not reveal whether email matched. |
| `POST /v1/public/purchase-recovery/verify` | `{email, code (6 digits)}` | `{recovery_session}` | `400` bad format; `404`/`403` invalid or expired code or too many attempts; `429`. Code lasts 15 minutes, single-use, five attempts max. |
| `GET /v1/public/purchase-recovery/orders` | Bearer recovery session | `{orders:[{order_id, item_slug, purchased_at}]}` | `404` missing/expired session. |
| `POST /v1/public/purchase-recovery/handle` | Bearer session, `{order_id}` | `{received:true}`, adds the handle to the `hb_purchase` cookie list and extends its 30-day life | `404` session/order; `400` body. Browser then opens `/purchase` or `/purchases`. |

### Usage API endpoints

All require `Authorization: Bearer <creator API token>` and are served from the
public origin under `/v1/usage/*` and `/v1/entitlements/*`. See
[Usage API and budget ledger](#usage-api-and-budget-ledger) for full request
and response detail.

| Method and path | Request | Response | Errors and remedy |
| --- | --- | --- | --- |
| `POST /v1/usage/hold` | `{entitlement_id?, access_secret, operation, units, ttl_seconds?, idempotency_key}` | `{decision, hold_id, units_held, remaining, expires_at}` | `200 denied` for exhausted budget, expiry, or revoked with explicit id; `403` invalid/revoked secret or unknown operation; `400` invalid units/ttl_seconds or body; `409` idempotency key reused with different input; `401`, `404`, `503` as above. Fail closed on timeout (250 ms hard cap). |
| `POST /v1/usage/settle` | `{hold_id, actual_units, idempotency_key}` | `{settled, units_returned, remaining}` | `400`, `401`, `403`, `404`, `409`, `503`. Idempotent. |
| `POST /v1/usage/release` | `{hold_id, idempotency_key}` | `{released, remaining}` | `400`, `401`, `403`, `404`, `409`, `503`. Idempotent. |
| `GET /v1/entitlements/:id/balance` | Path entitlement id | `{remaining, held, state}` | `404` unknown/foreign; `401`. |

### Operator endpoints

Enabled only when `OPERATOR_TOKEN` is set. Require `Authorization: Bearer
<operator token>`. These are for the platform operator, not creator services.

| Method and path | Purpose |
| --- | --- |
| `POST /v1/operator/creators` | Provision a creator from `{issuer, subject, email?}`; returns `{creator_id, user_id, api_token}` once. |
| `PUT /v1/operator/creators/:creatorId/verified-email` | Set or change the creator's verified email; `204`. |
| `POST /v1/operator/creators/:creatorId/api-tokens` | Issue an API token; `201 {token_id, api_token}` once. |
| `POST /v1/operator/creators/:creatorId/endpoint` | Attach a creator endpoint for a project; `201 {connection_id}`. |
| `DELETE /v1/operator/creators/:creatorId/api-tokens/:tokenId` | Revoke an API token; `204`. |
| `POST /v1/operator/entitlements/:entitlementId/revoke` | Revoke an entitlement; `204`. |
| `GET /v1/operator/requests` | List verification/support requests for the operator page. |
| `POST /v1/operator/orders/:orderId/support-handle` | Issue a fresh purchase handle for a paid unredeemed order with `{reason}`; `201 {purchase_handle}`. Audited. |

Operator routes return the standard error envelope. `401` means a missing or
wrong operator token; `404` unknown/malformed ids; `400` invalid body with `message`
naming the field and rule; `400 endpoint_not_allowed` means an attach endpoint is
not HTTPS or includes a username or password.

### Health and metrics

- `GET /healthz` — liveness `{"status":"ok"}` on both APIs.
- `GET /readyz` — readiness including database query; `503 {"status":"unavailable"}` when not ready.
- `GET /version` — Creator API build `{"version","commit"}`.
- `GET /metrics` — Prometheus text; refused with `404` if `X-Forwarded-For` is present. No auth in deployment topology, so keep it on the private network.

## Limits and timeouts

| Limit | Value |
| --- | --- |
| Creator endpoint call deadline | 5 seconds; response cap 16 KiB |
| Creator endpoint host | HTTPS public host; private/loopback refused outside development allowlist |
| Usage API budget | 250 ms hard timeout; fail closed |
| Usage hold block | Positive integer `units`; `ttl_seconds` 1-3600, default 300; unused units return at settle or expiry |
| Paid notice window | While order is pending, before `payment_due_at` (30 minutes after checkout start) |
| Checkout idempotency key | UUID |
| Ticket idempotency key | UUID |
| Claim-code and integration-link idempotency key | 8-128 printable ASCII characters (link calls namespaced by link id) |
| Purchase cookie / handle | 30 days |
| Ticket link lifetime | 30 days |
| Public claim preview, ticket and integration-link routes | 60 requests per minute per client IP |
| Recovery code | 6 digits, 15 minutes, single-use, 5 attempts |
| Recovery session | 10 minutes |
| Recovery email retention | Deleted no later than 30 days after checkout |
| List limit | 1-100, default 50 |
| Profile display name | Max 120 characters |
| Marketplace media link | `https://` URL, max 2000 characters; blank clears the slot |
| Marketplace theme | `slip`, `exhibit`, `index`, `pillow`, `prompt`, `stamp`; three accent choices per theme |
| Closed toggles | Project Offer list `cards` \| `rows`; Cover style `image` \| `art` \| `type`; Offer Gallery layout `grid` \| `large` |
| Bundled theme art | 36 SVGs under `/media/defaults/`; platform content, zero creator quota |
| Offer gallery | Up to 6 `https://` URLs, kept in array order; no default gallery art |
| Payment window | 30 minutes after checkout start; unpaid orders expire on the next sweep |

## Security and logging

- Browser redirects and buyer claims are never payment proof. Only a valid
  creator-authenticated paid notice inside the 30-minute window marks payment
  and issues a claim at once. Direct sale tickets require the creator
  attestation and are single-use; they make no creator reservation call.
- Overspend is the primary failure to prevent. Usage holds blocks and reserves
  atomically in PostgreSQL, expires holds, and fails closed on timeout,
  unavailable storage, or bad configuration. Never treat a timeout as allowed.
- Tenant scope comes from the validated API token or verified sign-in session
  mapped to an operator-provisioned creator. A caller-supplied creator id is
  never trusted. Foreign resources are reported as generic `404`.
- The ledger is append-only. Settles and releases are idempotent; hold
  idempotency prevents a retry from double-holding.
- Access secrets and claim codes are shown once. The platform stores hashes or
  ciphertext, never plaintext in logs; claim reveal is audited and no-store. A
  use link, `<service_url>?hb_use=<secret>` or `&hb_use=<secret>`, is a
  deliberate exception that puts the code in the query so the creator's server
  can receive and validate it. The platform never puts the code in an outbound
  server URL or log, and the creator service must not log, echo, or redirect
  the code. A purchase handle or recovered handle can re-display the use link
  only while the entitlement is active and unrevoked; expiry stops re-display
  and revocation purges both stored copies. Treat the full URL as a bearer
  secret: do not log query strings or send the URL to a third party, and drop
  `hb_use` after the page reads it.
- Ticket tokens, integration-link tokens and purchase handles are bearer
  secrets: store hashes, send no-store and no-referrer on ticket and
  integration-link routes, and never put them in URLs you log or share. An
  integration link is shown once, is scoped to one item, and is revoked from
  the item's offer page or its revoke route.
- Payment credentials never reach Hummingbird. The creator service verifies its
  payment webhook and authenticates the paid notice with its API token.
- Checkout email is optional and used only for disclosed purchase recovery;
  it is deleted within 30 days after checkout.
- Log lines are JSON, one event per line, and drop secret-shaped fields and
  values shaped like a use-link query (`hb_use=`). Do not log API tokens, access
  secrets, claim codes, payment keys, webhook secrets, OIDC secrets,
  passwords, tokens, authorization headers, emails, ticket links or tokens,
  integration links or tokens, use links or `hb_use` codes, or recovery data. Use `run_id` and entity ids to
  correlate.

## Testing on staging

Staging uses the public dashboard origin
`https://flea-market-dashboard.onrender.com`. The static dashboard at that
origin serves `/guide`, `/guide.md`, and `/llms.txt` publicly, and rewrites API
paths to the staging fleet.

1. **Wake sleeping services.** Free Render instances stop after about 15 idle
   minutes and can take up to about a minute to wake. The platform's creator
   client deadline is 5 seconds, so the first call after idle can fail as
   `422 endpoint_unreachable`. Request the service `/health` (or the fake
   creator fixture's `/health`) first, wait for `200`, then run your test.
2. **Sign in and create a project.** Use the staging dashboard origin and
   sign-in provider configured for staging. Create or select a project, enable
   the live payment paths in Settings → Project (Provider checkout with its
   Checkout URL, Direct sale, or both), and Go live if buyers should pay. Use
   the Sandbox / Live env picker beside the console brand to show sandbox or
   live projects and orders; it changes no project or order.
3. **Issue an API token.** Setup → API tokens → Issue token. Put it in your test
   service as `HUMMINGBIRD_API_TOKEN`; never commit it or paste it into logs.
   This API token is only for your service's calls into Hummingbird.
4. **Configure your test service endpoint.** Setup → Your service → Add
   endpoint with a public HTTPS URL, then click Generate and copy the service
   secret shown once into your test service. The platform sends that service
   secret as `Authorization: Bearer` when it calls your service; it is not the
   API token. Use the console Test action or
   `POST /v1/connections/:id/test`; it reports each availability and enabled
   checkout URL call as passed or failed. A local service needs a tunnel or the
   development allowlist in a local stack.
5. **Create a plan and item, and publish.**
   The staging fake creator provides the availability route for contract
   testing and answers the probe. The checkout
   page is for test purchases; no real money should be charged.
   Staging is the production target for the fake creator until a production
   domain exists, so the staging fixture runs with
   `HUMMINGBIRD_PLATFORM=production`. A project using it has both `sandbox` and
   `live` configs set to Provider checkout with
   `https://flea-market-fake-creator-sg.onrender.com/checkout`. The
   `scripts/stg-fixtures.mjs --verify` flow creates the `stg-fixture` project or
   reuses it on later runs, sets both mode configs, and completes one checkout
   through the fake checkout page.
6. **Run a card-path test.** Open `/buy/<link_id>`, complete test checkout,
   verify the fake service sends a paid notice, watch the order move to
   `fulfilled`, copy the claim code from `/purchase`, redeem it, and call the
   Usage API with the returned `entitlement_id` and `access_secret`
   (`hold`, `settle`, `release`, `balance`). If the order snapshot has an offer
   service URL, open the returned `use_link`: its `hb_use` query code reaches your server,
   which holds a block, settles actual units, or releases the hold through the
   Usage API.
7. **Run a Direct sale test.** On the offer page click **Issue claim code**,
   or call `POST /v1/items/<item_id>/claim-code` with a unique key. Open
   `/redeem`, enter the code, check the preview, and claim it, or use
   `/purchase` or `POST /v1/public/claims/redeem`. Repeat the same
   request key to confirm you get the same code and no second order. Check
   `GET /v1/orders` for `source: "direct_sale"`, `channel`, and `ticket_state`.
8. **Check failure paths.** Stop your service and confirm endpoint save
   reports `422` and Test reports a not-answering check; verify a `503`
   claim-code retry with the same key succeeds after restore; verify an
   exhausted entitlement returns `decision: "denied"` without overspending.
9. **Inspect activity.** Use Setup → Activity or `GET /v1/audit` and
   `GET /v1/alerts`. Confirm no secret appears in logs or audit rows.

Do not use real customer emails or production secrets in staging. Staging and
production use different databases and keys.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `401 unauthorized` on a creator route | Missing, malformed, or revoked API token; API token management route called with an API token; expired session. | Check `Authorization: Bearer`; sign in for `/v1/api-tokens`; issue a new API token if revoked. |
| `403 forbidden` with `checkout_key does not match` | Paid notice used the wrong handoff's nonce. | Read `custom_data.checkout_nonce` from the same checkout URL; do not reuse across orders. |
| `404` on a project, item, claim, or order | Wrong id, foreign tenant, archived project, or generic refusal for an unknown/spent ticket. | Confirm the project and id under the same tenant; use `link_id` for `/buy/*`; re-read lists. |
| `422 endpoint_unreachable` | URL is not public HTTPS, timeout over 5s, service asleep, wrong route, local host in production. | Wake staging, check TLS/firewall/path, answer quickly at `/v1/availability`; retry save. Test reports a failed check instead of `422`. |
| `422 service_secret_rejected` | The creator service answered `POST /v1/availability` with 401 or 403, rejecting the service secret. | Copy the current service secret from Setup → Your service into the service (Regenerate if lost), then retry save. Test reports `service_secret_rejected` in `checks`. |
| Test shows `Service secret rejected (401)` or `(403)` | The creator service did not accept the stored service secret. | Copy the current service secret from Setup → Your service into the service (Regenerate if lost), then click Test. Save also refuses this answer as `service secret rejected`. |
| Test shows `Wrong status 404 — no availability route` | The endpoint path has no `POST /v1/availability` route. | Fix the Creator endpoint URL or the service route, then click Test. |
| Buyer paid but order still pending | Payment webhook not delivered, signature not verified, or paid notice not sent or rejected. | Check creator service logs and the paid notice response; inspect `GET /v1/orders/:id`; resend a valid paid notice inside the 30-minute window. A browser redirect is not enough. |
| Order `expired` | The buyer did not pay within the 30-minute payment window. | The order is closed; the buyer can buy again. A late paid notice answers `409`; refund through the checkout page. |
| Offer shows Try again | `POST /v1/availability` timed out, failed, or returned an invalid body, so availability is unknown. | Check the creator service logs; the buyer can press `Try again` to re-check. Nothing was charged. |
| Offer shows unavailable | `POST /v1/availability` explicitly answered `available: false`; the paused state shows the seller's reason or the fallback. | Check the creator service logs and offer settings; the next page load re-checks availability. |
| `400 invalid_request` | Missing field, wrong type, uppercase/lowercase currency, extra field on strict body, or a business rule refusal. | Read `message`; it names the field and rule or the business reason. Match the exact schema; amounts are positive integer minor units; remove unknown fields from strict routes. |
| `409` on claim code or ticket retry | The idempotency key was already spent or expired, or an earlier request completed. | For the same sale reuse the original key only while resolving a failed response; for a new sale use a new key. Check orders/claims. |
| `503` on a ticket, claim-code or integration-link call | A platform dependency is unavailable; no code was written. | Retry with the same idempotency key after the dependency recovers. |
| Usage `decision: "denied"` | Expired/revoked entitlement, insufficient remaining budget, or hold consumed budget. | Read `GET /v1/entitlements/:id/balance`; ask buyer to purchase or wait for the hold to settle/expire. Never ignore `denied`. |
| Use link denied or shows no quota | Missing `hb_use` query, invalid or revoked code (`403`), exhausted quota, or expired entitlement (`denied`). | Open the link from `/purchase` while access is active; the creator server reads `hb_use` and passes it as `access_secret` to `POST /v1/usage/hold` with `units` and `ttl_seconds`. Check the code is not logged or altered in transit. |
| Usage `503` or timeout | Ledger/storage slow past 250 ms or unavailable. | Fail closed; do not run metered work; retry the hold with the same key and same body after backoff. |
| `429 rate_limited` on ticket, claim preview or integration page | More than 60 public claim preview, ticket or integration-link requests per minute from one IP. | Back off; do not brute-force tokens or claim codes. |
| Staging call fails immediately after idle | Render free instance cold start exceeds the 5s endpoint deadline. | Wake `/health` first and wait for readiness, then retry. |
| Page shows old claim or stale state | No-store responses are live; cached reads are not authoritative. | Refresh from the API; do not cache purchase, claim, or usage decisions. |
| `409` deleting an endpoint | An item still references it; response includes `item_slugs`. | Edit the listed items to use another endpoint, then retry. |
| `409` renaming an item slug | Another item in the same project already uses that slug. | Choose another slug in the project or edit the other offer; an archived offer accepts only a service change. |

## Related documents

- `/guide` — human guide page.
- `/guide.md` — raw Markdown of this canonical guide.
- `/llms.txt` — agent index with system facts, base URLs, and endpoint index.
- `docs/spec.md`, `docs/system-design.md`, `docs/architecture.md` — locked
  platform design documents in the repository.
- `docs/operations.md` — deployment and environment operations.
