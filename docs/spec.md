<!-- specs:locked:070f02f 2026-12-18 type=spec -->

## Link contract
- **upstream** (this doc relies on): none
- **referrers** (must cite this when they change): README.md, docs/system-design.md, docs/architecture.md, design/design-system.md

# V1 Spec — Digital Product Distribution and Entitlement Platform

**Status:** locked
**Version:** 1.35
**Last owner decision:** 2026-12-18 — console view switch for sandbox and live projects and orders (item 292). The console view is a local view switch, not a project change: switching views changes nothing about any project, config, offer, order or live slot, and each project keeps its own mode. The console header shows an always-visible two-part Sandbox / Live view switch on every console page, with plain words and the active side clearly marked. The default view is Live when the account has any live project, otherwise Sandbox; switching is one click and the choice persists locally. The Projects list shows only projects whose mode matches the current view, with archived projects folded and dimmed within their mode; Sales shows only orders whose stored mode matches the current view, so past live orders stay hidden in Sandbox view. The selected project is always a project in the current view: switching views selects a project in the new view or shows an empty state with a one-click return to the other view; project-scoped tabs never show a project of the other mode. Account-level pages (service plan, account sheet, Settings, Plans, Connections) are not filtered by view mode. An item-id offer link to another mode's project switches the view to that project's mode. Per-project mode controls stay explicit project actions separate from the view switch: a "Project mode" label and strong mode chip identify the project's own mode beside "Go live" and "Switch to sandbox"; the demote dialog carries the prominent alarm "Warning: live sales stop now", lists selling offers with a count, and states that it changes only the project mode, not the console view, and other projects keep their own modes.
**Previous owner decision:** 2026-12-18 — Direct sale ticket links drop creator reservations (item 270). Direct sale ticket mint, redeem, claim-code and integration-link routes make no creator call and no creator reservation or confirm call; they succeed for a valid active item and ticket regardless of creator reachability. `POST /v1/availability` remains the only creator check in the ticket-link path, on offer page load. Legacy `pending_confirmation` retries still confirm through the creator. Migration `0047_ticket_drop_reservations` drops `ticket.reservation_id` and `ticket.reservation_expires_at`; a ticket order still starts `awaiting_reservation` and becomes `fulfilled` when the ticket is spent.
**Earlier owner decision (2026-12-18):** two-way project mode switching. A creator can switch a project from live back to sandbox with `POST /v1/projects/:id/demote`; the mode becomes sandbox, offers stop selling with `test_mode`, the project's live service slots are freed, and the sandbox and live configs stay separate and untouched. Demotion is refused with `sandbox_limit` when the account has no free sandbox project slot (the same sandbox limit as creation and sandbox unarchive), audits `project_demoted`, and is a no-op when already sandbox. Past live orders keep their stored mode and stay stored and valid for buyers, claims still redeem, and the sales list filters by the project's current mode, so past live sales do not show in Sales while the project is in sandbox. The dashboard project header carries a strong mode badge and a switch control: "Go live" for sandbox (using the existing disabled reasons) and "Switch to sandbox" for live. Switching to sandbox opens a dialog that lists every offer selling now with its name, price and slug or buy link, states that these offers stop selling immediately, live service slots are freed, and past live sales will not show in Sales while sandbox, and requires two confirmations: an acknowledgement checkbox and a final confirm button that stays disabled until the acknowledgement is checked. A `sandbox_limit` refusal shows the reason and plan fix path.
**Earlier owner decision (2026-12-18, item 250):** unpaid checkout orders expire without reservations (item 250). Public checkout makes no reservation anywhere: an offer is on sale while the creator service serves, checked through `POST /v1/availability` on each offer page load with no cache, and any timeout, transport error, non-2xx answer or invalid body shows the offer unavailable with reason `the seller's service is not answering`. Display metadata lives only in the platform and is never fetched from the creator; the save-time reachability probe calls `POST /v1/availability` with `product_ref: "probe"` and any HTTP answer is reachable. `POST /v1/public/checkouts` creates an order with `payment_due_at = created_at + 30 minutes` and `fulfillment_status = awaiting_payment`. A paid notice before `payment_due_at` marks the order paid and `fulfilled` and issues the claim at once in one transaction; a duplicate on a paid order is `duplicate`, while a notice at or after `payment_due_at` or on an `expired` order answers `409 the payment window has closed` and changes nothing. A 30-second sweep marks due unpaid platform checkouts `expired` with one `payment_window_closed` audit row and no creator call or alert. The sales dashboard adds an `expired` stage; the buyer page shows `The payment window closed` with a link to the offer. Direct sale tickets keep reservations, legacy `pending_confirmation` retries drain, and migration `0046_unpaid_order_expiry` adds `expired` and `payment_due_at` and backfills existing platform checkouts.
**Earlier owner decision (2026-12-18):** service plan tiers and service paths (item 262). The account-bound plan has four tiers: Free at USD 0 with 0 live services and 1 sandbox project; Starter at USD 5 per month with 1 live service and 2 sandbox projects; Builder at USD 10 per month with 3 live services and 4 sandbox projects; Studio at USD 20 per month with 10 live services and 6 sandbox projects. Studio may add any number of extra blocks at USD 5 per month each; each block adds 5 live services and 1 sandbox project, and blocks are refused on other tiers. Plans and offers are unlimited. Capacity applies while the plan is `active` or `past_due` before the 7-day grace ends; `restricted` and `canceled` fall back to Free capacity (0 live services, 1 sandbox project). A live service is every `project_service` row of a live non-archived project, even when no offer uses it; sandbox and archived projects do not count, and archiving frees capacity. Live services are ordered oldest first by `max(coalesce(project.made_live_at, project.created_at), service.created_at)` then service id; a restriction covers the newest services beyond the allowed count and a restore walks back in reverse through that derived order. During the 14-day launch grace all live services serve, but available live services is `max(0, live_service_limit - live_services)` while active and 0 otherwise, and the sweep records restrictions when grace ends. Creating a service in a live project is refused when the plan is not active (`service_plan_restricted`) or no live service is available (`over_live_slots`, with a reason and plan fix link); sandbox projects have no live-capacity check. Promoting a sandbox project to live requires an active plan and enough available live services for every service on the project, otherwise it is refused with `over_live_slots` and the project stays sandbox; a project with no services promotes using 0 capacity. Unarchiving a live project uses the same check, and sandbox create and unarchive check the sandbox limit, all under the creator plan lock. Service-level restrictions are derived from live service order and the allowed count, with no per-row paid flag: a restricted service pauses new sales on every offer that references it, while existing buyers keep access and no data is deleted. An offer whose service is restricted reports `over_live_slots` naming live-service capacity with a plan fix link; an inactive plan reports `plan_unpaid`. A project's on-sale view is within live services when the project is not live or at least one of its live services is unrestricted (zero services counts as within); each offer row uses its own service. Restrictions, restores and plan changes audit at service level (`project_service_restricted`, `project_service_restored`, including the project id), and dashboard notices and emails name restricted live services and show tier, blocks and limits. The platform Paddle integration needs six environment variables: `PLATFORM_PADDLE_API_KEY`, `PLATFORM_PADDLE_WEBHOOK_SECRET`, `PLATFORM_PADDLE_PRICE_STARTER`, `PLATFORM_PADDLE_PRICE_BUILDER`, `PLATFORM_PADDLE_PRICE_STUDIO` and `PLATFORM_PADDLE_PRICE_STUDIO_EXTRA_BLOCK`; if any is missing, billing is unavailable and fails closed, and the old `PLATFORM_PADDLE_PRICE_ID` is removed. `POST /v1/service-plan/checkout` accepts `{tier, studio_extra_blocks?}` and charges the base price once plus one extra-block price per block; `POST /v1/service-plan/change` accepts the same body, requires a current Paddle subscription and active plan, and treats the same target as a no-op or conflict without calling Paddle. An upgrade patches the subscription immediately and estimates the prorated charge from the stored period; below 70 minor units it uses `prorated_next_billing_period`, otherwise `prorated_immediately`. A downgrade patches with `effective_from: next_billing_period` and `proration_billing_mode: do_not_bill`, stores the pending tier, blocks and effective date (the current period end), and keeps current capacity until a signed webhook moves to the target; pending change clears on an accepted upgrade, a webhook reaching the target, or cancellation. Capacity changes only from signed webhook state. The webhook maps subscription items by configured price id to tier and block quantity and rejects unknown or missing base prices, base quantity other than 1, and blocks on a non-Studio tier. Migration `0045_service_plan_tiers_and_service_paths` resets existing plan rows to Free/active with zero blocks, clearing subscription, customer, period, grace and last-event fields while keeping launch grace timestamps; `project_service` stores `path` and `normalized_path` and resolves the URL against the project's current Creator endpoint origin when read or sold, with a shared normalization helper, unique `(creator_id, project_id, normalized_path)`, and duplicate create/update returning 409. A service delete is refused 409 while a non-archived offer references it with the message `N offer(s) use this service. Archive those offers first.`; archived offers may keep or lose their link, and unarchiving or publishing an offer requires a linked service. `sellable_item` references `service_id` (nullable only for legacy rows) with same creator and project integrity instead of storing `service_url`; item views return `service_id`, the service name and the resolved current URL. The order snapshot captures the resolved offer service URL at sale or ticket mint separately from the project-mode creator-call `serviceUrl`, and purchase status, claim redemption and the use link read that snapshot so editing or deleting a service cannot remove buyer access; migration backfills existing order snapshots before dropping the old URL columns, links items by normalized path, creates services for unmatched item URLs, and merges duplicate service paths into the oldest row.
**Earlier owner decision (2026-12-17):** usage metering holds blocks of units through `POST /v1/usage/hold` with `units` and `ttl_seconds` (1–3600 s, default 300). The caller holds one block per buyer session, counts units locally per request, and settles the units used or releases the block; unused units return at settle or expiry. The Plan's operation entry validates the operation and does not set the hold size. The Usage API authorize route and the creator SDK are removed.

**Input:** none. The original draft was superseded by this spec and retired with the old design docs; `design/` is the only design. Git history holds the draft.

## Problem & who breaks

- **Who breaks:** a small AI-service operator. They sell access to a model-backed service.
- **Break:** inference costs money on every call. Today they hand out keys by hand, cannot cap spend per customer, and cannot tell a leaked key from a sold one. One heavy or shared key can burn a month of margin.
- **Second who:** the buyer. They pay for a budget and cannot see how much is left.
- **Third who:** the creator who owns the payment account. They will not hand over a full-access provider key, and the platform will not hold or operate a provider account. The platform must record a paid order without becoming the seller.
- **Break:** holding an unrestricted key makes the platform liable for the seller's account. A browser redirect or a buyer message is not proof of payment. The creator's own authenticated notice, bound to the order by a one-time key, is the proof the platform accepts.
- **Fourth who:** a creator running more than one AI service. Their endpoints, plans, items and orders sit in one flat list under the creator, so they cannot read or change one service without risking another.
- **Fifth who:** the creator setting up a new project. The tabs, forms and references do not show what needs a project, which field has few valid answers, or what links to what. They stall and ask the operator for routine choices.
- **Break:** a setup that needs operator help does not scale, and a buyer who meets a half-configured item loses trust. A product that cannot be set up without support is not self-service.
- **Sixth who:** the creator who already sells an AI service through WeChat, Alipay, a bot, a bundle or a private deal. Their buyer has paid, but the platform's only way to issue a code is a hosted card checkout, so the creator must refuse the sale or run a second, unmetered delivery path.
- **Break:** a paid direct sale buyer cannot get a budget-capped service link, and the creator's direct sales never appear in the same ledger. The platform covers only card checkout, so the creator's real business runs outside it.
- **Seventh who:** the creator running a live project, and the platform that hosts it. Every project is free today, so a creator can run any number of live services while the platform earns nothing to cover hosting and operations.
- **Break:** with no charge for live use, platform cost has no revenue source, and no line separates a free sandbox test from a live service. A paid account-level service plan keeps sandbox testing free while each live service consumes paid live-service capacity.
- **Why load-bearing:** a key that only proves identity is not enough. The creator needs usage metered and capped at a fine grain. That is the product. The project boundary keeps one service's offers and buyers from being changed by another service's setup, and a setup that anyone can finish is what makes the boundary usable. The ticket path keeps one ledger: a buyer who paid directly gets the same capped entitlement as a card buyer, so the creator does not run a second, unmetered product. The service plan funds the platform: one free sandbox project, with tier live-service and sandbox limits that keep testing free while live services consume paid capacity on the creator account.

## Non-negotiable outcome

- A buyer **can never spend past the budget they bought**.
- Every creator endpoint, Plan and sellable item belongs to exactly one project; orders, claims and entitlements inherit their item's project; no creator view or action crosses projects.
- Every billable operation holds its units atomically before it runs.
- Exhausted, expired and revoked access are denied.
- A platform checkout becomes paid only when a creator-authenticated paid notice carrying the order's one-time checkout key reaches a pending order before its 30-minute payment window closes. The same transaction marks it paid and `fulfilled` and issues the claim code at once. The platform records the actual paid amount and currency the provider reports, even when they differ from the order snapshot, for example after currency conversion. A browser redirect or a buyer message never counts. A Direct sale ticket is issued only by an authenticated creator for an item in their tenant; the platform records that attestation as the sale's source and never claims a provider processed the payment.
- A ticket is spent exactly once: direct redeem and code generation are the only two ways, exactly one succeeds, and the link dies after the spend.
- A Direct sale ticket makes no creator reservation call; spending it creates the claim or entitlement once. Its sale appears in the creator's sales list like any other sale, marked source `direct_sale`.
- A ticket-issued entitlement is the same budget-capped entitlement as a card sale; a leaked service link can spend no more than the purchased budget.
- For creator sales, the platform never owns or operates a provider financial account. Every creator sale lands in the creator's own account. For Hummingbird's own service charge, the platform uses its own Paddle account only for account-bound creator subscriptions and stores only subscription id, status, tier, Studio extra blocks, period and grace data, never card data.
- The service plan binds to the creator account, never to one project. One platform-owned Paddle subscription grants the creator a tier (Free, Starter, Builder or Studio) and any number of Studio extra blocks; each tier and block carries a live-service limit and a sandbox-project limit. Creating a service, promoting or unarchiving a live project, creating or unarchiving a sandbox project, and demoting a project to sandbox check the account's available live-service or sandbox capacity; no project carries a paid flag.
- Live capacity and status are granted only by a verified signed Paddle webhook; a browser return is never proof. Activation, plan changes and renewal are idempotent. A billing outage never cuts existing live services at once. After 7 days unpaid, the account is restricted: live services stop new sales, extra sandbox projects are locked read-only, and existing buyers keep access until their entitlement expires, with data kept.
- A coupon changes price only. No claim is issued until payment is verified by a paid notice inside the payment window; a Direct sale ticket needs no reservation.
- For creator sales, the platform saves nothing about a provider: no notification secret, no API key, no read key, no credential. For its own service charge, it stores only the platform Paddle subscription id, status, tier, Studio extra blocks, period and grace data. No plaintext secret is stored or logged.
- A redeemed claim is provider-independent: a provider outage never blocks redemption or usage.
- **Falsifiable test:** 100 concurrent consumes against a budget of 99 leave exactly 99 deductions and one denial (AC-4).
- **Falsifiable test (project):** two projects each hold one item and one order; project A's Orders shows exactly one order, no request carries B's id, and an item that names B's endpoint is refused (AC-63, AC-64).
- **Falsifiable test (service plan):** an account on Starter (one live service) cannot create a second live service or promote a sandbox project that has two services; two concurrent creations or promotions for the last live service leave exactly one success and one `over_live_slots` refusal, and no project stores a paid flag (AC-118); demoting a live project frees its live services, stops its offers selling with `test_mode`, and is refused with `sandbox_limit` when no sandbox slot is free (AC-131).

## Scope in / out + primary flow

- Sales are named as `scope-*` units below; each `out-n*` line names what is refused and the mechanism that keeps it out; the buyer path is the one primary flow V1 runs, and the direct sale ticket is a variant that joins it at redemption.

### In scope

- `scope-creator` Creator identity. A person can create one platform user through one of the supported sign-in providers. The platform supports one or more sign-in providers. Each provider has an id, a display label, an issuer and an adapter, and is enabled only when its credentials are complete. OIDC is one parameterised adapter: its issuer plus client id and secret cover Google, Microsoft Entra, Auth0 and Keycloak unchanged. GitHub is its own OAuth 2.0 adapter. Adding a provider changes configuration and the adapter list, never the route code. A creator account is keyed by the provider-verified email address, normalized to lower case; each sign-in identity is recorded by `(issuer, subject)` behind that account, and one creator may link several identities when each presents the same verified email. A sign-in must carry a provider-verified email: an unverified or missing address is refused. For GitHub the issuer is `https://github.com` and the subject is the numeric account id, never the email; the primary address is read from `GET /user/emails`, which requires the `user:email` scope, and is used only when GitHub marks it verified. An OIDC identity is used only when `email_verified` is true. User sign-up does not create a creator account or tenant. In V1, a platform operator provisions the creator tenant and sets its verified-email key; sign-in links an identity to the creator already keyed by that verified email. An identity linked to a creator that presents a different verified email is refused. A user without a provisioned creator cannot create Plans or sellable items, or read creator data. Creator-facing tenant creation, account management, invitations and team membership are out of scope. Creator server API keys remain separate, revocable credentials; several active keys per creator are allowed, with no forced rotation schedule. A linked creator manages its own keys from a signed-in session: list their ids and state, issue one, and revoke one. A new key is shown once; no read returns a key or its hash. Keys stay creator-wide (`out-n12`). A creator's own endpoint and display name are self-service once the tenant is linked (`scope-creator-endpoint`); provisioning the tenant stays operator-only, and a new sign-in links to it only through the matching verified email.
- `scope-project` Project definition. A project is one AI service the creator runs. Every creator endpoint, Plan and sellable item belongs to exactly one project; orders, claims and entitlements inherit the project from their sellable item. A creator creates, renames, archives and unarchives projects. A project also carries a `stage` (`draft` | `published` | `archived`), a `mode` (`sandbox` | `live`), and one config per mode side by side (`config.sandbox` and `config.live`). Each mode config holds an HTTPS `service_url`, a payment path (Provider checkout with an HTTPS checkout URL, or Direct sale) and optional mode-specific params; the payment path is chosen on purpose for each mode and never copied or carried over between them. A new project starts in `sandbox` and `draft` with both mode configs empty. A sandbox project can be set up and tested, but it never sells: its public item view answers unavailable, and checkout, ticket mint and claim-code calls are refused with `test_mode`. A creator promotes a sandbox project to `live` only when their account has an active plan and enough available live services for every service on the project (`scope-service-plan`), otherwise the promotion is refused with `over_live_slots` and the project stays sandbox; a project with no services promotes using no live capacity. Promotion checks only the account's live-service capacity and stores no paid flag on the project. A creator switches a live project back to sandbox with `POST /v1/projects/:id/demote`: the mode becomes sandbox, offers stop selling through the derived on-sale check (`test_mode`), its services stop counting as live services, the sandbox and live configs stay separate and untouched, and stored orders and claims remain valid and redeemable. Demotion is refused with `sandbox_limit` when the account has no free sandbox project slot, using the same sandbox limit as project creation and sandbox unarchive; an archived live project switches mode without the sandbox slot check. Demotion is an idempotent no-op with no audit row when the project is already sandbox. Past live orders keep their stored mode and stay stored and valid for buyers and claims redeem; the sales list filters by the project's current mode, so past live sales do not show in Sales while the project is in sandbox. The console view switch changes only what the console shows, never project data: each project keeps its own mode, and switching the console between Sandbox view and Live view changes no project, config, offer, order or live slot. Published means the creator intends the project to be public; draft and archived are never public, and a mode with no payment path chosen cannot be public or sell. An archived project refuses every selling write with `project_archived` and writes nothing, stops new checkout and keeps its orders, claims and entitlements and other reads available; archiving a live project frees its live services. Unarchiving restores the project to `published` and its environment; unarchiving a live-mode project requires enough available live services for its service count and makes it sell again when its live config and offer stages allow. An endpoint, Plan or item cannot move to another project; the creator duplicates it instead. A project carries an offer-option set for the choices a Plan and item make with few valid answers: currency, quota unit, validity presets and the billable operation names. A new project starts from the platform template and the creator edits its copy; plans and orders keep the values they already store when an option changes or is archived. The payment path and checkout URL live only in the per-mode config, edited in project Settings. Provider checkout hands every offer of the project to the active mode's checkout URL; Direct sale records the sale and issues a claim code, and is always available alongside Provider checkout because choosing Provider checkout names only the on-site checkout path. Archived projects refuse config writes. A project also carries a service list: each service has a name unique within the project and a path on the project's Creator endpoint URL. The Creator endpoint URL supplies the base origin (scheme, host and port). The path starts with `/`, resolves against that origin to the same origin, carries no scheme or host, no credentials, no `#` fragment and no whitespace, and may include an optional query string. A shared normalization helper resolves the path, collapses dot segments and strips trailing slashes except the root while keeping any query string; the project stores the entered path and its normalized path, and the service's resolved URL is computed at read and sale time from the project's current Creator endpoint origin plus the normalized path. A duplicate normalized path within a project is refused with a clear 409. If the project has no Creator endpoint URL, the service view resolves `service_url` as null and adding or editing a service is refused with a clear message to set the Creator endpoint URL first. The creator lists, adds, edits and removes project services; each change is audited. The service list shows the linked offer count (non-archived offers on that service). Removing a service is refused with 409 while any non-archived offer references it: `N offer(s) use this service. Archive those offers first.` Archived offers may keep or lose the link, and an unarchived offer with no service must pick one before it can publish. Changing the Creator endpoint URL later changes resolved service URLs and offer links at read and sale time without rewriting stored rows; existing buyers keep access through the order snapshot. A project is an ownership and view boundary inside the creator tenant, never an authentication boundary. Project creation, rename, stage publish, config save, environment promotion and demotion, archive and unarchive are audited.
- `scope-service-plan` Hummingbird service plan and live-service capacity. Hummingbird charges creators for its own service with a platform-owned Paddle account. One subscription is bound to the creator account, never to a project. Tiers are Free (USD 0, 0 live services, 1 sandbox project), Starter (USD 5 per month, 1 live service, 2 sandbox projects), Builder (USD 10 per month, 3 live services, 4 sandbox projects) and Studio (USD 20 per month, 10 live services, 6 sandbox projects). Studio may add any number of extra blocks at USD 5 per month each; each block adds 5 live services and 1 sandbox project, and blocks are refused on other tiers. Plans and offers are unlimited. Capacity applies while the plan is `active` or `past_due` before the 7-day grace ends; `restricted` and `canceled` fall back to Free capacity (0 live services, 1 sandbox project). A live service is every `project_service` row of a live non-archived project, even with no offer; sandbox and archived projects do not count, and archiving frees capacity. Live services are ordered oldest first by `max(coalesce(project.made_live_at, project.created_at), service.created_at)` then service id; a restriction covers the newest services beyond the allowed count, and a restore walks back in reverse through that derived order. During the 14-day launch grace all live services serve, but available live services is `max(0, live_service_limit - live_services)` while active and 0 otherwise, and the sweep records restrictions when grace ends. Creating a service in a live project is refused when the plan is not active (`service_plan_restricted`) or no live service is available (`over_live_slots`, with a reason and plan fix link); sandbox projects have no live-capacity check. Promoting a sandbox project to live requires an active plan and enough available live services for every service on the project, otherwise it is refused with `over_live_slots` and the project stays sandbox; a project with no services promotes using 0 capacity. Unarchiving a live project uses the same check, and sandbox create, sandbox unarchive and demotion to sandbox check the sandbox limit, all under the creator plan lock. Demoting a live project to sandbox frees its services from live-service capacity; when the project is not archived, demotion checks the sandbox limit and is refused with `sandbox_limit` when full. A verified signed Paddle webhook updates the account's subscription id, tier, Studio extra blocks, status, period and grace state; a browser return is never proof. Service-level restrictions are derived from live service order and the allowed count, with no per-row paid flag: a restricted service pauses new sales on every offer that references it, while existing buyers keep access and no data is deleted. An offer whose service is restricted reports `over_live_slots` naming live-service capacity with a plan fix link; an inactive plan reports `plan_unpaid`. A project's on-sale view is within live services when the project is not live or at least one of its live services is unrestricted (zero services counts as within); each offer row uses its own service. When a renewal payment fails, the account stays `past_due` for 7 days and live services keep serving. If still unpaid after day 7, the account is restricted: live services stop new sales, extra sandbox projects beyond the free one are locked read-only, and no new live service is available; existing buyers keep access until expiry, and no data is deleted. A verified payment restores `active` status, tier capacity and sandbox capacity. For this service charge the platform stores only the subscription id, status, tier, Studio extra blocks, period and grace data; it stores no card data, and its Paddle API key and webhook secret stay in the platform secret store and never appear in a log. The Paddle integration needs six environment variables: `PLATFORM_PADDLE_API_KEY`, `PLATFORM_PADDLE_WEBHOOK_SECRET`, `PLATFORM_PADDLE_PRICE_STARTER`, `PLATFORM_PADDLE_PRICE_BUILDER`, `PLATFORM_PADDLE_PRICE_STUDIO` and `PLATFORM_PADDLE_PRICE_STUDIO_EXTRA_BLOCK`; if any is missing, billing is unavailable and fails closed, and the old `PLATFORM_PADDLE_PRICE_ID` is removed. `POST /v1/service-plan/checkout` accepts `{tier, studio_extra_blocks?}` and starts a Paddle transaction with the base price once plus the extra-block price per block; `POST /v1/service-plan/change` accepts the same body, requires a current Paddle subscription and active plan, and treats the same target as a no-op or conflict without calling Paddle. An upgrade patches the subscription immediately with an estimated prorated charge; below 70 minor units it uses `prorated_next_billing_period`, otherwise `prorated_immediately`. A downgrade patches with `effective_from: next_billing_period` and `proration_billing_mode: do_not_bill`, stores the pending tier, blocks and effective date (the current period end), and keeps current capacity until a signed webhook moves to the target; pending change clears on an accepted upgrade, a webhook reaching the target, or cancellation. Capacity changes only from signed webhook state. The webhook maps subscription items by configured price id to tier and block quantity and rejects unknown or missing base prices, base quantity other than 1, and blocks on a non-Studio tier. Every service-plan read, checkout, plan change, webhook change, promotion, demotion, restriction and restore is audited; restriction and restore audit rows are service-level (`project_service_restricted`, `project_service_restored`, including the project id). The dashboard shows tier, price, live services used and limit, Studio blocks, sandbox projects used and limit, restricted services, pending downgrade date and notices; notices and emails name restricted live services. At launch, every project that exists live stays live under a 14-day launch grace period; the dashboard and stored notification email show the grace notice, and after grace excess live services are restricted newest first. When capacity drops below the live service count, the platform notifies the creator on the dashboard and by email and restricts the newest live services so serving live services equal the allowed count; a later verified payment restores restricted services in reverse order. The console view switch never changes capacity or any project's mode; the service-plan view and account sheet stay visible in either view. No project carries a paid flag.
- `scope-creator-endpoint` Creator endpoint and display name, self-service. A signed-in creator whose tenant is linked may list, attach, replace and remove their own creator endpoints and edit one display name. Endpoints belong to a project: a list returns only the endpoints of the project named by the request, and an item may name only an endpoint in its own project. A save replaces the endpoint items call only after the candidate answers a `POST /v1/availability` probe carrying `product_ref: "probe"` within the creator client's deadline; until then the previous endpoint keeps serving, and a failed save writes nothing. That probe proves the host answers, not that it serves valid availability: the next offer load is where that is found. The operator route keeps its own bar and attaches without a reachability read, because an operator can retry and a command cannot wait on a dead host. A removal is refused while a sellable item still names that endpoint. No provider credential is entered here, and a saved token is never displayed again.
- `scope-plan` Plan definition. A platform-managed, versioned offer containing price, currency, quota amount and unit, validity duration, and metering rules for each operation. A Plan belongs to one project; its name is unique within that project, and only sellable items in the same project may link its versions. Validity starts when the buyer redeems the claim code or directly redeems a ticket. Editing a Plan creates a new version; existing orders keep the version they purchased. A Plan version carries no checkout URL; the item's project checkout URL applies to every offer in the project (`scope-project`). The editor takes currency, quota unit and validity from the project's offer options. An operation cost is the number of budget units deducted for one billable call; the editor says this in plain words, and a plan with no operations does not use the ledger.
- `scope-sellable-item` Sellable item. The creator creates an item in a project and links one Plan version, one creator-controlled HTTPS availability endpoint, and a stable creator product reference. The Plan version and endpoint must belong to the item's project. The item slug names it inside the console and is unique per project, so two creators, or two projects of one creator, may choose the same name. Each item also gets a random 12-character buy link id, unique across the platform. The public buy link uses the link id, never the slug, so one buy link never needs a project qualifier. Each item selects its own provider, following REQ-P1..P3. The creator endpoint supplies availability, not display metadata; it cannot change Plan price, quota, validity, metering rules, or provider. Display metadata is saved on the item in the platform. Each item stores one buyer-page presentation: a layout of `classic`, `split` or `poster`, a square icon URL shown beside the item name, a wide hero URL that falls back to the metadata image URL, and zero to five gallery image URLs. Every image URL is the creator's own HTTPS URL of at most 2000 characters; the platform hosts no image. An item with no stored presentation renders the `classic` layout with no icon and no gallery. The item is not purchasable until the creator service acknowledges the provider price id for its current Plan version. A ticket mint is not a platform checkout and does not require a provider price link (`scope-ticket`). The item links one project service by `service_id` (validated to belong to the item's project), not a URL snapshot; the service resolves to an HTTPS URL on the project's current Creator endpoint origin with no credentials and no fragment, and it is the base of a paid buyer's use link `<service_url>?hb_use=<secret>`, or `<service_url>&hb_use=<secret>` when the service URL already has a query. Creating an item or an offer without `service_id` is refused, an update can change `service_id` but cannot clear it, and an item without a linked service cannot be published or unarchived. A legacy item stored before this rule may keep a null `service_id` and its existing buyer page until the creator sets one. The offer wizard and item editor pick a service from the project's service list; item reads return `service_id`, the service name and the resolved current URL. At sale or ticket mint the platform captures the resolved offer service URL in the order snapshot separately from the project-mode creator-call config URL, and purchase status, claim redemption and the use link read that snapshot so editing or removing a service never removes access for an existing buyer. An offer has its own `stage` (`draft` | `published` | `archived`): one definition, promoted with the project, with no per-mode copies, inheriting the project's mode and payment path. Publishing an offer requires a current Plan version, a linked service, a creator endpoint and saved display metadata; publishing does not call the creator endpoint; archiving one stops it selling while keeping its orders and reads, and unarchiving an offer with no linked service requires picking one. The dashboard shows each item's detail, and a private preview of the buyer view that renders the item's current draft choices with the same composition as the public page; the preview writes nothing and is never a public link.
- `scope-provider-price` Provider price link. The creator service pulls its current items and Plan versions from `GET /v1/provider/catalog` using the creator API key, creates the matching price in its own provider account, and acknowledges it with `PUT /v1/items/{id}/provider-price` carrying `{plan_version_id, provider_price_id}`. The platform stores the link and uses it at checkout. A new Plan version requires a new ack; an old link never satisfies a new version. The platform never creates or edits the provider price.
- `scope-metadata` Display metadata. The platform stores the buyer-facing name, description, and image URL on the item and in order snapshots. It is never fetched from the creator endpoint and has no cache or refresh. The public item response also carries the item's stored presentation so the buyer page can render its layout, icon, hero and gallery.
- `scope-availability` Availability check. On each offer page load, with no cache, the platform asks the creator service `POST /v1/availability` with the product reference. `{"available": true}` means the offer is available; `{"available": false, "reason"?}` shows the optional reason (at most 200 characters). Any timeout, transport error, non-2xx answer or invalid body means not available with reason `the seller's service is not answering`. Public checkout makes no reservation and calls no creator endpoint. Direct sale ticket mint, redeem, claim-code and integration-link calls also make no creator call; the offer page availability check is the only creator call on the ticket path.
- `scope-inventory` Inventory and purchase links. Each paid order issues one claimable unit when its paid notice is accepted inside the payment window; a direct sale ticket issues the same unit when it is spent. A link names one sellable item by its buy link id.
- `scope-ticket` Direct sale ticket issuance. An authenticated creator whose tenant is linked may mint one one-time ticket for a sellable item in the selected project after the creator has been paid by any channel. The mint resolves the item in the creator's tenant and project, requires the item's current Plan version and a creator endpoint, uses the display metadata already known for the item (an item with no known metadata is refused), records a direct sale order snapshot with the item's project, Plan version, price and currency (or the amount the creator attests was paid) and an optional channel label. It makes no creator call and creates no reservation. The mint accepts an optional external `payment_code` (the other channel's transaction or receipt reference), separate from the idempotency key, records it on the direct sale order and ticket, and returns it on the minted ticket. The mint returns one unguessable ticket link and one ticket row; a repeated mint with the same idempotency key returns the same ticket and creates no second order. No provider checkout, provider price link or coupon is involved. The ticket is the same claimable unit as a paid checkout: same Plan, same claim, same entitlement and same usage ledger.
- `scope-ticket-redeem` Ticket redemption. A ticket link is single-use and expires 30 days after mint. When the buyer opens it, direct redeem is the default: it atomically consumes the ticket, creates the entitlement with the purchased Plan budget, and returns the access secret once; no claim code is created. The buyer may instead generate a claim code: it atomically consumes the ticket, returns one claim code once, and the link dies; the code is redeemed later through `scope-claim`. Exactly one of the two spends succeeds; a second opener is refused. Either successful spend also creates or extends the order's purchase handle and adds it to the browser's remembered purchase list without returning the handle in the response. An expired, spent or unknown link is refused without revealing whether a ticket exists. Once spent, the sale appears in the creator's sales list like any other sale, marked source `direct_sale`; before it is spent it appears with its ticket state. An archived project refuses new tickets but leaves an already-minted ticket spendable.
- `scope-ticket-code` Creator-issued claim code. An authenticated creator whose tenant is linked may, for a sellable item in the selected project, record one direct sale and receive one claim code without a ticket link. The call takes the same fields as a ticket mint: the selected project, the item, an idempotency key of any opaque 8–128 printable characters used only as the retry key (hashed with SHA-256 before storage and unique per creator), an optional external `payment_code` of 1–128 printable ASCII characters naming the other platform's payment or transaction, an optional channel label and an optional attested amount in the item's currency. The payment code is persisted on the order and ticket and returned on direct sale order and claim reads; it never replaces or changes the idempotency key. It applies every `scope-ticket` refusal: a missing credential, an item outside the tenant or selected project, an archived project, a non-live item, missing display metadata, a non-current Plan version, or a missing creator endpoint is refused, and a fresh refused call writes no order or ticket. The call is one mint plus an immediate spend with spend kind `claim_code`: it makes no creator call, writes the direct sale order and ticket, marks the ticket spent, and purges the token in the same call. No ticket link, token, provider, provider price link or coupon takes part, and the response carries one `claim_code` and nothing else. A repeated call with the same idempotency key returns the same code and creates no second order or spend; concurrent repeats serialize on the mint key and the ticket row lock. The code follows `scope-claim` exactly: it is unguessable, single-use, redeemable until used, and redeemed through the existing public claim route to the same Plan version, quota, entitlement and usage ledger as a card sale or a redeemed ticket. The sale appears in the creator's sales list like any other sale, marked source `direct_sale`.
- `scope-integration-link` Item integration link. An authenticated creator may create, list and revoke revocable integration links for one live, ready sellable item in the selected project. A link is a high-entropy random token shown only in the create response as a callable public endpoint for that item's claim-code path; the platform stores only its SHA-256 hash and no read, audit row or log returns the token or link. A link carries no creator API key and does not change `out-n12`: it authorizes only claim-code issuance for its one item, derives the creator, project and item from the token alone, and accepts the same strict request body as a direct claim code except that `project_id` and item id are not accepted. Its retry keys are namespaced by the link id so they do not collide with direct creator calls or other links. A link can be revoked by the creator; unknown, malformed and revoked tokens answer the same generic not-found response. The public route is rate-limited, no-store and no-referrer, and never logs the token. The dashboard offer page shows the item's API usage facts and routes and lets the creator create, copy once, list and revoke its integration links.
- `scope-orders` Orders. Created when checkout starts, or at ticket mint for a Direct sale. Checkout names the item by its buy link id. Orders, claims and tickets store the mode (`sandbox` | `live`) at creation. The sales list shows only orders whose stored mode matches the current project and console view: the server filters by the project's current mode and the console filters by the order's stored mode, so moving the console view switch changes nothing about orders. After a live project is demoted to sandbox, its past live orders do not appear in the sales list while the project is in sandbox; those orders and their claims remain stored and valid, and buyers can still redeem claims. Every order snapshot stores the mode and the resolved handoff URL and result so a later config change never rewrites an open order. Checkout accepts an optional buyer email for recovery. Beside the field, show a collapsed “Why add an email?” explanation. Expanded text: “We’ll use this email only to help you recover access to this purchase if you lose the purchase link. It is not a buyer account and we will not use it for marketing.” Checkout works without an email. Keep the email only for recovery and delete it no later than 30 days after checkout. A creator-authenticated paid notice records payment, the actual paid amount and currency reported by the provider (which may differ from the order price snapshot, for example after currency conversion), the notice actor and time; the price and currency snapshot never changes. Fulfillment status records `awaiting_payment`, `expired`, legacy `pending_confirmation`, `fulfilled` or `resolution_required`; a public checkout order keeps `payment_due_at` 30 minutes after creation. Each order keeps the Plan version, sellable item, provider, price and currency, quota and validity, and display-metadata snapshot. Each order records its item's project, and a creator order read is scoped to the selected project and filters by the project's current mode. Each order also keeps the coupon id, coupon-code snapshot, discount amount and final price. For a creator sale, the creator owns the provider account and receives its provider's webhook; the platform accepts no creator-sale provider webhook and holds no secret for one. The platform accepts only its own Paddle service-plan webhook (`scope-service-plan`). A direct sale ticket order records source `direct_sale`, the creator attestor and time, the optional channel label, and the same Plan, price, currency and project snapshot; its payment state is `paid` from the attestation with the attested amount and the item currency recorded as its actual paid amount and currency, and its fulfillment stays `awaiting_reservation` until the ticket is spent, then becomes `fulfilled`.
- `scope-claim` Claim codes. One-time, unguessable, rate-limited redemption. Once issued, the code is shown to the buyer on the purchase status page. A code generated from a ticket is returned on the ticket page and the ticket link dies; the ticket spend creates or extends the order's purchase handle, so the buyer can retrieve the unredeemed code from purchase status as on any other order. A purchase handle allows the buyer to retrieve the claim until the claim is redeemed or the handle expires; once the claim is redeemed, the purchase status route returns the use link while the entitlement is active and unrevoked. The browser remembers a short list of up to five purchase handles in the `hb_purchase` `HttpOnly` cookie scoped to `/v1/public`, newest first with no duplicates, each lasting 30 days; checkout creates the order's 30-day handle and adds it to that list, email recovery issues and adds a fresh 30-day handle, and claim redemption, ticket redeem and ticket claim-code reuse an unexpired handle for the order (extending its expiry to 30 days) or create or replace an expired or missing one, adding it to that list; a pre-list single-handle cookie, and a cookie under the legacy `fm_purchase` name, are read as one handle and merged into the list with `hb_purchase`; a set writes only `hb_purchase`, and a status or list read that resolves a valid handle writes the list to `hb_purchase` and clears the legacy cookie at `/v1/public` and `/v1/public/purchase`. `GET /v1/public/purchase` returns the first handle in the list that resolves, or selects one by optional `order_id`; when both a cookie list and an authorization header are sent, the header handle must be in the list or the request is refused with 404. `GET /v1/public/purchases` returns the remembered orders newest first, skipping unknown handles and duplicate orders, each with `order_id`, `offer_name`, created time, payment and fulfillment status, `claimed_at`, `access_active`, and `use_link` while access is active. When a cookie read resolves no valid order (every remembered handle is stale or unusable), the status and list routes clear both cookie names at `/v1/public` and `/v1/public/purchase`; a request that uses an authorization header, or asks for an `order_id` the list cannot resolve while some handle is valid, does not clear it. The email recovery path can issue a replacement handle for an unredeemed claim or for an order whose entitlement is still active; an active order's replacement handle returns the same use link on the purchase page, and expiry or revocation ends it. The creator reads claim state, never the code: a reveal returns the decrypted code once in that response, is never cacheable, and appends one audit row naming the claim and the creator. Creator claim reads are scoped to the selected project through the order. A buyer who has only the claim code can open the standalone `/redeem` page on the buyer host: the page takes the code in a form and never in the URL, calls `POST /v1/public/claims/preview` to resolve the item from the paid order snapshot, shows the item name, description, image, price, quota, validity window, seller and endpoint host, and asks the buyer to confirm before claiming. The preview is read-only: it consumes and changes nothing, resolves from the order snapshot rather than live item visibility so a later item edit, unpublish or archive still resolves an issued unredeemed code, writes no audit or state, never returns the code, its hash, order, item or creator ids, provider or secret, and answers every unknown or redeemed code with one generic not-found. The preview route is rate-limited, sends no-store and no-referrer, and never logs the code. After redemption the redeeming buyer sees the same receipt and access controls as on `/purchase`, in the same buyer design and copy.
- `scope-entitlement` Entitlements. States: active, nearly spent, spent, issued, expired, revoked. Each entitlement inherits its order's project, and creator entitlement reads are scoped to the selected project. Created with the purchased Plan's budget at redemption; no creator confirmation step. It reads `issued` until a unit is metered or held, then `active` while more than 20 percent remains, `nearly spent` at 20 percent or less, and `spent` at none; `expired` follows the access window and `revoked` wins over expiry. The dashboard's buyer column is a masked reference derived from the purchase handle, never an email: the platform does not keep a buyer email in the clear, and the optional recovery email is encrypted and deleted no later than 30 days after checkout. The drawn frame shows an email the system cannot honestly print.
- `scope-secret` Access secrets. Opaque, hashed at rest, revocable, with expiry. The secret is returned to the buyer at successful claim redemption or at a ticket direct redeem, and is re-displayed on the purchase page through a valid purchase handle or a recovered handle while the entitlement is active and unrevoked. The platform keeps a hash for every usage decision plus an encrypted copy at rest only for that re-display; every usage decision presents the secret with the creator API key, and the platform compares its stored hash, resolving the entitlement from the hash alone when `entitlement_id` is omitted. Re-display stops at expiry or revocation. Revocation purges both the hash and the encrypted copy.
- `scope-usage` Usage API. `hold` (block hold), `settle`, `release`. Idempotent on every call.
- `scope-balance` Balance read. Remaining budget queryable by the creator and by the buyer through the creator's UI.
- `scope-dashboard` Dashboard. Sign-in through any enabled provider for platform users; creator functions require an operator-provisioned creator tenant linked to that user. The dashboard shows the service plan: subscription status, tier, Studio extra blocks, used and available live services, sandbox projects and limit, restricted services, pending plan change date, a tier picker with Studio extra blocks, a checkout or plan-change action, and each project's mode and paused state. The console header shows an always-visible two-part Sandbox / Live view switch on every console page, with plain words and the active side clearly marked. Switching view is a local view switch, not a project change: it sends no write and changes nothing about any project, config, offer, order or live slot. The default view is Live when the account has any live project, otherwise Sandbox; switching is one click and the view choice persists locally. The project header shows a stage badge, a "Project mode" label and a strong mode chip ("Published · Live" for a published live project; Sandbox or Live in the current stage), then one line: "On sale" or "Not selling — <reason>" linking to Settings. Plan or live-service problems show as a paused notice, never as a stage. Per-project mode controls stay explicit project actions separate from the console view switch. A sandbox project shows a "Go live" switch beside the mode chip; when the plan is not active or no live service is available, the switch is disabled with the reason beside it and a link to choose a plan. A live project shows a "Switch to sandbox" switch beside the mode chip; it opens a confirmation dialog with the prominent warning alarm "Warning: live sales stop now" that states the change applies to the project mode only, not the console view, and that other projects keep their own modes, and that lists every offer selling now with its name, price and slug or buy link and a count, stating that those offers stop selling immediately, the project's live service slots are freed, and past live sales will not show in Sales while the project is in sandbox. The dialog requires two confirmations: an acknowledgement checkbox that enables the final "Switch to sandbox" button, which stays disabled until the acknowledgement is checked and while offers load or fail to load; a refused demotion with `sandbox_limit` shows the reason and plan fix link. Switching in either direction updates the mode chip and switch control to the new mode, and leaves the console view unchanged. A Projects view lists only projects whose mode matches the current console view and offers create, rename, publish, archive and unarchive; archived projects are folded and dimmed within their mode. The project sheet explains that it shows only the current view's projects, and a project created from it starts in Sandbox mode and moves the console to Sandbox view. An archived project shows Archived there, on its Setup page, offer list and item detail, its Setup page offers unarchive, and its selling actions are disabled with the reason beside them. Offer rows show their own stage plus the inherited reason when the project blocks selling. Settings explains Provider checkout ("Buyers pay on your provider's page — Stripe, Paddle, PayPal, WeChat, Alipay, any link. Clicking Buy sends them there." Needs: the URL) and Direct sale ("You collect payment your own way; every cent stays with you. We record the sale and hand your buyer a claim code." Needs: nothing), and edits the sandbox and live configs side by side. The sales list shows only orders whose stored mode matches the current console view and the selected project (the server filters by the project's current mode, so past live orders stay hidden in Sandbox view while stored and valid for buyers), and the offer list and sale pane say Direct sale, never off platform. Choosing a project scopes Plans, Items, Orders, Claims and Entitlements to it; the selected project is always a project in the current view, and switching views selects a project in the new view or shows an empty state with a one-click return to the other view. Project-scoped tabs (Sales, Offers, Plans, item setup and Setup pages) never show a project of the other mode while the console view is the current mode. The service plan, account sheet, Settings, Plans and Connections pages are not filtered by view mode. Connections shows that project's endpoints read-only. Each item's detail shows its buy link, built from the item's buy link id. An offer page linked by item id opens even when another project is selected: the dashboard looks up that item id within the creator's tenant, switches the console view to the item's project mode and the selected project to the item's project, and then reads the offer inside that project; a slug-only link resolves only inside the selected project. The offer page shows per-item API usage information: the item and project ids, the direct claim-code route, the public item route and the item's integration links with create, copy-once and revoke controls. The claim-code sheet lets the creator enter an optional external payment code, shows the issued code bound to that payment code, and the sale pane and order/claim reads show the stored payment code for direct sales. Project settings sits in the account area and is the one write surface for the creator's API keys and the selected project's endpoint. Setup is the project configuration page: the Project page shows the sandbox and live mode configs side by side, each with its service URL, payment path (Provider checkout URL or Direct sale) and mode params, explains both paths and why each mode chooses its own, and disables edits on an archived project; the Your service page names the creator service endpoint URL the platform calls, explains in plain words how offers use it, manages the project's service list with add, edit and remove, showing each service's path, resolved URL and linked-offer count and blocking removal while offers use the service, and links to the public guide for the Creator API base URL, server key auth, endpoint contract and paid-notice integration, and shows no stored secret. The rail groups the project tabs apart from Projects and Connections, marks the group as needing a project, and disables it until one is chosen. The dashboard offers Plan and sellable-item lists with a detail view for each, provider selection with advisory ranking, the checkout-flow diagram, coupon create/list/edit/deactivate, orders, claims, entitlements, balance, alerts and audit log. Plan, provider and endpoint references in a list open their detail; one back control returns to the list. The plan editor takes its few-choice values from the project's offer options. Offer options are edited as one suite of structured lists — currencies, quota units, validity presets and operation names — with one row per option, add and remove controls, inline validation and a clear empty state. Orders that wait for the creator's paid notice are listed with a resend control, and direct sale ticket sales appear with their source, ticket state and optional channel. Order rows and the sale pane show the recorded actual paid amount and currency, and note the expected snapshot when they differ. The item editor carries a short Layout section: the three layouts with a one-line description each, plus icon, hero and gallery URL fields with gallery add and remove rows up to five. Saving writes the presentation to the item like any other edit. The offer wizard and item editor pick a service from the project's service list and show its resolved HTTPS URL, and an item that has none shows a prompt to pick one before publishing; the console refuses to publish it without one. The buyer-page preview keeps its draft notice and shows the composed page beneath it from the item's current choices. Read for history, write for offer setup, coupons, the creator's own endpoint and display name.
- `scope-audit` Audit log. Every state change recorded and queryable for support, including project create, rename, stage publish, config save, environment promotion and demotion (`project_promoted`, `project_demoted`), archive and unarchive, and offer publish and archive. Project-scoped reads filter on the selected project.
- `scope-provider` Provider choice. Stripe, Paddle, PayPal. Every provider account for creator sales is the creator's; the platform never owns, provides or operates a creator-sale account. The platform's own Paddle account is separate and serves only the creator service plan (`scope-service-plan`). Commerce builds the handoff to the creator's hosted checkout when one is configured, and never changes a seller's catalog, price or payouts. The platform ranks eligible providers by effective fee and fit for the current price, marks one suggested, and never blocks a choice. A further provider is a data change, not a core change. One plain-language diagram explains the checkout flow and why the suggested provider fits the price.
- `scope-fee` Fee model configuration. Rate, fixed fee, currency, eligibility, region coverage per provider. Data, not code. Each shown with its last-confirmed date.
- `scope-payment-verification` Payment verification. Checkout starts on the platform only when the derived on-sale check passes and the active live config's payment path is Provider checkout; it hands the buyer to the live config's checkout URL with the mode, offer and plan detail, the provider price id, discount reference, platform order id and an unguessable checkout key in `custom_data`. When the project is not on sale, checkout refuses with the derived reason and creates no order; it never falls back to the platform purchase page. Checkout creates an order with `payment_due_at = created_at + 30 minutes`, `payment_status = pending` and `fulfillment_status = awaiting_payment`, and makes no creator call or reservation. The creator's paid notice is the payment proof. When the provider confirms the payment, the creator's service calls `POST /v1/orders/{id}/paid-notice` with the order id and key. The platform accepts it only from the authenticated creator, only while the order is pending and only before `payment_due_at` (whether or not the expiry sweep has run), and only with a matching key hash. In one transaction it records the paid notice, records the amount and currency the provider reports as the order's actual paid amount and currency even when they differ from the order snapshot, commits any coupon use, marks the order paid and `fulfilled`, and issues the claim code at once. The snapshot stays unchanged. A notice on a paid order is `duplicate`. A late notice, or one on an `expired` order, answers `409 the payment window has closed` and changes nothing. A browser redirect or a buyer message is never proof. The key is one per order, never reissued, and reaches the creator's checkout page in the handoff link; it is not shown on the buyer's item page or claim. No provider call marks a creator-sale payment paid in V1. A direct sale ticket never enters this path: it has no provider handoff and no checkout key, and its sale is the creator's attestation (`scope-ticket`).
- `scope-coupon` Discount coupons. A creator can create, list, edit and deactivate item-scoped coupon codes for their own sellable items. A coupon is a percentage (1–99%) or a fixed amount in the item's currency; one coupon per order, no stacking; optional start/end and maximum redemptions. The platform reserves one use at checkout atomically, snapshots the discount on the order, and passes the provider's discount reference to the provider checkout page. The final price must be at least one minor unit. A coupon changes price only: it never weakens payment verification, and it cannot create a claim.
- `scope-coupon-provider` If the item's provider cannot reference a discount object, coupon creation for that item is refused. The creator service supplies the provider discount reference, as it does the provider price; the platform stores it and never creates a provider discount. The platform never fakes a discount by lowering the expected amount.

### Out of scope, and what keeps it out

- `out-n1` **N1 Buyer accounts on the platform.** Buyers use a purchase handle and optional recovery email; no platform login is required. A buyer login would create a second identity system.
- `out-n2` **N2 Buyer subscriptions and auto-renew.** V1 sells prepaid buyer budgets. A new budget means a new purchase and a new code. No buyer renewal scheduler exists. The creator's own service-plan subscription (`scope-service-plan`) is separate and never changes a buyer budget.
- `out-n3` **N3 Device limits and anti-sharing.** Bearer-secret model. Rate limits are the only anti-abuse control. No device identity is stored.
- `out-n4` **N4 Traffic proxy or gateway.** Creator's service calls the platform. No customer traffic touches the platform.
- `out-n5` **N5 Money refunds.** Failed operations release the hold. Funds land in the provider account that processed the sale; the platform never moves money.
- `out-n6` **N6 Marketplace and payouts.** Buyers arrive through creator links only. No discovery surface, no payout ledger.
- `out-n7` **N7 Batch usage allocation.** One hold per buyer session, not per operation; the creator counts units locally per request. Multiple holds per session or platform batch settlement are out of scope. Revisit only with measured load evidence.
- `out-n8` **N8 Outbound webhooks to creators.** The claim result is returned synchronously. The creator polls for anything else. No retry queue in V1.
- `out-n9` **N9 Platform-held provider data for creator sales.** For creator sales the platform saves nothing about a provider: no notification secret, no API key, no read key, no credential, nothing about a creator-sale provider account. A stored write key would let the platform change the seller's catalog, prices or payouts. For its own service charge the platform stores only its platform Paddle subscription id, status, tier, Studio extra blocks, period and grace data; its platform Paddle credentials stay in the platform secret store and are not creator-sale provider data.
- `out-n10` **N10 Store-wide and stacked coupons.** V1 coupons are item-scoped and one per order. A store-wide coupon would need a per-provider discount mapping for every item; stacking would make the final price and refund rules ambiguous.
- `out-n11` **N11 Project deletion and resource moves.** A project is archived, never deleted; an archived project can be unarchived to published, and a live-mode project unarchives only when the account has an active plan and enough available live services. An endpoint, Plan or item is duplicated into another project instead of moved. A move would rewrite the parent of live orders and claims.
- `out-n12` **N12 Project-level API keys.** Creator API keys stay creator-wide. A second credential boundary would split the Usage API key without changing who can spend. An item-scoped integration link (`scope-integration-link`) is not an API key: it is a revocable capability for one item's claim-code route only and cannot call any other API route.
- `out-n13` **N13 Buyer-visible projects and project-scoped buy URLs.** One global buy link id per sellable item, and a slug that is unique per project. The buyer never sees a project. A project page would be a second storefront.
- `out-n14` **N14 Platform-owned or operated provider accounts for creator sales.** The platform never provides, owns or operates a payment account for creator sales. Every creator-sale provider account is the creator's, and every creator sale lands there. The platform's own Paddle account serves only the account-bound creator service plan and never processes a creator's sale. Providing a creator-sale account would make the platform the seller and take on the financial and regulatory risk.
- `out-n15` **N15 Verified payment for direct sale tickets.** The platform cannot see money on a creator-owned account. A direct sale ticket records the creator's authenticated attestation, not a provider payment: no provider call, no amount match and no chargeback handling. The creator bears the risk, as with a paid notice. A mint is refused without a creator session or API key.
- `out-n16` **N16 A ticket-specific entitlement, plan or ledger.** A ticket issues the existing claimable unit into the same Plan, entitlement and usage ledger. There is no ticket budget, ticket usage API or second access system.
- `out-n17` **N17 Ticket cancel, reissue or platform refund.** V1 mints and spends a ticket. It has no cancel, reissue or refund path. A lost unspent link is not recoverable, so the creator must keep the link they were given at mint.
- `out-n18` **N18 Project-bound service subscriptions and per-project paid flags.** The service subscription and its live-service capacity bind to the creator account. Promoting, creating or unarchiving a live service checks only the account's available live-service capacity, and demoting a project frees its live services. A per-project subscription or paid flag would duplicate capacity accounting and block moving capacity between projects.
- `out-n19` **N19 Per-feature billing and arbitrary paid add-ons.** The plan is sold as four account tiers (Free, Starter, Builder, Studio) plus unbounded Studio extra blocks that each add live services and a sandbox project; plans and offers are unlimited. V1 adds no per-feature billing or other paid benefits beyond live-service and sandbox capacity.
- `out-n20` **N20 Buyer card data and Paddle credentials held by the platform.** Hummingbird uses Paddle's hosted checkout for its own service charge and stores only subscription id, status, tier, Studio extra blocks, period and grace data. No card data reaches the platform, and Paddle API keys and webhook secrets stay in the secret store and never appear in logs.

### Primary flow (buyer path)

The buyer path is primary. A failure there loses money. The creator path runs once per product and can be repaired by support.

1. Buyer opens a sellable-item link and sees saved display metadata with the platform Plan while the platform asks the creator endpoint for availability on each load. The item belongs to a project, but the buyer never sees the project.
2. Buyer may enter one coupon code. The platform resolves it against that item and creator, checks active state, dates and remaining uses, reserves one use atomically, and computes the final price. An invalid coupon refuses checkout with a generic message and creates no order.
3. Buyer starts checkout. The platform runs the derived on-sale check and refuses with its reason code, plain sentence and fix link (draft or archived project, test mode, no payment path, unpaid plan, over live-service capacity, draft or archived offer); a Direct sale path refuses on-site checkout with no order. It records the order snapshot with the mode, resolved handoff, `payment_due_at = created_at + 30 minutes` and `fulfillment_status = awaiting_payment`; it makes no creator call and no reservation, and an unavailable offer display does not block checkout.
4. The platform records an order snapshot of the Plan version, original price, coupon id, code snapshot, discount amount, final price, currency, quota, validity, displayed metadata, the item's project, the mode, the resolved offer service URL and the resolved handoff. It builds the checkout handoff to the live config's checkout URL with the mode, offer and plan detail, provider price id, provider discount reference, platform order id and an unguessable checkout key. Card data never reaches the platform.
5. When the provider confirms the payment, the creator's service calls the paid notice with the order id and key. The provider account, order id, and key hash must match the order. The notice's reported amount and currency are recorded as the order's actual paid amount and currency even when they differ from the order's final price, for example after currency conversion. If the notice arrives before `payment_due_at`, the order is recorded paid and `fulfilled`, the coupon use is committed, and one claim code is issued at once in the same transaction. Duplicate notices on a paid order change nothing and return `duplicate`.
6. If the creator's service does not call the notice before `payment_due_at`, the 30-second sweep marks the order `expired` and the dashboard lists it as expired; a late notice answers `409 the payment window has closed` and the creator refunds through the provider. The dashboard offers resend only while the order is awaiting payment.
7. If payment arrives at or after `payment_due_at`, the paid notice is refused and no claim is issued; the buyer can buy again and the creator resolves the payment with the provider.
8. Buyer submits the claim code once. Code burns. Entitlement is created **active** with the purchased Plan's budget. An access secret is returned. When the order snapshot carries an offer service URL, the redemption response and the purchase page carry the use link `<service_url>?hb_use=<secret>`, or `&hb_use=<secret>` when the service URL already has a query, while the entitlement is active. A second submission is refused. This step calls no payment provider.
9. Buyer calls the creator's service with the secret. The creator service validates server-to-server.
10. Creator service calls `hold` with a block of units before the operation. It calls `settle` with the units used after. Unused units return to the budget.
11. Buyer sees remaining budget in the creator's UI, read from the platform.

### Direct sale flow (a variant of the buyer path)

The ticket path adds a way to issue the same claimable unit. It is not a second product; it joins the buyer path at redemption.

1. The creator is paid by any channel and calls the authenticated mint route with the item and an idempotency key.
2. The platform resolves the item in the creator's tenant and project, requires it on sale under the derived check, its current Plan version and endpoint, and records the direct sale order with its mode, its resolved offer service URL and its attestor. It makes no creator call and creates no reservation.
3. The platform returns one ticket link with an unguessable, single-use token. The ticket is one claimable unit in `issued` state.
4. The creator sends the link to the buyer through the channel they used. The buyer opens the public ticket page.
5. The page offers direct redeem as the default and code generation as the other choice.
6. Direct redeem atomically spends the ticket, creates the entitlement with the purchased Plan budget, and returns the access secret once. The link dies. The buyer uses the service link through the creator's service, and usage follows the existing hold/settle/release ledger.
7. Code generation atomically spends the ticket, returns one claim code once, and the link dies. The buyer redeems the code later through the existing claim path, which creates the same entitlement and access secret.
8. Exactly one opener spends the ticket. A second opener is refused. The sale appears in the creator's sales list like any other sale, marked as a direct sale.

A creator who sells outside any checkout may ask for the code directly. The authenticated claim-code call on the item performs steps 1–2, then immediately spends the ticket as in step 7 and returns the code. The buyer never sees a link, and the code joins the buyer path at step 8.

### Service-plan flow (creator path)

1. The creator signs in and creates one free sandbox project in `draft` stage.
2. The creator sets up its service config, endpoint, Plan and offer in the sandbox project, chooses its sandbox payment path and publishes when ready. A sandbox project never sells to buyers. Sandbox projects have no live-capacity check, and the sandbox project limit is 1 on Free and 2/4/6 on Starter/Builder/Studio plus one per Studio extra block.
3. The creator picks a tier (Starter USD 5, Builder USD 10 or Studio USD 20) and, for Studio, a number of extra blocks at USD 5 each through the platform-owned Paddle checkout; the subscription is bound to the creator account. A plan change on an existing subscription upgrades immediately with prorated billing, or schedules a downgrade for the next billing period.
4. Paddle sends a signed subscription webhook. The platform verifies the signature, maps the configured price IDs to tier and block quantity, records the subscription id, tier, blocks, status, period and grace state on the creator account, and computes live-service and sandbox limits. A browser return never grants capacity. Pending downgrades stay pending until a signed webhook moves to the target.
5. The creator sets up the live mode config on purpose (sandbox values never carry over), publishes the project and promotes it to live. The platform checks that the account has an active plan and enough available live services for the project's service count, then promotes it; no per-project paid flag is stored. A project with no services promotes using 0 capacity. Promoting another project repeats the check, creating a live service checks one available live service, and archiving a live project frees its services. The creator can switch a live project back to sandbox; the mode becomes sandbox, its services free live capacity, its offers stop selling with `test_mode`, the sandbox limit is checked unless the project is archived, configs stay separate, and past live orders stay stored and claimable while hidden from Sales until the project is live again.
6. If a renewal payment fails, the account is `past_due` for 7 days and live services keep serving. If still unpaid after day 7, the account is restricted: capacity falls back to Free (0 live services, 1 sandbox project), live services stop new sales, extra sandbox projects are locked read-only, existing buyers keep access until expiry, and no data is deleted.
7. A later verified Paddle payment restores active status, tier capacity and sandbox capacity.
8. At launch, projects that exist today stay live under a 14-day launch grace period (an owner-tunable constant). All live services serve during grace, the dashboard and stored notification email receive a notice, and the sweep records restrictions when grace ends.
9. When the allowed live-service count drops below the live service count, the dashboard and stored notification email receive a notice naming the restricted services. The newest live services are restricted so serving services equal the allowed count; older services keep serving, restricted services pause new sales on all offers referencing them, and existing buyers keep access. A later verified payment restores restricted services in reverse restriction order.

### Metering model

- `meter-model` **Hold, then settle.** Token cost is known only after the call. A post-hoc-only model overshoots under concurrency.
- `meter-hold` `hold` merges permission check and block reservation. It reserves the caller's requested `units` until `now + ttl_seconds` (1–3600 seconds, default 300).
- `meter-cost` The Plan's metering rules name the operations it allows; a hold refuses an unknown operation. The hold size is the requested `units`, not a plan cost (AC-9).
- `meter-settle` `settle` records the units used and returns the unused units. `hold` and `settle` share one idempotency key.
- `meter-release` `release` returns the full hold when no work ran or on failure or cancellation.
- `meter-ttl` Holds have a short TTL. An expired hold returns its unused units exactly once.
- `meter-volume` One hold per buyer session and one settlement (`hold`, then `settle`; `release` replaces `settle` when no work ran). No platform call per request.
- `meter-grain` The budget counts a creator-named integer unit: tokens, calls or credits.

### Provider selection

- `req-provider-per-item` **REQ-P1.** Each sellable item carries its own provider. One creator may sell item A through Stripe and item B through Paddle. Provider is set at item create/edit and cannot change after the first order exists; the creator duplicates the item instead.
- `req-provider-suggest` **REQ-P3.** The platform ranks eligible providers for the current price and marks one suggested. Inputs: price, creator country, buyer region if known, eligibility. Output: ordered list with effective fee in dollars and one reason line each. Advisory only. It never blocks a choice or changes an account. Beside the list, one plain-language diagram shows the checkout flow — buyer opens the link, pays on the creator's page, the platform records the payment, the claim is issued — and says why the suggested provider fits this price.
- `req-provider-warn` Warn when the effective fee exceeds 15%, and show the minimum price that brings it under 10%.
- `req-provider-fixed` Provider of a sellable item is immutable because a change breaks buyers' receipts and the provider's tax records.

### Coupon model

- `coupon-scope` Coupons are item-scoped. A coupon names one sellable item; a code is unique per creator. One coupon applies per order; stacking is refused.
- `coupon-value` A coupon is a percentage from 1 to 99, or a fixed amount in the item's currency. The final price must be at least one minor unit. A coupon that would zero the price is refused.
- `coupon-window` `starts_at` and `ends_at` are optional. `max_redemptions` is optional; when present it counts reserved and committed uses. An edit cannot set the maximum below uses already reserved or committed. A late verified payment after a release is honored and may exceed the maximum; it is a payment already taken, not a new checkout.
- `coupon-reserve` Checkout validates the coupon and reserves one use in the same transaction that creates the order. Concurrent checkouts for the last use have exactly one winner. A failure before handoff or provider checkout releases the reservation immediately; an abandoned post-handoff session releases it at session expiry. A later verified payment still honors the order snapshot.
- `coupon-proof` The coupon changes price only. The provider discount reference is applied on the provider checkout page; the platform never lowers the expected amount from a browser redirect or a buyer message. A paid notice with a different charged amount or currency is accepted and records the actual paid amount and currency on the order; the snapshot stays unchanged.
- `coupon-manage` The creator can create, list, edit and deactivate their own coupons from the dashboard. Existing orders keep their snapshot; edits apply to future checkouts. Code values are not secrets, but they are rate-limited at checkout and never logged with payment data.

### Provider fee reference (not spec content — provider documentation)

- Every candidate charges **percentage + fixed per successful transaction**. Never a choice between the two.
- Stripe 2.9% + $0.30 (US list), Paddle 5% + $0.50, Creem 3.9% + $0.40, PayPal standard 2.99% + $0.49, PayPal micropayments 5% + $0.05 under $10 (approval required).
- Crossover: PayPal micropayments wins below about $12.
- Stripe Alipay / WeChat Pay require an overseas entity (EU, AU, CA, HK, JP, NZ, SG, US). Paddle and Creem accept individual creators, including mainland China.
- Exact current numbers live in provider docs and in the fee-model configuration, not in this spec.

## Acceptance criteria

- `ac-1` Given a pending order inside its payment window, when the same paid notice arrives three times, then exactly one order, one claim and one claim code exist and the order is `paid` and `fulfilled`.

  ```check
  ac-1-test: test Postgres commerce store > issues one claim when the same paid notice arrives three times passes
  ```

- `ac-2` Given a claim code, when redeemed twice, then the second attempt is refused and exactly one entitlement exists.

  ```check
  ac-2-test: test Postgres commerce store > refuses a second redemption and keeps one entitlement passes
  ```

- `ac-3` Given one code, when 50 redemptions run concurrently, then exactly one succeeds.

  ```check
  ac-3-test: test Postgres commerce store > creates exactly one entitlement under concurrent redemption passes
  ```

- `ac-4` Given a budget of 100, when 100 concurrent `hold` calls request 2 units each, then accepted holds total at most 100 and the rest are denied.

  ```check
  ac-4-test: test Postgres ledger > does not overspend under 100 concurrent two-unit authorizations passes
  ```

- `ac-5` Given a hold of 10, when `settle` reports 6, then 4 return to the budget and the ledger shows hold 10, settle 6, release 4.

  ```check
  ac-5-test: test Postgres ledger > settles partial usage and replays the result passes
  ```

- `ac-6` Given a hold, when `release` is called or the TTL expires, then the full amount returns exactly once.

  ```check
  ac-6-test: test Postgres ledger > releases a hold and returns the full amount once passes
  ```

- `ac-7` Given one idempotency key, when `settle` is retried five times, then the budget is deducted once.

  ```check
  ac-7-test: test Postgres ledger > replays settle five times without deducting twice passes
  ```

- `ac-8` Given an expired entitlement or a revoked access secret, when `hold` is called with a valid creator API key and the access secret, then it is denied. The entitlement may be named by `entitlement_id` or resolved from the secret hash alone; a missing, unknown or ambiguous secret is denied. The secret is verified against its stored hash on every call, with no cached decision, so revocation takes effect on the next call. Holds taken before revocation still settle or release.

  ```check
  ac-8-test: test Postgres ledger > denies authorization for expired and revoked entitlements passes
  ac-8-test2: test ledger use cases > resolves the entitlement from the access secret alone passes
  ac-8-test3: test usage authorize refusals > refuses a secret that matches no entitlement and refuses an ambiguous one passes
  ```

- `ac-9` Given a Plan operation with a configured cost of 3 units, when a hold requests 5 units, then 5 units are held, not the plan cost; an unknown operation is refused.

  ```check
  ac-9-test: test ledger use cases > passes the operation check and holds the requested units passes
  ac-9-test2: test Postgres ledger > holds the requested units rather than the plan cost passes
  ac-9-test3: test Postgres operation policies > returns the operation cost of the purchased plan version passes
  ```

- `ac-10` Given a budget of 1 unit, when a hold of 2 units is requested, then it is denied without a hold. A hold of 1 unit at exactly the remaining budget is accepted.

  ```check
  ac-10-test: test Postgres ledger > allows exactly the budget boundary and denies the next unit passes
  ```

- `ac-11` Given any state change, when support queries the audit log, then actor, time, before and after values are present.

  ```check
  ac-11-test: test commerce use cases > records actor, time, before and after for each state change passes
  ```

- `ac-12` Given a sellable item with a provider, when it has one paid order, then changing its provider is refused.

  ```check
  ac-12-test: test Postgres offer store > freezes the provider after the first order passes
  ```

- `ac-13` Given a published item with saved display metadata, when the buyer opens it, then the platform serves that stored metadata and asks the creator endpoint `POST /v1/availability` once with the item's `product_ref`; opening it again asks again with no cache. Availability is never taken from a stored cache.

  ```check
  ac-13-test: test commerce use cases > serves saved display metadata and checks creator availability on each offer load passes
  ac-13-test2: test publish against the fake creator > publishes stored display metadata without calling the creator passes
  ac-13-test3: test publish against the fake creator > asks the creator for availability on each public page load passes
  ac-13-test4: test Postgres commerce store > serves the saved display metadata without a creator fetch passes
  ```

- `ac-14` Given the creator availability answer is `available: false`, unavailable, invalid, or times out, when the buyer opens the offer, then the public item is unavailable with the creator's reason or `the seller's service is not answering` (and one warning is logged on failure); public checkout still creates the order with its 30-minute payment window and makes no creator call.

  ```check
  ac-14-test: test commerce use cases > shows the reason the creator returned when availability is false passes
  ac-14-test2: test commerce use cases > uses the not-answering reason when availability has no reason passes
  ac-14-test3: test commerce use cases > treats an availability transport failure as not available and still allows checkout passes
  ac-14-test4: test commerce use cases > starts checkout even when availability reports the service unavailable passes
  ac-14-test5: test publish against the fake creator > shows the offer unavailable and warns once when availability returns 500 passes
  ac-14-test6: test publish against the fake creator > shows the offer unavailable and warns once when availability times out passes
  ```

- `ac-15` Given a creator endpoint and its probe, when the contract check runs, then an endpoint that answers `POST /v1/availability` and its `probe` call passes and an endpoint that breaks the availability contract fails; public checkout and Direct sale tickets create no reservation.

  ```check
  ac-15-test: test creator endpoint contract check (AC-15) > passes an endpoint that answers availability and its probe passes
  ac-15-test2: test creator endpoint contract check (AC-15) > fails an endpoint that breaks the availability contract passes
  ```

- `ac-16` Given a pending order inside its payment window, when duplicate paid notices arrive, then the first marks the order paid and `fulfilled` and issues one claim code in one transaction, and repeated notices return `duplicate` with no second claim.

  ```check
  ac-16-test: test Postgres commerce store > records one paid notice and issues one claim atomically passes
  ac-16-test2: test Postgres commerce store > answers duplicate for a repeated paid notice and keeps the first claim passes
  ac-16-test3: test commerce use cases > answers duplicate when the paid notice was already recorded and sends no email passes
  ```

- `ac-17` Given the payment window closed, when a paid notice arrives at or after `payment_due_at` or for an `expired` order, then it answers `409 the payment window has closed`, the order stays unchanged, and no claim or entitlement is issued; the sweep marks due unpaid orders `expired` with one audit row.

  ```check
  ac-17-test: test Postgres commerce store > refuses a paid notice at or after payment_due_at without changing the order passes
  ac-17-test2: test Postgres commerce store > closes due unpaid platform orders and records one audit row passes
  ac-17-test3: test commerce use cases > maps a late refusal to conflict passes
  ac-17-test4: test commerce use cases > expires due unpaid orders through the store in bounded batches passes
  ```

- `ac-18` Given a Plan or metadata edit after an order is created, when the order is read, then it retains the Plan version, price, quota, validity, and display metadata snapshot from purchase.

  ```check
  ac-18-test: test Postgres commerce store > keeps the order snapshot after the source plan and metadata change passes
  ```

- `ac-19` Given a newly registered but unprovisioned user, when they call a creator dashboard route, then access is denied and no tenant data is returned. Given a user whose provider-verified email keys an operator-provisioned creator, when they sign in, then they can access only the linked creator tenant.

  ```check
  ac-19-test: test session use cases > reports a verified identity without a provisioned tenant passes
  ```

- `ac-20` Given a buyer supplies an email and loses the purchase link within 30 days of checkout, when they verify a valid recovery code, then they receive a short-lived recovery session, select one eligible order, and receive a new handle for that order to retrieve its unredeemed claim or, while its entitlement is active and unrevoked, to view the same use link on the purchase page. Unknown email/order, expired code, reused code, or a sixth attempt does not reveal order existence or grant access. A revoked or expired entitlement is not eligible, and after day 30 the recovery email is deleted and automated email recovery is unavailable.

  ```check
  ac-20-test: test Postgres commerce store > stores the recovery email encrypted and finds unpaid-free orders by hash passes
  ac-20-test2: test Postgres commerce store > reissues a replacement handle while the redeemed entitlement is active passes
  ac-20-test3: test Postgres commerce store > refuses a replacement handle after the entitlement is revoked or expired passes
  ```

- `ac-21` Given a legacy order already in `pending_confirmation` remains timed out for 15 minutes after payment, then the order remains pending, exactly one alert is recorded for the order, the platform operator is notified on the operator alert webhook, the alert is visible in the creator dashboard, retries continue, and no claim is issued.

  ```check
  ac-21-test: test Postgres commerce store > alerts once at fifteen minutes after payment and keeps retrying without a claim passes
  ```

- `ac-22` Given checkout is shown, then the optional email field has a collapsed “Why add an email?” explanation with the approved recovery-only text; when the buyer omits the email, checkout and claim display still work.

  ```check
  ac-22-test: test checkout email disclosure > is collapsed by default and shows the approved recovery-only text passes
  ```

- `ac-23` Given a creator binds a notification email, when it is stored, then it is encrypted at rest and used only for creator account notices; order alerts do not use it. When the creator clears it, or the creator tenant is removed, the stored value is deleted.

  ```check
  ac-23-test: test notification email > stores the address encrypted and never returns it in full passes
  ```

- `ac-24` Given stored alerts for several creators, when a creator opens the dashboard alerts view, then they see only their own alerts, newest first, each with type, order, time and delivery state. No alert shows another tenant's data.

  ```check
  ac-24-test: test Postgres creator read store > lists alerts newest first, scoped to the tenant, with delivery state passes
  ```

- `ac-25` Given an operator provisions a creator keyed by a user's verified email, when that user signs in with GitHub, then the server requests the `user:email` scope, reads the primary verified address, resolves the identity to the creator keyed by that address, and the session reaches only that tenant.

  ```check
  ac-25-test: test creator-api server > signs a provisioned GitHub identity in and scopes the session to its tenant passes
  ```

- `ac-26` Given a sign-in whose provider-verified email matches no provisioned creator, then sign-in is refused with no session and no tenant data; and a sign-in with an unverified or missing email, or an identity already linked that presents a different verified email, is refused the same way.

  ```check
  ac-26-test: test creator-api server > signs a second provider in with the same verified email and denies a different email passes
  ac-26-test: test creator-api server > refuses a sign-in whose provider did not verify an email and logs no email passes
  ```

- `ac-27` Given a provider whose credentials are complete, when the dashboard asks for sign-in options, then that provider is offered and can complete a sign-in; a provider with incomplete credentials is absent from the options and its sign-in and callback paths answer 404; and with zero complete providers sign-in is disabled and `/auth/me` answers 404.

  ```check
  ac-27-test: test creator-api server > offers only the providers whose credentials are complete and refuses the rest passes
  ```

- `ac-28` Given a platform that supports several providers, when a provider is added, then the change is configuration and the adapter list only, never the route code; and the same provider-verified email reached through any provider signs in to the one creator keyed by that email.

  ```check
  ac-28-test: test creator-api server > signs in the same creator through either provider when the verified email matches passes
  ```

- `ac-29` Given any dashboard page, when it is opened at phone width or desktop width, then its heading and API-backed content render, no uncaught console error is raised, and no request answers 5xx.

  ```check
  ac-29-test: test dashboard visual > every dashboard page renders at 390 and 1280 px without console error or 5xx passes
  ```

- `ac-30` Given a sign-in whose provider-verified email matches no provisioned creator key, when it is refused, then there is no session and no tenant data, and the operator can read the issuer, subject and provider id it carried from one structured warn line in the Creator API log.

  ```check
  ac-30-test: test creator-api server > records the issuer and subject of an unprovisioned sign-in passes
  ```

- `ac-31` Given an operator holding the operator token, when the operator attaches a creator endpoint to that creator, then the request answers 201 with the new connection id, no credential appears in the response, and a reservation reaches the attached creator endpoint with its bearer token.

  ```check
  ac-31-test: test creator-api server > attaches a creator endpoint without SQL passes
  ```

- `ac-32` Given the operator plane, when an attach request carries no operator token, a creator endpoint is plaintext HTTP outside the development allowlist, or the named creator does not exist, then the request is refused: 401 without the token, 400 for the plaintext endpoint and 404 for an unknown creator.

  ```check
  ac-32-test: test creator-api server > refuses an unauthenticated attach, a plaintext endpoint and an unknown creator passes
  ```

- `ac-33` Given a staging `up` and the environment file it names, when the stack starts, then `scripts/stg.sh` runs `scripts/stack.sh` with that file and prints the public edge; `down` stops the stack and clears a stale runtime environment file.

- `ac-34` Given a creator whose plans, items and orders are all empty, when the cover renders, then it names three first-run steps in order — creator endpoint, first plan, first sellable item — each with its owner and one state word read from `GET /v1/connections` (`creator_connections`), `GET /v1/plans` or `GET /v1/items`; the endpoint step says the creator can add or replace the row and names the operator as a fallback in prose; no operator token or key appears, the dashboard sends no operator request on the creator's behalf, and the plan and item steps link to their tabs.

  ```check
  ac-34-test: test dashboard visual > names the three first-run steps, their owners and their live state passes
  ```

- `ac-35` Given the first-run cover, when the plan, item and order reads are all empty, then the block is shown and the endpoint step states what `GET /v1/connections` actually answered — `ready`, `open`, `reading` while the read is in flight, or `unknown` with one red line in words when it fails; when a plan, an order or an item exists, the block is absent, and an item retires it on the next read of the cover. The block carries no checklist chrome and no disabled form.

  ```check
  ac-35-test: test dashboard visual > shows the first-run block only while plans, items and orders are empty passes
  ```

- `ac-36` Given a creator with creator endpoints, when the Connections page renders, then each creator endpoint shows its id, endpoint-url host and creation time, all read from `GET /v1/connections`; each row shows the count and slugs of the sellable items that name it, computed from `GET /v1/items`, with one state word, `in use` or `unused`; the page offers replace and remove for a creator endpoint, and states that a saved endpoint is tested once for reachability; no token or secret is shown.

  ```check
  ac-36-test: test dashboard visual > every place and Setup page renders at 390 and 1280 px without console error or 5xx passes
  ```

- `ac-38` Given a creator with claim codes, when a sale is opened, then the sale pane reads the claim rows from `GET /v1/claims`, selects the row for that order, and shows a claim reference, the order short id, the offer slug, the issue time, the access window end once redeemed, the remaining and total budget from the entitlement, and exactly one state word — `issued`, `redeemed`, `expired` or `void`, where `void` means the order never completed; the response and the page never carry the code in any form, so the first column is a mask derived from the claim id; and another creator's claim is refused 404 on reveal.

  ```check
  ac-38-test: test creator-api server > lists claims with state and budget, never the code, and hides another tenant claim passes
  ```

- `ac-39` Given one of the creator's claims, when reveal is requested, then the decrypted code is returned once in that response with `Cache-Control: no-store`, exactly one append-only `audit_log` row names the claim and the consumer and never the code, the code is absent from every `GET /v1/claims` response, and closing the sale removes the code from the page.

  ```check
  ac-39-test: test creator-api server > reveals the code once, writes one audit row, and the list never contains it passes
  ```

- `ac-40` Given an item update, when the audit log is read, then its one row records as `before_state` only the previous values of the columns the update actually changed, including the old plan version when the item is repointed, and `after_state` remains the requested changes.

  ```check
  ac-40-test: test Postgres offer store > records the previous values of exactly the columns an item update changed passes
  ```

- `ac-41` Given an item in the editor, when the creator selects another plan version in the same project, then the editor lists the project's plans grouped by name with each plan's current version first and its versions newest first, each with its price and quota, asks for confirmation that spells the price and quota change, notes that open checkouts keep their price and that the new version needs its provider price acknowledged, and saves with exactly one `item_updated` audit row; a version that belongs to another project is refused as belonging to another project, and a version that belongs to another creator is refused as not the creator's.

  ```check
  ac-41-test: test Postgres offer store > repoints an item across the project and refuses a version outside it passes
  ```

- `ac-42` Given a published item, when the creator endpoint answers `POST /v1/availability` with an error, invalid body or misses the request deadline, then the public item is served with its saved display metadata and `available: false` with reason `the seller's service is not answering`, one warning is logged, and the buyer can still start checkout; the display metadata is never fetched from the creator.

  ```check
  ac-42-test: test publish against the fake creator > shows the offer unavailable and warns once when availability returns 500 passes
  ac-42-test: test publish against the fake creator > shows the offer unavailable and warns once when availability times out passes
  ac-42-test: test publish against the fake creator > publishes stored display metadata without calling the creator passes
  ac-42-test: test providers creator http > rejects malformed availability passes
  ac-42-test: test Postgres commerce store > serves the saved display metadata without a creator fetch passes
  ```

- `ac-43` Given a creator with entitlements, when the Entitlements page reads `GET /v1/entitlements`, then one response fills every row with the item slug, a masked buyer reference derived from the purchase handle, the used and remaining units and the held units from the budget ledger, and exactly one state word — `active`, `nearly spent`, `spent`, `issued`, `expired` or `revoked`, where nearly spent means at most 20 percent remains, spent means none remains, issued means nothing has been metered or held yet, and revoked wins over expiry; the page makes no further request per row, and loading, error and empty each read as themselves. The response and the page never carry a buyer email, because the system does not keep one in the clear; the drawn frame's email is replaced by the masked reference.

  ```check
  ac-43-test: test dashboard visual > fills every entitlement row from one list read and asks for no balance passes
  ```

- `ac-44` Given the entitlements table, when its rows render, then each row carries one filled green bar beside the words `used / quota · left` and its state word; an exhausted row turns its bar red and prints the word `spent` in red, carries no green, and red appears once in that row, never beside a green bar; the footer band reads `Across N entitlements · U / Q spent · P%` with `U` and `Q` equal to the sums of the rows and `P` rounded, and it is absent when the list is empty; at 390 the row stacks to key and value with no horizontal scroll.

  ```check
  ac-44-test: test dashboard visual > keeps spent rows red with the word and sums the footer from the rows passes
  ```

- `ac-45` Given a creator whose plan has a current version, when the creator creates a new version, then exactly one version of that plan is current — the new one — and the version it replaced stops being current without being edited or deleted; every version stays readable with the numbers it was created with; one audit row names the new version and the version it superseded; and the plan list marks exactly one version per plan as current.

  ```check
  ac-45-test: test db offers integration > makes a new plan version current and supersedes exactly one passes
  ac-45-test2: test creator-api server > records the version a new plan version superseded passes
  ```

- `ac-46` Given a plan with several versions, when the creator rolls back to an older one, then that version becomes current and the audit row names both it and the version it replaced; no `plan_version` row is updated or deleted; sellable items keep the version they hold until an item update repoints them; and a checkout already open keeps the price it started with.

  ```check
  ac-46-test: test db offers integration > rolls a plan back to an older version without editing versions or items passes
  ```

- `ac-47` Given a creator with plans, when the Plans page renders, then each plan appears once, showing its current version with price, quota and the number of items using that version; that plan's other versions sit behind its own history, which marks which one is current and how many items use each; opening a plan shows its detail with every version, each version's operations and the items that use it, and one back control returns to the list; the editor takes currency, quota unit and validity from the project's offer options and explains an operation cost in one sentence; and a version of another plan is never a peer row of this plan.

  ```check
  ac-47-test: test dashboard visual > shows each plan once with its current version and its history behind it passes
  ```

- `ac-48` Given the rollback control, when the target is the current version, a version that does not exist, or a version of another creator, then the request is refused with a named reason and no audit row is written; the page shows the refusal as one message and leaves the current version unchanged.

  ```check
  ac-48-test: test db offers integration > refuses a rollback to the current, an unknown or another creator's version passes
  ac-48-test2: test creator-api server > refuses a rollback to the current version with a named reason passes
  ```

- `ac-49` Given one buyer run carrying a run id, when the run completes, then each money-path step logs exactly one structured line with a stable event name and the run id, in the order the steps happened; a duplicate paid notice returns the same answer and adds no second `claim.issued` line; a deliberately refused step — a second redemption of the same claim — logs its own event with outcome `refused` and a cause, so a successful run contains no `run.failed` line at all; and filtering the combined log by the run id yields the whole story with no other run's lines.

  ```check
  ac-49-test: test creator-api publish integration > issues the claim at once and joins the buyer run passes
  ```

- `ac-50` Given a completed run, when every log line and every journal line for it is read, then none carries a claim code, an access secret, a creator key, a provider secret or key, an OIDC secret or a buyer email; the run journal is still enough to tell what happened from the ids and the outcomes alone.

  ```check
  ac-50-test: test creator-api publish integration > keeps secrets and buyer email out of the run log passes
  ac-50-test2: test fake-buyer server > serves a direct use link through the fake creator and recovers it passes
  ```

- `ac-51` Given the fake creator and a running stack, when the fake buyer runs one scenario, then it drives publish, buyer read, checkout, the creator's paid notice, claim redemption and usage hold, settle and release against the real APIs, prints one line per step with its outcome, writes one journal file for the run, and exits non-zero if any step fails; it refuses to run with `NODE_ENV=production`, and no production entrypoint imports it.

  ```check
  ac-51-test: test fake-buyer server > drives the whole money path against the fake creator and reports every step passes
  ```

- `ac-52` Given a run id on an inbound buyer request, when the Creator API asks the creator service for availability or a reservation, then the outbound request carries the run id and the creator's log line for it carries the run id too, so one id joins both processes.

  ```check
  ac-52-test: test providers creator http > sends the run id to the creator service and logs it with the answer passes
  ```

- `ac-53` Given a run that fails at a step, when it ends, then it prints the failing step with its cause and a non-zero exit, writes the same into its journal, and the stack stays up; a run is repeatable: a second run against the same creator reports its own run id and leaves the first journal intact.

  ```check
  ac-53-test: test fake-buyer server > reports a failing step with its cause and leaves the stack up passes
  ```

- `ac-54` Given a deployment target, when it runs the platform, then within it local and cloud run the same descriptor with the same command and differ only in the environment file they are given — host name, port, database URL, mode and secrets — and across targets every target runs the same images, the same role commands, the same health probes and the same environment inventory. A target may differ in how a role is scheduled and how traffic reaches the platform — a platform that terminates TLS itself needs no proxy, a platform with cron invokes the task rather than looping it — and in nothing else: no target adds a process the contract does not name, and none changes what a role does. The compose target's file contains no creator-side service, and the edge is its only published port.

  ```check
  ac-54-test: test stack contract > starts the same services from one compose file for every environment passes
  ac-54-test2: test stack contract > names exactly the roles the contract names passes
  ```

- `ac-55` Given the creator-side service, when it is deployed, then it is a separate deployable with its own compose file, project name, image and port, outside the platform compose file and images, while sharing the repository and its test gate; it is reachable by the platform only over the network through the endpoint allowlist, and it can be started, marked unavailable, made slow or made to serve bad metadata on its own, while its log is read on its own.

  ```check
  ac-55-test: test stack contract > keeps the creator-side service out of the platform compose file passes
  ac-55-test2: test fake-creator server > serves each fault face and logs it under one run id passes
  ```

- `ac-56` Given any service that writes a log line, when the line is written, then it is one JSON object on one line carrying `ts`, `level`, `service` and `event` from one shared catalogue, plus `req_id` inside a request and `run_id` for work that belongs to a buyer's run; the event name is checked against the catalogue so a misspelling cannot invent an event, and a line that carries a secret-shaped field, a claim code, an access secret or an email address is refused rather than written.

  ```check
  ac-56-test: test observability log standard > refuses a line that is missing a required field or invents an event passes
  ```

- `ac-57` Given a money-path step, when it happens, then it writes one `run_event` row carrying the run id, the event name, the ids it touched, the outcome and the instant, so the story of one purchase outlives the process that logged it; the row joins to `audit_log` and to `orders` on the same id, is readable months later, and is purged by a scheduled job only after the stated retention period.

  ```check
  ac-57-test: test db run events integration > keeps one durable row per checkout step under the run id passes
  ```

- `ac-58` Given a signed-in creator whose tenant is linked, when they save a creator endpoint with an HTTPS base URL and a bearer token, then the endpoint is stored for that tenant alone, the Connections page shows the new host on that row, `GET /v1/connections` returns the host and never the token, and one audit row names the change with the creator as actor.

  ```check
  ac-58-test: test creator-api server > a creator saves their own endpoint and reads the host back passes
  ac-58-test2: test db connection store > records the creator as the actor of a creator-initiated change passes
  ```

- `ac-59` Given a candidate endpoint, when the creator saves it, then the platform sends one `POST /v1/availability` carrying a sentinel `product_ref` and refuses the save unless the candidate answers inside the creator client's deadline, naming the failure; no row is written and any previously active endpoint keeps serving the same items. An answer is any HTTP status. No answer is a timeout, a resolution or TLS failure, a destination the endpoint guard refuses, or a body over the size cap.

  ```check
  ac-59-test: test creator-api server > refuses a save whose endpoint times out and keeps the old one passes
  ac-59-test2: test creator endpoint guard > stores nothing when the candidate is unreachable passes
  ac-59-test3: test creator endpoint guard > treats a 404 answer as reachable and a refused address as unreachable passes
  ```

- `ac-60` Given two linked creator tenants, when creator A names creator B's endpoint id in a read, save or remove, then the answer is `404` and nothing changes for either tenant.

  ```check
  ac-60-test: test creator-api server > hides another tenant's endpoint from read, save and remove passes
  ```

- `ac-62` Given a sellable item that names a creator endpoint, when the creator tries to remove that endpoint, then the removal is refused, the response names the item slugs that hold it, and the endpoint still serves those items.

  ```check
  ac-62-test: test creator-api server > refuses to remove an endpoint an item still names passes
  ```

- `ac-63` Given a creator with two projects, when they create an endpoint, a Plan and an item in project A, then each row names A, project B's reads stay empty, and no project B response carries an A id; a project id owned by another creator answers 404.

  ```check
  ac-63-test: test db offers integration > scopes endpoints, plans and items to one project and hides another passes
  ```

- `ac-64` Given an item in project A, when the creator attaches an endpoint or Plan version that belongs to project B, then the write is refused, names the project mismatch, and changes nothing.

  ```check
  ac-64-test: test db offers integration > refuses an item whose endpoint or plan version belongs to another project passes
  ```

- `ac-65` Given a creator with existing endpoints, Plans or items before the project migration, when it runs, then exactly one project named "Default" holds every existing resource, no resource is left without a project, and a creator with none gets no project.

  ```check
  ac-65-test: test db offers integration > backfills existing resources into one default project and leaves an empty creator empty passes
  ```

- `ac-66` Given an archived project, when a buyer starts checkout for one of its items, then checkout is refused; its orders, claims and entitlements remain readable in the dashboard, and its endpoint rows stay stored.

  ```check
  ac-66-test: test Postgres offer store > refuses checkout for an archived project's item and keeps its history readable passes
  ```

- `ac-67` Given a creator with two projects, when the Projects view renders, then it lists each project with its name and one state word, offers create and rename, and choosing one scopes Plans, Items, Orders, Claims and Entitlements; Connections shows only that project's endpoints; at 390 and 1280 px the view has no horizontal scroll.

  ```check
  ac-67-test: test dashboard visual > lists projects and scopes every tab to the chosen one passes
  ```

- `ac-68` Given a creator with projects A and B, when a read for A names a B row id, then the answer is 404 and no B row appears; the same holds for another creator's project id.

  ```check
  ac-68-test: test creator-api server > hides another project's and another creator's rows from a project-scoped read passes
  ```

- `ac-69` Given an active 20% coupon on an item priced 100 minor units, when the buyer checks out with the code, then the order snapshot records original 100, discount 20 and final 80; one coupon use is reserved; the provider checkout receives the discount reference; and no claim exists until a verified payment of 80 arrives after reservation consumption.

  ```check
  ac-69-test: test Postgres commerce store > applies an item coupon once and snapshots the discount passes
  ```

- `ac-70` Given a coupon with one remaining use, when two checkouts apply it concurrently, then exactly one reserves the use and starts provider checkout; the other is refused with the same generic invalid-coupon response, creates no order, and calls no provider.

  ```check
  ac-70-test: test Postgres commerce store > lets exactly one of two concurrent checkouts take the last coupon use passes
  ```

- `ac-71` Given an expired, inactive, wrong-item or exhausted coupon, when the buyer enters its code, then checkout is refused with a generic message, no order or reservation is created, and no provider call is made.

  ```check
  ac-71-test: test Postgres commerce store > refuses an expired coupon before creating an order passes
  ```

- `ac-72` Given an order whose final price is 80 USD, when the paid notice reports an actual paid amount of 79 and currency EUR, then the order becomes paid with actual paid amount 79 and currency EUR, its snapshot stays 80 USD, and exactly one claim is issued.

  ```check
  ac-72-test: test Postgres commerce store > records a differing paid amount and currency and still issues one claim passes
  ```

- `ac-73` Given an order bought with a coupon, when the creator edits or deactivates that coupon, then the existing order's snapshot and payment verification are unchanged, and a new checkout uses the edited coupon rules.

  ```check
  ac-73-test: test Postgres commerce store > does not rewrite an order when its coupon changes passes
  ```

- `ac-75` Given a paid order with an issued claim, when Paddle is unavailable, when the buyer redeems the claim, then the code burns, exactly one entitlement is created with the purchased budget, and the redemption path makes no provider call.

  ```check
  ac-75-test: test Postgres commerce store > redeems a claim into one entitlement and hides the code afterwards passes
  ```

- `ac-76` Given an item whose current Plan version has no acknowledged provider price link, when checkout starts, then it is refused before provider redirect. After the creator service acknowledges the matching provider price id, the same item checks out with that id.

  ```check
  ac-76-test: test Postgres commerce store > requires a price link for the item current plan version passes
  ```

- `ac-77` Given an item with an acknowledged price link for Plan version 1, when the item is repointed to version 2, then checkout is refused until a new link for version 2 is acknowledged; the version 1 link is never used.

  ```check
  ac-77-test: test Postgres commerce store > requires a price link for the item current plan version passes
  ```

- `ac-81` Given a project, when the creator opens its offer options, then it starts from the platform template and saves currency, quota unit, validity presets and operation names as one suite of structured lists with add and remove controls, inline validation and a clear empty state; the plan editor offers those values; editing or archiving an option never rewrites a stored plan version or order.

  ```check
  ac-81-test: test db offers integration > seeds a project option set from the template and leaves saved plans unchanged passes
  ac-81-test2: test dashboard visual > edits offer options as structured lists with validation and empty states passes
  ```

- `ac-82` Given a creator with a plan, when they open its detail, then every version, its operations and the items that use it are shown; the editor uses pick lists for currency, quota unit and validity and a stepper for quota; saving creates a new version as before.

  ```check
  ac-82-test: test dashboard visual > opens a plan detail and uses pick lists in the editor passes
  ```

- `ac-83` Given an item, when the creator opens its detail, then the plan reference opens its own detail, the detail lists no read-only provider row, and one back control returns to the previous page at its old scroll; the preview shows the buyer view from a dashboard-only route that writes nothing and is not a public link.

  ```check
  ac-83-test: test dashboard visual > adds one Back control that returns the offer at its old scroll position passes
  ac-83-test2: test dashboard visual > gives the item editor a wide sheet and drops the read-only provider row passes
  ac-83-test3: test creator-api server > serves the item preview to the creator alone and writes nothing passes
  ```

- `ac-84` Given a chosen project, when the rail renders, then Projects and Connections are shown as creator-wide, the project tabs are grouped and marked as needing a project, and they are disabled until a project is chosen; at 390 and 1280 px the rail has no horizontal scroll.

  ```check
  ac-84-test: test dashboard visual > groups the project tabs and disables them until a project is chosen passes
  ```

- `ac-85` Given a paid notice with a matching order key before `payment_due_at`, when it arrives, then the order becomes paid and `fulfilled` and one claim is issued at once; a wrong key, another order's key, an expired or late order, another tenant, or a public route changes nothing and answers 4xx (`the payment window has closed` for late or expired); a duplicate returns `duplicate` with no second claim.

  ```check
  ac-85-test: test creator-api server > marks an order paid from a creator notice with the matching key passes
  ac-85-test2: test Postgres commerce store > refuses a forged, other-tenant or expired paid notice and keeps one claim passes
  ac-85-test3: test Postgres commerce store > answers duplicate for a repeated paid notice and keeps the first claim passes
  ac-85-test4: test Postgres commerce store > refuses a paid notice at or after payment_due_at without changing the order passes
  ```

- `ac-86` Given an authenticated creator and a sellable item in their project with a valid current Plan version and creator endpoint, when the creator mints one ticket, then exactly one direct sale order is recorded with the item's project, Plan version, price and currency snapshot, the creator as attestor and time, and source `direct_sale`; the mint makes no creator call and creates no reservation; one ticket link is returned; and a repeated mint with the same idempotency key returns the same ticket and creates no second order.

  ```check
  ac-86-test: test db tickets integration > mints one direct sale and one link with no creator call; a repeated key returns the same ticket passes
  ```

- `ac-87` Given a minted ticket, when two buyers open its link at the same time and one chooses direct redeem while the other generates a code, then exactly one spend succeeds, the other is refused, and the platform holds exactly one claim code or one entitlement for that ticket, never both.

  ```check
  ac-87-test: test db tickets integration > races direct redeem and code generation to one winner and never creates both passes
  ```

- `ac-88` Given a minted ticket, when the buyer chooses direct redeem, then the ticket is spent, its link dies, no claim code exists, exactly one entitlement is created with the purchased Plan budget, the access secret is returned once, and a second open of the link is refused. The creator's sales list shows the order as sold as a direct sale.

  ```check
  ac-88-test: test db tickets integration > spends a ticket by direct redeem, returns the secret once, and leaves no code passes
  ```

- `ac-89` Given a minted ticket, when the buyer chooses to generate a claim code, then the ticket is spent, its link dies, exactly one claim code is returned once, no entitlement exists until that code is redeemed, and the existing claim path creates the entitlement. A second open of the link is refused.

  ```check
  ac-89-test: test db tickets integration > spends a ticket by code generation and creates the entitlement only when the code is redeemed passes
  ```

- `ac-90` Given a minted ticket, when a buyer opens a bad link and then the real link, then the bad link is refused without spending the ticket, the unspent ticket stays active and retains its token, and the real link redeems with no creator call, no reservation confirmation and no entitlement created before the spend.

  ```check
  ac-90-test: test db tickets integration > redeems a ticket with no creator call and keeps an unspent ticket active after a bad link passes
  ```

- `ac-91` Given a minted ticket for an item in a project, when the creator reads the order or sales list, then the row carries source `direct_sale`, the optional channel label, the same Plan, price, currency, project and entitlement columns as a card sale, and a card sale's row is unchanged. Once spent, the sale shows the entitlement and usage like any other sale.

  ```check
  ac-91-test: test db tickets integration > maps a direct sale order to a view with its source passes
  ac-91-test2: test creator read use cases > marks a direct sale order with its ticket state and leaves a card row unchanged passes
  ```

- `ac-92` Given any ticket link, when it is served, logged, cached or retried, then the ticket token is unguessable and single-use, the response is `no-store`, the token never appears in a log line, and a guessed, spent or expired token is refused without revealing whether a ticket exists.

  ```check
  ac-92-test: test db tickets integration > mints one direct sale and one link with no creator call; a repeated key returns the same ticket passes
  ac-92-test2: test creator-api server > answers every ticket route with one generic refusal and no cached copy passes
  ac-92-test3: test creator-api server > refuses a malformed token without looking it up passes
  ac-92-test4: test creator-api server > shows one active ticket without its link and never returns the token passes
  ```

- `ac-93` Given a caller without a creator session or creator API key, or a caller naming another creator's item or project, when they try to mint a ticket, then the request is refused with no order or ticket, and the refusal reveals no other tenant's data. A mint for an archived project's item is refused; an already-minted ticket still spends after the project is archived.

  ```check
  ac-93-test: test db tickets integration > refuses another tenant's or project's item and an archived project, and writes nothing passes
  ac-93-test2: test db tickets integration > keeps a minted ticket spendable after its project is archived passes
  ac-93-test3: test creator-api server > refuses a mint without a creator key and writes nothing passes
  ac-93-test4: test creator-api server > refuses a mint naming another tenant's item and writes nothing passes
  ```

- `ac-94` Given an authenticated creator minting a ticket, when the item has no known display metadata or lacks its current Plan version or creator endpoint, then the mint is refused, no order or ticket is written, and a retry with the same idempotency key creates nothing; when the creator service is unreachable, the mint and redeem succeed for a valid ticket with zero creator reserve, confirm, availability or probe calls.

  ```check
  ac-94-test: test db tickets integration > refuses a mint with no known display metadata, a missing current plan or endpoint, and writes nothing passes
  ac-94-test2: test db tickets integration > mints and redeems while the creator is unreachable without any creator call passes
  ```

- `ac-95` Given a minted ticket, when the buyer opens its link at exactly 30 days after mint or later, then the link is refused as expired without revealing whether a ticket exists and no claim or entitlement is created; before the 30 days the same unspent link is still spendable, and after expiry a fresh mint for the item succeeds.

  ```check
  ac-95-test: test db tickets integration > refuses the link at exactly 30 days, creates nothing, and allows a fresh mint passes
  ```

- `ac-96` Given an authenticated creator and a sellable item in their project, when the creator asks for a claim code, then exactly one direct sale order is recorded with the item's project, Plan version, price and currency snapshot, attestor and source `direct_sale`; the issue makes no creator call, and the ticket is marked spent with no link or token in the response; one code is returned and redeems once through the existing claim route to the same capped entitlement, while the second use is refused; a repeated idempotency key returns the same code and creates no second order or spend; an archived item is refused with nothing written; and a claim code is issued with zero creator calls even when the creator service throws.

  ```check
  ac-96-test: test db tickets integration > issues a claim code, returns the same code for a repeated key, and redeems it once passes
  ac-96-test2: test db tickets integration > serializes a concurrent claim-code repeat to one code and one spend passes
  ac-96-test3: test db tickets integration > refuses an archived item and writes nothing passes
  ac-96-test4: test db tickets integration > issues a claim code without any creator call, even when the creator throws passes
  ac-96-test5: test creator-api server > issues a claim code for an item and returns nothing else passes
  ac-96-test6: test db tickets integration > accepts a non-UUID transaction number as the idempotency key passes
  ac-96-test7: test creator-api server > accepts a non-UUID transaction number as the claim-code idempotency key passes
  ac-96-test8: test creator-api server > keeps the ticket route on the UUID idempotency key passes
  ac-96-test9: test creator-api server > refuses a claim-code idempotency key shorter than 8, longer than 128, or not printable ASCII passes
  ac-96-test10: test creator-api server > accepts claim-code idempotency keys of exactly 8 and 128 printable ASCII characters passes
  ```

- `ac-97` Given a project mode config that names an HTTPS checkout page, when the creator reads or saves it, then every project read returns the per-mode config, the project Settings page shows each mode config and saves a Provider checkout URL or switches to Direct sale, a supplied URL that is not HTTPS or carries credentials is refused with a named reason and writes nothing, and an archived project refuses the write; and when checkout starts for any offer in that project, the buyer is sent to the live config's page with the mode and offer detail; switching the live path to Direct sale refuses on-site checkout, and clearing the path refuses checkout with `payment_path_missing`, never falling back to the platform purchase page.

  ```check
  ac-97-test: test Postgres commerce store > uses the live mode checkout page for every offer and refuses when no path is chosen passes
  ac-97-test2: test Postgres offer store > stores per-mode config with payment path and checkout URL passes
  ac-97-test3: test offer use cases > saves per-mode config and refuses an invalid checkout URL passes
  ac-97-test4: test creator API routes > saves per-mode config and refuses an invalid checkout URL passes
  ac-97-test5: test dashboard visual > saves per-mode payment config on the project in Settings passes
  ac-97-test6: test creator API routes > refuses every selling write in an archived project with project_archived passes
  ```

- `ac-98` Given two creators in separate tenants, when each creates a sellable item with the same slug, then both items keep that slug and each gets its own distinct 12-character buy link id; within one creator, two items in different projects may share that slug, and a second item with the same slug in the same project is refused with a message that the name is used in this project.

  ```check
  ac-98-test: test Postgres offer store > lets two creators create the same item name passes
  ac-98-test2: test Postgres offer store > lets one creator use the same item name in two projects passes
  ac-98-test3: test Postgres offer store > refuses a second item with the same name in one project passes
  ac-98-test4: test dashboard visual > opens an offer from the list by its item id passes
  ac-98-test5: test dashboard visual > resolves an old slug link inside the selected project only passes
  ```

- `ac-99` Given a published sellable item, when the public item route is asked for the item's buy link id, then it returns that item's buyer view.

  ```check
  ac-99-test: test Postgres commerce store > resolves a public item by its link id passes
  ```

- `ac-100` Given a published sellable item, when the public item route is asked for the item's slug instead of its buy link id, then it answers not found and reveals no item.

  ```check
  ac-100-test: test Postgres commerce store > never resolves a public item by its slug passes
  ```

- `ac-101` Given a published sellable item, when checkout or a coupon quote names it, then both requests accept `sellable_item_link_id` carrying the item's buy link id; a request that sends the old `sellable_item_slug` field is refused.

  ```check
  ac-101-test: test creator-api server > accepts the link id on checkout and coupon quote passes
  ```

- `ac-102` Given a sellable item with no stored presentation, when the buyer page renders it, then the `classic` layout renders with no icon and no gallery, and the hero falls back to the metadata image URL.

  ```check
  ac-102-test: test buyer presentation > an item with no presentation renders classic passes
  ```

- `ac-103` Given an item whose presentation names `classic`, `split` or `poster`, when the buyer page renders it, then each layout shows its own section: the classic hero above the details, the split media column beside the details, and the poster full-bleed hero with the title over it; the icon sits beside the name and a gallery of up to five renders; and at phone width every layout stacks to one column while the poster keeps its full-bleed hero.

  ```check
  ac-103-test: test buyer presentation > each layout renders its section passes
  ```

- `ac-104` Given an item update carrying a presentation, when it names a layout outside the three, a URL that is not HTTPS, more than five gallery URLs, or a URL over 2000 characters, then the request is refused and no item is written.

  ```check
  ac-104-test: test creator-api server > a gallery over five or a non-https URL is refused passes
  ```

- `ac-105` Given an authenticated creator, when the creator tries to edit another creator's item, then the request answers not found and the item keeps its stored presentation.

  ```check
  ac-105-test: test creator-api server > another creator's item cannot be edited passes
  ac-105-test2: test Postgres offer store > another creator's item cannot be edited passes
  ```

- `ac-106` Given a signed-in creator with an unpublished item, when the creator opens the buyer-page preview, then the preview keeps its draft notice and renders the item's current layout, icon, hero and gallery choices with the same composition as the public page.

  ```check
  ac-106-test: test offer preview > the preview renders a draft's choices passes
  ```

- `ac-107` Given a sellable item with no presentation, when it is read, then the `classic` default is returned; and when the creator saves a presentation, then later item reads return it.

  ```check
  ac-107-test: test Postgres offer store > stores the presentation choice and returns the classic default passes
  ```

- `ac-108` Given a sellable item, when the creator creates it or changes its linked `service_id`, then the service must belong to the item's project and resolve to an HTTPS URL without credentials or a fragment; creating an item or offer without `service_id`, clearing it with null, or publishing an item without a linked service is refused with no item change, and a missing or foreign service is refused with no item change. Item reads return `service_id`, the service name and the resolved current `service_url`. Given a paid claim redeemed for an order whose snapshot carries an offer service URL, when the buyer redeems the claim or opens the purchase page with a valid handle, then the purchase page says the order is paid and returns one copyable use link `<service_url>?hb_use=<secret>`, or `<service_url>&hb_use=<secret>` when the service URL already has a query string; a recovered handle for the same order while its entitlement is active returns the same link; editing or removing the service does not change that snapshot; after expiry or revocation the status returns no link, recovery no longer lists the order, and revocation purges both the secret hash and the encrypted copy. A legacy item stored without a `service_id` before this rule keeps its existing buyer page until the creator sets one.

  ```check
  ac-108-test: test creator-api server > accepts a service id on an item and refuses a missing one passes
  ac-108-test2: test commerce use cases > builds a use link on redemption only when the item names a service URL passes
  ac-108-test3: test commerce use cases > shows an active use link on the purchase page and hides it after revocation or expiry passes
  ac-108-test4: test Postgres commerce store > returns the service URL and encrypted access secret with an active purchase passes
  ac-108-test5: test purchase handle cookie transport > returns the use link while active and omits it after revocation or expiry passes
  ac-108-test6: test Postgres commerce store > reissues a replacement handle while the redeemed entitlement is active passes
  ac-108-test7: test Postgres commerce store > refuses a replacement handle after the entitlement is revoked or expired passes
  ac-108-test8: test fake-buyer server > serves a direct use link through the fake creator and recovers it passes
  ac-108-test9: test buyer visual > shows the paid use link on the purchase page while access is active passes
  ac-108-test10: test creator-api server > requires a service id to create an item or an offer passes
  ac-108-test11: test creator-api server > accepts a service id on an item and refuses a missing one passes
  ac-108-test12: test offer use cases > refuses to publish or restore an item without a linked service passes
  ac-108-test13: test creator-api server > refuses to publish an item with no service passes
  ac-108-test14: test commerce use cases > appends hb_use to a service URL that already has a query passes
  ```

- `ac-109` Given a creator's service holds a buyer's use-link secret, when `hold` presents a valid creator API key and the secret alone, then the entitlement is resolved from the secret hash and quota is held, settled or released atomically; a missing, unknown or ambiguous secret is denied with no quota change. The fake creator's `/use` page reads `hb_use` from the buyer request query on the server, rejects a missing, empty or oversized code without calling the Usage API, keeps the code out of page HTML, later requests and logs, shows remaining quota, settles or releases the hold, denies when quota is exhausted, and refuses an invalid or revoked code with 403 after the secret is purged.

  ```check
  ac-109-test: test ledger use cases > resolves the entitlement from the access secret alone passes
  ac-109-test2: test ledger use cases > refuses an unknown access secret before it prices the operation passes
  ac-109-test3: test usage authorize refusals > resolves the entitlement from the access secret alone passes
  ac-109-test4: test usage authorize refusals > refuses a secret that matches no entitlement and refuses an ambiguous one passes
  ac-109-test7: test fake-creator use face > serves a self-contained page for the hb_use query and shows quota passes
  ac-109-test8: test fake-creator use face > rejects a missing, empty or oversized hb_use before calling the Usage API passes
  ac-109-test9: test fake-creator use face > verifies the hb_use secret with the Usage API and logs no secret passes
  ac-109-test10: test fake-creator use face > passes a refused secret through without echoing it passes
  ac-109-test11: test fake-creator use face > settles and releases an open hold through the Usage API passes
  ac-109-test12: test fake-creator use page in a real browser > reads the hb_use query, verifies it, shows quota and settles passes
  ac-109-test13: test fake-creator use page in a real browser > shows the denial and keeps the actions hidden when quota is exhausted passes
  ac-109-test14: test fake-creator use page in a real browser > rejects an invalid or revoked code with a 403 page passes
  ac-109-test15: test fake-creator use page in a real browser > rejects a missing code without calling the Usage API passes
  ac-109-test16: test fake-buyer server > serves a direct use link through the fake creator and recovers it passes
  ```

- `ac-110` Given an archived project, when the creator tries to save its offer options, mode config, create, edit or remove a project service, create or edit a Plan, add a version, roll back a Plan, create or edit an item, create an offer or publish an item, then each selling write is refused with `project_archived` and writes nothing; its reads still work; and the console shows Archived on the Projects list, project Setup page, offer list and item detail, disables every selling action with the reason beside it, and keeps the claim-code refusal. The console shows one on-sale line reading Not selling with the derived reason, and plan or live-service problems appear as a paused notice, never as a project stage.

  ```check
  ac-110-test: test offer use cases > refuses every selling write in an archived project and writes nothing passes
  ac-110-test2: test creator API routes > refuses every selling write in an archived project with project_archived passes
  ac-110-test3: test db offers integration > refuses every selling write in an archived project and restores writes on unarchive passes
  ac-110-test4: test creator-api combined offer integration > refuses selling writes in an archived project and restores them on unarchive passes
  ac-110-test5: test creator API routes > keeps reads working for an archived project passes
  ac-110-test6: test offer use cases > keeps offer reads working in an archived project passes
  ac-110-test7: test archived project console > marks an archived project in the Projects list passes
  ac-110-test8: test archived project console > shows Archived on the project Setup page and offers Unarchive passes
  ac-110-test9: test archived project console > shows archived instead of live in the offer list and disables New offer passes
  ac-110-test10: test archived project console > shows archived on an item detail and disables edit, duplicate and publish passes
  ac-110-test11: test archived project console > renders an API project_archived refusal in the console error style passes
  ```

- `ac-111` Given an archived project, when its creator unarchives it, then the project returns to `published` in its mode, one `project_unarchived` audit row records the change, its published offers open at the public buy route again when the derived on-sale check passes (mode live, live config payment path chosen, account live service available, offer published), and create, edit and publish work again; unarchiving a sandbox-mode project needs no live capacity and checks the sandbox project limit (the same limit used by project creation and demotion), unarchiving a live-mode project requires an active plan and enough available live services for its service count (otherwise refused with `over_live_slots` and left archived), and unarchiving an archived project is idempotent and appends no audit row; the route has the same authentication, authorisation and 404 rules as archive.

  ```check
  ac-111-test: test creator API routes > archives and unarchives a project for the key owner passes
  ac-111-test2: test db offers integration > creates, renames and archives a project and audits each change passes
  ac-111-test3: test offer use cases > unarchives a project and records the live transition passes
  ac-111-test4: test creator-api combined offer integration > refuses selling writes in an archived project and restores them on unarchive passes
  ac-111-test5: test archived project console > shows Archived on the project Setup page and offers Unarchive passes
  ```

- `ac-112` Given a direct sale ticket or direct claim code, when the creator supplies an optional `payment_code`, then it is trimmed, persisted on the order and ticket, returned in the ticket mint response and on direct sale order and claim reads, and repeated with the same idempotency key returns the same sale without a second order; an empty, overlong or non-printable payment code is refused with no write; a card order or claim omits `payment_code`; and `payment_code` is separate from `idempotency_key`, so it is never used as the retry key. The console claim-code sheet accepts the payment code, shows the issued code bound to it, and the sale pane shows it on the direct sale.

  ```check
  ac-112-test: test creator-api server > records an external payment code on the sale and returns only the claim code passes
  ac-112-test2: test creator-api server > refuses a payment code that is empty, too long or not printable ASCII passes
  ac-112-test3: test creator-api server > returns the payment code on a minted ticket link passes
  ac-112-test4: test creator read use cases > marks a direct sale order with its ticket state and leaves a card row unchanged passes
  ac-112-test5: test creator read use cases > shows a payment code only on a direct sale claim passes
  ac-112-test7: test dashboard visual > shows the external payment code on a direct sale passes
  ```

- `ac-113` Given a live, ready item in the creator's selected project, when the creator creates an integration link, then the response returns one id, one callable item-scoped endpoint carrying a random token and its creation time, the database stores only the token's SHA-256 hash, and no list, audit row or log returns the token or link; the public call takes the strict claim-code body without a project or item id, derives the item from the token alone, requires no creator key, scopes retries per link, and issues one bound claim code; a repeat returns the same code with no second order or spend; unknown, malformed and revoked tokens answer one generic `404 integration link not found`; the route sends no-store and no-referrer and is limited to 60 requests per minute per IP; revoking a link makes further calls and a second revoke refuse with 404; another creator's, archived or not-ready item is refused with no writes; and the console offer page shows the item's API facts and creates, shows once, lists and revokes links.

  ```check
  ac-113-test: test creator-api server > requires a creator key and a valid body to manage integration links passes
  ac-113-test2: test creator-api server > creates one link that is shown once and stores only its hash passes
  ac-113-test3: test creator-api server > lists links without tokens and revokes one passes
  ac-113-test4: test creator-api server > namespaces an integration link call by link, uses no key, and returns only the claim code passes
  ac-113-test5: test creator-api server > refuses unknown, malformed and revoked integration links with one generic response passes
  ac-113-test6: test creator-api server > rate limits the public integration route after 60 requests a minute passes
  ac-113-test7: test db tickets integration > creates a revocable integration link for one item, stores only its hash, and issues one bound claim code passes
  ac-113-test8: test db tickets integration > scopes integration links to one live, ready item and refuses another tenant passes
  ac-113-test9: test dashboard visual > shows per-item API use and manages one item-scoped integration link passes
  ```

- `ac-114` Given a live project, when its creator lists, adds, edits or removes a project service, then each service needs a trimmed unique name within the project and a path only on the project's Creator endpoint URL origin; the path starts with `/`, resolves against that origin to the same origin, has no scheme, host, credentials, `#` fragment or whitespace, and may include an optional query string; the platform stores the entered `path` and a shared-normalized `normalized_path` (dot segments collapsed, trailing slashes except root stripped, query kept), resolves `service_url` against the project's current Creator endpoint origin when read or sold (null when no endpoint exists), refuses adding or editing with a clear message to set the Creator endpoint URL first when the project has none, and the API enforces the same path rule server-side; a duplicate normalized path in the project gets 409; creating a live service checks the plan is active and an available live service exists (`service_plan_restricted` or `over_live_slots` with reason and plan fix link), while a sandbox project has no live-capacity check; the service is stored and audited with its creator and project scope, another tenant or project gets 404, and an archived project refuses every service write with `project_archived` and writes nothing; the view returns `path`, `normalized_path`, resolved `service_url` and `linked_offers` (non-archived offers on the service); changing the Creator endpoint URL later changes resolved URLs without rewriting stored rows; removing a service is refused with 409 while any non-archived offer references it (`N offer(s) use this service. Archive those offers first.`); archived offers may keep or lose the link, and unarchiving or publishing an offer requires a linked service.

  ```check
  ac-114-test: test offer use cases > lists, creates, updates and removes project services with audit passes
  ac-114-test2: test creator-api server > lists, creates, updates and removes project services passes
  ac-114-test3: test db offers integration > stores project services per project with unique paths and audit passes
  ac-114-test4: test offer use cases > resolves service paths against the current Creator endpoint origin passes
  ac-114-test5: test offer use cases > refuses invalid service paths and missing services passes
  ac-114-test6: test creator-api server > refuses service writes when the project has no Creator endpoint passes
  ac-114-test7: test db offers integration > resolves service and item URLs against the moved Creator endpoint passes
  ```

- `ac-115` Given a project with services, when the creator opens Setup, then the Your service section names the creator service endpoint URL the platform calls, explains how offers use it, manages the service list with each service's path, resolved URL and linked-offer count (for example `3 offers`), and links to the public guide section instead of carrying the long integration guide; the add and edit service form takes a Path with the fixed Creator endpoint origin shown beside it and a preview of the resolved URL, validates the path inline, and refuses add or edit with a clear message when the project has no Creator endpoint URL; a blocked delete shows the linked-offer refusal message; the public guide carries the Creator API base URL, server key auth, endpoint contract and paid-notice integration; the offer wizard and item editor pick a service from the project list and show its resolved URL, and a legacy item with no service can pick one.

  ```check
  ac-115-test: test dashboard visual > shows endpoint wording and manages project services on Your service passes
  ac-115-test2: test dashboard visual > serves the public guide page and raw files without sign-in or API calls passes
  ac-115-test3: test public Hummingbird guide > keeps the canonical guide complete across every user-facing area passes
  ac-115-test4: test dashboard visual > refuses to add or edit a project service without a Creator endpoint passes
  ```

- `ac-116` Given a creator account on the Free plan, when the creator creates projects, then one sandbox project is allowed and a second creation is refused with `sandbox_limit` and writes nothing; Starter allows 2, Builder 4, Studio 6 plus one per Studio extra block; a new project starts `draft` in `sandbox` mode; a sandbox project can be set up and tested, its public item view answers unavailable with the `test_mode` reason, its checkout and ticket mint are refused, and it is never advertised for sale; the same sandbox limit refuses demotion of a live project to sandbox with `sandbox_limit` (AC-131).

  ```check
  ac-116-test: test creator API routes > refuses to sell a sandbox project and keeps its setup reads working passes
  ac-116-test2: test service plan use cases > gives Studio blocks their live-service and sandbox capacity passes
  ac-116-test3: test db service plan integration > enforces the sandbox limit when unarchiving a sandbox project passes
  ac-116-test4: test service plan console > shows tier limits, service counts, restricted services and tier choices passes
  ```

- `ac-117` Given a creator starts the platform Paddle checkout for Studio with two extra blocks, when Paddle sends a correctly signed subscription webhook, then the transaction contains the Studio base price once and the extra-block price twice, and the creator account stores the Paddle subscription id, status, tier `studio`, two extra blocks, period and grace data, gaining a live-service limit of 20 and a sandbox limit of 8, with no project id or per-project paid flag stored; a duplicate or out-of-order webhook changes nothing; a browser return without a verified signed webhook grants no capacity; an unsigned or wrongly signed webhook is refused and writes nothing; a webhook with an unknown or missing base price, base quantity other than 1, or blocks on a non-Studio tier is refused and writes nothing.

  ```check
  ac-117-test: test service plan use cases > starts checkout with the chosen tier and Studio extra blocks passes
  ac-117-test2: test service plan use cases > applies a signed webhook to capacity and audits service restrictions passes
  ac-117-test3: test service plan use cases > treats duplicate and older Paddle webhooks as idempotent no-ops passes
  ac-117-test4: test creator API routes > refuses an unsigned or wrongly signed Paddle webhook and changes nothing passes
  ac-117-test5: test creator API routes > never grants capacity from a browser return alone passes
  ac-117-test6: test db service plan integration > stores tier and blocks on the creator account and no paid flag on projects passes
  ```

- `ac-118` Given a creator account on Starter (one live service) with a sandbox project holding two services, when the creator promotes the project to live, then promotion is refused with `over_live_slots`, a clear reason and plan fix link, leaves it sandbox and writes nothing; with one service it promotes by checking available live-service capacity and lists its mode as live, and sandbox config values are never copied to the live config; a project with no services promotes using 0 capacity; creating a live service when no live service is available is refused with `over_live_slots`, and when the plan is not active with `service_plan_restricted`; archiving a live project frees its live services and the project then promotes; demoting a live project to sandbox frees its live services and stops its offers selling with `test_mode` (AC-131); when two promotions or service creates race for the last available live service, exactly one succeeds and the other is refused; no project carries a per-project paid flag.

  ```check
  ac-118-test: test creator API routes > refuses promotion when the project has more services than the plan covers passes
  ac-118-test2: test creator API routes > promotes a sandbox project with no services without a paid plan passes
  ac-118-test3: test db service plan integration > refuses concurrent promotions beyond live-service capacity passes
  ac-118-test4: test service plan use cases > promotes a sandbox project through the plan store with audit passes
  ac-118-test5: test project console > shows promote-to-live only for sandbox projects and explains missing live-service capacity passes
  ```

- `ac-119` Given an active creator account with live services, when a renewal payment fails, then the account is `past_due` for 7 days and live services keep serving; when it is still unpaid after day 7, the account is restricted, capacity falls back to Free (0 live services, 1 sandbox project), live services stop new sales, extra sandbox projects are locked read-only, no new live service is available, existing paid buyers keep access until their entitlement expires, and no project, order, claim, entitlement or usage data is deleted; a later verified signed Paddle payment restores active status, tier capacity and sandbox capacity without an operator override; an unsigned or wrongly signed webhook never changes status.

  ```check
  ac-119-test: test service plan use cases > restricts services after past-due grace and reports them passes
  ac-119-test2: test db service plan integration > persists grace, restriction state and service restriction across restart passes
  ac-119-test3: test creator API routes > refuses new checkout, plan change and promotion on a restricted account passes
  ac-119-test4: test creator API routes > exposes service-level restriction notices and refuses sales for restricted services passes
  ```

- `ac-120` Given a signed-in creator or creator API key, when it reads its service plan or starts the platform Paddle checkout, then the creator comes from the session or key and never from a caller-supplied creator id, and another creator's plan or promotion answers 404; the platform stores no card data and writes no Paddle API key, webhook secret or card data to a log; every service-plan read, checkout, signed webhook change, promotion, restriction and restore appends an audit row with actor and time.

  ```check
  ac-120-test: test creator API routes > scopes service-plan reads, checkout and plan change to the authenticated creator passes
  ac-120-test2: test service plan use cases > applies a signed webhook to capacity and audits service restrictions passes
  ac-120-test3: test creator API routes > refuses an unsigned or wrongly signed Paddle webhook and changes nothing passes
  ac-120-test4: test service plan use cases > starts checkout with the chosen tier and Studio extra blocks passes
  ```

- `ac-121` Given projects that exist live at launch, when the service plan launches, then they stay live under a 14-day launch grace period (an owner-tunable platform constant), all live services serve during grace while available live services reflects active capacity, the dashboard shows a launch grace notice and the creator receives an email notice when a notification email is stored; the creator can buy enough live capacity or promote during grace, and after grace each excess live service is restricted newest first with no project paid flag and no data deleted.

  ```check
  ac-121-test: test service plan use cases > keeps launch-grace live services serving and counts them in the notice passes
  ac-121-test2: test creator API routes > exposes the launch grace notice and buys a tier through Paddle checkout passes
  ```

- `ac-122` Given a creator account with three live services and capacity for three, when a verified signed Paddle webhook lowers the allowed count to one, then the platform shows a dashboard notice and sends an email notice when a notification email is stored, restricts the two newest live services by live order, keeps the oldest live service serving, pauses new sales on offers referencing restricted services, refuses checkout and ticket mint for those offers, and keeps existing buyers' access with no data deleted; when a later verified payment raises capacity to three, the two restricted services are restored in reverse restriction order (most recently restricted first), appends service-level audit rows for restriction and restore, and unsigned or wrongly signed webhooks change nothing.

  ```check
  ac-122-test: test service plan use cases > restricts services after past-due grace and reports them passes
  ac-122-test2: test creator API routes > exposes service-level restriction notices and refuses sales for restricted services passes
  ac-122-test3: test db service plan integration > derives service-level restriction from live order and restores in reverse passes
  ac-122-test4: test domain live service counting and ordering > restricts the newest services beyond capacity and restores in reverse passes
  ```

- `ac-123` Given a creator with an item in one project and a different project selected, when the dashboard opens the offer link by that item id, then it resolves the item within the creator's tenant, switches the selected project to the item's project and shows the offer from that project; `GET /v1/items/{id}` without `project_id` resolves the item within the creator's tenant and answers 404 for a missing or foreign item; and an old slug link still resolves only inside the selected project.

  ```check
  ac-123-test: test offer use cases > resolves an item by id without a project inside its own project passes
  ac-123-test2: test creator-api server > resolves an item by id without a project when no project is named passes
  ac-123-test3: test db offers integration > finds an item by id without a project inside the creator only passes
  ac-123-test4: test dashboard visual > opens an item-id offer from another project and selects its project passes
  ```

- `ac-124` Given an unredeemed claim code, when the buyer opens `/redeem` and enters the code, then `POST /v1/public/claims/preview` hashes the code, reads the item facts from the paid order snapshot rather than live item visibility, and returns the preview without redeeming or writing anything; the page shows the item, seller, price, quota, validity and endpoint host and asks the buyer to confirm before claiming; after confirmation the claim redeems once and the page shows the same receipt and access controls as `/purchase`; an unknown or redeemed code answers one generic `404 not_found`, and a malformed body answers `400` without a lookup; no preview response contains the code, its hash, order, item or creator id, provider or secret; the preview route sends no-store and no-referrer and shares the 60-per-minute-per-IP limit; and the buyer host serves `/redeem` without putting the code in the URL.

  ```check
  ac-124-test: test commerce use cases > previews an unredeemed claim by hashed code without redeeming it passes
  ac-124-test2: test commerce use cases > answers one generic not_found for an unknown or redeemed claim preview passes
  ac-124-test3: test creator-api server > shows an unredeemed claim code's item and hidden facts without the code passes
  ac-124-test4: test creator-api server > answers unknown and already redeemed claim previews with one generic refusal passes
  ac-124-test5: test creator-api server > refuses a malformed claim preview body without a lookup passes
  ac-124-test6: test creator-api server > limits claim preview requests to 60 a minute per client passes
  ac-124-test7: test Postgres commerce store > previews an unredeemed claim from its order snapshot and refuses after redemption passes
  ac-124-test8: test buyer API client > checks a claim code preview without redeeming it passes
  ac-124-test9: test buyer server > serves the SPA shell and cache headers for hashed assets passes
  ac-124-test10: test buyer visual > previews a claim code, claims it, and shows the live use link receipt passes
  ac-124-test11: test buyer visual > shows the access key once when a redeemed claim has no service URL passes
  ac-124-test12: test buyer visual > keeps a buyer on the claim code form when the code is not found passes
  ```

- `ac-125` Given existing Plan versions that carry checkout URLs, when migration `0042_project_checkout_url` runs, then each project is backfilled with the URL from its newest non-null Plan version by latest `created_at`, then highest `version`, then `id`; a project with no non-null legacy URL stays null; legacy `plan_version.checkout_url` rows keep their stored values unchanged and the plan-version column is no longer read or written; and the project checkout URL check refuses non-HTTPS and credentialed values.

  ```check
  ac-125-test: test migrations against rows > backfills each project from its newest non-null plan checkout URL passes
  ac-125-test2: test Postgres offer store > stores one HTTPS checkout page on the project passes
  ```

- `ac-126` Given a project in any stage, mode, payment path, plan state, service restriction or offer stage, when the platform derives whether an offer is on sale, then one server-side function used by the console, buyer pages and checkout API returns either on sale or exactly one reason code with a plain sentence and fix link: `project_draft`, `project_archived`, `payment_path_missing`, `test_mode`, `plan_unpaid`, `over_live_slots`, `offer_draft`, `offer_archived`; a restricted live service makes offers that reference it report `over_live_slots` naming live-service capacity with a plan fix link, and an inactive plan reports `plan_unpaid`; a project's on-sale view is within live services when the project is not live or at least one of its live services is unrestricted (zero services counts as within), while each offer row uses its own service; plan and service-limit problems show as paused, never as a stage; and checkout, ticket mint, integration claim-code issue and the public buyer view all use the same derivation.

  ```check
  ac-126-test: test domain sales > derives one on-sale reason for every blocking condition passes
  ac-126-test2: test commerce use cases > refuses checkout with the derived on-sale reason and never falls back to purchase passes
  ac-126-test3: test dashboard visual > shows the project stage badge, mode chip and on-sale line with a Settings link passes
  ```

- `ac-127` Given a project, its mode config holds `sandbox` and `live` side by side, each with its own `service_url`, payment path (Provider checkout URL or Direct sale) and mode-specific params; saving one mode never copies or changes the other; Provider checkout requires an HTTPS checkout URL without credentials, Direct sale needs no URL and is always available; an offer has one `stage` (`draft` | `published` | `archived`) promoted with the project and no per-mode copies; and archived projects and offers refuse writes.

  ```check
  ac-127-test: test offer use cases > saves sandbox and live configs independently and never copies a payment path between modes passes
  ac-127-test2: test Postgres offer store > stores per-mode config with payment path and checkout URL passes
  ac-127-test3: test offer use cases > publishes and archives an offer stage independently of its project passes
  ac-127-test4: test dashboard visual > saves per-mode payment config on the project in Settings passes
  ```

- `ac-128` Given a payment path chosen for the active mode, when the buyer starts checkout, then the handoff carries the mode, offer and plan detail, the provider price id, discount reference, order id and checkout key to the creator service and the live config checkout URL; every request the platform sends to the creator service carries the mode and the active mode params (signed header and body field, not only the URL); the order snapshot stores the mode, resolved handoff URL and result, so a later config change never rewrites an open order; and a paid notice or callback carries the same mode and is refused when it names another mode.

  ```check
  ac-128-test: test Postgres commerce store > snapshots mode and resolved handoff on the order and keeps it after config change passes
  ac-128-test2: test creator HTTP client > sends mode and active mode params on every request passes
  ac-128-test3: test commerce use cases > passes mode and offer detail in the handoff and refuses a mismatched paid notice mode passes
  ```

- `ac-129` Given orders, claims and tickets, when each is created, then it stores the mode at creation; the sales list filters by the project's current mode, returning only sandbox rows when the project is sandbox and only live rows when live; and a sandbox preview checkout can be recorded before any sandbox sale exists.

  ```check
  ac-129-test: test Postgres reads integration > filters the sales list by the project current mode passes
  ac-129-test2: test Postgres commerce store > stores mode on orders, claims and tickets at creation passes
  ac-129-test3: test commerce use cases > lists only orders in the project current mode passes
  ```

- `ac-130` Given existing rows before migration `0044_project_stage_and_modes`, when it runs, then each project `state` live becomes stage `published` and archived stays `archived`; `environment` is unchanged; a set `checkout_url` becomes Provider checkout in the live config and a null one leaves no payment path chosen with Direct sale never auto-picked; each offer gets stage `published` when its `published_at` is set and `draft` otherwise; existing orders, claims and tickets get mode `live`; and stored order source `off_platform` becomes `direct_sale`.

  ```check
  ac-130-test: test migrations against rows > backfills project stages, live config paths, offer stages and order modes passes
  ```

- `ac-131` Given a live project with services and offers and a creator account, when the creator calls `POST /v1/projects/:id/demote`, then the project's mode becomes `sandbox`, its stage and both mode configs stay unchanged, its offers stop selling through the derived on-sale check (`test_mode` in public item and item read views, checkout refused with `test_mode`), its services stop counting as live services and available live-service capacity rises, and one `project_demoted` audit row records before and after environment. Demotion is refused with `sandbox_limit` when no sandbox project slot is free, writes nothing and leaves the project live, using the same sandbox limit as project creation and sandbox unarchive; demoting an already sandbox project is an idempotent no-op with no audit row; another creator's or unknown project answers 404 and the creator comes from the authenticated credential. Past live orders keep their stored mode and stay stored and valid for buyers and claims redeem; the sales list filters by the project's current mode and shows only orders whose stored mode matches the current console view, so past live sales do not show in Sales while the project is in sandbox or the console view is Sandbox.

  ```check
  ac-131-test: test creator API routes > demotes a live project to sandbox, audits it and frees its live services passes
  ac-131-test2: test creator API routes > refuses demotion when the sandbox project limit is reached passes
  ac-131-test3: test creator API routes > treats demoting a sandbox project as a no-op without an audit row passes
  ac-131-test4: test creator API routes > scopes demotion to the authenticated creator passes
  ac-131-test5: test service plan use cases > demotes a live project through the plan store with audit passes
  ac-131-test6: test service plan use cases > refuses demotion when the sandbox project limit is full passes
  ac-131-test7: test db service plan integration > demotes a live project, frees live-service capacity, keeps configs and audits it passes
  ac-131-test8: test db service plan integration > refuses demotion when the sandbox project limit is full passes
  ac-131-test9: test db service plan integration > treats demoting a sandbox project as a no-op without an audit row passes
  ac-131-test10: test creator-api combined offer integration > demotes a live project through the API, stopping sales and keeping configs passes
  ac-131-test11: test Postgres reads integration > filters the sales list by the project current mode passes
  ```

- `ac-132` Given a project header, then the stage badge, a `Project mode` label and a strong mode chip show the project's own mode, separate from the console view; a sandbox project shows a `Go live` switch that promotes directly without a warning dialog and is disabled with the reason beside it and a plan link when the plan is not active or no live service is available; a live project shows a `Switch to sandbox` switch that opens a confirmation dialog with the prominent warning alarm "Warning: live sales stop now" stating that live sales stop now, that the change applies to the project mode only and not the console view, and that other projects keep their own modes, and listing every offer selling now with its name, price, slug or buy link and a count, stating that those offers stop selling immediately, the project's live service slots are freed, and past live sales will not show in Sales while the project is in sandbox. The final `Switch to sandbox` button stays disabled until the acknowledgement checkbox is checked, no demote request is sent before then, and the final button stays disabled while offers load or fail to load; confirming sends the demote request, closes the dialog on success, updates the header to the sandbox mode and `Go live`, and leaves the console view unchanged; a `sandbox_limit` refusal keeps the dialog open, shows the reason and a plan fix link, and leaves the mode live; an empty selling list shows a clear empty state.

  ```check
  ac-132-test: test project console > explains every reason the header Go live switch is blocked passes
  ac-132-test2: test sandbox switch dialog > lists selling offers and keeps the final switch disabled until acknowledged passes
  ac-132-test3: test sandbox switch dialog > shows an empty state when no offers are selling passes
  ac-132-test4: test sandbox switch dialog > keeps the final switch disabled while offers load or fail to load passes
  ac-132-test5: test sandbox switch dialog > shows the sandbox limit refusal with the plan link and busy state passes
  ac-132-test6: test dashboard visual > shows the project stage badge, mode chip and on-sale line with a Settings link passes
  ac-132-test7: test dashboard visual > lists selling offers and requires two confirmations before switching to sandbox passes
  ac-132-test8: test dashboard visual > shows the sandbox limit refusal and plan path in the switch dialog passes
  ac-132-test9: test dashboard visual > shows the go-live disabled reason and plan path in the project header passes
  ac-132-test10: test dashboard visual > switches a sandbox project to live from the header without a warning dialog passes
  ac-132-test11: test sandbox switch dialog > shows the demote alarm and says it changes the project, not the console view passes
  ```

- `ac-133` Given an account with sandbox projects and live projects and orders of both modes, when the creator uses the console view switch, then the switch is visible in the console header on every console page as a two-part Sandbox / Live control with the active side clearly marked, the default view is Live when the account has any live project and Sandbox otherwise, and switching is one click. Switching view sends no write request and changes no project, config, offer, order or live slot; each project keeps its own mode. The Projects list and project sheet show only projects whose mode matches the current view, with archived projects kept folded and dimmed within their mode, and explain the scope. Sales shows only orders whose stored mode matches the current view, independently of the project, including hiding past live orders in Sandbox view and stale sandbox orders in Live view. Account-level pages (service plan, account sheet, Settings, Plans, Connections) stay available and are not filtered by view mode.

  ```check
  ac-133-test: test console view rules > defaults to live when the account has a live project and sandbox otherwise passes
  ac-133-test2: test console view rules > lists only projects whose mode matches the view, archived included passes
  ac-133-test3: test console view rules > keeps only orders whose stored mode matches the view passes
  ac-133-test4: test console view switch > shows both Sandbox and Live options with the active one pressed passes
  ac-133-test5: test project sheet view filter > lists only projects in the current console view and explains the scope passes
  ac-133-test6: test dashboard visual > every place and Setup page renders at 390 and 1280 px without console error or 5xx passes
  ac-133-test7: test dashboard visual > switches the console view between sandbox and live projects and orders without writes passes
  ```

- `ac-134` Given a selected project and the console view switch, then the selected project is always a project whose mode matches the current view: switching view selects a project in the new view when the previous selection is not there (an active project first, then an archived one), and shows an empty state with a one-click return when the new view has no projects; project-scoped tabs (Sales, Offers, Plans, offer setup and Setup pages) never show a project of the other mode while the console view is the current mode. Project-scoped pages require a project in the current view; account-level pages do not. Switching away from an item-id offer route leaves that route for the new view's project; an item-id offer link to a project in the other mode switches the view to that project's mode and selects it. The view choice persists in local storage.

  ```check
  ac-134-test: test console view rules > picks the selected project in view, then the first active project, then an archived one passes
  ac-134-test2: test dashboard visual > reconciles the selected project on view switch and shows the empty view passes
  ac-134-test3: test dashboard visual > switches the console view when an item-id offer belongs to a sandbox project passes
  ```

## KPIs & failure signal

- **Good:** claim success rate above 99%.
- **Good:** zero overspend incidents per month.
- **Good:** `hold` p99 under 300 ms.
- **Good:** at least 30% of claimed entitlements show usage within 14 days.
- **Good:** at least 90% of creator endpoint changes need no operator, measured as audit rows whose actor is the creator.
- **Good:** zero coupon-oversubscription incidents per month.
- **Good:** every paid order records a positive actual paid amount and a three-letter currency reported by the provider (or attested by the creator for a direct sale), whether or not they match the order snapshot.
- **Good:** zero ticket double-spend incidents per month.
- **Good:** zero live services running beyond the account's allowed live-service count, zero sandbox projects beyond the account limit, and zero sales where checkout or a buyer page disagrees with the derived on-sale state.
- **Off-switch:** fewer than 30% of creators sell a second sellable item within 60 days. Likely cause: creators still meter by hand.
- **Failure signal:** a saved endpoint that fails the next buyer's offer load. It means the reachability probe is not the same promise as serving `POST /v1/availability`, and self-service sold a capability it cannot check.
- **Failure signal:** a paid order with no recorded actual paid amount or currency, no recorded notice actor, a claim issued from a browser redirect or a buyer message, or a paid notice refused or left pending because the charged amount or currency differs from the snapshot. It means the payment-proof record or the paid-notice gate is not working.
- **Failure signal:** one project's row appears in another project's view, or an item names another project's endpoint. It means the project boundary is a label, not a constraint.
- **Failure signal:** a ticket spent twice, a direct redeem and a code both succeeding for one ticket, or a direct sale with no creator attestor. It means the single-spend rule is not atomic.
- **Failure signal:** a live service serves beyond the allowed live-service count, a sandbox project sells to a buyer, a subscription or paid flag binds to a project, an unsigned Paddle webhook changes a plan, or checkout falls back to the platform purchase page when no payment path is chosen. It means the capacity boundary, payment proof or on-sale check is not enforced.

## Non-functional requirements

- **Security:** no secret in logs. Access secrets and API keys stored hashed or encrypted. A use link's access secret is carried in the `hb_use` query parameter so the creator's server can receive it; the platform never logs it or puts it in an outbound server URL, and the creator service must not log, echo, or redirect it. 10× worse = unshippable.
- **Consistency:** one claim creates at most one entitlement, under concurrency. 10× worse = support fixes oversell by hand.
- **Isolation:** every creator-scoped read and write carries the trusted creator id and the selected project id; a cross-project reference is refused. 10× worse = one service's orders or buyers reach another service's page.
- **Latency:** `hold` and `settle` p99 under 300 ms. An endpoint save answers within 6 s: one reachability read at the creator client's 5 s deadline, never a retry loop.
- **Availability:** 99.9% per month.
- **Webhooks:** the platform accepts no creator-sale provider webhook; each creator-sale provider webhook goes to the creator, whose service verifies it and converts it into a paid notice. Inbound paid notices tolerate duplicate delivery. The platform accepts its own Paddle service-plan webhook after signature verification; duplicate and out-of-order deliveries are idempotent, and an invalid signature changes nothing. No outbound webhook to a creator-chosen endpoint exists in V1 (N8). The operator alert webhook is retried from stored alert rows with capped backoff; it is not a general event stream.
- **Secrets:** for creator sales the platform saves nothing about a provider: no notification secret, no API key, no read key, no credential. For its own service plan the platform Paddle account's API key and webhook secret stay in the platform secret store and never appear in logs, API responses, the dashboard or error messages; the platform stores only subscription id, status, tier, Studio extra blocks, period and grace data. Other secrets are encrypted with a per-creator data key wrapped by KMS; the ciphertext, wrapped key, key version and tenant-bound AAD are stored; rotation is supported; no plaintext secret appears in logs, API responses, the dashboard or error messages. 10× worse = a stored credential the creator did not give.
- **Service-plan capacity:** a creator's live services never exceed the account's allowed live-service count, and its sandbox projects never exceed the tier and block sandbox limit, under concurrent service creation, project creation, promotion, demotion and unarchive. 10× worse = one paid capacity runs extra live services or free sandbox use is unbounded.
- **Service-plan payment:** a verified signed Paddle webhook is the only proof that grants, changes, renews or restores capacity; activation, plan changes and renewal are idempotent. 10× worse = an unpaid service goes live or a paying creator loses capacity.
- **Service-plan outage:** a Paddle outage leaves existing live services serving and existing buyers with access; new checkouts, plan changes and promotions wait, and a failed renewal has a 7-day grace period before restriction. A creator can still switch a project to sandbox during an outage. 10× worse = a billing outage cuts live services at once.
- **Service-plan restriction and recovery:** after 7 days unpaid, new sales stop on restricted services, but existing buyers keep access and no data is deleted; verified payment restores the account without an operator override. 10× worse = buyers lose paid access or data because a creator's card failed.
- **Coupons:** a maximum-use coupon never exceeds its limit under concurrent checkout. One coupon applies per order. 10× worse = sellers honour discounts they did not intend.
- **Tickets:** a ticket is spent at most once under concurrency; direct redeem and code generation race to exactly one winner. A ticket link is an unguessable bearer secret, single-use, stored hashed or derived from a persisted nonce, `no-store`, never logged, and dead after one spend. The mint response is the only place the link appears; no read returns it. 10× worse = a second buyer gets in or one sale is counted twice.
- **Direct sale tickets:** ticket mint, redeem, claim-code and integration-link calls make no creator call and create no reservation; the offer page `POST /v1/availability` check is the only creator check on the ticket path, and mint and redeem succeed for a valid active item and ticket regardless of creator reachability. 10× worse = a Direct sale ticket fails because the creator's service is unreachable.
- **Payment proof:** a creator-authenticated paid notice with the order's key is checked before business state changes; no provider call marks a creator-sale payment paid in V1; a notice at or after `payment_due_at` is refused with `the payment window has closed`. p95 from receipt to stored event is under 2 s at a 100 events/s burst. 10× worse = paid buyers wait without a claim.
- **Paid notice:** the creator's service is on the path between payment and claim. When it is down, orders wait, the dashboard lists them and offers resend, and no claim is issued. 10× worse = a paid buyer waits without a path to their claim.
- **Audit:** every state change has an immutable log row. 10× worse = disputes become unwinnable.
- **Retention:** orders, claims and entitlements kept 7 years. Secrets purged on revocation.
- **Cost:** platform cost per 1k claim codes under $1, **excluding provider fees**. Provider fees are paid by the creator.
- **All targets are provisional.** No volume figure was given. Revisit after 30 days of real traffic.

### Deployment

- `nfr-edge-tls` **TLS terminates at the edge, never at the origin.** Public traffic reaches the Creator API and the Usage API only through a TLS-terminating proxy over a tunnel; the origin listens on a private address. The API learns the client protocol and address only from a proxy it was told to trust, so an untrusted client cannot choose the purchase cookie's `Secure` flag or the client address behind a rate limit.

  ```check
  nfr-edge-tls-test: test deployment contract > keeps the purchase cookie Secure only when a trusted proxy reports HTTPS passes
  ```

- `nfr-proxy-contract` **Production states its proxy contract.** `NODE_ENV=production` with `TRUST_PROXY` unset refuses to start and names the variable; `TRUST_PROXY=none` is the explicit no-proxy answer; `TRUST_PROXY=true` is refused in every environment because it would let a client set `request.ip` (claim redemption, purchase recovery, the per-address rate limit) and `request.protocol`.

  ```check
  nfr-proxy-contract-test: test deployment contract > refuses to start in production without TRUST_PROXY passes
  nfr-proxy-contract-none-test: test deployment contract > accepts TRUST_PROXY=none as the explicit no-proxy contract passes
  nfr-proxy-contract-true-test: test deployment contract > refuses TRUST_PROXY=true in every environment passes
  ```

- `nfr-forwarded-header` **An untrusted forwarded header is visible, not obeyed.** With no trusted proxy, a request that carries `X-Forwarded-For` logs once per process, increments `hummingbird_forwarded_for_ignored_total`, and changes no decision: the socket address is the client address.
- `nfr-run-log` **One run is one traceable story.** Every step of the money path logs exactly one structured line when it happens, and every one of those lines carries the same run id: `checkout.started`, `checkout.handed_off`, `claim.issued`, `claim.redeemed`, `entitlement.created`, `usage.authorized`, `usage.settled`, `usage.released` (legacy reservation steps remain catalogued). A step that refuses because of the caller's own state — a second redemption of the same claim, a claim that does not exist, a rate limit — logs that step with outcome `refused` and one `cause`, and does not log `run.failed`: a healthy run contains no `run.failed` line, and that line is reserved for a step that makes the run impossible, such as a dependency refusal or an unexpected error. It carries a cause and nothing else. The run id crosses services: the Creator API sends it to the creator service on its outbound request, so the creator's own log line for that request carries it too, and the audit row a step writes records it. A log line carries the ids that locate the thing (order, item, connection, claim, entitlement) and never a secret, a claim code, an access secret, a key or a buyer email; the answer to "what happened to this purchase" is one filter on the run id, not an archaeology of free text.

  ```check
  nfr-forwarded-header-test: test deployment contract > counts and warns once when X-Forwarded-For arrives without a trusted proxy passes
  nfr-forwarded-header-ignored-test: test deployment contract > uses the socket address when no proxy is trusted, not the forwarded one passes
  ```

- `nfr-cache-policy` **Stateful responses are not cacheable.** Every `/v1` and `/auth` response carries `Cache-Control: no-store`: purchase status and claim redemption, purchase recovery, the auth routes, the cookie-bearing purchase responses, and creator-scoped reads. The dashboard's and buyer host's content-hashed assets are immutable and cached, are served by the static dashboard host and the buyer server, and never pass through the API.

  ```check
  nfr-cache-policy-test: test deployment contract > marks the purchase, recovery, auth and creator responses no-store passes
  ```

- `nfr-readyz` **Readiness proves the database before traffic moves.** `/readyz` queries PostgreSQL on every call and answers 503 when the query fails; traffic moves only after both APIs answer 200. `/healthz` proves only that the process answers, never that it can serve.

  ```check
  nfr-readyz-test: test creator API operational routes > fails readiness when the database is unreachable passes
  ```

- `nfr-metrics-private` **`/metrics` is never public.** The edge returns 404 for it, and the API refuses any metrics scrape that carries a forwarded client address, so a misrouted edge rule still does not expose it. Scrapes come from the private network.

  ```check
  nfr-metrics-private-test: test deployment contract > refuses a metrics scrape that arrived through the edge passes
  ```

- `nfr-deploy-parity` **One contract, one adapter per platform.** Within a target, local and cloud run the same descriptor and the same command, and the environment file is the only difference; across targets, the images, role commands, health probes and the environment inventory are identical. Nothing environment-specific lives in a script, and a path that exists only to make a laptop work is not a deploy path. A platform-specific shape is an adapter, never a branch inside a role. 10× worse = a bug that reproduces on one target and not another, or a role that behaves differently after a move.

  ```check
  nfr-deploy-parity-test: test stack contract > differing only in the env file starts the same stack passes
  ```

- `nfr-log-retention` **A log line outlives the process that wrote it.** Operational logs rotate on disk and are kept for 14 days; money-path run events are kept 400 days in `run_event`, alongside the 7-year financial records in `audit_log` and the orders they describe; a scheduled job deletes only what is past its stated period, and a purge never touches a row a financial record references. 10× worse = an incident that cannot be reconstructed after a restart.

  ```check
  nfr-log-retention-test: test db run events integration > purges only rows past the retention period passes
  ```

## Assumptions & dependencies

- `assume-a1` Creators can run server-side code and store a secret. If false: V1 drops that creator. No browser SDK.
- `assume-a2` A platform operator can provision a creator tenant keyed by a verified email through a controlled, audited process. If no creator is keyed by the user's provider-verified email, creator dashboard access is denied. Self-service tenant creation and email-key changes are deferred; a creator's own endpoint, display name and notification settings are not tenant management, because the tenant and its verified-email key are still the operator's to create and change.
- `assume-a10` An answer from the candidate proves the host is reachable over the same TLS, with the same token, at the address a buyer's offer load will use. It does not prove the endpoint serves valid availability: a candidate that answers the probe and then misbehaves passes the save, and the next offer load shows the offer unavailable (AC-42). The reachability probe is a smoke test, and the failure signal in §5 is what catches the rest.
- `assume-a11` One project is one AI service, and its endpoints, Plans and items are not shared with another project in V1. If false: a creator needs one endpoint across services, and the endpoint row moves back to creator scope, which re-opens the cross-service link this version refuses.
- `assume-a12` A creator-owned provider account can issue a hosted checkout link without granting write access. The creator can create the provider price and discount objects in that account; the platform stores their references. If false: that provider cannot be used for that item, and the creator picks another.
- `assume-a13` A provider discount reference applies exactly the discount the platform recorded. If the provider applies a different amount or currency, the paid notice is still accepted and its reported amount and currency are recorded as the order's actual paid amount and currency; the snapshot stays unchanged and fulfillment continues.
- `assume-a14` The creator service acknowledges the exact provider price id whose amount, currency and plan version match the platform item. If it acknowledges a different price, checkout refuses. A later paid notice with a different charged amount or currency is recorded as the order's actual paid amount and currency; it does not alone refuse the claim.
- `assume-a15` The creator's service calls the paid notice when the provider confirms the payment. If it does not before the 30-minute window closes, the order expires, the dashboard lists it as expired, and a late notice is refused with `the payment window has closed`. No claim is issued without the notice.
- `assume-a16` The creator truthfully attests that a direct sale payment happened. The platform cannot verify it. If false, the creator bears the loss; the platform records the attestation and issues the ticket, but never claims a provider processed the payment.
- `assume-a17` The creator can deliver the ticket link to the buyer over the channel they used. If false, the creator must refund the direct sale or mint nothing; the platform has no delivery path for a direct sale ticket.
- `assume-a18` The creator's service does not hold a unit for a Direct sale ticket: ticket mint and spend make no creator call and no reservation. The creator honors the tickets they mint; the platform issues and spends them whether the creator's service is reachable or not. If false, the creator bears ticket fulfillment outside the platform.
- `assume-a19` The platform has its own Paddle account with configured price IDs for the Starter, Builder and Studio tiers and one Studio extra block (USD 5, 10, 20 and 5 per month respectively) and can patch a subscription's items and billing period. If false: the service plan cannot be sold or changed, no live capacity can be bought, and promotion stays refused.
- `assume-a20` Paddle signs each service-plan webhook with the platform webhook secret and sends subscription lifecycle events carrying the subscription id, status, item price IDs and quantities, billing period start and end, and occurred time. If false: no capacity is granted, changed, renewed, restricted or restored from an unverified event; promotion and renewal wait for a verified event.
- `assume-a21` One creator account has at most one platform Paddle subscription holding its tier and Studio extra blocks. If false: the account's capacity is derived from the subscription's mapped tier and block quantity, and the same account-bound rules apply.

## Data requirements

- **Must exist:** platform user, verified-email creator key, creator tenant, creator service-plan subscription row with its Paddle subscription id, status, tier, Studio extra blocks, current period start and end, pending change and grace/restriction state, project with its stage, mode, per-mode config (`service_url`, payment path, checkout URL, params), offer options and project services (name, path, normalized path), project ownership on creator endpoint, Plan and sellable item (with linked service), audited user-to-creator mapping, creator API key, creator notification email, paid notice, versioned Plan, sellable item with saved display metadata, provider price link, order, order snapshot (including resolved offer service URL), coupon, coupon redemption, optional recovery email and searchable hash, checkout session, purchase handle, recovery challenge and session, legacy fulfillment reservation, claim code, claim attempt, entitlement, access secret hash and encrypted copy, budget ledger entry, hold, usage event, order alert with delivery state, audit log row, fee-model configuration row, ticket with its token hash, state, attestor, amount, channel, mint idempotency key and mode.
- **Must survive a crash or redeploy:** platform users, creator tenants and user mappings, projects and their resource links, creator service-plan subscription id, status, tier, Studio extra blocks, period start and end, pending change, grace deadline and restriction state, project stage, mode and per-mode config, creator notification email, paid orders, paid notices, issued codes, entitlements, Plan versions referenced by orders, order snapshots, provider price links, coupon definitions, coupon reservations and committed uses, reservation state, `resolution_required` state, checkout idempotency state, ticket mint idempotency state, recovery-code state until expiry/use, email and searchable hash until the 30-day deletion deadline, recovery sessions until expiry, stored order alerts until delivered, ledger entries, audit rows, and ticket state and mode. Holds are durable with a TTL; a lost hold is a silent budget leak. Service-plan webhook idempotency and grace deadlines are durable; a lost grace deadline would cut live services early or never restrict.
- **Creator endpoint change:** the row names its project and cannot move to another; it keeps its creation time and gains the instant of the last change; the audit row records who changed it and whether the actor was the creator or an operator. A candidate that fails its reachability read leaves no row.
- **Order snapshot:** the item's project, Plan version, provider price id, checkout key hash, original price, coupon id, coupon-code snapshot, discount amount, final price, currency, quota, validity, and displayed metadata used at purchase. When a paid notice marks the order, the actual paid amount and currency reported by the provider, the notice actor and time are stored beside the paid state; the snapshot price and currency never change. Later edits cannot change an existing order. Every order snapshot also records the mode, the resolved offer service URL captured at sale or ticket mint, the resolved handoff URL and params, and the handoff result; the offer service URL is distinct from the project-mode config `serviceUrl` used for creator calls, so editing or deleting a service cannot remove buyer access. A Direct sale order snapshot additionally records its source `direct_sale`, the creator attestor and time, the optional channel label, and records the amount the creator attests was paid (or the item's Plan price when the mint omits it) and the item currency as the actual paid amount and currency.
- **Fulfillment boundary:** no claim or entitlement is created until payment is confirmed by a matched paid notice before `payment_due_at`; the paid notice issues the claim in the same transaction. A Direct sale ticket needs no reservation; spending it creates the claim, entitlement or claim code atomically.
- **Service-plan boundary:** the service plan binds to the creator account, never to a project; no project row stores a paid flag or subscription id. Promotion, live service creation and live project unarchive check only the account's active plan and available live-service capacity, and demotion to sandbox frees the project's live services while checking the sandbox project limit; the number of live services never exceeds the allowed count and sandbox projects never exceed the sandbox limit. Free allows 0 live services and 1 sandbox project; Starter 1 and 2; Builder 3 and 4; Studio 10 and 6; each Studio extra block adds 5 live services and 1 sandbox project. Restricted or canceled plans fall back to 0 live services and 1 sandbox project. Only a verified signed Paddle webhook changes subscription status, tier, Studio extra blocks or period data.
- **Edge cases:**
  - A creator account with no service plan is Free: zero live services and a sandbox limit of one. A sandbox project can be set up and tested but never sells: its public item view answers unavailable with `test_mode`, and checkout, ticket mint and claim-code calls are refused. A draft project and a draft or archived offer are never public or on sale; a mode with no payment path chosen never sells; Provider checkout needs an HTTPS checkout URL and Direct sale needs no URL; a payment path is chosen on purpose per mode and never copied. A live project's services need an active plan and allowed live-service capacity; an archived live project frees its services and needs enough available capacity to unarchive. Demoting a live project to sandbox makes the mode sandbox, preserves stage and both configs, frees its live services, stops its offers selling with `test_mode`, and checks the sandbox project limit (`sandbox_limit` when full) unless the project is archived; past live orders and claims stay stored and redeemable while hidden from Sales under the current sandbox mode. When a plan is restricted, capacity falls back to Free (0 live services, 1 sandbox project), extra sandbox projects are locked read-only, live services stop new sales, while existing buyers keep access until their entitlement expires and no data is deleted. A duplicate, out-of-order or unsigned Paddle webhook changes nothing; a browser return is never proof. A verified signed payment restores active status, tier capacity and sandbox capacity. No project is deleted, and no capacity is oversold under concurrent service creation, project creation, promotion, demotion or unarchive.
  - A sellable item is on sale while its creator endpoint answers available; a failed or unavailable answer shows the offer unavailable with a reason but does not block checkout. An expired or invalid Plan, legacy reservation, or access secret is rejected, never defaulted. A sellable item's linked service must resolve to an HTTPS URL carrying no credentials and naming no fragment, so the platform can append the `hb_use` query parameter itself (with `?` or `&` as needed); a legacy item stored without a service keeps its existing buyer page until the creator sets one, and an order snapshot keeps the offer service URL captured at sale.
  - A project service stores its `path` and shared-normalized `normalized_path` and resolves its URL against the project's current Creator endpoint origin when read or sold; it is entered as a path validated server-side to start with `/`, stay on that origin, and carry no scheme, host, credentials, `#` fragment or whitespace (an optional query string is allowed), and refused with a message to set the Creator endpoint URL first when the project has none. Changing the Creator endpoint URL later changes resolved URLs without rewriting stored rows; editing a service changes the URL offers resolve to, and a delete is refused while any non-archived offer references the service. A duplicate normalized path within a project, a duplicate name, an invalid name or an invalid path is refused with no write.
  - An entitlement with zero usage stays valid until its expiry.
  - An unprovisioned platform user cannot access creator data or creator-management functions.
  - A project with no resources is accepted and shows empty lists; an empty creator is not given a project. A project with no services promotes using 0 live capacity; a sandbox project over the tier's sandbox limit is refused with `sandbox_limit`, and demoting a live project to sandbox is refused with the same `sandbox_limit` when the sandbox slots are full.
  - An archived project refuses every selling write — offer options, mode config, project services, Plans, Plan versions, rollbacks, items, offers and publish — with `project_archived` and writes nothing; its reads stay available and its items cannot be purchased. Its endpoints stay stored, it accepts no new checkout, and its orders, claims and entitlements stay readable. Unarchiving restores a project to `published` in its mode; unarchiving a live-mode project needs an active plan and enough available live services for its service count and sells again only when the derived on-sale check passes.
  - An endpoint, Plan or item that names a project has no move path. A duplicate starts under the target project. A resource with no project is rejected, never defaulted; the one exception is the migration backfill, which places existing resources in "Default".
  - Buyer email is optional. Checkout and claim display work without email. The code is shown on screen. Recovery may list only unredeemed orders and paid orders whose entitlement is still active; the purchase page shows the use link only while the entitlement is active and unrevoked.
  - A hold of zero units is rejected. The minimum is 1 unit.
  - A missing, unknown or ambiguous access secret is rejected, never defaulted.
  - An invalid, expired, exhausted or wrong-item coupon is rejected with a generic message; it creates no order and calls no provider. A coupon that would make the final price zero is rejected.
  - A paid notice whose amount or currency differs from the order's final price is accepted: the reported actual paid amount and currency are recorded on the order, the snapshot stays unchanged, and fulfillment continues. A browser redirect or a buyer message is never payment proof.
  - A paid notice with a wrong key, another order's key, an expired order, another tenant's order or a public route is refused and changes nothing. A notice at or after `payment_due_at`, or on an `expired` order, answers `409 the payment window has closed`; the creator resolves any late payment with the provider. A duplicate on a paid order returns `duplicate`.
  - A project option change never rewrites a stored plan version or an order. Archiving an option keeps it on the plans and orders that already store it. A project service edit changes the resolved URL for its offers and new sales, but an existing order snapshot keeps the offer service URL captured at sale; changing the project's Creator endpoint URL changes resolved service URLs without rewriting stored service rows or existing order snapshots.
  - An item preview is visible only to its creator, writes nothing, and is never a public link.
  - A claim already issued stays redeemable when the payment provider is unavailable. Redemption calls no provider.
  - An item with no acknowledged provider price link for its current Plan version is not purchasable. A link for an older version does not satisfy a new one.
  - A ticket is spent at most once; a second open is refused. Direct redeem leaves no code, and code generation leaves no entitlement until the code is redeemed.
  - A mint without a valid current Plan version or creator endpoint is refused; an archived project refuses new tickets, but an already-minted ticket stays spendable.
  - A mint makes no creator call and creates no reservation; no ticket is refused because the creator's service is unreachable.
  - A ticket link that is expired, spent, guessed or unknown is refused generically; its token is never logged.
  - A lost unspent ticket link is not recoverable; there is no cancel or reissue path in V1.
  - A ticket needs no provider price link or coupon, and it never creates a provider checkout.
  - A generated claim code follows the existing claim rules; the ticket link dies when the code is generated.
- **Retention:** financial records 7 years. Project rows are kept while any resource, order or audit row references them; archive, not delete, is the only removal; service-plan restriction never deletes a project or buyer data. Secrets purged on revocation. Optional buyer recovery email and its searchable hash are deleted no later than 30 days after checkout. The creator notification email is deleted when the creator clears it or the creator tenant is removed. The ticket row and its direct sale order are financial records kept 7 years; the ticket token hash is purged when the ticket is spent or expires, and the order and ticket state remain. Retain no additional buyer personal data beyond that window unless financial-record law requires it. Service-plan subscription state and audit rows are kept with the creator tenant; no card data is ever stored.

## Rollback & recovery

- **Hold made, operation fails:** creator calls `release`, or the TTL returns the budget. No manual action.
- **Settle fails:** retry with the same idempotency key. The hold remains, so spend stays bounded.
- **Crash between hold and settle:** the hold expires and returns its budget. The audit log records an orphan hold.
- **Endpoint save fails or the candidate is unreachable:** nothing is written and the previous endpoint keeps serving. Reverted means the row and the item's behaviour are unchanged.
- **A saved endpoint later stops answering:** the public item shows unavailable with reason `the seller's service is not answering`; checkout still accepts orders while the endpoint is down, and the creator replaces the endpoint themselves. No operator action is required and none is inferred.
- **Project archive fails:** nothing changes; the project keeps its stage and its items keep selling.
- **Project archived:** every selling write is refused with `project_archived`; its items stop new checkout; existing orders, claims and entitlements stay readable; archiving a live project frees its live services; no row is deleted. There is no delete or move path in V1.
- **Project unarchive fails:** nothing changes; the project stays archived. **Project unarchived:** the project returns to `published` in its mode, one audit row records the change, and its published offers open at the buy route and selling writes work again when the derived on-sale check passes (mode live, live config payment path chosen, account live service available). A sandbox-mode project unarchives without live capacity and checks the sandbox limit; a live-mode project without an active plan and enough available live services stays archived and writes nothing.
- **Service-plan webhook invalid, duplicate or out of order:** an unsigned or wrongly signed webhook is refused and changes nothing; a duplicate or older out-of-order event is an idempotent no-op; a browser return never grants or restores capacity. Reverted means subscription status, tier, blocks, period and project modes are unchanged.
- **Service-plan checkout, change, promotion or demotion fails:** a failed checkout grants no capacity; a failed plan change leaves the current tier; a refused promotion writes nothing and leaves the project sandbox; a refused demotion writes nothing and leaves the project live with its live services; two promotions or service creates racing for the last live service commit exactly one winner; no project stores a paid flag.
- **Service-plan renewal fails:** the account stays `past_due` for 7 days and live services keep serving. If it is still unpaid after day 7, the account is restricted: capacity falls back to Free (0 live services, 1 sandbox project), live services stop new sales, extra sandbox projects are locked read-only, no new live service is available, and no data is deleted. Existing buyers keep access until their entitlement expires. A verified signed Paddle payment restores `active` status, tier capacity and sandbox capacity without an operator override.
- **Paddle outage:** existing live services keep serving and existing buyers keep access; new service-plan checkouts, plan changes and promotions wait. A billing outage never cuts live services at once.
- **Resource mis-parented:** duplicate it into the right project; live orders keep the project recorded on their snapshot.
- **Project backfill migration fails:** the migration transaction rolls back; no resource is left with a partial project link.
- **Creator availability endpoint unavailable or invalid:** the public item keeps its saved display metadata and shows `available: false` with reason `the seller's service is not answering` (or the creator's reason when explicitly false). The reason is shown to the buyer; one warning is logged. Public checkout still starts an order with its 30-minute payment window. Direct sale ticket mint and redeem make no creator call and succeed regardless of creator reachability.
- **Abandoned checkout:** after 30 minutes the order's payment window closes; the 30-second sweep marks it `expired` (`payment_status` stays `pending`) and writes one `payment_window_closed` audit row. No creator call, alert or stock release happens. No payment or claim is inferred.
- **Payment arrives after the payment window closes:** a paid notice at or after `payment_due_at`, or on an `expired` order, answers `409 the payment window has closed` and changes nothing. The buyer can buy again; the creator resolves the payment with the provider directly. The platform records no resolution and does not initiate refunds in V1 (N5).
- **Legacy reservation confirmation times out after payment:** only orders already in `pending_confirmation` keep this path. Retain payment as paid and fulfillment `pending_confirmation`. Retry with the same confirmation key using capped backoff; issue no claim. If still pending after 15 minutes, record one alert, notify the platform operator on the operator alert webhook, and show the alert in the creator dashboard, then keep retrying without a deadline. A timeout alone never sets `resolution_required` or permits a support override. Only a definitive idempotent creator confirmation permits claim issuance.
- **Lost purchase handle:** for 30 days after checkout, a buyer who supplied an email may request a one-time code. After code verification, they receive a short-lived recovery session, select one eligible order, and receive a fresh 30-day handle for that order's status, unredeemed claim or active entitlement's use link. A buyer who supplied no email must retain the handle or claim code; otherwise, contact creator support. After email deletion at day 30, automated recovery is unavailable; support must independently verify payment in the provider dashboard before helping recover an unredeemed claim. Once the entitlement is revoked or expired, the flow does not list the order and does not show the use link.
- **Payment confirmed, issue fails:** retry the issue job. Idempotent on the order id. The buyer sees a pending-delivery message.
- **Platform outage:** **fail-closed** for billable calls and new checkout. Cached read decisions may last up to 30 seconds. This is documented to creators.
- **Paid notice refused or late:** a wrong key, another tenant's order, an expired order or a notice at or after `payment_due_at` changes nothing and answers 4xx; a late or expired notice says `the payment window has closed`. A duplicate on a paid order returns `duplicate` and the same claim. Reverted means the notice state and claim are unchanged.
- **Creator's service does not send the notice:** the order stays pending until `payment_due_at`; the dashboard lists it with a resend control only while awaiting payment, then the sweep marks it expired. No claim is issued. The creator resolves any late payment with the provider.
- **Coupon invalid or exhausted at checkout:** refuse with a generic message, create no order or reservation, and call no provider. A coupon reservation is released when the checkout session expires, whether it ended at the creator's hosted checkout or a platform checkout.
- **Payment amount or currency differs from the order snapshot:** accept the paid notice, record the reported actual paid amount and currency on the order, leave the snapshot unchanged, and continue fulfillment and claim creation. Never reject the notice, withhold the claim, or adjust the snapshot from a browser redirect or buyer message.
- **Provider unavailable after a claim was issued:** redemption and usage continue. The provider outage blocks only new payment verification; pending orders keep their 30-minute window and expire if unpaid.
- **Provider price link missing or stale:** refuse new checkout for the item before provider handoff. A link for an older Plan version never satisfies the current one. The creator service re-pulls the catalog and acknowledges the new price; no order, claim or payment state is created.
- **Ticket mint fails before commit:** no order or ticket is written; the creator retries with the same idempotency key. The mint makes no creator call, so creator reachability does not refuse it.
- **Ticket spend fails before commit:** nothing is spent; the link stays live and the buyer can retry. The spend writes the ticket state and the entitlement or claim in one transaction.
- **Ticket spend commits but the response is lost:** the link is spent and a retry is refused. The spend creates or extends the order's purchase handle and sets it in the `hb_purchase` cookie list, so a buyer who holds the handle can retrieve the use link while the entitlement is active or the unredeemed claim code through purchase status; the access secret or claim code is returned once in the lost response, and the platform never re-displays the access secret itself.
- **Ticket link lost or expired unspent:** not recoverable. There is no cancel or reissue path; the creator must keep the link.
- **Creator's service unreachable at mint, redeem, claim code or integration link:** each succeeds for a valid active item and ticket and makes no creator reserve, confirm, availability or probe call; only the offer page availability check fails closed with `the seller's service is not answering`.
- **Two openers race:** exactly one spend commits; the other is refused. A database constraint is the arbiter, not a read-then-write check.
- **Offer page availability check fails:** the offer page shows unavailable with `the seller's service is not answering`; ticket mint, redeem, claim code and integration link make no creator call and still succeed for a valid active item and ticket.
- **Direct sale after project archive:** an already-minted ticket stays spendable; new mints are refused.
- **Worst failure:** overspend. It breaks the one promise R2 makes. Prevent it with atomic holds; prove it with AC-4.

## Security & compliance

- Access secrets and API keys stored hashed or encrypted. The access secret is stored as a hash for usage checks and an encrypted copy for purchase-page re-display while active; revocation purges both. Secrets are never logged, never in server URLs, with one deliberate use-link exception: a paid buyer's use link carries the access secret in the `hb_use` query parameter of the creator's service URL, `<service_url>?hb_use=<secret>` or `&hb_use=<secret>` when the service URL already has a query, because the creator's server must receive it to validate the purchase with the Usage API. The platform never logs the code or query and never puts it in an outbound server URL; its request logs record route patterns, not query strings. The creator service reads `hb_use` on the buyer request and must not log it, echo it in HTML, send it to analytics, or copy it into another URL or redirect; the code reaches the Usage API only in the JSON body of `hold` from the server.
- Only the platform operator revokes an entitlement, through an audited operator route that sets the revocation time and purges the secret hash and encrypted copy.
- A creator endpoint's bearer token is write-only: accepted on save, never returned by any read, encrypted at rest with `COMMERCE_ENCRYPTION_KEY`, and never logged. The reachability read is the only place the platform uses it outside a checkout.
- Every provider account for creator sales belongs to the creator. For creator sales the platform saves nothing about a provider: no notification secret, no API key, no read key, no credential. It holds no creator-sale provider account of its own and never stores a creator-sale provider write key. For Hummingbird's own service charge, the platform holds its own Paddle account, stores only the creator account's Paddle subscription id, status, tier, Studio extra blocks, period and pending change data, keeps its Paddle API key and webhook secret in the platform secret store, and never logs them or stores card data.
- The service-plan webhook is authenticated by Paddle's signature over the raw request body using the platform webhook secret; an unsigned or wrongly signed webhook is refused and changes nothing. Subscription state changes are idempotent on subscription id and event order, and a browser return is never payment proof. Service-plan reads, checkout, project promotion and project demotion derive the creator from the verified session or API key, never a caller-supplied creator id; another creator's plan or project answers 404. Promoting a project checks the account's active plan and available live-service capacity on the server and stores no per-project paid flag; demoting a project checks the sandbox project limit on the server, frees its live services and keeps configs separate. Every service-plan change, promotion, demotion, restriction and restore is audited. Every request to a creator service carries the mode and active mode params, and a creator service URL override is HTTPS without credentials.
- A sandbox or not-on-sale project never sells: its public item view answers unavailable, and checkout, ticket mint and claim-code calls are refused with the derived on-sale reason. Restricting a plan never purges existing buyer entitlements or data; existing buyers keep access until their entitlement expires.
- Provider `custom_data.creator_id`, `custom_data.order_id` and any browser-supplied transaction id are not trusted. A paid notice derives the tenant from the creator session or API key, matches the order key hash and pending state, records the reported amount and currency as the order's actual paid amount and currency, and records its actor and time. A return-URL transaction id and a browser redirect are lookup hints, never proof.
- The platform cannot see the money on a creator-owned account. An authenticated creator can mark their own order paid without money; that is their own risk, and every notice is recorded. A buyer cannot mark an order paid: the notice route needs the creator credential, and the key is bound to one order.
- Coupon codes are rate-limited by IP and code at checkout. They are not payment secrets, but they are never logged with card or transaction data.
- A provider price link is tenant-scoped and validated against the item, provider and current Plan version. The provider price id is an identifier, not a secret, and never substitutes for a verified payment.
- A ticket link is a bearer secret. The mint route derives the tenant from the verified creator session or API key, never a caller-supplied tenant; another creator's item answers 404. The token is high-entropy, single-use, stored hashed or derived from a persisted nonce, `no-store`, never logged, and dead after one spend. The public ticket route is rate-limited and answers the same generic refusal for an unknown, expired or spent token. The page sets `Referrer-Policy: no-referrer` and exchanges the token immediately.
- An item integration link is a bearer capability scoped to one item's claim-code path, not a creator key. Its random token is shown once in the create response and stored only as a SHA-256 hash; no list, audit row or log returns the token or link. The public route derives the creator, project and item from the token alone, requires no API key, accepts no caller-supplied tenant, project or item id, is rate-limited to 60 requests per minute per IP, carries `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, never logs the token, and answers the same generic not-found response for an unknown, malformed or revoked token. A revoke takes effect at the next call.
- An external payment code (`payment_code`) is the creator's reference for money received outside the platform, not payment proof and not a secret. It is validated as 1–128 printable ASCII characters, stored with the direct sale order and ticket, and is never used as an idempotency key.
- A direct sale ticket records the creator's attestation with actor and time; the platform never claims a provider processed the payment and never verifies a direct sale amount. The creator bears the risk, as with a paid notice.
- A project is an ownership and view boundary, not a sign-in boundary. The creator tenant still comes only from the verified session or API key; every project-scoped query carries both ids. A sellable item may name only an endpoint and Plan version in its own project.
- Claim redemption rate-limited per code, per IP and per creator. A code locks after 10 failed attempts.
- Creator dashboard sign-in uses managed OIDC or GitHub OAuth 2.0. Only a provider-verified email that keys an operator-provisioned creator grants creator access; issuer and subject are recorded as the login identity behind that account. An unverified or missing email is refused, and so is an already-linked identity that presents a different verified email. The browser session and server API keys are separate credentials.
- Recovery requests return the same public response whether or not an email/order match exists. The recovery code expires after 15 minutes, is single-use, stored hashed, and limited to five attempts. Rate-limit by IP and keyed email hash. Handles and codes never appear in URLs or logs. Three deliberate exceptions carry a secret in a link: the ticket link, whose single-use token is exchanged immediately, never logged, and dead after one spend; an item integration link, whose revocable token is shown once, scoped to one item's claim-code route, never logged and stored hashed; and a paid buyer's use link, whose access secret is the `hb_use` query parameter `<service_url>?hb_use=<secret>` (or `&hb_use=<secret>` when the service URL already has a query) so the creator's server receives and validates it, never logged by the platform, never placed in an outbound server URL, and never logged, echoed, or redirected by the creator service.
- A paid notice authenticated by the creator credential and the order's checkout key marks an order paid.
- Card data never touches the platform. Checkout is provider-hosted, including the platform Paddle checkout for the service plan. PCI scope stays at SAQ A.
- Buyer email is collected only when the buyer chooses to provide it at checkout. Use it only for purchase recovery. Delete it no later than 30 days after checkout. A buyer may recover an unredeemed claim through creator support after email deletion only after support verifies payment in the provider dashboard.
- The creator notification email is collected only from the signed-in, operator-linked creator. Store it encrypted at rest. Use it only for creator account notices. Delete it when the creator clears it or the tenant is removed. No order alert uses it.
- PIPL: applies if mainland buyers are served. Parked as a legal item (see §7).
- No other compliance regime is claimed. No SOC 2, no PCI beyond SAQ A.

## Verification plan

**Running the map:** `pnpm check` runs every unit, route and component test, including the browser smoke tests in `apps/dashboard/src/dashboard.visual.test.ts` and `apps/buyer/src/buyer.visual.test.ts`. Those tests need a Chromium: a system Chrome, a Playwright-downloaded Chromium, or the executable named in `DASHBOARD_TEST_CHROMIUM` or `BUYER_TEST_CHROMIUM`; they fail rather than skip when none is found. The `*.integration.test.ts` files in `packages/db/src/` need `DATABASE_URL` and run with `pnpm --filter @hummingbird/db test:integration`.

### Acceptance-criteria test map

Each row names the test that verifies the criterion. `file › test` pairs are ordered as listed.

| Criterion | Verification                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ac-1`    | `packages/db/src/commerce.integration.test.ts` › `issues one claim when the same paid notice arrives three times`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `ac-2`    | `packages/db/src/commerce.integration.test.ts` › `refuses a second redemption and keeps one entitlement`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ac-3`    | `packages/db/src/commerce.integration.test.ts` › `creates exactly one entitlement under concurrent redemption` (50 parallel redemptions of one code)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `ac-4`    | `packages/db/src/ledger.integration.test.ts` › `does not overspend under 100 concurrent two-unit authorizations` (100 parallel holds)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `ac-5`    | `packages/db/src/ledger.integration.test.ts` › `settles partial usage and replays the result` (asserts entries hold 10, settle 6, release 4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `ac-6`    | `packages/db/src/ledger.integration.test.ts` › `releases a hold and returns the full amount once`; `packages/db/src/ledger.integration.test.ts` › `sweeps expired holds without a later entitlement request`; `packages/db/src/ledger.integration.test.ts` › `expires a hold on a late release attempt and keeps the expiry`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `ac-7`    | `packages/db/src/ledger.integration.test.ts` › `replays settle five times without deducting twice`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `ac-8`    | `packages/db/src/ledger.integration.test.ts` › `denies authorization for expired and revoked entitlements`; `packages/db/src/ledger.integration.test.ts` › `denies an authorize whose access secret does not match`; `packages/db/src/ledger.integration.test.ts` › `releases a hold authorized before revocation and returns its units`; `packages/db/src/ledger.integration.test.ts` › `revokes an entitlement, purges the secret and leaves open holds settlable`; `apps/usage-api/src/server.test.ts` › `rejects a hold without the access secret`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `ac-9`    | `packages/application/src/index.test.ts` › `passes the operation check and holds the requested units`; `packages/db/src/ledger.integration.test.ts` › `holds the requested units rather than the plan cost`; `packages/db/src/operations.integration.test.ts` › `returns the operation cost of the purchased plan version`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `ac-10`   | `packages/db/src/ledger.integration.test.ts` › `allows exactly the budget boundary and denies the next unit`; `packages/db/src/ledger.integration.test.ts` › `allows an exact one-unit request and denies a two-unit request`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `ac-11`   | `packages/application/src/commerce.test.ts` › `records actor, time, before and after for each state change`; `packages/db/src/ledger.integration.test.ts` › `records audit actor and state values and rejects mutation`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `ac-12`   | `packages/db/src/offers.integration.test.ts` › `freezes the provider after the first order`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `ac-13`   | `packages/application/src/commerce.test.ts` › `serves saved display metadata and checks creator availability on each offer load`; `apps/creator-api/src/publish.integration.test.ts` › `publishes stored display metadata without calling the creator`; `apps/creator-api/src/publish.integration.test.ts` › `asks the creator for availability on each public page load`; `packages/db/src/commerce.integration.test.ts` › `serves the saved display metadata without a creator fetch` |
| `ac-14`   | `packages/application/src/commerce.test.ts` › `shows the reason the creator returned when availability is false`; `packages/application/src/commerce.test.ts` › `uses the not-answering reason when availability has no reason`; `packages/application/src/commerce.test.ts` › `treats an availability transport failure as not available and still allows checkout`; `packages/application/src/commerce.test.ts` › `starts checkout even when availability reports the service unavailable`; `apps/creator-api/src/publish.integration.test.ts` › `shows the offer unavailable and warns once when availability returns 500` and › `shows the offer unavailable and warns once when availability times out` |
| `ac-15`   | `packages/providers/src/creator-contract-check.test.ts` › `passes an endpoint that answers availability and its probe`; `packages/providers/src/creator-contract-check.test.ts` › `fails an endpoint that breaks the availability contract`; `packages/db/src/commerce.integration.test.ts` › `serializes duplicate checkout creation and returns the saved idempotent record` |
| `ac-16`   | `packages/db/src/commerce.integration.test.ts` › `records one paid notice and issues one claim atomically` (ten duplicate payment recordings); `packages/db/src/commerce.integration.test.ts` › `answers duplicate for a repeated paid notice and keeps the first claim`; `packages/application/src/commerce.test.ts` › `answers duplicate when the paid notice was already recorded and sends no email` |
| `ac-17`   | `packages/db/src/commerce.integration.test.ts` › `refuses a paid notice at or after payment_due_at without changing the order`; `packages/db/src/commerce.integration.test.ts` › `closes due unpaid platform orders and records one audit row`; `packages/application/src/commerce.test.ts` › `maps a late refusal to conflict`; `packages/application/src/commerce.test.ts` › `expires due unpaid orders through the store in bounded batches` |
| `ac-18`   | `packages/db/src/commerce.integration.test.ts` › `keeps the order snapshot after the source plan and metadata change`; `packages/application/src/reads.test.ts` › `maps the stored order snapshot to the view`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `ac-19`   | `packages/application/src/session.test.ts` › `reports a verified identity without a provisioned tenant`; `packages/application/src/session.test.ts` › `re-checks the mapping on every session read`; `apps/creator-api/src/server.test.ts` › `denies a user without a provisioned creator tenant`; `apps/creator-api/src/server.test.ts` › `sets a session cookie and redirects to the dashboard`; `apps/creator-api/src/server.test.ts` › `returns one order and hides another tenant order`; `packages/db/src/offers.integration.test.ts` › `allows only one of two concurrent provisioning attempts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `ac-20`   | `packages/db/src/commerce.integration.test.ts` › `stores the recovery email encrypted and finds unpaid-free orders by hash`; `packages/db/src/commerce.integration.test.ts` › `consumes a recovery code once and limits wrong attempts`; `packages/db/src/commerce.integration.test.ts` › `expires a recovery code after fifteen minutes`; `packages/db/src/commerce.integration.test.ts` › `rate-limits an address that keeps trying`; `packages/db/src/commerce.integration.test.ts` › `binds a recovery session to the captured orders and issues a fresh handle`; `packages/db/src/commerce.integration.test.ts` › `purges recovery email and expired recovery state at the deadline`; `packages/application/src/commerce.test.ts` › `sends nothing when no order matches the email`; `packages/application/src/commerce.test.ts` › `stays generic when the recovery request is rate limited`; `packages/application/src/commerce.test.ts` › `refuses a handle for an order outside the session`; `packages/application/src/commerce.test.ts` › `refuses an unknown order, an unpaid order, and a redeemed claim` (support handle recovery) |
| `ac-21`   | `packages/db/src/commerce.integration.test.ts` › `alerts once at fifteen minutes after payment and keeps retrying without a claim`; `apps/creator-api/src/alerts.test.ts` › `posts the alert as JSON to the configured URL`; `packages/db/src/reads.integration.test.ts` › `lists alerts newest first, scoped to the tenant, with delivery state`; `apps/creator-api/src/server.test.ts` › `lists the authenticated creator alerts newest first`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `ac-22`   | `apps/buyer/src/pages/BuyPage.test.tsx` › `is collapsed by default and shows the approved recovery-only text`; `apps/dashboard/src/api.test.ts` › `omits the recovery email from checkout when the buyer leaves it blank`; `packages/application/src/commerce.test.ts` › `does not email a claim when the buyer left no address`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `ac-23`   | `packages/application/src/notifications.test.ts` › `stores the address encrypted and never returns it in full`; `packages/application/src/notifications.test.ts` › `clears the address when the creator sets null`; `packages/db/src/reads.integration.test.ts` › `stores the notification email encrypted and clears it with an audit row`; `apps/creator-api/src/server.test.ts` › `rejects a malformed notification email without storing it`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `ac-24`   | `packages/db/src/reads.integration.test.ts` › `lists alerts newest first, scoped to the tenant, with delivery state` (inserts a second creator's alert and asserts it is not returned); `apps/creator-api/src/server.test.ts` › `lists the authenticated creator alerts newest first`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ac-25`   | `apps/creator-api/src/server.test.ts` › `signs a provisioned GitHub identity in and scopes the session to its tenant` (keys the creator by the verified email and asserts the GitHub session reads only its linked tenant); `packages/providers/src/github.test.ts` › `exchanges a code and uses the numeric account id as the subject`; `packages/providers/src/github.test.ts` › `never uses the email as the subject`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `ac-26`   | `apps/creator-api/src/server.test.ts` › `signs a second provider in with the same verified email and denies a different email`; `apps/creator-api/src/server.test.ts` › `refuses a sign-in whose provider did not verify an email and logs no email`; `apps/creator-api/src/server.test.ts` › `denies a user without a provisioned creator tenant`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `ac-27`   | `apps/creator-api/src/server.test.ts` › `offers only the providers whose credentials are complete and refuses the rest` (builds the registry from an environment with a complete OIDC group and a half-set GitHub group, signs in through OIDC, asserts the GitHub paths answer 404, then asserts zero complete providers disables sign-in and `/auth/me`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `ac-28`   | `apps/creator-api/src/server.test.ts` › `signs in the same creator through either provider when the verified email matches` (provisions one creator email and signs in through every registered provider)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `ac-29`   | `apps/dashboard/src/dashboard.visual.test.ts` › `every dashboard page renders at 390 and 1280 px without console error or 5xx` (builds the dashboard, stubs the Creator API routes, and loads every page in Chromium at 390 px and 1280 px)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `ac-30`   | `apps/creator-api/src/server.test.ts` › `records the issuer and subject of an unprovisioned sign-in` (asserts the refusal redirect, no session cookie, and one warn line naming issuer, subject and provider id)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `ac-31`   | `apps/creator-api/src/server.test.ts` › `attaches a creator endpoint without SQL` (attaches a creator endpoint through the operator route, asserts the response carries no secret, then reserves through the real creator service)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `ac-32`   | `apps/creator-api/src/server.test.ts` › `refuses an unauthenticated attach, a plaintext endpoint and an unknown creator` (401 without the token, 400 for `http://`, and 404 for a non-UUID creator)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `ac-33`   | `scripts/stg.sh` › `up` passes `HB_ENV_FILE` to `scripts/stack.sh` and `down` stops the stack and clears the stale runtime env file (checked by hand; no unit test in V1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `ac-34`   | `apps/dashboard/src/dashboard.visual.test.ts` › `names the three first-run steps, their owners and their live state` (loads the empty cover at 390 px and 1280 px; asserts the three numbered steps in order, each owner and one state word, the two operator routes in prose, no token or key and no `/v1/operator` request, the ink rule between steps, blue confined to at most four annotations, the AA token pairs, rest/hover/focus-visible/active, no checklist chrome or disabled form, and the plan and item tab links)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `ac-35`   | `apps/dashboard/src/dashboard.visual.test.ts` › `shows the first-run block only while plans, items and orders are empty` (asserts the block with every read empty; one item, one plan or one order retires it; one endpoint read reads `ready` while the rest read `open`; a delayed read reads `reading`; a failed read reads `unknown` with one red line)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ac-36`   | `apps/dashboard/src/dashboard.visual.test.ts` › `every place and Setup page renders at 390 and 1280 px without console error or 5xx` (draws every Setup page at 390 px and 1280 px)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ac-38`   | `apps/creator-api/src/server.test.ts` › `lists claims with state and budget, never the code, and hides another tenant claim`; `packages/db/src/reads.integration.test.ts` › `lists claims with one state word and the ledger budget, never the code` (all four states, newest first, 34/100 from a settlement and an open hold, another tenant's claim absent, the ciphertext never selected)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `ac-39`   | `apps/creator-api/src/server.test.ts` › `reveals the code once, writes one audit row, and the list never contains it`; `packages/db/src/reads.integration.test.ts` › `lists claims with one state word and the ledger budget, never the code` (the audit row names the claim and the creator, and neither it nor the list carries the code)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `ac-40`   | `packages/db/src/offers.integration.test.ts` › `records the previous values of exactly the columns an item update changed` (repoints the item and changes one product reference while resending the unchanged provider; asserts one `item_updated` row with only the old plan version and old product reference in `before_state`, and the requested changes in `after_state`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `ac-41`   | `packages/db/src/offers.integration.test.ts` › `repoints an item across the project and refuses a version outside it` (repoints to another plan's current version in the same project, asserts one `item_updated` audit row, then asserts the two refusals name the other project and the other creator); `apps/dashboard/src/dashboard.visual.test.ts` › `repoints an item from the editor through a confirmed plan version change` (asserts the select lists the item's versions newest first with price and quota, the confirmation spells price `20.00 USD -> 35.00 USD` and quota `100 -> 250`, notes open checkouts keep their price and the provider price acknowledgement, and one save sends one update), › `creates an offer on an existing plan without creating a plan` (picks an existing plan whose option shows name, version, price, quota and current, asserts one `POST /v1/items` naming that plan version and no `/v1/offers` write), › `creates a new plan and its item through one offer write` (asserts the plan source defaults to new and one `POST /v1/offers` carries the plan and item), › `lists another plan in the item editor and saves the switch` (asserts the picker groups every project plan by name, selects another plan's version, shows the provider price note and one confirmed save sends the new version) |
| `ac-42`   | `apps/creator-api/src/publish.integration.test.ts` › `shows the offer unavailable and warns once when availability returns 500` and › `shows the offer unavailable and warns once when availability times out` (publishes and asserts the public item keeps its saved name, description and image with `available: false` and `the seller's service is not answering`, logging one warning); `apps/creator-api/src/publish.integration.test.ts` › `publishes stored display metadata without calling the creator`; `packages/providers/src/creator-http.test.ts` › `rejects malformed availability`; `packages/db/src/commerce.integration.test.ts` › `serves the saved display metadata without a creator fetch` |
| `ac-43`   | `apps/dashboard/src/dashboard.visual.test.ts` › `fills every entitlement row from one list read and asks for no balance` (loads three entitlements at 1280 px and 390 px, asserts the five drawn columns, every row's masked buyer, item, `34 / 100 · 60 left` and state word, the list path and no per-row `/v1/entitlements/:id` or `/balance` request, no `@` in the page, and the phone row with no sideways scroll)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ac-44`   | `apps/dashboard/src/dashboard.visual.test.ts` › `keeps spent rows red with the word and sums the footer from the rows` (asserts the spent row's bar and its one red text mark are red with the word `spent` and no green background, every other row's bar is green with no red, the footer reads `Across 4 entitlements`, `141 / 325 spent` and `43%`, and the footer is absent for an empty read; a failed read shows one error banner and no rows)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ac-45`   | `packages/db/src/offers.integration.test.ts` › `makes a new plan version current and supersedes exactly one`; `apps/creator-api/src/server.test.ts` › `records the version a new plan version superseded` (one current version per plan, the replaced version unedited and still readable, one audit row naming both)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ac-46`   | `packages/db/src/offers.integration.test.ts` › `rolls a plan back to an older version without editing versions or items` (the pointer moves, both audit refs are named, no `plan_version` row changes, the item still holds its version)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ac-47`   | `apps/dashboard/src/dashboard.visual.test.ts` › `shows each plan once with its current version and its history behind it` (one row per plan at 390 px and 1280 px, the current version's price, quota and item count, the history marking current and per-version item counts, no peer row from another plan)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `ac-48`   | `packages/db/src/offers.integration.test.ts` › `refuses a rollback to the current, an unknown or another creator's version`; `apps/creator-api/src/server.test.ts` › `refuses a rollback to the current version with a named reason` (three named refusals, no audit row, the current version unchanged, one message on the page)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

Every criterion through `ac-48` has at least one row in this map. `ac-49` through `ac-134` name their tests in the `check` block beside each criterion; every declared title runs in the suite it names.
These sub-assertions have none, and why:

- `ac-1` — "one claimable unit": the platform has no separate inventory table. The unit is the claim row written with the paid notice. The test delivers the same paid notice three times and asserts one order, one claim code, and one claim row.
- `ac-20` — "after day 30 automated email recovery is unavailable": the deletion test proves the email and its hash are cleared and a challenge after the deadline returns `missing`. No test states the unavailability separately; it follows from the deleted hash.
- `ac-21` — "visible in the creator dashboard": the alert read is tested in the route and the store. The dashboard Alerts page has no component test; `ac-29` proves the page renders with its data, and the route and store tests prove the data and its tenant scope.
- `ac-22` — "claim display still works without email": the component test covers the collapsed disclosure and its text, and the no-email path is tested for checkout and for claim email. Claim display does not depend on the email field, so there is no separate test.
- `ac-23` — "order alerts do not use it" and "deleted when the creator tenant is removed": no test. The notification email is read only by the settings route and no order-alert path touches it. The ciphertext is a column on the creator row, so deleting the tenant deletes it.
- `ac-27` — "the dashboard renders its buttons from the API": the declared server test proves the option list. `apps/dashboard/src/signin.test.tsx` › `renders one button per provider the API reports` covers the rendering rule outside the declared check.
- `ac-28` — "never the route code": no test can prove the absence of a future branch. The routes are generated in `apps/creator-api/src/server.ts` from the enabled registry entries, and the ac-27 test shows an incomplete entry registers no route.

### Other checks

- **Latency, availability:** load test at 2× expected peak. Synthetic probe every minute in staging and production.
- **Provider handoff:** manual sandbox run of the creator-hosted checkout page for each provider before launch.
- **REQ-P1, REQ-P3:** manual check of the dashboard. Two sellable items with two providers; fee shown in dollars; suggestion ordering matches the fee table.
- **Dashboard:** manual check that an order and its entitlement are visible. `ac-29` proves every page renders at both widths; it does not judge whether the data is right.
- **Ticket path:** covered by the `check` blocks beside `ac-86` through `ac-96`: a mint and its repeated key, the refused mint, direct redeem, code generation, the creator-issued code, the two-opener race, the 30-day expiry boundary with a fresh mint after expiry, zero creator calls on the ticket path, the direct sale row, and the link security headers.
- **Service-plan path:** covered by the `check` blocks beside `ac-116` through `ac-122` and `ac-131` through `ac-134`: sandbox limits and sandbox refusal to sell, account-bound Paddle tier and block grant and webhook signature checks, plan change and proration, promotion live-service capacity checks and concurrency, two-way mode switching with freed live slots and `sandbox_limit`, the console view switch with no data change and view-filtered projects and orders, selected project reconciliation and empty views, 7-day lapse with existing buyer access and restore, tenant isolation/audit/no-credential-log checks, launch grace, live-service restriction with notifications and reverse-order restore, the `Project mode` label, mode badge and switch control, the selling-offer warning alarm and dialog with double confirmation, and the sales list current-mode filter. A manual sandbox run verifies the platform Paddle checkout, a plan change and a signed webhook before launch.

## 12 · Link contract

- Upstream: none. This is the root doc.
- Referrers: `README.md`, `docs/system-design.md`, `docs/architecture.md`, `design/design-system.md`, and dev tasks in this repo.
- The original draft was retired with the old design docs. `design/design-system.md` is the only design input; git history holds the draft.
