#!/usr/bin/env bash
# Staging topology for the V1 stack: Creator API, Usage API and the Caddy edge.
#
#   nix develop -c bash scripts/stg.sh check      # offline, no secrets
#   nix develop -c bash scripts/stg.sh up         # Neon + Paddle + tunnel
#   nix develop -c bash scripts/stg.sh down       # stop what up started
#
# `nix run .#stg -- check` runs the same script without entering the shell.
# Run from inside the checkout. See docs/operations.md, "Staging on a Mac".
#
# check  Temporary PostgreSQL 17, migrate, build, start both APIs and the edge,
#        run scripts/buyer-smoke.mjs through the edge, then tear down. Exits
#        non-zero on the first failure. The fake creator belongs to the smoke
#        run and is started there with its fault face enabled; staging never
#        serves it.
# up     Read FM_ENV_FILE (default ~/.local/state/flea-market/stg.env, mode
#        600), start migrate, open a cloudflared quick tunnel to the edge, wait
#        for its hostname,
#        then write a runtime environment file under FM_STG_STATE with the
#        checkout URLs rewritten to that host, start both APIs and the edge
#        from it, and point the Paddle notification destination at the tunnel.
#        Prints the tunnel URL and the Paddle destination URL. Never prints a
#        secret value.
# down   Stop the processes that up recorded and remove the runtime env file.
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
usage: stg.sh <check|up|down>

  check   offline smoke through the edge; needs no secrets
  up      start staging against Neon with a tunnel; reads FM_ENV_FILE
  down    stop what up started

Environment: FM_ENV_FILE (up), FM_EDGE_PORT (8080), FM_STG_STATE (up state dir),
FM_PADDLE_CONNECTION_ID (up; optional, chooses the Paddle connection in the URL).
EOF
}

die() {
  printf 'stg: %s\n' "$*" >&2
  exit 1
}

find_repo_root() {
  local dir=$PWD
  while [[ "$dir" != / ]]; do
    if [[ -f "$dir/pnpm-workspace.yaml" ]]; then
      printf '%s\n' "$dir"
      return 0
    fi
    dir=$(dirname "$dir")
  done
  return 1
}

repo_root=$(find_repo_root) ||
  die "run from inside the flea-market checkout (no pnpm-workspace.yaml above $PWD)"
cd "$repo_root"

MODE=""
STATE_DIR=""
edge_port=${FM_EDGE_PORT:-8080}
creator_port=3000
usage_port=3001

# Start a process in the background and record "name pid" in the state dir.
spawn() {
  local name=$1 log=$2
  shift 2
  "$@" >"$log" 2>&1 &
  printf '%s %s\n' "$name" "$!" >>"$STATE_DIR/pids"
}

# Stop the recorded processes, newest first, so the edge goes before the APIs
# it reaches. Each pid gets SIGTERM, then a wait, then SIGKILL.
stop_all() {
  local pidfile="$STATE_DIR/pids"
  [[ -f "$pidfile" ]] || return 0
  # Newest first. The array is empty when nothing was recorded, so the
  # expansion guards against bash 3.2's unbound-variable error under set -u.
  local -a pids=()
  local name pid
  while read -r name pid; do
    pids=("$pid" ${pids[@]+"${pids[@]}"})
  done <"$pidfile"
  local count=${#pids[@]} i=0
  while ((i < count)); do
    kill "${pids[$i]}" 2>/dev/null || true
    i=$((i + 1))
  done
  i=0
  while ((i < count)); do
    pid=${pids[$i]}
    wait "$pid" 2>/dev/null || true
    local tick=0
    while ((tick < 50)) && kill -0 "$pid" 2>/dev/null; do
      sleep 0.1
      tick=$((tick + 1))
    done
    if kill -0 "$pid" 2>/dev/null; then
      kill -9 "$pid" 2>/dev/null || true
    fi
    i=$((i + 1))
  done
  rm -f "$pidfile"
}

any_recorded_alive() {
  local pidfile="$STATE_DIR/pids" name pid
  [[ -f "$pidfile" ]] || return 1
  while read -r name pid; do
    kill -0 "$pid" 2>/dev/null && return 0
  done <"$pidfile"
  return 1
}

# Print "<status> <cache-control>" for one GET. Status 0 means no answer.
probe() {
  node -e '
    const url = process.argv[1];
    fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5_000) })
      .then(async (response) => {
        await response.arrayBuffer();
        console.log(response.status, response.headers.get("cache-control") ?? "-");
      })
      .catch(() => console.log("0 -"));
  ' "$1"
}

wait_ready() {
  local url=$1 name=$2 i status=0
  for i in $(seq 1 150); do
    read -r status _ < <(probe "$url")
    if [[ "$status" == 200 ]]; then
      return 0
    fi
    sleep 0.2
  done
  die "$name did not answer 200 at $url (last status $status)"
}

# Exit 0 when nothing accepts a connection on the loopback port. A bind test is
# not enough: a listener on 127.0.0.1 only does not stop a bind on 0.0.0.0.
port_free() {
  node -e '
    const socket = require("node:net").connect({ host: "127.0.0.1", port: Number(process.argv[1]) });
    socket.once("connect", () => process.exit(1));
    socket.once("error", () => process.exit(0));
  ' "$1"
}

free_port() {
  node -e '
    const server = require("node:net").createServer();
    server.listen(0, "127.0.0.1", () => {
      console.log(server.address().port);
      server.close();
    });
  '
}

random_hex() {
  node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))'
}

require_free_ports() {
  local port
  for port in "$creator_port" "$usage_port" "$edge_port"; do
    port_free "$port" || die "port $port is busy; stop the process that holds it"
  done
}

# Read KEY=VALUE lines without executing the file. Values are never printed.
load_env_file() {
  local file=$1 mode line key value lineno=0
  [[ -f "$file" ]] ||
    die "$file does not exist (set FM_ENV_FILE; the staging default is $HOME/.local/state/flea-market/stg.env)"
  # GNU stat (the devShell's coreutils) first, then BSD stat (macOS). Either
  # way the answer must be an octal mode, or the file is refused.
  mode=$(stat -c '%a' "$file" 2>/dev/null || stat -f '%Lp' "$file" 2>/dev/null || true)
  [[ "$mode" =~ ^[0-7]{3,4}$ ]] || die "cannot read the mode of $file"
  if (((8#$mode & 077) != 0)); then
    die "$file is readable by group or others (mode $mode); run chmod 600"
  fi
  while IFS= read -r line || [[ -n "$line" ]]; do
    lineno=$((lineno + 1))
    case "$line" in
      '' | '#'*) continue ;;
    esac
    [[ "$line" == *=* && "$line" =~ ^[A-Za-z_][A-Za-z0-9_]*= ]] ||
      die "$file line $lineno is not KEY=VALUE"
    key=${line%%=*}
    value=${line#*=}
    if ((${#value} >= 2)); then
      case "$value" in
        \"*\") value=${value:1:${#value}-2} ;;
        \'*\') value=${value:1:${#value}-2} ;;
      esac
    fi
    export "$key=$value"
  done <"$file"
}

require_built() {
  local path
  for path in apps/creator-api/dist/index.js apps/usage-api/dist/index.js \
    packages/db/dist/migrate.js packages/config/dist/stg-runtime-cli.js \
    apps/dashboard/dist/index.html; do
    [[ -f "$path" ]] || die "$path is missing; run: pnpm -r --if-present build"
  done
}

on_exit() {
  local status=$?
  trap - EXIT
  if [[ "$MODE" == check ]]; then
    stop_all
    if [[ "${pg_started:-0}" == 1 ]]; then
      pg_ctl -D "$pgdata" -m immediate stop >/dev/null 2>&1 || true
    fi
    if [[ $status -ne 0 ]]; then
      local log
      for log in "$STATE_DIR"/*.log; do
        [[ -f "$log" ]] || continue
        printf '\n--- %s (last 30 lines) ---\n' "$(basename "$log")" >&2
        tail -n 30 "$log" >&2 || true
      done
    fi
    rm -rf "$STATE_DIR"
  elif [[ "$MODE" == up && $status -ne 0 ]]; then
    stop_all
    rm -f "$STATE_DIR/runtime.env" "$STATE_DIR/fm-env-file"
    printf 'stg: up failed; logs are in %s\n' "$STATE_DIR" >&2
  fi
  exit "$status"
}

cmd_check() {
  MODE=check
  STATE_DIR=$(mktemp -d "${TMPDIR:-/tmp}/fm-stg-check.XXXXXX")
  pgdata="$STATE_DIR/pgdata"
  pg_started=0
  trap on_exit EXIT

  local pg_port fake_port
  pg_port=$(free_port)
  fake_port=$(free_port)
  # The edge port is free for check; the APIs keep their documented ports.
  if [[ -z "${FM_EDGE_PORT:-}" ]]; then
    edge_port=$(free_port)
  fi
  require_free_ports

  local database_url="postgresql://postgres@127.0.0.1:${pg_port}/flea"
  local operator_token="stg-check-operator"
  local paddle_webhook_secret="pdl_ntfset_stg_check"
  local fake_origin="http://127.0.0.1:${fake_port}"

  echo "stg: check, temp cluster in $STATE_DIR (postgres $pg_port, fake $fake_port, edge $edge_port)"

  initdb -D "$pgdata" -U postgres --auth=trust >"$STATE_DIR/initdb.log" 2>&1
  pg_ctl -D "$pgdata" -l "$STATE_DIR/postgres.log" -w \
    -o "-p $pg_port -k $STATE_DIR -h 127.0.0.1" start >/dev/null
  pg_started=1
  createdb -h 127.0.0.1 -p "$pg_port" -U postgres flea

  echo "stg: building the workspace"
  pnpm -r --if-present build >"$STATE_DIR/build.log" 2>&1
  require_built
  [[ -f apps/fake-creator/dist/index.js ]] ||
    die "apps/fake-creator/dist/index.js is missing; run: pnpm -r --if-present build"

  echo "stg: applying migrations"
  DATABASE_URL="$database_url" node packages/db/dist/migrate.js \
    >"$STATE_DIR/migrate.log" 2>&1

  # The APIs run behind the edge, so they see the edge as their only proxy.
  export DATABASE_URL="$database_url"
  export COMMERCE_ENCRYPTION_KEY
  COMMERCE_ENCRYPTION_KEY=$(random_hex)
  export PURCHASE_HANDLE_KEY_VERSION=1
  export PURCHASE_HANDLE_KEY
  PURCHASE_HANDLE_KEY=$(random_hex)
  export CHECKOUT_SUCCESS_URL=https://dashboard.local/purchase
  export CHECKOUT_CANCEL_URL=https://dashboard.local/purchase
  export OPERATOR_TOKEN=$operator_token
  export CREATOR_ENDPOINT_ALLOWLIST=$fake_origin
  export PADDLE_API_BASE="${fake_origin}/paddle"

  # The fake creator is the smoke run's to own: scripts/buyer-smoke.mjs starts
  # it with its fault face enabled, which staging itself must never serve. This
  # script needs only the fake origin, for the allowlist and the Paddle base URL.
  # The allowlist and the loopback Paddle base are development relaxations, so
  # this run states development. Every other environment refuses both.
  echo "stg: starting the Creator API, the Usage API and the edge"
  spawn creator-api "$STATE_DIR/creator-api.log" \
    env NODE_ENV=development TRUST_PROXY=127.0.0.1 \
    PORT="$creator_port" node apps/creator-api/dist/index.js
  spawn usage-api "$STATE_DIR/usage-api.log" env PORT="$usage_port" \
    node apps/usage-api/dist/index.js
  wait_ready "http://127.0.0.1:${creator_port}/readyz" "the Creator API"
  wait_ready "http://127.0.0.1:${usage_port}/readyz" "the Usage API"

  spawn caddy "$STATE_DIR/caddy.log" env FM_EDGE_PORT="$edge_port" \
    CREATOR_API_UPSTREAM="127.0.0.1:${creator_port}" \
    USAGE_API_UPSTREAM="127.0.0.1:${usage_port}" \
    DASHBOARD_ROOT="$repo_root/apps/dashboard/dist" \
    HOME="$STATE_DIR" XDG_DATA_HOME="$STATE_DIR/caddy-data" \
    XDG_CONFIG_HOME="$STATE_DIR/caddy-config" \
    caddy run --config "$repo_root/Caddyfile" --adapter caddyfile
  local edge="http://127.0.0.1:${edge_port}"
  wait_ready "$edge/readyz" "the edge"

  echo "stg: checking the edge"
  local status cache_control
  read -r status cache_control < <(probe "$edge/readyz")
  [[ "$status" == 200 ]] || die "/readyz through the edge returned $status, want 200"
  echo "stg: PASS /readyz through the edge: 200"

  read -r status _ < <(probe "$edge/metrics")
  [[ "$status" == 404 ]] || die "/metrics through the edge returned $status, want 404"
  echo "stg: PASS /metrics through the edge: 404"

  read -r status cache_control < <(probe "$edge/v1/public/items/stg-probe")
  [[ "$cache_control" == no-store ]] ||
    die "/v1 response through the edge has Cache-Control '$cache_control', want no-store"
  echo "stg: PASS /v1 through the edge: Cache-Control no-store"

  echo "stg: running the buyer and metering smoke through the edge"
  BASE_URL="$edge" \
    USAGE_BASE_URL="$edge" \
    FAKE_PORT="$fake_port" \
    OPERATOR_TOKEN="$operator_token" \
    DATABASE_URL="$database_url" \
    COMMERCE_ENCRYPTION_KEY="$COMMERCE_ENCRYPTION_KEY" \
    PADDLE_WEBHOOK_SECRET="$paddle_webhook_secret" \
    node scripts/buyer-smoke.mjs

  echo "stg: check passed"
}

cmd_up() {
  MODE=up
  STATE_DIR=${FM_STG_STATE:-$HOME/.local/state/flea-market/stg}
  mkdir -p "$STATE_DIR"
  trap on_exit EXIT

  if any_recorded_alive; then
    die "stg is already up (state in $STATE_DIR); run down first"
  fi
  rm -f "$STATE_DIR/pids"
  : >"$STATE_DIR/pids"

  local source_env=${FM_ENV_FILE:-$HOME/.local/state/flea-market/stg.env}
  load_env_file "$source_env"

  local name missing=()
  for name in DATABASE_URL PADDLE_API_KEY PADDLE_WEBHOOK_SECRET \
    COMMERCE_ENCRYPTION_KEY PURCHASE_HANDLE_KEY PURCHASE_HANDLE_KEY_VERSION \
    SESSION_KEY OPERATOR_TOKEN CHECKOUT_SUCCESS_URL CHECKOUT_CANCEL_URL; do
    [[ -n "${!name:-}" ]] || missing+=("$name")
  done
  if ((${#missing[@]} > 0)); then
    die "missing required variables in $source_env: ${missing[*]}"
  fi

  require_built
  require_free_ports

  echo "stg: running migrations"
  node packages/db/dist/migrate.js >"$STATE_DIR/migrate.log" 2>&1 ||
    die "migration failed; see $STATE_DIR/migrate.log"

  # The tunnel goes first: the hostname it mints is the configuration every
  # later step needs. The edge is not listening yet, which cloudflared retries
  # until it is; that is not a startup failure.
  echo "stg: starting the tunnel"
  spawn cloudflared "$STATE_DIR/cloudflared.log" \
    cloudflared tunnel --url "http://localhost:${edge_port}"
  local tunnel="" i
  for i in $(seq 1 120); do
    tunnel=$(grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' "$STATE_DIR/cloudflared.log" | head -n 1 || true)
    [[ -n "$tunnel" ]] && break
    sleep 1
  done
  [[ -n "$tunnel" ]] || die "no tunnel URL in $STATE_DIR/cloudflared.log after 120 s"

  local connection_id=${FM_PADDLE_CONNECTION_ID:-}
  if [[ -z "$connection_id" ]]; then
    local ids
    ids=$(psql "$DATABASE_URL" -X -A -t -c \
      "SELECT id FROM provider_connection WHERE provider = 'paddle' ORDER BY created_at" \
      2>>"$STATE_DIR/migrate.log" || true)
    local count
    count=$(printf '%s' "$ids" | grep -c . || true)
    if [[ "$count" == 1 ]]; then
      connection_id=$ids
    fi
  fi

  # Derive the runtime FM_ENV_FILE from the tunnel host and start the apps from
  # it. The source file stays untouched; this copy carries only rewritten
  # checkout URLs. Never echo anything from it.
  echo "stg: deriving the runtime environment from the tunnel"
  local runtime_env="$STATE_DIR/runtime.env"
  (umask 077 && node packages/config/dist/stg-runtime-cli.js \
    "$source_env" "$tunnel" "$connection_id" >"$runtime_env")
  chmod 600 "$runtime_env"
  printf '%s\n' "$runtime_env" >"$STATE_DIR/fm-env-file"
  chmod 600 "$STATE_DIR/fm-env-file"
  load_env_file "$runtime_env"
  # From here on FM_ENV_FILE names the derived file, so the state directory
  # holds the environment the running processes were started with.
  export FM_ENV_FILE="$runtime_env"

  echo "stg: starting the Creator API, the Usage API and the edge"
  # NODE_ENV=production keeps every production guard on. The edge is loopback,
  # so the Creator API trusts only 127.0.0.1 as its proxy.
  spawn creator-api "$STATE_DIR/creator-api.log" env NODE_ENV=production \
    TRUST_PROXY=127.0.0.1 PORT="$creator_port" node apps/creator-api/dist/index.js
  spawn usage-api "$STATE_DIR/usage-api.log" env PORT="$usage_port" \
    node apps/usage-api/dist/index.js
  wait_ready "http://127.0.0.1:${creator_port}/readyz" "the Creator API"
  wait_ready "http://127.0.0.1:${usage_port}/readyz" "the Usage API"

  spawn caddy "$STATE_DIR/caddy.log" env FM_EDGE_PORT="$edge_port" \
    CREATOR_API_UPSTREAM="127.0.0.1:${creator_port}" \
    USAGE_API_UPSTREAM="127.0.0.1:${usage_port}" \
    DASHBOARD_ROOT="$repo_root/apps/dashboard/dist" \
    HOME="$STATE_DIR" XDG_DATA_HOME="$STATE_DIR/caddy-data" \
    XDG_CONFIG_HOME="$STATE_DIR/caddy-config" \
    caddy run --config "$repo_root/Caddyfile" --adapter caddyfile
  wait_ready "http://127.0.0.1:${edge_port}/readyz" "the edge"

  echo "stg: re-pointing the Paddle notification destination"
  if [[ -n "$connection_id" ]]; then
    # Best effort: the script prints the status and provider error code on any
    # refusal and always exits 0, so staging stays up.
    node scripts/stg-paddle.mjs \
      "$tunnel/v1/public/provider-callbacks/paddle/$connection_id"
  else
    echo "stg: paddle destination not updated: no Paddle connection id"
  fi

  printf '\nstg: up\n'
  printf '  edge      http://127.0.0.1:%s\n' "$edge_port"
  printf '  tunnel    %s\n' "$tunnel"
  if [[ -n "$connection_id" ]]; then
    printf '  paddle    %s/v1/public/provider-callbacks/paddle/%s\n' "$tunnel" "$connection_id"
  else
    printf '  paddle    %s/v1/public/provider-callbacks/paddle/<connectionId>\n' "$tunnel"
    printf '            no single Paddle connection in the database; pick the id and set\n'
    # shellcheck disable=SC2016 # the hint is printed literally, not expanded
    printf '%s\n' '            FM_PADDLE_CONNECTION_ID, or list them with psql against DATABASE_URL:' \
      "            SELECT id, creator_id FROM provider_connection WHERE provider = 'paddle';"
  fi
  printf '  runtime   %s\n' "$runtime_env"
  printf '  state     %s\n' "$STATE_DIR"
}

cmd_down() {
  MODE=down
  STATE_DIR=${FM_STG_STATE:-$HOME/.local/state/flea-market/stg}
  local recorded=0
  if [[ -f "$STATE_DIR/pids" ]]; then
    recorded=1
  fi
  stop_all
  rm -f "$STATE_DIR/runtime.env" "$STATE_DIR/fm-env-file"
  if [[ "$recorded" == 0 ]]; then
    echo "stg: nothing recorded in $STATE_DIR"
    return 0
  fi
  echo "stg: down"
}

case "${1:-}" in
  check) cmd_check ;;
  up) cmd_up ;;
  down) cmd_down ;;
  -h | --help | help) usage ;;
  *)
    usage
    exit 2
    ;;
esac
