#!/usr/bin/env bash
# One-command local smoke check for the buyer path and the usage ledger.
#
#   nix develop -c bash scripts/smoke-local.sh          # smoke check
#   nix develop -c bash scripts/smoke-local.sh demo     # one fake buyer run
#
# Creates a temporary PostgreSQL cluster, applies the migrations, builds the
# workspace, starts the fake creator, the Creator API and the Usage API, runs
# scripts/buyer-smoke.mjs against them, and tears everything down again. The
# dashboard is static files and no smoke step reads it, so it is not started.
# Exits non-zero on the first failure and leaves no process or port behind.
#
# `demo` runs apps/fake-buyer once instead: it starts the same stack in
# development mode, lets the buyer print one line per money-path step, then
# prints the run journal and the service lines that carry its run id.
# scripts/demo.sh is the documented entry point for that mode.
set -euo pipefail

mode=${1:-smoke}
case "$mode" in
  smoke | demo) ;;
  *)
    echo "usage: smoke-local.sh [smoke|demo]" >&2
    exit 2
    ;;
esac

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$repo_root"

work=$(mktemp -d "${TMPDIR:-/tmp}/hummingbird-smoke.XXXXXX")
pgdata="$work/pgdata"
children=()
pg_started=0

cleanup() {
  local status=$?
  trap - EXIT
  for pid in "${children[@]:-}"; do
    [[ -n "$pid" ]] || continue
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  done
  if [[ "$pg_started" == 1 ]]; then
    pg_ctl -D "$pgdata" -m immediate stop >/dev/null 2>&1 || true
  fi
  if [[ $status -ne 0 ]]; then
    for log in "$work"/*.log; do
      [[ -f "$log" ]] || continue
      printf '\n--- %s (last 30 lines) ---\n' "$(basename "$log")" >&2
      tail -n 30 "$log" >&2 || true
    done
  fi
  rm -rf "$work"
  exit "$status"
}
trap cleanup EXIT

# Find a free TCP port on the loopback interface.
free_port() {
  bun -e '
    const { createServer } = require("node:net");
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      console.log(server.address().port);
      server.close();
    });
  '
}

# Poll a URL until it answers 2xx, then fail with the given message.
wait_for() {
  local url=$1
  local name=$2
  bun -e '
    const [url, name] = process.argv.slice(1);
    const deadline = Date.now() + 30_000;
    const tick = async () => {
      try {
        const response = await fetch(url);
        if (response.ok) return;
      } catch {
        // Not listening yet.
      }
      if (Date.now() > deadline) {
        console.error(`${name} did not answer at ${url}`);
        process.exit(1);
      }
      setTimeout(tick, 200);
    };
    tick();
  ' "$url" "$name"
}

random_hex() {
  bun -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))'
}

pg_port=$(free_port)
creator_port=$(free_port)
usage_port=$(free_port)
fake_port=$(free_port)
database_url="postgresql://postgres@127.0.0.1:${pg_port}/flea"
operator_token="smoke-operator"
encryption_key=$(random_hex)
handle_key=$(random_hex)
# The provisioning CLI and the Creator API both read the allowlist; the smoke
# script keeps the rest of its environment, so export it once.
creator_endpoint_allowlist="http://127.0.0.1:$fake_port"
export CREATOR_ENDPOINT_ALLOWLIST="$creator_endpoint_allowlist"

echo "smoke: temp cluster in $work (postgres $pg_port)"

initdb -D "$pgdata" -U postgres --auth=trust >"$work/initdb.log" 2>&1
pg_ctl -D "$pgdata" -l "$work/postgres.log" -w \
  -o "-p $pg_port -k $work -h 127.0.0.1" start >/dev/null
pg_started=1
createdb -h 127.0.0.1 -p "$pg_port" -U postgres flea

echo "smoke: building the workspace"
bun run --workspaces --if-present build >"$work/build.log" 2>&1

echo "smoke: applying migrations"
DATABASE_URL="$database_url" bun packages/db/dist/migrate.js

# The smoke stack sells through its sandbox projects, so give each fresh
# creator account a Studio plan before the buyer promotes its project.
psql "$database_url" -v ON_ERROR_STOP=1 >"$work/seed.log" <<'SQL'
CREATE FUNCTION smoke_paid_plan() RETURNS trigger AS $$
BEGIN
  INSERT INTO creator_service_plan (creator_id, status, tier, studio_extra_blocks)
  VALUES (NEW.id, 'active', 'studio', 0)
  ON CONFLICT (creator_id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER smoke_paid_plan AFTER INSERT ON creator
FOR EACH ROW EXECUTE FUNCTION smoke_paid_plan();
SQL

echo "smoke: starting the fake creator, the Creator API and the Usage API"
PORT="$fake_port" HUMMINGBIRD_API_TOKEN=dev-api-token \
  HUMMINGBIRD_SERVICE_SECRET=dev-service-secret \
  USAGE_BASE_URL="http://127.0.0.1:${usage_port}" \
  bun apps/fake-creator/dist/index.js >"$work/fake-creator.log" 2>&1 &
children+=($!)

DATABASE_URL="$database_url" \
  NODE_ENV=development \
  COMMERCE_ENCRYPTION_KEY="$encryption_key" \
  PURCHASE_HANDLE_KEY_VERSION=1 \
  PURCHASE_HANDLE_KEY="$handle_key" \
  OPERATOR_TOKEN="$operator_token" \
  CREATOR_ENDPOINT_ALLOWLIST="$creator_endpoint_allowlist" \
  PORT="$creator_port" \
  bun apps/creator-api/dist/index.js >"$work/creator-api.log" 2>&1 &
children+=($!)

DATABASE_URL="$database_url" PORT="$usage_port" \
  bun apps/usage-api/dist/index.js >"$work/usage-api.log" 2>&1 &
children+=($!)

wait_for "http://127.0.0.1:${fake_port}/health" "the fake creator"
wait_for "http://127.0.0.1:${creator_port}/readyz" "the Creator API"
wait_for "http://127.0.0.1:${usage_port}/readyz" "the Usage API"

if [[ "$mode" == demo ]]; then
  mkdir -p "$repo_root/var/runs"
  touch "$work/run-started"
  echo "demo: running the fake buyer once"
  demo_status=0
  BASE_URL="http://127.0.0.1:${creator_port}" \
    USAGE_BASE_URL="http://127.0.0.1:${usage_port}" \
    OPERATOR_TOKEN="$operator_token" \
    CREATOR_ENDPOINT="http://127.0.0.1:${fake_port}" \
    HUMMINGBIRD_SERVICE_SECRET=dev-service-secret \
    JOURNAL_DIR="$repo_root/var/runs" \
    bun apps/fake-buyer/dist/index.js || demo_status=$?

  # Take the journal this run wrote: the only one newer than the start mark.
  journal=$(find "$repo_root/var/runs" -name '*.jsonl' -newer "$work/run-started" -print | head -n 1 || true)
  if [[ -z "$journal" ]]; then
    echo "demo: the fake buyer wrote no journal under $repo_root/var/runs" >&2
    exit 1
  fi
  run_id=$(basename "$journal" .jsonl)
  printf '\ndemo: run %s\n' "$run_id"
  printf 'demo: journal %s\n\n' "$journal"
  cat "$journal"
  printf '\ndemo: service lines for run %s\n' "$run_id"
  for name in fake-creator creator-api usage-api; do
    printf -- '--- %s ---\n' "$name"
    grep -F "\"run_id\":\"$run_id\"" "$work/$name.log" || true
  done
  exit "$demo_status"
fi

echo "smoke: running the buyer and metering phases"
BASE_URL="http://127.0.0.1:${creator_port}" \
  USAGE_BASE_URL="http://127.0.0.1:${usage_port}" \
  FAKE_PORT="$fake_port" \
  OPERATOR_TOKEN="$operator_token" \
  DATABASE_URL="$database_url" \
  COMMERCE_ENCRYPTION_KEY="$encryption_key" \
  bun scripts/buyer-smoke.mjs

echo "smoke: passed"
