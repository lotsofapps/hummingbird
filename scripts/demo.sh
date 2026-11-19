#!/usr/bin/env bash
# One command to watch one purchase through the whole money path.
#
#   nix develop -c bash scripts/demo.sh
#
# Starts the development stack the smoke check already owns — a temporary
# PostgreSQL cluster, the fake creator, the Creator API and the Usage API in
# development mode — then runs apps/fake-buyer once against it. The buyer
# prints one line per step as it happens. At the end this script prints the run
# journal and the service log lines filtered by that run id, so checkout,
# payment, the claim and the usage hold can be read as one story.
#
# The stack is torn down on exit and on failure. The run journal stays in
# var/runs/<run-id>.jsonl for inspection; nothing else is left behind.
set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
exec bash "$repo_root/scripts/smoke-local.sh" demo
