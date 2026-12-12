#!/usr/bin/env bash
# Staging on the same stack as production, with a tunnel in front of it.
#
#   nix run .#stg -- check      # offline gate against the real stack
#   nix run .#stg -- up         # the stack with the tunnel profile, against Neon
#   nix run .#stg -- down       # stop it
#
# This wrapper adds nothing to how the stack runs: `up` and `down` call
# scripts/stack.sh, the one command on every host. What is left here is the
# staging-only work: read the env file, derive the checkout URLs and the Paddle
# destination from the public hostname, and print them. There is no process to
# spawn and no PID to record: the containers are podman's.
#
# `check` needs no secret. It builds the images, starts the stack with a
# throwaway env file and its own postgres volume, and proves the edge contract:
# /readyz 200, /metrics 404, /v1 carries Cache-Control: no-store. The money-path
# smoke stays scripts/smoke-local.sh and `scripts/demo.sh`; it is a test
# fixture on the host, not a deploy path.
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
usage: stg.sh <check|up|down>

  check   offline gate against the real stack; needs no secrets
  up      start the stack with the tunnel profile; reads HB_ENV_FILE
  down    stop the stack

Environment: HB_ENV_FILE (up/down; default ~/.local/state/flea-market/stg.env),
HB_STG_STATE (derived runtime env; default ~/.local/state/flea-market/stg),
HB_EDGE_PORT (check; default 8080), HB_PADDLE_CONNECTION_ID (up; optional).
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
  die "run from inside the Hummingbird checkout (no pnpm-workspace.yaml above $PWD)"
cd "$repo_root"

stack() {
  bash "$repo_root/scripts/stack.sh" "$@"
}

random_hex() {
  node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))'
}

# Read KEY=VALUE lines without executing the file. Values are never printed.
load_env_file() {
  local file=$1 mode line key value lineno=0
  [[ -f "$file" ]] ||
    die "$file does not exist (set HB_ENV_FILE; the staging default is $HOME/.local/state/flea-market/stg.env)"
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
        \"*\") value=${value:1:$((${#value} - 2))} ;;
        \'*\') value=${value:1:$((${#value} - 2))} ;;
      esac
    fi
    export "$key=$value"
  done <"$file"
}

# The EXIT trap in cmd_check outlives that function's frame, so what the trap
# reads and removes is script-level: a `local` would be unbound there under
# `set -u`, and the cleanup would fail instead of the check.
work=""
started=0

cmd_check() {
  local env_file edge_port status cache_control
  work=$(mktemp -d "${TMPDIR:-/tmp}/fm-stg-check.XXXXXX")
  env_file=$work/check.env
  edge_port=${HB_EDGE_PORT:-8080}

  cleanup() {
    local code=$?
    trap - EXIT
    if [[ "$started" == 1 ]]; then
      stack down --env-file "$env_file" --volumes >/dev/null 2>&1 || true
    fi
    rm -rf "$work"
    exit "$code"
  }
  trap cleanup EXIT

  # A throwaway environment: the stack's own postgres, fake keys, development
  # mode. The file is mode 600 and lives only as long as this run.
  (
    umask 077
    cat >"$env_file" <<EOF
POSTGRES_DB=flea
POSTGRES_USER=flea
POSTGRES_PASSWORD=stg-check-only
DATABASE_URL=postgresql://flea:stg-check-only@postgres:5432/flea
HB_IMAGE_TAG=0.1.0
HB_IMAGE_PLATFORM=
HB_PROFILE=
HB_EDGE_PORT=${edge_port}
NODE_ENV=development
COMMERCE_ENCRYPTION_KEY=$(random_hex)
PURCHASE_HANDLE_KEY_VERSION=1
PURCHASE_HANDLE_KEY=$(random_hex)
PURCHASE_HANDLE_PREVIOUS_KEYS=
TRUST_PROXY=10.231.7.10
CHECKOUT_SUCCESS_URL=http://127.0.0.1:${edge_port}/purchase
CHECKOUT_CANCEL_URL=http://127.0.0.1:${edge_port}/purchase
DASHBOARD_ORIGIN=http://127.0.0.1:${edge_port}
DASHBOARD_URL=http://127.0.0.1:${edge_port}
CREATOR_API_PUBLIC_URL=http://127.0.0.1:${edge_port}
OPERATOR_TOKEN=stg-check-operator
OPERATOR_ID=operator
ALERT_WEBHOOK_URL=
SMTP_URL=
SMTP_FROM=
OIDC_ISSUER=
OIDC_CLIENT_ID=
OIDC_CLIENT_SECRET=
SESSION_KEY=
PADDLE_API_BASE=
PADDLE_TAX_CATEGORY=
PAYPAL_API_BASE=
CREATOR_ENDPOINT_ALLOWLIST=
CLOUDFLARE_TUNNEL_TOKEN=
EOF
  )

  echo "stg: check, env $env_file (edge port $edge_port)"
  # The same project name means `up` here would replace the containers a running
  # deployment is serving from. Refuse instead of taking it over.
  if [[ $(stack status 2>/dev/null | grep -vc '^stack: ') -gt 1 ]]; then
    die "a Hummingbird stack is already running; stop it first: scripts/stack.sh down (or nix run .#stg -- down)"
  fi
  stack build --env-file "$env_file"
  stack up --env-file "$env_file"
  started=1

  local edge="http://127.0.0.1:${edge_port}"
  echo "stg: checking the edge"
  # Compose starts the edge after both /readyz probes pass; this waits for
  # Caddy itself to accept the connection.
  status=$(curl -sS -o /dev/null -w '%{http_code}' \
    --retry 30 --retry-delay 2 --retry-connrefused "$edge/readyz") ||
    die "/readyz through the edge did not answer at $edge"
  [[ "$status" == 200 ]] || die "/readyz through the edge returned $status, want 200"
  echo "stg: PASS /readyz through the edge: $status"

  status=$(curl -sS -o /dev/null -w '%{http_code}' "$edge/metrics")
  [[ "$status" == 404 ]] || die "/metrics through the edge returned $status, want 404"
  echo "stg: PASS /metrics through the edge: $status"

  cache_control=$(curl -sS -o /dev/null -D - "$edge/v1/public/items/stg-probe" |
    tr -d '\r' | awk -F': ' 'tolower($1) == "cache-control" { print $2; exit }')
  [[ "$cache_control" == no-store ]] ||
    die "/v1 response through the edge has Cache-Control '$cache_control', want no-store"
  echo "stg: PASS /v1 through the edge: Cache-Control $cache_control"

  stack down --env-file "$env_file" --volumes
  started=0
  rm -rf "$work"
  trap - EXIT
  echo "stg: check passed"
}

run_up() {
  local state_dir source_env runtime_env connection_id tunnel missing=() name
  state_dir=${HB_STG_STATE:-$HOME/.local/state/flea-market/stg}
  mkdir -p "$state_dir"
  source_env=${HB_ENV_FILE:-$HOME/.local/state/flea-market/stg.env}
  load_env_file "$source_env"

  for name in DATABASE_URL CREATOR_API_PUBLIC_URL CLOUDFLARE_TUNNEL_TOKEN \
    PADDLE_API_KEY PADDLE_WEBHOOK_SECRET COMMERCE_ENCRYPTION_KEY \
    PURCHASE_HANDLE_KEY PURCHASE_HANDLE_KEY_VERSION SESSION_KEY \
    OPERATOR_TOKEN TRUST_PROXY CHECKOUT_SUCCESS_URL CHECKOUT_CANCEL_URL; do
    [[ -n "${!name:-}" ]] || missing+=("$name")
  done
  if ((${#missing[@]} > 0)); then
    die "missing required variables in $source_env: ${missing[*]}"
  fi
  [[ "${HB_PROFILE:-}" == tunnel ]] ||
    die "$source_env must set HB_PROFILE=tunnel for staging"
  [[ -f packages/config/dist/stg-runtime-cli.js ]] ||
    die "packages/config/dist/stg-runtime-cli.js is missing; run: pnpm -r --if-present build"

  tunnel=${CREATOR_API_PUBLIC_URL%/}

  connection_id=${HB_PADDLE_CONNECTION_ID:-}
  if [[ -z "$connection_id" ]]; then
    local ids count
    ids=$(psql "$DATABASE_URL" -X -A -t -c \
      "SELECT id FROM provider_connection WHERE provider = 'paddle' ORDER BY created_at" \
      2>/dev/null || true)
    count=$(printf '%s' "$ids" | grep -c . || true)
    if [[ "$count" == 1 ]]; then
      connection_id=$ids
    fi
  fi

  # The source file stays untouched; the runtime copy carries only the two
  # checkout lines rewritten to the public host. Never echo either file.
  echo "stg: deriving the runtime environment from $tunnel"
  runtime_env="$state_dir/runtime.env"
  (umask 077 && node packages/config/dist/stg-runtime-cli.js \
    "$source_env" "$tunnel" "$connection_id" >"$runtime_env")
  chmod 600 "$runtime_env"

  stack up --env-file "$runtime_env"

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
  printf '  edge      http://127.0.0.1:%s\n' "${HB_EDGE_PORT:-8080}"
  printf '  tunnel    %s\n' "$tunnel"
  if [[ -n "$connection_id" ]]; then
    printf '  paddle    %s/v1/public/provider-callbacks/paddle/%s\n' "$tunnel" "$connection_id"
  else
    printf '  paddle    %s/v1/public/provider-callbacks/paddle/<connectionId>\n' "$tunnel"
    printf '            no single Paddle connection in the database; pick the id and set\n'
    # shellcheck disable=SC2016 # the hint is printed literally, not expanded
    printf '%s\n' '            HB_PADDLE_CONNECTION_ID, or list them with psql against DATABASE_URL:' \
      "            SELECT id, creator_id FROM provider_connection WHERE provider = 'paddle';"
  fi
  printf '  runtime   %s\n' "$runtime_env"
}

run_down() {
  local state_dir source_env runtime_env
  state_dir=${HB_STG_STATE:-$HOME/.local/state/flea-market/stg}
  runtime_env="$state_dir/runtime.env"
  if [[ -f "$runtime_env" ]]; then
    stack down --env-file "$runtime_env"
    rm -f "$runtime_env"
    return 0
  fi
  source_env=${HB_ENV_FILE:-$HOME/.local/state/flea-market/stg.env}
  [[ -f "$source_env" ]] || die "nothing to stop and no env file at $source_env"
  stack down --env-file "$source_env"
}

case "${1:-}" in
  check) cmd_check ;;
  up) run_up ;;
  down) run_down ;;
  -h | --help | help) usage ;;
  *)
    usage
    exit 2
    ;;
esac
