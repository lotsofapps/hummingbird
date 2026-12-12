#!/usr/bin/env bash
# Render the env file one host runs, from three places and no fourth:
#
#   deploy/targets/<target>/target.conf  committed knobs (never a secret)
#   the secrets the deploy job injects   --secrets FILE, or this process's env
#   HB_IMAGE_TAG                         the tag this run deploys
#
#   scripts/render-env.sh prd --secrets /run/secrets/prd.env --out /etc/flea-market/prd.env
#   HB_IMAGE_TAG=v1.4.0 scripts/render-env.sh prd --secrets <(op inject -i ...)
#
# Every key `deploy/env/staging.example.env` names is written, minus the
# POSTGRES_* block a fleet never sets, and a key that resolves nowhere fails the
# render and is named. Nothing secret may live in target.conf: a key outside the
# knob list below is refused, so a committed file cannot become a secret store.
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
usage: render-env.sh <target> [--out FILE] [--secrets FILE]

  target          a directory under deploy/targets
  --out FILE      where to write (default /etc/flea-market/<target>.env)
  --secrets FILE  KEY=value lines for this environment; without it the keys are
                  read from the environment given to this process
  HB_IMAGE_TAG    the tag to deploy, from the environment
EOF
}

die() {
  printf 'render-env: %s\n' "$*" >&2
  exit 1
}

# The knobs a committed target file may carry. Nothing else, because anything
# else is either a secret or a value only the deployment run knows.
allowed_keys='HB_IMAGE_REGISTRY HB_IMAGE_PLATFORM HB_PROFILE HB_EDGE_PORT TRUST_PROXY NODE_ENV OPERATOR_ID'

# The keys the stack reads, in the order the examples list them. Only lines that
# start with a key count: the examples are commented, and a comment that happens
# to contain an equals sign is not a key. The bundled database block is
# local-only, so a fleet does not carry it.
inventory_keys() {
  grep -E '^[A-Z_][A-Z0-9_]*=' "$1" | cut -d= -f1 | grep -v '^POSTGRES_' || true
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

# The value of one key in a KEY=value file. Never prints the value of a key that
# is not there.
file_value() {
  local key=$1 file=$2 line value
  [[ -n "$file" && -f "$file" ]] || return 1
  while IFS= read -r line || [[ -n "$line" ]]; do
    case "$line" in
      "$key="*)
        value=${line#*=}
        if ((${#value} >= 2)); then
          case "$value" in
            \"*\") value=${value:1:$((${#value} - 2))} ;;
            \'*\') value=${value:1:$((${#value} - 2))} ;;
          esac
        fi
        printf '%s' "$value"
        return 0
        ;;
    esac
  done <"$file"
  return 1
}

target=""
out=""
secrets=""
while (($# > 0)); do
  case "$1" in
    --out)
      (($# >= 2)) || die "--out needs a path"
      out=$2
      shift 2
      ;;
    --secrets)
      (($# >= 2)) || die "--secrets needs a path"
      secrets=$2
      shift 2
      ;;
    help | -h | --help)
      usage
      exit 0
      ;;
    -*)
      die "unknown option $1"
      ;;
    *)
      [[ -z "$target" ]] || die "one target per run"
      target=$1
      shift
      ;;
  esac
done

[[ -n "$target" ]] || {
  usage
  exit 2
}

repo_root=$(find_repo_root) ||
  die "run from inside the Hummingbird checkout (no pnpm-workspace.yaml above $PWD)"

target_dir="$repo_root/deploy/targets/$target"
[[ -d "$target_dir" ]] ||
  die "no target '$target' (looked in deploy/targets)"

# A target names its adapter. A compose target renders an env file; a target
# that has a control plane keeps its environment there, and rendering one here
# would produce a file nothing reads.
adapter=compose
[[ -f "$target_dir/adapter" ]] && adapter=$(cat "$target_dir/adapter")
[[ "$adapter" == compose ]] ||
  die "the '$target' target is a $adapter target: its environment lives in the provider, not in a file"
target_file="$target_dir/target.conf"
[[ -f "$target_file" ]] || die "$target_file is missing"
[[ -z "$secrets" || -f "$secrets" ]] || die "$secrets does not exist"

# A target file is committed. Refuse any key that is not a knob, so a secret
# cannot quietly live in git.
while IFS= read -r line || [[ -n "$line" ]]; do
  case "$line" in
    '' | '#'*) continue ;;
    *=*) ;;
    *) die "$target_file: not a KEY=value line: $line" ;;
  esac
  key=${line%%=*}
  case " $allowed_keys " in
    *" $key "*) ;;
    *) die "$target_file: $key is not a knob; a secret belongs in the deployment's secret store" ;;
  esac
  [[ "$key" != HB_IMAGE_TAG ]] ||
    die "$target_file: HB_IMAGE_TAG is the tag this run deploys, not a target value"
done <"$target_file"

[[ -n "$out" ]] || out="/etc/flea-market/$target.env"

inventory=$(inventory_keys "$repo_root/deploy/env/staging.example.env")
[[ -n "$inventory" ]] || die "the inventory in deploy/env/staging.example.env is empty"

umask 077
parent=$(dirname "$out")
mkdir -p "$parent"
tmp=$(mktemp "$parent/.render-env.XXXXXX")
trap 'rm -f "$tmp"' EXIT

missing=()
written=0
while IFS= read -r key; do
  value=""
  if [[ "$key" == HB_IMAGE_TAG ]]; then
    value=${HB_IMAGE_TAG-}
    if [[ -z "$value" ]]; then
      missing+=("$key (this run: HB_IMAGE_TAG)")
      continue
    fi
  elif value=$(file_value "$key" "$target_file"); then
    :
  elif value=$(file_value "$key" "$secrets"); then
    :
  elif [[ -n "${!key-}" ]]; then
    value=${!key}
  else
    missing+=("$key")
    continue
  fi
  printf '%s=%s\n' "$key" "$value" >>"$tmp"
  written=$((written + 1))
done <<<"$inventory"

if ((${#missing[@]} > 0)); then
  die "these keys came from nowhere: $(printf '%s, ' "${missing[@]}" | sed 's/, $//')"
fi

mv "$tmp" "$out"
trap - EXIT
printf 'render-env: %s from target %s, %d keys\n' "$out" "$target" "$written"
