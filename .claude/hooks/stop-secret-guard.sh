#!/usr/bin/env bash
# Stop hook: block the turn if a secret-bearing environment file is tracked or
# staged. Example files are not matched.
set -euo pipefail
cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}"
pattern='(^|/)\.env(\.[^/]+)?$|^deploy/env/[^/]+\.env$|^deploy/creator-test/\.env$'
bad="$(git ls-files --cached --others --exclude-standard 2>/dev/null \
  | grep -E "$pattern" \
  | grep -Ev '(\.example\.env|\.env\.example)$' || true)"
if [ -n "$bad" ]; then
  echo "Stop blocked: secret-bearing file in working tree or index:" >&2
  echo "$bad" >&2
  exit 2
fi
