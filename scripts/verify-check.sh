#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT"

# Several checks can start together in one worktree. Serialize the one-time
# install/build; after it succeeds a marker makes later checks skip the lock.
SETUP_MARKER="$ROOT/node_modules/.verify-setup-complete"
setup_key=$(printf '%s' "$ROOT" | cksum | awk '{print $1}')
SETUP_LOCK="${TMPDIR:-/tmp}/hummingbird-verify-setup-${setup_key}.lock"
SETUP_LOCK_DIR="${SETUP_LOCK}.d"
SETUP_LOCK_HELD=false

setup_lock_acquire() {
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$SETUP_LOCK"
    flock 9
  else
    while ! mkdir "$SETUP_LOCK_DIR" 2>/dev/null; do
      if [[ -f "$SETUP_LOCK_DIR/pid" ]]; then
        holder=$(cat "$SETUP_LOCK_DIR/pid" 2>/dev/null || true)
        if [[ -n "$holder" ]] && ! kill -0 "$holder" 2>/dev/null; then
          rm -rf "$SETUP_LOCK_DIR"
          continue
        fi
      fi
      sleep 0.1
    done
    echo "$$" >"$SETUP_LOCK_DIR/pid"
  fi
  SETUP_LOCK_HELD=true
}

setup_lock_release() {
  if [[ "$SETUP_LOCK_HELD" != true ]]; then
    return
  fi
  SETUP_LOCK_HELD=false
  if command -v flock >/dev/null 2>&1; then
    flock -u 9 2>/dev/null || true
    exec 9>&-
  else
    rm -rf "$SETUP_LOCK_DIR"
  fi
}

setup_ready() {
  [[ -d node_modules && -f packages/domain/dist/index.js && -f "$SETUP_MARKER" ]]
}

trap setup_lock_release EXIT

if ! setup_ready; then
  setup_lock_acquire
  if ! setup_ready; then
    rm -f "$SETUP_MARKER"
    if [[ ! -d node_modules ]]; then
      bun install --frozen-lockfile --ignore-scripts
    fi
    if [[ ! -f packages/domain/dist/index.js ]]; then
      bun run build
    fi
    touch "$SETUP_MARKER"
  fi
  setup_lock_release
fi

needs_database=false
for arg in "$@"; do
  case "$arg" in
    *require-database.ts|*integration.test.*) needs_database=true ;;
  esac
done

DB_TO_DROP=""
VERIFY_DB_URL=""

cleanup() {
  if [[ -n "$DB_TO_DROP" ]]; then
    dropdb --force --maintenance-db="$VERIFY_DB_URL" "$DB_TO_DROP" >/dev/null 2>&1 || true
    DB_TO_DROP=""
  fi
  if [[ -n "${PGDATA:-}" ]]; then
    pg_ctl -D "$PGDATA" -m fast stop >/dev/null 2>&1 || true
  fi
  if [[ -n "${PG_TMP:-}" ]]; then
    rm -rf "$PG_TMP"
  fi
  setup_lock_release
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ "$needs_database" == true && -z "${DATABASE_URL:-}" && -n "${VERIFY_PG_URL:-}" ]]; then
  VERIFY_DB_URL="$VERIFY_PG_URL"
  base="${VERIFY_PG_URL%%\?*}"
  query=""
  if [[ "$VERIFY_PG_URL" == *"?"* ]]; then
    query="?${VERIFY_PG_URL#*\?}"
  fi
  base="${base%/}"
  case "$base" in
    *://*/*) admin_base="${base%/*}" ;;
    *://*) admin_base="$base" ;;
    *) echo "VERIFY_PG_URL is not a URL: $VERIFY_PG_URL" >&2; exit 1 ;;
  esac
  db_name="hummingbird_verify_$$_${RANDOM}"
  createdb --maintenance-db="$VERIFY_PG_URL" "$db_name"
  DB_TO_DROP="$db_name"
  export DATABASE_URL="${admin_base}/${db_name}${query}"
elif [[ "$needs_database" == true && -z "${DATABASE_URL:-}" ]]; then
  PG_TMP=$(mktemp -d "${TMPDIR:-/tmp}/hummingbird-verify-pg.XXXXXX")
  PGDATA="$PG_TMP/data"
  PORT=$(bun -e 'import { createServer } from "node:net"; const server = createServer(); server.listen(0, "127.0.0.1", () => { const address = server.address(); if (!address || typeof address === "string") process.exit(1); console.log(address.port); server.close(); });')
  initdb -D "$PGDATA" -U postgres -A trust -E UTF8 --no-locale >/dev/null
  if ! pg_ctl -D "$PGDATA" -l "$PG_TMP/postgres.log" -o "-k $PG_TMP -h 127.0.0.1 -p $PORT" -w start >/dev/null; then
    cat "$PG_TMP/postgres.log" >&2
    exit 1
  fi
  createdb -h 127.0.0.1 -p "$PORT" -U postgres hummingbird_verify
  export DATABASE_URL="postgres://postgres@127.0.0.1:${PORT}/hummingbird_verify"
fi

set +e
"$@"
status=$?
set -e
exit "$status"
