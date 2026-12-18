# The creator-side service, on its own

`apps/fake-creator` stands in for the creator's own service: the process that
answers availability checks and serves checkout. This directory deploys it as
one container under the compose project `creator-test`, so a person can start
it, mark it unavailable, make it slow, make availability fail and read its log
without the platform running.

It is not part of the platform stack: it is not in the root `compose.yaml`, it
is not in any platform image, and the platform reaches it only over the network
through the creator endpoint allowlist.

## Start and stop

The image is a flake output, built from the same workspace the platform builds:

```bash
# on a Linux host, or in a Linux container for the podman machine's architecture
nix build 'path:.#fake-creator-image'
podman load -i result
cp deploy/creator-test/.env.example deploy/creator-test/.env   # then edit
podman compose -f deploy/creator-test/compose.yaml up -d
```

`GET /health` answers 200 once the container is up. The creator face requires
the connection's endpoint secret as a bearer; the fault and report face
requires the server key:

```bash
curl -fsS http://127.0.0.1:4100/health
curl -fsS -H 'authorization: Bearer dev-server-key' http://127.0.0.1:4100/fake/report
curl -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4100/fake/report   # 401
curl -fsS -H 'authorization: Bearer dev-endpoint-secret' \
  -H 'content-type: application/json' -d '{}' \
  http://127.0.0.1:4100/v1/availability                                   # 200
```

The image is a Linux image. The flake declares the two Linux systems
(`aarch64-linux`, `x86_64-linux`) for container outputs, so build it on a Linux
host or in a Linux container and load that archive, for the architecture of the
podman machine that will run it. `scripts/stack.sh build` shows the builder
container the platform images use. The platform images in `docs/operations.md`
have the same property.

On macOS the published port is forwarded from the podman machine, so the host
sees it on `127.0.0.1:4100`; the podman machine must already be running. Inside
the container the service listens on `HOST=0.0.0.0`, which is what lets a
published port reach it; the service's own default is loopback, and `.env` can
change it. The port is published on every interface of the host, so change
`HUMMINGBIRD_SERVER_KEY` and `HUMMINGBIRD_ENDPOINT_SECRET` before anything but
a trusted network can reach it.

To stop it and remove the container:

```bash
podman compose -f deploy/creator-test/compose.yaml down
```

`stop` without `down` keeps the container and brings it back with `start`, which
is how you mark the creator side unavailable for a while.

After loading a new image for the same tag, run `down` before `up -d`: a
container that already exists keeps the image it was created from, so `up`
alone can leave the old build running.

## The faces

| face     | routes                                                                                                | when                                                              |
| -------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| creator  | `POST /v1/availability`                                                | always; bearer `HUMMINGBIRD_ENDPOINT_SECRET` required             |
| checkout | `GET /checkout`, `POST /checkout/pay`                                                                 | only when `PADDLE_NOTIFICATION_SECRET` and the server key are set |
| use      | `GET /use`, `POST /use/settle`, `POST /use/release`                                                  | only when `USAGE_BASE_URL` and the server key are set             |
| fault    | `POST /fake/fault`, `DELETE /fake/fault`, `GET /fake/report`                                          | always; bearer `HUMMINGBIRD_SERVER_KEY` required                  |
| health   | `GET /health`                                                                                         | always; no counters, no auth                                      |

The fault face is always served and requires the server key. The creator face
requires the connection's endpoint secret, which the platform generates and
sends on `POST /v1/availability`; it is separate from the server key. A wrong
or missing bearer answers 401 without saying whether a key is set, so a public
host exposes no way to arm a fault or read what the service saw. Outside
production the server key falls back to `dev-server-key` and the endpoint
secret to `dev-endpoint-secret`; in production an unset secret refuses the
calls it guards.

Arm one fault, then read what the service saw. A mode is consumed by the next
matching creator call. Modes are `slow`, `500` and `429`; `reset` clears
every armed fault.

```bash
curl -fsS -X POST http://127.0.0.1:4100/fake/fault \
  -H 'authorization: Bearer dev-server-key' \
  -H 'content-type: application/json' -d '{"mode":"slow","count":1}'
curl -fsS -H 'authorization: Bearer dev-server-key' http://127.0.0.1:4100/fake/report
curl -fsS -X DELETE http://127.0.0.1:4100/fake/fault \
  -H 'authorization: Bearer dev-server-key'
```

Every creator call writes one JSON line in the shape `docs/logging.md` states,
carrying the run id the platform sent and the answer it gave.

## The checkout face

A project's optional checkout URL hands every buyer in that project to the
creator's own checkout page. The fake serves one. `GET /checkout` renders the order from the handoff
link; `POST /checkout/pay` builds a Paddle `transaction.completed` notice and
signs it (HMAC-SHA256 over `<ts>:<raw body>`) with Paddle's notification secret.
The fake then verifies that notice, converts it with
`convertPaddleWebhook`, and posts the resulting paid notice to the chosen
platform at `/v1/orders/<order id>/paid-notice` with the server key. The
platform never receives a Paddle event. The fake chooses the platform:
`HUMMINGBIRD_PLATFORM=production|staging` names it, and an unset value uses the
local platform (`http://buyer.localhost:8080`). A Pay uses the handoff's
`platform_base_url` instead when its origin is the platform's own or one named
in `FAKE_ALLOWED_PLATFORM_ORIGINS`; the buyer then returns to that origin's
`/purchase`, where the purchase cookie lives. Any other origin is ignored, so a
crafted link cannot redirect the server key. No money moves.

Inside this compose container, `127.0.0.1` is the container itself. A local run
cannot take the paid notice, so Pay answers 502, "The platform could not be
reached". Run the fake on the host (`node apps/fake-creator/dist/index.js`) when
the platform runs on the host, or run it as production for staging. The client has
no production default: a production caller that names no platform throws instead
of posting to staging.

Set both values to serve the face, or leave either unset:

```
PADDLE_NOTIFICATION_SECRET=<the secret Paddle signs with>
HUMMINGBIRD_SERVER_KEY=<the creator's server key>
HUMMINGBIRD_PLATFORM=<development, staging or production; unset is development>
FAKE_ALLOWED_PLATFORM_ORIGINS=<extra handoff origins, comma separated>
```

With either of the first two values unset, both routes answer 404 like any
unknown route. The page carries no script and no external asset, never shows
either secret, and no log line carries a secret or the checkout key.

The project checkout URL must be HTTPS, so use this face through a tunnel or
on staging, not on a plain loopback address. To store it on the staging project,
run `scripts/stg-fixtures.mjs` with `FAKE_CHECKOUT_URL=https://<fake>/checkout`.

## The use face

A paid buyer's use link is `<service_url>?hb_use=<secret>`, or
`<service_url>&hb_use=<secret>` when the service URL already has a query. The
fake serves a small page at `/use`: its server reads `hb_use` from the buyer
request, verifies the secret through the Usage API at `USAGE_BASE_URL` with
`HUMMINGBIRD_SERVER_KEY`, shows the remaining quota, and lets the buyer settle
or release the hold. The operation named by `FAKE_USAGE_OPERATION` (default
`answer`) is charged. The server renders the result without echoing the code,
later page requests never include it, and the fake logs neither the secret nor
the link. A missing code answers 400; an invalid or revoked code shows the
Usage API refusal; exhausted quota shows a denied page. An item's Service URL
points at this page, `<fake>/use`; `scripts/stg-fixtures.mjs` sets that value
on its fixture item, and an item without a Service URL is refused at publish.

Set both values to serve the face, or leave either unset:

```
USAGE_BASE_URL=<the Usage API or the platform edge that proxies /v1/usage/*>
HUMMINGBIRD_SERVER_KEY=<the creator's server key>
FAKE_USAGE_OPERATION=<the plan operation to charge; unset is answer>
```

With either of the first two values unset, `/use` and its POST routes answer
404. A refused or exhausted secret shows the denial and hides the settle and
release controls. The browser test in `apps/fake-creator/src/use.browser.test.ts`
covers the flow.

## Point the platform at it

The platform must be allowed to call the exact origin over plain HTTP. The
allowlist entry is honoured only when `NODE_ENV` is exactly `development` or
`test`; in production mode the endpoint must be HTTPS.

This is a host-process path, not the container stack. Inside the platform's
containers `127.0.0.1` is the container itself, and the address that reaches
the host from a container falls in a private range, which the endpoint guard
refuses with or without an allowlist entry. Run the platform APIs on the host
(`scripts/smoke-local.sh` does exactly that) when the creator under test is this
fake.

```bash
NODE_ENV=development
CREATOR_ENDPOINT_ALLOWLIST=http://127.0.0.1:4100
```

Provision the creator endpoint. The endpoint URL is the fake's creator face,
and the bearer token is the container's `HUMMINGBIRD_ENDPOINT_SECRET`, the
connection's endpoint secret, not the server key. The command reads the
platform's `DATABASE_URL`, `COMMERCE_ENCRYPTION_KEY` and
`CREATOR_ENDPOINT_ALLOWLIST` like any other provisioning call:

```bash
CREATOR_BEARER_TOKEN=<the HUMMINGBIRD_ENDPOINT_SECRET in .env> \
  pnpm --filter @hummingbird/creator-api provision-connection \
  creator <creator-id> <actor-id> <project-id> http://127.0.0.1:4100
```

The command prints the connection id. The endpoint contract is
`POST <endpoint>/v1/availability`, which is why the URL is the fake's
origin. The unsafe-address guard still runs on every call, so a published
name that resolves to a loopback or private address is refused at checkout even
with the allowlist entry.

Set the project's live mode config to Provider checkout with this fake's
`/checkout` as the checkout URL; every offer in the live project uses it, for
example:

```bash
curl -fsS -X PUT http://127.0.0.1:3000/v1/projects/<project id>/config/live \
  -H "authorization: Bearer <creator key>" \
  -H 'content-type: application/json' \
  -d '{"service_url":null,"payment_paths":["provider_checkout"],"checkout_url":"https://<fake>/checkout","params":{}}'
```

The platform sends the buyer there and stores no provider credential. It never
receives a Paddle webhook; the fake verifies the notice and posts the paid
notice itself.

## Read the log

```bash
podman compose -f deploy/creator-test/compose.yaml logs -f fake-creator
podman compose -f deploy/creator-test/compose.yaml logs fake-creator | grep '<run-id>'
```

The container log is the operator log for this service: one JSON object per
line with `ts`, `level`, `service`, `event`, and `run_id` when the work belongs
to a buyer's run. The `json-file` driver caps it at 10 MB per file and keeps
five files, so it rotates on its own; ship it to durable storage if you need
the 14-day retention `docs/logging.md` states.

One creator call looks like this, with the identifiers of the run you started
(the service writes no `req_id`, and no line carries a request body):

```json
{
  "ts": "2026-11-20T05:56:00.000Z",
  "level": "info",
  "service": "fake-creator",
  "event": "creator.request",
  "run_id": "<run-id>",
  "route": "POST /v1/availability",
  "outcome": "ok"
}
```
