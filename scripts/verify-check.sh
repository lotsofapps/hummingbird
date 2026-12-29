#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT"

if [[ ! -d node_modules ]]; then
  bun install --frozen-lockfile --ignore-scripts
fi

if [[ ! -f packages/domain/dist/index.js ]]; then
  bun run build
fi

needs_database=false
for arg in "$@"; do
  case "$arg" in
    *require-database.ts|*integration.test.*) needs_database=true ;;
  esac
done

cleanup() {
  if [[ -n "${PGDATA:-}" ]]; then
    pg_ctl -D "$PGDATA" -m fast stop >/dev/null 2>&1 || true
  fi
  if [[ -n "${PG_TMP:-}" ]]; then
    rm -rf "$PG_TMP"
  fi
}
trap cleanup EXIT

if [[ "$needs_database" == true && -z "${DATABASE_URL:-}" ]]; then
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
