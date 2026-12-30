#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT"

# Several checks can start together in one worktree. Serialize the one-time
# install/build; after it succeeds a marker makes later checks skip the lock.
# The lock lives in the worktree's git admin dir, which all checks share;
# nix develop gives each check its own TMPDIR, so TMPDIR cannot coordinate them.
SETUP_MARKER="$ROOT/node_modules/.verify-setup-complete"
setup_key=$(printf '%s' "$ROOT" | cksum | awk '{print $1}')
SETUP_LOCK="$(git -C "$ROOT" rev-parse --absolute-git-dir)/hummingbird-verify-setup-${setup_key}.lock"
SETUP_LOCK_DIR="${SETUP_LOCK}.d"
SETUP_LOCK_HELD=false
SETUP_LOCK_PIDLESS_STALE_SECONDS=1

lock_dir_age_seconds() {
  local dir="$1" now mtime
  now=$(date +%s)
  if ! mtime=$(stat -c %Y "$dir" 2>/dev/null); then
    mtime=$(stat -f %m "$dir" 2>/dev/null) || return 1
  fi
  echo $((now - mtime))
}

lock_holder_alive() {
  local pid="$1" command
  [[ -n "$pid" ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  # A reused pid can belong to an unrelated live process. Only another
  # verify-check run can hold this lock.
  command=$(ps -p "$pid" -o command= 2>/dev/null || true)
  [[ -z "$command" || "$command" == *verify-check.sh* ]]
}

reap_stale_lock() {
  local observed_pid="$1" quarantine current_pid moved_pid
  quarantine="${SETUP_LOCK_DIR}.stale.$$.${RANDOM}"
  current_pid=$(cat "$SETUP_LOCK_DIR/pid" 2>/dev/null || true)
  [[ "$current_pid" == "$observed_pid" ]] || return 1
  mv "$SETUP_LOCK_DIR" "$quarantine" 2>/dev/null || return 1
  moved_pid=$(cat "$quarantine/pid" 2>/dev/null || true)
  if [[ -n "$moved_pid" && "$moved_pid" != "$observed_pid" ]] &&
    lock_holder_alive "$moved_pid"; then
    if [[ ! -e "$SETUP_LOCK_DIR" ]]; then
      mv "$quarantine" "$SETUP_LOCK_DIR" 2>/dev/null || true
    fi
    return 1
  fi
  rm -rf "$quarantine"
}

setup_lock_acquire() {
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$SETUP_LOCK"
    flock 9
  else
    while true; do
      if mkdir "$SETUP_LOCK_DIR" 2>/dev/null; then
        if ! printf '%s\n' "$$" >"$SETUP_LOCK_DIR/pid" 2>/dev/null; then
          continue
        fi
        # A waiter that saw the old lock just before we created this one may
        # still be reaping it. Back off if our lock is no longer ours.
        sleep 0.1
        if [[ "$(cat "$SETUP_LOCK_DIR/pid" 2>/dev/null || true)" == "$$" ]]; then
          break
        fi
        continue
      fi
      if [[ -f "$SETUP_LOCK_DIR/pid" ]]; then
        holder=$(cat "$SETUP_LOCK_DIR/pid" 2>/dev/null || true)
        if [[ "$holder" == "$$" ]]; then
          break
        fi
        if [[ -n "$holder" ]] && ! lock_holder_alive "$holder"; then
          reap_stale_lock "$holder" || true
          continue
        fi
      else
        age=$(lock_dir_age_seconds "$SETUP_LOCK_DIR" 2>/dev/null || echo 0)
        if [[ "$age" -ge "$SETUP_LOCK_PIDLESS_STALE_SECONDS" ]]; then
          reap_stale_lock "" || true
          continue
        fi
      fi
      sleep 0.1
    done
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
    if [[ "$(cat "$SETUP_LOCK_DIR/pid" 2>/dev/null || true)" == "$$" ]]; then
      quarantine="${SETUP_LOCK_DIR}.stale.$$.${RANDOM}"
      if mv "$SETUP_LOCK_DIR" "$quarantine" 2>/dev/null; then
        rm -rf "$quarantine"
      fi
    fi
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
