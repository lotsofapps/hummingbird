# V1 Specification --- Digital Product Distribution and Entitlement Platform

**Status:** Working draft\
**Version:** 1.0\
**Purpose:** Capture the current product and architecture decisions.
This is a design specification, not a final API contract.

## 1. Product summary

The platform helps creators turn services they already operate into
sellable digital products. Creators define products and inventory on the
platform, sell through supported purchase channels, and use the platform
to issue claim codes and manage entitlements.

The platform does **not** own the creator's service or customer login
system. The creator remains responsible for service delivery, user
accounts, login, user binding, and service-specific behavior.

### V1 principles

-   Creator and buyer identity systems are separate from the platform's
    entitlement system.
-   A purchase unit, a claim code, an access credential, and an
    entitlement are different objects.
-   Claim codes are redeemed once. The resulting access credential may
    be reused.
-   Creators configure product rules; the platform evaluates entitlement
    validity and usage.
-   Creator backends integrate through server-side API calls. No browser
    SDK is required for core access enforcement.
-   Device controls and device identification are deferred.
-   Keep provider integrations replaceable behind internal interfaces.

## 2. Core concepts

  -----------------------------------------------------------------------
  Concept                             Meaning
  ----------------------------------- -----------------------------------
  Creator                             Service owner using the platform

  Service                             Creator's web app, API, or headless
                                      service (including MCP-style
                                      service)

  Product/package                     Creator-defined offer, including
                                      validity and usage rules

  Inventory unit                      A sellable unit of a product

  Order                               A purchase transaction and its
                                      payment/fulfillment state

  Claim code                          One-time code used to redeem a
                                      purchased unit

  Claim                               Record of a code redemption attempt
                                      and outcome

  Entitlement                         Platform record of what a buyer can
                                      use and under what rules

  Access token/link                   Reusable secret credential that
                                      points to an entitlement

  Usage consumption                   A pre-operation request that checks
                                      permission and consumes quota
  -----------------------------------------------------------------------

**Important:** An access token is not itself the entitlement. The
entitlement record is authoritative; the token is a credential used to
identify it.

## 3. Abstract module design

``` text
Creator Portal / API
  ├─ Creator and service configuration
  ├─ Product/package management
  ├─ Inventory and purchase-link management
  └─ Orders, claims, and reporting

Purchase & Fulfillment
  ├─ Purchase link / order creation
  ├─ Payment status integration (where applicable)
  ├─ Inventory allocation
  └─ Fulfillment: issue claim code

Claim & Entitlement
  ├─ Claim-code validation and one-time redemption
  ├─ Claim-result recording
  ├─ Entitlement creation and lifecycle
  ├─ Access-token issuance / revocation
  └─ Validity and usage-policy evaluation

Usage API
  ├─ check_access (non-consuming permission check)
  └─ consume (pre-operation authorization and quota consumption)

Creator Integration
  ├─ Server-side token validation
  ├─ Creator's own login and user binding
  ├─ Service-specific claim handling
  └─ Service delivery (UI or headless)

Cross-cutting
  ├─ Authentication and authorization
  ├─ Idempotency and retry handling
  ├─ Audit logs and operational monitoring
  └─ Provider adapters / replaceability
```

## 4. System architecture

``` text
                    CREATOR
        ┌──────────────────────────┐
        │ Creator portal/backend  │
        │ Defines products/rules  │
        │ Manages sellable stock  │
        │ Creates purchase links  │
        └────────────┬─────────────┘
                     │ authenticated API
                     ▼
┌──────────────────────── OUR PLATFORM ──────────────────────────┐
│                                                             │
│  Purchase & Fulfillment ── Claim/Entitlement Service        │
│        │                         │                            │
│        ├─ Orders                 ├─ Claim codes               │
│        ├─ Payment status         ├─ Entitlements              │
│        └─ Inventory              └─ Access credentials        │
│                                      │                       │
│  Usage API: check_access / consume  │                       │
│  Notification & claim-result records│                       │
│  Data store, audit, security       │                       │
└──────────────────────────────────────┼─────────────────────────┘
                                       │ server-to-server API
                                       ▼
                         ┌──────────────────────────┐
                         │ CREATOR'S SERVICE      │
                         │ Validates access      │
                         │ Owns login/user map   │
                         │ Applies service rules  │
                         │ Delivers UI or API     │
                         └────────────┬─────────────┘
                                      │
                                      ▼
                                    BUYER
```

### Responsibility boundary

**Platform owns** - Creator-defined product configuration and
platform-side inventory records. - Order, payment/fulfillment state as
integrated. - One-time claim-code redemption. - Entitlement records,
access-token issuance, expiration and revocation. - Usage/quota policy
evaluation and atomic consumption. - Claim-result records and
notifications/query APIs.

**Creator owns** - Their service and service-specific business logic. -
User accounts, authentication, and user binding. - Whether a claim is
direct access, user-bound access, or another service-specific action. -
Enforcing platform access decisions before delivering protected service
operations.

The platform does not guarantee that a creator correctly enforces its
integration.

## 5. Sale and claim sequence

``` text
Creator         Platform          Buyer          Creator Service
   │                │               │                  │
   │ Define product │               │                  │
   │ + rules        │               │                  │
   ├───────────────► │               │                  │
   │ Create purchase link           │                  │
   ├───────────────► │               │                  │
   │                │ ◄───────────────┤ Open link         │
   │                │                │                  │
   │                │ ◄───────────────┤ Purchase          │
   │                │                │                  │
   │                │ Confirm payment/fulfillment       │
   │                │ Allocate unit; issue claim code  │
   │                ├───────────────► │ Deliver code      │
   │                │                │                  │
   │                │ ◄───────────────┤ Redeem code       │
   │                │ Validate and atomically consume   │
   │                │ code; create entitlement          │
   │                │ Issue reusable access credential │
   │                ├───────────────► │ Access link/token │
   │                │                │                  │
   │                │                ├─────────────────►│ Open service
   │                │                │                  │
   │                │ ◄────────────────────────────────┤ Validate token
   │                │ ────────────────────────────────► │ Access decision
   │                │                │                  │
   │                │                │                  │ Creator applies
   │                │                │                  │ its own login/
   │                │                │                  │ binding rules
   │                │                │                  │
   │                │ ◄────────────────────────────────┤ consume (before
   │                │ ────────────────────────────────► │ billable operation)
   │                │                │                  │
   │                │                │ ◄─────────────── │ Service delivered
```

### Sequence notes

1.  A creator configures a product/package and its rules on the
    platform.
2.  A purchase link is created. It may be creator-generated through the
    portal/API.
3.  Payment and fulfillment are recorded. A paid order must not issue
    duplicate units when payment notifications retry.
4.  Each sellable unit has a claim code. A claim code is redeemed at
    most once.
5.  Successful redemption creates an entitlement and a reusable access
    credential/link.
6.  The creator's backend validates the credential with the platform
    before granting protected access.
7.  The creator may require login and bind the entitlement to its own
    user, or may provide a no-login experience. The platform does not
    manage that user binding.
8.  For quota-consuming operations, the creator calls `consume` before
    executing the operation.

## 6. Claim code and access credential

### Claim code

-   Represents redemption of a purchased unit.
-   One-time use; concurrent redemption attempts must not create
    multiple entitlements.
-   Must be unpredictable.
-   Redeeming it creates/activates the entitlement and produces an
    access credential.

### Access credential / claim link

-   Reusable for access; it is not the one-time claim code.
-   Issued by the platform and associated with an entitlement.
-   For V1, use an opaque, high-entropy random secret rather than
    requiring JWT.
-   Creator backend sends the secret to the platform for validation over
    HTTPS, authenticated with creator server credentials.
-   Store a hash of the secret where practical; support expiry and
    revocation.
-   Treat it as a bearer credential: possession may grant access. Do not
    log it or expose it unnecessarily.
-   Device limits and anti-sharing controls are deferred.

## 7. Product rules and entitlement behavior

Creator-configured rules may include: - Validity duration or
expiration. - Usage quota and consumption cost/rule. - Whether access is
time-based, usage-based, or combined.

The platform evaluates configured rules consistently.

For time-based access, the creator configures when the clock starts
(purchase, claim, or first use). This exact choice/default remains to be
finalized.

For combined access, access ends when an applicable validity or usage
limit is exhausted.

## 8. API responsibilities (conceptual, not final schemas)

### `check_access`

-   Non-consuming check of token/entitlement validity.
-   Returns an access decision and relevant state.
-   Does not deduct quota.

### `consume`

-   Called before a billable operation.
-   Validates entitlement and policy.
-   Checks quota and consumes it atomically when applicable.
-   Returns whether the operation was accepted and updated access state.
-   Time-based unlimited products may authorize without deducting a
    usage unit.
-   Request parameters must not let a creator or client understate the
    configured cost.

### Creator authentication

Creator-to-platform API calls use server-side credentials, separate from
the buyer's access credential.

### Retry and consistency requirements

-   Claim redemption must be atomic and idempotent.
-   `consume` needs an idempotency key so a network retry does not
    charge twice.
-   If `consume` succeeds but the creator's operation fails, V1 needs a
    defined policy for refunds/compensation; this remains open.
-   Payment callbacks, claim callbacks, and notifications must tolerate
    duplicate delivery.

## 9. Purchase links and user references

A creator may need to initiate repeat purchases for an existing service
user. A creator-generated purchase link may carry a service-scoped user
reference, but: - The reference must be created or signed by the creator
backend, not trusted as an arbitrary buyer-editable `user_id`. - The
platform should treat it as opaque creator-owned data. - It is distinct
from the claim code and access credential. - Its lifecycle, product
selection, purchase recipient semantics, and whether links can be reused
remain to be specified.

## 10. V1 exclusions

-   Device identification, device limits, and device-based sharing
    controls.
-   Platform-managed creator-service user accounts or login.
-   Mandatory browser SDK.
-   JWT as a required access-token format.
-   Traffic proxying/gateway for all creator service requests.
-   Usage batch allocation unless workload evidence justifies it.

## 11. Open decisions before implementation

1.  **Purchase-link recipient semantics:** Is a user-specific purchase
    link for self-purchase, gifting to another person, or both?
2.  **Purchase-link contents:** Does it lock a specific product/package
    or let the buyer choose?
3.  **Payment model:** Which channels/providers confirm payment and
    fulfillment in the first release?
4.  **Claim outcome:** Is the creator's claim operation synchronous, or
    can it be pending/asynchronous (e.g. recharge processing)?
5.  **Validity start:** Purchase, claim, or first use; and what is the
    default?
6.  **Failed operation after `consume`:** Refund, compensating consume,
    or no refund?
7.  **No-login link handling:** How is the access credential delivered
    and exchanged for a creator-side session, especially for headless
    clients?
8.  **Usage units:** Is V1 one unit per `consume` call, or does it allow
    quantity/cost parameters validated against creator configuration?
9.  **Creator integration contract:** Exact token-validation response,
    claim-result callback/query, and webhook retry rules.

## 12. Acceptance criteria for the core flow

-   A creator can configure a product and its validity/usage rules.
-   A purchase can fulfill one or more inventory units without duplicate
    fulfillment on retries.
-   Each unit's claim code can be redeemed only once, including under
    concurrent requests.
-   A successful claim creates one entitlement and one reusable access
    credential.
-   The creator can validate the access credential server-to-server.
-   Creator can handle login/binding internally without platform
    user-account integration.
-   `consume` checks permission and atomically deducts quota before a
    billable operation.
-   Expired or revoked entitlements are denied.
-   Device-control features are not required for V1.
-   State changes and failures are traceable for support and audit.

---

This draft is superseded by `../docs/spec.md`, which is the locked requirements contract.
Where they disagree, the spec wins.

---

`../docs/spec.md` and `../docs/system-design.md` cite this file as a referrer.
Where they disagree with this draft, they win.
