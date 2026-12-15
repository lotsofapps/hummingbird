#!/usr/bin/env bash
# The one command that starts the platform, on every host.
#
#   scripts/stack.sh build --env-file deploy/env/local.example.env
#   scripts/stack.sh up    --env-file deploy/env/local.example.env
#   scripts/stack.sh logs  --env-file deploy/env/local.example.env creator-api
#   scripts/stack.sh status --env-file deploy/env/local.example.env
#   scripts/stack.sh down  --env-file deploy/env/local.example.env
#
# Every verb goes through the one compose file at the repository root. The env
# file is the only difference between a laptop and the cloud: it carries the
# hostname, ports, DATABASE_URL, NODE_ENV, secrets, image tag, the tunnel
# profile and the image platform. This script reads that file only for the
# profile and the platform; compose reads the rest. It prints the env file PATH
# it was given and never a value from inside it.
#
# build builds the five platform images from the flake, for the platform named
# by HB_IMAGE_PLATFORM (default: the engine's platform), inside a Linux nix
# container, then loads the archives into podman. A local arm64 image and a
# cloud amd64 image are different artifacts, built by this same command with a
# different HB_IMAGE_PLATFORM value.
#
# There is no process supervision here: no record of a process, no
# per-process log and no free-port probe. podman owns the containers, `podman
# compose logs` owns the output, and the edge port is a value in the env file.
# See docs/operations.md.
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
usage: stack.sh <build|push|pull|up|down|logs|status> [--env-file FILE] [options] [service...]

  build   build the five platform images for HB_IMAGE_PLATFORM and load them
  push    push the images this host built to HB_IMAGE_REGISTRY
  pull    pull the platform images from HB_IMAGE_REGISTRY (a host that does not build)
  up      create and start the stack, detached
  down    stop the stack and remove its containers (--volumes too)
  logs    print the last 200 lines of each service (--follow to keep reading)
  status  list the stack's containers

Options:
  --env-file FILE   the environment file to read (default: HB_ENV_FILE, else
                    deploy/env/local.example.env)
  -f, --follow      logs only: keep reading
  -v, --volumes     down only: remove the named volumes as well

Environment: HB_ENV_FILE (default env file), HB_PROFILE (tunnel selects the
cloudflared profile), HB_IMAGE_PLATFORM (linux/arm64 or linux/amd64; default
the engine's platform). Everything else lives in the env file.
EOF
}

die() {
  printf 'stack: %s\n' "$*" >&2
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

# Print one value from the env file without executing anything in it. Values
# are never printed for any other purpose.
env_value() {
  local key=$1 file=$2 line value
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" == "$key="* ]] || continue
    value=${line#*=}
    if ((${#value} >= 2)); then
      case "$value" in
        \"*\") value=${value:1:$((${#value} - 2))} ;;
        \'*\') value=${value:1:$((${#value} - 2))} ;;
      esac
    fi
    printf '%s' "$value"
    return 0
  done <"$file"
  return 0
}

# Map a Linux image platform to the nix system that builds it.
nix_system() {
  case "$1" in
    linux/amd64 | linux/x86_64) printf 'x86_64-linux' ;;
    linux/arm64 | linux/arm64/v8 | linux/aarch64) printf 'aarch64-linux' ;;
    *)
      die "HB_IMAGE_PLATFORM '$1' is not a Linux image platform; use linux/arm64 or linux/amd64"
      ;;
  esac
}

verb=${1:-}
case "$verb" in
  build | push | pull | up | down | logs | status) shift ;;
  help | -h | --help)
    usage
    exit 0
    ;;
  *)
    usage
    exit 2
    ;;
esac

repo_root=$(find_repo_root) ||
  die "run from inside the Hummingbird checkout (no pnpm-workspace.yaml above $PWD)"
cd "$repo_root"

env_file=""
follow=""
volumes=""
services=()
while (($# > 0)); do
  case "$1" in
    --env-file)
      (($# >= 2)) || die "--env-file needs a path"
      env_file=$2
      shift 2
      ;;
    --env-file=*)
      env_file=${1#*=}
      shift
      ;;
    -f | --follow)
      [[ "$verb" == logs ]] || die "$1 is only valid with logs"
      follow=1
      shift
      ;;
    -v | --volumes)
      [[ "$verb" == down ]] || die "$1 is only valid with down"
      volumes=1
      shift
      ;;
    --)
      shift
      services+=("$@")
      break
      ;;
    -*)
      die "unknown option $1"
      ;;
    *)
      services+=("$1")
      shift
      ;;
  esac
done

if [[ -z "$env_file" ]]; then
  env_file=${HB_ENV_FILE:-deploy/env/local.example.env}
fi
[[ -f "$env_file" ]] ||
  die "$env_file does not exist; pass --env-file with the file for this host"
printf 'stack: env %s\n' "$env_file"

require_engine() {
  command -v podman >/dev/null 2>&1 ||
    die "podman is not installed; install podman, then run: podman machine start"
  podman info >/dev/null 2>&1 ||
    die "the podman machine is not running; run: podman machine start"
  podman compose version >/dev/null 2>&1 ||
    die "the podman compose provider is not installed; install podman-compose (it is in nix develop)"
}

# The profiles and the platform are the only values this script reads from the
# env file for the run; compose derives everything else from the same file.
# HB_IMAGE_REGISTRY is read too, and only so `pull` can refuse clearly.
profile=$(env_value HB_PROFILE "$env_file")
platform=$(env_value HB_IMAGE_PLATFORM "$env_file")
registry=$(env_value HB_IMAGE_REGISTRY "$env_file")

# One profile per word, so an env file can ask for the laptop database and the
# tunnel at once without a second compose file.
compose() {
  local -a args=(compose -p hummingbird --env-file "$env_file")
  local p
  for p in $profile; do
    args+=(--profile "$p")
  done
  podman "${args[@]}" "$@"
}

# Does the env file ask for this profile?
has_profile() {
  local want=$1 p
  for p in $profile; do
    [[ "$p" == "$want" ]] && return 0
  done
  return 1
}

# The status line of one GET against a local port, without curl or wget. A
# deployment host has bash and not much else, and the readiness gate below must
# not depend on a client that is missing on the day it matters. Prints nothing
# when the port refuses or answers nothing in time.
http_status() {
  local port=$1 path=$2 line code
  # The subshell silences the connect error: a port that is not listening yet is
  # the normal case here, not something to print twelve times a second.
  line=$(
    exec 2>/dev/null
    exec 3<>"/dev/tcp/127.0.0.1/$port" || exit 1
    printf 'GET %s HTTP/1.0\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n' "$path" >&3 || exit 1
    IFS= read -r -t 5 first <&3 || exit 1
    printf '%s' "$first"
  ) || return 1
  read -r _ code _ <<<"$line" || true
  [[ "$code" =~ ^[0-9]{3}$ ]] || return 1
  printf '%s' "$code"
}

# Readiness, not liveness: /readyz queries the database on every call, so a
# stack that answers it can serve. Traffic moves only after this returns, which
# is why `up` ends here and a deploy script does not need its own probe.
wait_ready() {
  local port=$1 deadline=${2:-120} started=$SECONDS code
  while ((SECONDS - started < deadline)); do
    code=$(http_status "$port" /readyz || true)
    if [[ "$code" == 200 ]]; then
      echo "stack: serving, /readyz 200 on 127.0.0.1:$port after $((SECONDS - started))s"
      return 0
    fi
    sleep 2
  done
  return 1
}

cmd_build() {
  [[ -n "$platform" ]] ||
    platform="linux/$(podman info --format '{{.Host.Arch}}')"
  local system
  system=$(nix_system "$platform")

  # The builder container reads the archives back through a bind mount, and a
  # podman VM mounts only its configured directories (/Users, /private,
  # /var/folders on a Mac) - not $TMPDIR, which inside a nix shell is
  # /tmp/nix-shell.*. Building the output directory under the repository keeps
  # it on a path the VM can see on every host.
  local out
  mkdir -p "$repo_root/var"
  out=$(mktemp -d "$repo_root/var/image-build.XXXXXX")
  # shellcheck disable=SC2064 # $out is meant as it is now, not when the trap runs
  trap "rm -rf '$out'" EXIT

  # One builder store per target system: the container is disposable, its nix
  # store is not, so a second build reuses the first build's downloads.
  local store="hummingbird-nix-builder-${system}"
  podman volume create --ignore "$store" >/dev/null

  echo "stack: building the $system images in a Linux container (platform $platform)"
  podman run --rm --platform "$platform" \
    --volume "$store:/nix" \
    --volume "$repo_root:/src:ro" \
    --volume "$out:/out" \
    --workdir /src \
    docker.io/nixos/nix:latest \
    bash -euo pipefail -c "
      nix --extra-experimental-features 'nix-command flakes' build \
        --no-link --print-out-paths \
        --option filter-syscalls false \
        --option http-connections 8 \
        --option extra-platforms '$system' \
        'path:/src#packages.$system.creator-api-image' \
        'path:/src#packages.$system.usage-api-image' \
        'path:/src#packages.$system.buyer-image' \
        'path:/src#packages.$system.jobs-image' \
        'path:/src#packages.$system.edge-image' |
      while read -r path; do
        # buildLayeredImage puts the archive at the store path itself; a
        # directory of archives is accepted too, so either layout loads.
        if [ -d \"\$path\" ]; then cp \"\$path\"/*.tar.gz /out/; else cp \"\$path\" /out/; fi
      done
    "

  local -a archives=()
  shopt -s nullglob
  archives=("$out"/*.tar.gz)
  shopt -u nullglob
  ((${#archives[@]} > 0)) || die "the image build produced no archives in $out"

  local archive
  for archive in "${archives[@]}"; do
    echo "stack: loading $(basename "$archive")"
    podman load -i "$archive"
  done
  rm -rf "$out"
  trap - EXIT
  echo "stack: built and loaded the $system images (tag from the image, not this script)"
}

# Tag every image this checkout built with the registry prefix and push it. The
# build loads each archive as localhost/<name>:<tag>; a host asks for
# <registry>/<name>:<tag>, so the prefix is the whole difference. The tag is the
# one the image already carries, so nothing here invents a version.
cmd_push() {
  [[ -n "$registry" ]] ||
    die "push needs HB_IMAGE_REGISTRY in $env_file; build here, then name the registry this fleet pulls from"
  local -a refs=()
  local ref
  while IFS= read -r ref; do
    refs+=("$ref")
  done < <(podman images --format '{{.Repository}}:{{.Tag}}' |
    grep -E '(^|/)hummingbird-[a-z-]+:[^:]+$' || true)
  ((${#refs[@]} > 0)) ||
    die "no hummingbird images to push; run scripts/stack.sh build first"

  local name
  for ref in "${refs[@]}"; do
    name=${ref#localhost/}
    podman tag "$ref" "${registry}${name}"
    podman push "${registry}${name}"
  done
  echo "stack: pushed ${#refs[@]} images to ${registry}"
}

# A host that receives its images. The registry and the tag are the only
# inputs, so a fleet host needs network and no nix; a host that builds its own
# images runs `build` instead.
cmd_pull() {
  [[ -n "$registry" ]] ||
    die "pull needs HB_IMAGE_REGISTRY in $env_file; run scripts/stack.sh build on a host that makes its own images"
  compose pull
}

# The one container a service has. Compose labels every container with the
# project and the service name, so this does not depend on the container's name
# or on the order the containers were made.
container_id() {
  podman ps -aq \
    --filter 'label=io.podman.compose.project=hummingbird' \
    --filter "label=io.podman.compose.service=$1" | head -n 1
}

# Wait for one service to report healthy. The budget matches the healthcheck's
# own (postgres retries 20 times at 5 s); past it, the container is not coming
# up and the operator needs the log, not a longer wait.
wait_healthy() {
  local service=$1 id status tries=0
  while :; do
    id=$(container_id "$service" || true)
    status=""
    if [[ -n "$id" ]]; then
      status=$(podman inspect --format '{{.State.Health.Status}}' "$id" 2>/dev/null || true)
    fi
    if [[ "$status" == healthy ]]; then
      return 0
    fi
    tries=$((tries + 1))
    if ((tries >= 120)); then
      die "$service did not become healthy after 120s (status: ${status:-no container}); see scripts/stack.sh logs $service"
    fi
    sleep 1
  done
}

# The one-shot migration job is not started with the rest: every `depends_on`
# becomes a podman `--requires`, and podman cannot start a container that
# requires one which has already exited. So `migrate` runs alone, its exit code
# is read, and only then do the long-running services start. The container stays
# behind, exited 0, so `down` removes it like any other member of the stack.
cmd_up() {
  local id code
  # The bundled database is the `local` profile. A host pointed at a managed
  # server starts no database and waits for nothing here.
  if has_profile local; then
    compose up -d postgres
    wait_healthy postgres
  fi
  compose up -d migrate
  id=$(container_id migrate || true)
  [[ -n "$id" ]] ||
    die "the migration container is missing; see scripts/stack.sh logs migrate"
  code=$(podman wait "$id")
  [[ "$code" == 0 ]] ||
    die "migrate exited $code; the stack is not started. Read: scripts/stack.sh logs migrate"

  # `migrate` already ran above; start everything else the compose file
  # defines, which is the profile's service set for this env file.
  local -a start=()
  if ((${#services[@]} > 0)); then
    start=("${services[@]}")
  else
    local name
    while IFS= read -r name; do
      [[ "$name" == migrate ]] || start+=("$name")
    done < <(compose config --services)
  fi
  compose up -d --remove-orphans "${start[@]}"

  # `up` means the stack serves, not that the containers exist. The edge port is
  # the one address every host has, and /readyz behind it proves the database.
  local port
  port=$(env_value HB_EDGE_PORT "$env_file")
  port=${port:-8080}
  wait_ready "$port" 120 ||
    die "the containers are up but /readyz did not answer 200 on 127.0.0.1:$port within 120s; read: scripts/stack.sh logs --env-file $env_file"
}

cmd_down() {
  local -a args=(down)
  if [[ -n "$volumes" ]]; then
    args+=(--volumes)
  fi
  compose "${args[@]}" "${services[@]+"${services[@]}"}"
  echo "stack: down"
}

cmd_logs() {
  local -a args=(logs --tail 200)
  if [[ -n "$follow" ]]; then
    args+=(--follow)
  fi
  compose "${args[@]}" "${services[@]+"${services[@]}"}"
}

cmd_status() {
  compose ps "${services[@]+"${services[@]}"}"
}

require_engine

case "$verb" in
  build) cmd_build ;;
  push) cmd_push ;;
  pull) cmd_pull ;;
  up) cmd_up ;;
  down) cmd_down ;;
  logs) cmd_logs ;;
  status) cmd_status ;;
esac
