# Logging standard

One line, one JSON object, one event. The point is not that we log; the point is
that a question asked weeks later can be answered from the logs alone, across
every process, without guessing.

## 1 · The line

Every service writes the same shape. Nothing else is written to stdout.

| field     | required                               | meaning                                                                  |
| --------- | -------------------------------------- | ------------------------------------------------------------------------ |
| `ts`      | yes                                    | instant, RFC 3339 in UTC with milliseconds                               |
| `level`   | yes                                    | `debug`, `info`, `warn`, `error`                                         |
| `service` | yes                                    | `creator-api`, `usage-api`, `edge`, `jobs`, `fake-creator`, `fake-buyer` |
| `event`   | yes                                    | stable name from the catalogue, `subject.past_participle`                |
| `req_id`  | inside a request                       | one per inbound request, echoed on the response                          |
| `run_id`  | when the work belongs to a buyer's run | same value in every process that touches that run                        |
| `outcome` | when the event has one                 | `ok`, `paid`, `duplicate`, `refused`, `failed`, …                        |
| `cause`   | with `refused` and `failed`            | short reason, never a secret or an email                                 |
| `msg`     | no                                     | human fallback only; it is never the only field that carries meaning     |

Identifiers allowed in a line: `order_id`, `item_id`, `claim_id`,
`entitlement_id`, `hold_id`, `reservation_id`, `connection_id`,
`provider_session_id`, `ticket_id`, `operation`, `actor`.

```json
{
  "ts": "2026-11-19T16:16:01.296Z",
  "level": "info",
  "service": "creator-api",
  "event": "order.paid",
  "req_id": "req-e",
  "run_id": "fb-mwnr58rt-15c858",
  "order_id": "02235166-159d-4c68-8254-da80e142429c",
  "outcome": "paid"
}
```

Never written: claim codes, access secrets, API tokens, service secrets, provider
keys, webhook secrets, OIDC secrets, passwords, tokens, authorization headers,
buyer or recovery email addresses, ticket links or ticket tokens, and item
integration links or tokens. A ticket token appears only in the mint response
that created it; the platform stores its hash and never reads the token back
into a log, a read or an error. An integration-link token appears only in the
create response that made it; the platform stores only its hash, lists links by
id and dates without the token or link, and request logs record the route
pattern, never the token. A paid
buyer's use link carries the access secret in the `hb_use` query parameter
(`<service_url>?hb_use=<secret>`, or `&hb_use=<secret>` when the service URL
already has a query) because the creator's server must receive the code to
validate it with the Usage API. The platform never logs the query or puts the
code in an outbound server URL; its request logs record route patterns, not
URLs. The creator service must not log the request URL, the code, or a field
holding a use link, and must not echo or redirect the code. Two layers guard
the line, and they act differently on purpose:

- **The writer drops the field and keeps the event.** A caller who passes a
  claim code loses the field, never the story: `order.paid` is still logged.
  Refusing the whole line here would throw inside a purchase because of a log
  field.
- **The validator refuses the whole line.** `assertLogLine` is what a
  hand-built line goes through, and it refuses rather than drops, so nobody can
  assemble a line that carries a secret by bypassing the writer.

Four refusals plus one catalogue back this: the allowed-field set, the
secret-shaped field pattern, the email-shaped value pattern, the use-code value
pattern (`hb_use=` inside a string), and the event catalogue.

## 2 · Naming

`subject.past_participle` for something that happened, `subject.verb` only for a
request the platform makes.

```
order.paid            claim.redeemed        usage.authorized
checkout.handed_off                         checkout.started
entitlement.created   availability.check.failed   run.failed
```

A name is added to the catalogue in one place and used everywhere. A misspelled
name fails the build instead of creating a second, quieter vocabulary.

## 3 · Levels

- `info` — a state transition happened. The default, and the only level a
  successful run needs.
- `warn` — degraded but served: an availability check failed and the offer
  shows unavailable, a retried alert, a forwarded header with no trusted proxy.
- `error` — a request was refused or a step is impossible. One line, with
  `cause`.
- `debug` — development only; never enabled in production.

A refusal the caller caused is not an error of ours: it logs the step it belongs
to with `outcome: refused` and its `cause`, and the run carries no `run.failed`
line.

## 4 · One run, one id

A buyer's run gets an id at the edge. It is accepted from `X-Run-Id` when
present, generated when not, and echoed on the response. Every process that
touches that purchase writes the same value: the creator API, the usage API, the
creator-side service on its outbound call, the fake buyer in its journal.

```
buyer  ──X-Run-Id──> creator-api ──x-run-id──> creator service
                          │
                          ├──> usage-api
                          └──> run_event row + audit_log.correlation_id
```

So one grep answers "what happened to this purchase", in order, with no other
run's lines mixed in:

```bash
grep 'fb-mwnr58rt-15c858' var/runs/*.jsonl
scripts/stack.sh logs | grep 'fb-mwnr58rt-15c858'
```

## 5 · Kept, not printed

- Container logs: the `json-file` driver, **10 MB × 5 files per container**
  (`compose.yaml`). That is a bounded local buffer, not the 14-day operational
  policy: a redeployed container starts a new file and the old one goes with
  the old container. Ship the lines to durable storage to keep them 14 days.
- `run_event`: one row per money-path step, **400 days**
  (`RETENTION_RUN_EVENT_DAYS`, default 400). The row is written by the same call
  that writes the line, so it survives a restart, a redeploy or a lost host.
  It joins to `audit_log` by run id and to `orders` by `order_id`.
- `audit_log` and financial records: **7 years**, as the spec's retention rule
  says.
- A scheduled purge deletes only `run_event` rows past 400 days, and never a
  row a financial record references. `audit_log` and `orders` are not purged
  here.

One purchase, read across both stores:

```bash
# The durable steps, in the order the run met them.
psql "$DATABASE_URL" -c \
  "SELECT at, service, event, outcome, order_id, claim_id
     FROM run_event WHERE run_id = 'fb-mwnr58rt-15c858' ORDER BY id"

# The financial rows for the same run.
psql "$DATABASE_URL" -c \
  "SELECT occurred_at, action, entity_type, entity_id
     FROM audit_log WHERE correlation_id = 'fb-mwnr58rt-15c858'
     ORDER BY occurred_at"

# The live lines, if the container still has them.
scripts/stack.sh logs | grep 'fb-mwnr58rt-15c858'
```

A restart, a redeploy or a lost host must not lose the story of a purchase. The
container log is a cache; `run_event` is the record of the money path.

## 6 · Where to look

| question                            | where                                                                                                |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------- |
| what happened in this run, in order | `run_event` where `run_id = …`, then `var/runs/<run-id>.jsonl` and `grep <run-id>` over service logs |
| did the platform pay this order     | `run_event` where `order_id = …`, then `audit_log`                                                   |
| why was this request refused        | the line with `outcome` and `cause`                                                                  |
| is the stack healthy                | `/readyz` per API, edge `/healthz`                                                                   |
| staging services                    | `scripts/stack.sh logs [service...]`                                                                 |
| containers                          | `podman compose logs -f creator-api`                                                                 |
