#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 The stockpot authors

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

# Keep the body and headers private, and never follow a redirect with form data.
request() {
  local expected=$1 path=$2 status
  shift 2
  status=$(curl -q --silent --ipv4 --noproxy '*' --max-time 15 \
    --header 'Accept-Language: en' --dump-header "$scratch/headers" \
    --output "$scratch/body" --write-out '%{http_code}' "$@" "$origin$path")
  [[ $status == "$expected" ]] || fail "HTTP $path returned $status, expected $expected."
}

expect_location() {
  local location
  location=$(awk 'tolower($1) == "location:" { sub(/\r$/, ""); print $2 }' "$scratch/headers")
  [[ $location == "$1" ]] || fail "Expected redirect to $1."
}

check_health() {
  request 200 /healthz
  jq -e '.database == "ok" and .runner == "ok" and .engines.gemini == "not configured"' \
    "$scratch/body" >/dev/null 2>&1 || fail 'Expected a working database and runner, with Gemini unconfigured.'
}

check_unclaimed() {
  request 302 /
  expect_location /signin
  request 303 /signin
  expect_location /setup
}

claim_owner() {
  check_unclaimed
  # The log may also contain plain text. Keep only the latest matching JSON message.
  jq -Rjse '[split("\n")[] | fromjson? | .message? | strings |
    capture("enter the setup code (?<code>[A-Z0-9]{4}(-[A-Z0-9]{4}){3})\\. The code works").code
  ] | last // empty' "$1" >"$scratch/code" 2>/dev/null || fail 'Missing the current setup code.'
  openssl rand -hex 24 | tr -d '\n' >"$scratch/password"
  # curl's name@file loads the exact file contents. Neither secret goes into its arguments.
  local -a form=(
    --data-urlencode "code@$scratch/code"
    --data-urlencode "password@$scratch/password"
    --data-urlencode "confirmation@$scratch/password"
  )

  request 403 /setup --header 'Origin: https://other.example' "${form[@]}"
  check_unclaimed
  request 303 /setup --header "Origin: $origin" --cookie-jar "$scratch/owner.cookies" "${form[@]}"
  expect_location /onboarding
  check_onboarding "$scratch/owner.cookies"
}

check_onboarding() {
  awk -F '\t' '$6 == "stockpot_session" && $7 != "" { found = 1 } END { exit !found }' "$1" \
    || fail 'Expected a session cookie.'
  request 200 /onboarding --cookie "$1"
  grep -Fq 'Connect an engine' "$scratch/body" || fail 'Expected the English engine onboarding page.'
}

check_client_asset() {
  local asset
  asset=$(awk 'match($0, /\/_astro\/[[:alnum:]_.-]+\.css/) {
    print substr($0, RSTART, RLENGTH); exit
  }' "$scratch/body")
  [[ -n $asset ]] || fail 'Onboarding did not reference a built stylesheet.'
  request 200 "$asset"
  [[ -s $scratch/body ]] || fail 'The built stylesheet was empty.'
  grep -Eiq '^content-type:[[:blank:]]*text/css([;[:space:]]|$)' "$scratch/headers" \
    || fail 'Expected a stylesheet response.'
}

check_persisted_owner() {
  check_onboarding "$scratch/owner.cookies"

  # Start with a new browser profile and follow its sign-in route using the original password.
  request 302 /
  expect_location /signin
  request 303 /setup
  expect_location /signin
  request 200 /signin --cookie-jar "$scratch/new.cookies"
  grep -Fq 'Sign in to stockpot' "$scratch/body" || fail 'Expected the English sign-in page.'
  request 303 /signin --header "Origin: $origin" --cookie "$scratch/new.cookies" \
    --cookie-jar "$scratch/new.cookies" --data-urlencode "password@$scratch/password"
  expect_location /
  request 303 / --cookie "$scratch/new.cookies"
  expect_location /onboarding
  check_onboarding "$scratch/new.cookies"
}

compose_project() {
  docker compose --project-name "$project" "$@"
}

container_id() {
  local id
  id=$(compose_project ps --all --quiet --no-trunc stockpot) || return
  [[ $id =~ ^[a-f0-9]{64}$ ]] || fail 'Expected exactly one Compose container.'
  printf '%s\n' "$id"
}

container_state() {
  docker inspect --type container --format \
    '{{.State.Status}} exit={{.State.ExitCode}}{{if .State.Health}} health={{.State.Health.Status}}{{end}}' "$1"
}

cleanup() {
  local status=$? name id
  for name in "$restore_project" "$project"; do
    [[ -n $name ]] || continue
    if (( status != 0 )) && id=$(project="$name" container_id 2>/dev/null); then
      printf 'Container state for %s: ' "$name" >&2
      container_state "$id" >&2 2>/dev/null || printf 'unavailable\n' >&2
    fi
    if ! project="$name" compose_project down --volumes --timeout 10 >"$scratch/$name-down.log" 2>&1; then
      printf 'Could not remove %s and its volumes.\n' "$name" >&2
      if (( status == 0 )); then status=1; fi
    fi
  done
  if ! rm -rf -- "$inside_marker" "$outside_marker" "$scratch"; then
    printf 'Could not remove smoke test files.\n' >&2
    if (( status == 0 )); then status=1; fi
  fi
  exit "$status"
}

audit_context() {
  local marker
  inside_marker=$(mktemp -d packages/app/src/smoke-context.XXXXXXXX)
  outside_marker=$(mktemp -d deploy/docker/smoke-context.XXXXXXXX)
  mkdir -p "$inside_marker/.local/deeper" "$inside_marker/secrets" "$inside_marker/fixtures"
  local -a excluded=(
    "$outside_marker/marker.ts"
    "$inside_marker/.local/marker.ts"
    "$inside_marker/.local/deeper/marker.ts"
    "$inside_marker/secrets/marker.ts"
    "$inside_marker/fixtures/marker.ts"
    "$inside_marker/marker.spec.ts"
    "$inside_marker/private.env"
  )
  for marker in "${excluded[@]}"; do
    printf 'Synthetic smoke test data\n' >"$marker"
  done

  docker buildx build --file - --output "$scratch/audit" . >"$scratch/audit.log" 2>&1 <<'DOCKERFILE'
FROM scratch
COPY . /context/
DOCKERFILE
  [[ -f $scratch/audit/context/packages/app/src/middleware.ts ]] || fail 'Context audit did not copy app sources.'
  for marker in "${excluded[@]}"; do
    [[ ! -e $scratch/audit/context/$marker ]] || fail "A synthetic private file entered the build context: $marker"
  done
}

data_volume() {
  docker inspect --type container --format '{{json .Mounts}}' "$1" |
    jq -er 'map(select(.Destination == "/data")) |
      select(length == 1 and .[0].Type == "volume" and .[0].RW and (.[0].Name | length > 0)) | .[0].Name'
}

check_container() {
  local id=$1 arch=$2 image platform pin version uid gid mode bindings state file restart probe
  image=$(docker inspect --type container --format '{{.Image}}' "$id")
  platform=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")
  [[ $platform == "linux/$arch" ]] || fail "Image platform $platform, expected linux/$arch."

  pin=$(jq -er '.packageManager | select(startswith("bun@")) | sub("^bun@"; "")' package.json)
  version=$(docker exec "$id" bun --version)
  [[ $version == "$pin" ]] || fail 'Image Bun version differs from packageManager.'

  uid=$(docker exec "$id" id -u)
  gid=$(docker exec "$id" id -g)
  mode=$(docker exec "$id" stat -c '%a:%u:%g' /data)
  [[ $uid == 1000 && $gid == 1000 && $mode == 700:1000:1000 ]] \
    || fail 'Expected runtime UID:GID 1000:1000 and /data mode 0700 owned by that user.'
  for file in LICENSE THIRD_PARTY_NOTICES.md; do
    docker exec "$id" cat "/app/$file" >"$scratch/installed-license"
    cmp -s "$file" "$scratch/installed-license" || fail "Image copy of $file differs from the checkout."
  done

  state=$(container_state "$id")
  [[ $state == 'running exit=0 health=healthy' ]] || fail 'Container is not running and healthy.'
  restart=$(docker inspect --type container --format '{{.HostConfig.RestartPolicy.Name}}' "$id")
  [[ $restart == unless-stopped ]] || fail 'Expected the service to restart unless stopped.'
  # Run the image's own health check as it would run with a proxy that has no loopback exception.
  probe=$(docker inspect --type container --format '{{json .Config.Healthcheck.Test}}' "$id" |
    jq -er 'select(.[0:3] == ["CMD", "bun", "-e"]) | .[3]')
  docker exec -e HTTP_PROXY=http://127.0.0.1:9 -e http_proxy=http://127.0.0.1:9 "$id" bun -e "$probe" \
    || fail 'The health check went through the proxy.'
  bindings=$(docker inspect --type container --format '{{json .NetworkSettings.Ports}}' "$id")
  jq -e '[to_entries[] | .key as $port | .value[]? | [$port, .HostIp, .HostPort]] ==
    [["4321/tcp", "127.0.0.1", "4321"]]' <<<"$bindings" >/dev/null 2>&1 \
    || fail 'Expected one published port on 127.0.0.1:4321.'
}

check_release_image() {
  local image revision source_url
  image=$(docker inspect --type container --format '{{.Image}}' "$1")
  revision=$(git rev-parse HEAD)
  source_url="${GITHUB_SERVER_URL:?}/${GITHUB_REPOSITORY:?}"
  docker image inspect "$image" |
    jq -e --arg ref "$2" --arg version "$3" --arg revision "$revision" --arg source "$source_url" '
      .[0] |
      (if ($ref | contains("@")) then ((.RepoDigests // []) | index($ref)) != null
       else ((.RepoTags // []) | index($ref)) != null end) and
      (.Config.Labels | .["org.opencontainers.image.revision"] == $revision and
        .["org.opencontainers.image.version"] == $version and
        .["org.opencontainers.image.licenses"] == "AGPL-3.0-or-later" and
        .["org.opencontainers.image.title"] == "stockpot" and
        .["org.opencontainers.image.source"] == $source)
    ' >/dev/null || fail 'Container image reference or OCI labels differ from the release build.'
}

# Read the guide's fenced blocks so the smoke run tests the documented configuration and commands.
read_recipe() {
  awk -v marker="<!-- docker-smoke: $1 -->" -v lang="${2:-bash}" '
    $0 == marker { marked = 1; next }
    marked && !body && NF {
      if ($0 != "```" lang) exit 1
      body = 1
      next
    }
    body && $0 == "```" { closed = 1; exit }
    body { print }
    END { if (!closed) exit 1 }
  ' docs/install/docker.md
}

check_backup_restore() {
  local arch=$1 original_id=$2 original_volume=$3 restored_id
  local backup="$scratch/data.tar.gz"
  read_recipe backup >"$scratch/backup.sh" || fail 'Missing the documented backup commands.'
  read_recipe restore >"$scratch/restore.sh" || fail 'Missing the documented restore commands.'
  project="$project" backup="$backup" bash "$scratch/backup.sh" >"$scratch/backup.log" 2>&1

  restore_project="$project-restore"
  head -c 32 "$backup" >"$scratch/truncated.tar.gz"
  if project="$project" restore_project="$restore_project" backup="$scratch/truncated.tar.gz" \
    bash "$scratch/restore.sh" >"$scratch/truncated.log" 2>&1; then
    fail 'Restore accepted a truncated archive.'
  fi
  if docker volume inspect "${restore_project}_data" >/dev/null 2>&1; then
    fail 'Restore created a volume for a truncated archive.'
  fi

  project="$project" restore_project="$restore_project" backup="$backup" \
    bash "$scratch/restore.sh" >"$scratch/restore.log" 2>&1
  restored_id=$(project="$restore_project" container_id)
  [[ $(data_volume "$restored_id") == "${restore_project}_data" ]] \
    || fail 'Restore did not use the replacement volume.'
  [[ $(docker exec "$restored_id" stat -c '%u:%g' /data/stockpot.db) == 1000:1000 ]] \
    || fail 'The restored database is not owned by the runtime user.'
  check_container "$restored_id" "$arch"
  check_health
  check_persisted_owner

  project="$restore_project" compose_project down >"$scratch/restore-down.log" 2>&1
  if project="$project" restore_project="$restore_project" backup="$backup" \
    bash "$scratch/restore.sh" >"$scratch/nonempty.log" 2>&1; then
    fail 'Restore accepted a nonempty volume.'
  fi
  grep -Fxq 'Restore volume is not empty.' "$scratch/nonempty.log" \
    || fail 'The restore retry did not reach the nonempty-volume check.'

  [[ $(data_volume "$original_id") == "$original_volume" ]] || fail 'Restore changed the original volume mount.'
  compose_project up --no-build --wait --wait-timeout 120 </dev/null >"$scratch/original.log" 2>&1
  check_health
  check_persisted_owner
}

check_daily_restore() {
  local id daily=stockpot-2000-01-01.db
  read_recipe daily >"$scratch/daily.sh" || fail 'Missing the documented daily restore commands.'
  # The scheduled job runs at night, so make a snapshot of the claimed database the way it does.
  id=$(container_id)
  docker exec "$id" sh -ec 'mkdir -p -m 700 /data/backups'
  docker exec "$id" bun -e "import { Database } from 'bun:sqlite'; \
    new Database('/data/stockpot.db').run(\"VACUUM INTO '/data/backups/$daily'\")"

  if project="$project" daily=../stockpot.db bash "$scratch/daily.sh" >"$scratch/daily-name.log" 2>&1; then
    fail 'Daily restore accepted a file that is not a daily backup.'
  fi
  project="$project" daily="$daily" bash "$scratch/daily.sh" >"$scratch/daily.log" 2>&1
  id=$(container_id)
  docker exec "$id" sh -ec 'set -- /data/damaged-*/stockpot.db; test "$#" -eq 1; test -s "$1"' \
    || fail 'The replaced database was not kept.'
  [[ $(docker exec "$id" stat -c '%a:%u:%g' /data/stockpot.db) == 600:1000:1000 ]] \
    || fail 'The restored daily backup has the wrong mode or owner.'
  check_health
  check_persisted_owner
}

main() {
  set +x
  set -Eeuo pipefail
  umask 077

  local arch=${1:-} ref=${2:-} version=${3:-} machine id volume new_id new_volume state
  local -a up_options=()
  local usage='Usage: bash deploy/docker/smoke.sh <amd64|arm64> [<image-ref> <version>]'
  case $# in
    1) ;;
    3)
      [[ $ref =~ ^[a-z0-9][a-z0-9./_-]*(:[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}|@sha256:[0-9a-f]{64})$ && -n $version ]] ||
        fail "$usage"
      up_options=(--no-build --pull missing)
      ;;
    *) fail "$usage" ;;
  esac
  machine=$(uname -sm)
  case "$arch:$machine" in
    'amd64:Linux x86_64' | 'arm64:Linux aarch64') ;;
    *) fail "Run on a native Linux amd64 or arm64 runner: bash deploy/docker/smoke.sh amd64|arm64." ;;
  esac
  [[ ! -e .env && ! -L .env ]] || fail 'Expected a checkout without .env.'
  unset COMPOSE_PATH_SEPARATOR
  export COMPOSE_FILE=compose.yaml
  unset STOCKPOT_PUBLIC_ORIGIN STOCKPOT_SOURCE_URL TZ COMPOSE_ENV_FILES

  # The EXIT trap also needs these after main returns.
  origin=http://localhost:4321
  project=''
  restore_project=''
  inside_marker=''
  outside_marker=''
  scratch=$(mktemp -d)
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  trap 'printf "Smoke command failed at line %d.\n" "$LINENO" >&2' ERR

  if [[ -n $ref ]]; then
    read_recipe image yaml | sed "s|^    image: .*|    image: '$ref'|" >"$scratch/compose.override.yaml"
    export COMPOSE_FILE="compose.yaml:$scratch/compose.override.yaml"
  else
    [[ ! -e compose.override.yaml && ! -L compose.override.yaml ]] || fail 'Expected no compose.override.yaml.'
    printf 'Checking the filtered Docker build context.\n'
    audit_context
  fi

  project=$(openssl rand -hex 8)
  project="stockpot-smoke-$project"
  printf 'Starting the clean Compose install on %s.\n' "$arch"
  compose_project config -q
  if [[ -n $ref ]]; then
    compose_project config --format json |
      jq -e --arg ref "$ref" '.services.stockpot | .image == $ref and .build == null' >/dev/null ||
      fail 'The documented override must select the release image and remove the build context.'
  fi
  compose_project up "${up_options[@]}" --wait --wait-timeout 120 </dev/null >"$scratch/up.log" 2>&1
  id=$(container_id)
  check_container "$id" "$arch"
  if [[ -n $ref ]]; then
    check_release_image "$id" "$ref" "$version"
  fi
  volume=$(data_volume "$id") || fail 'Expected a writable named volume at /data.'
  [[ $volume == "${project}_data" ]] || fail 'Expected the smoke project to own its data volume.'
  check_health
  docker logs "$id" >"$scratch/server.log" 2>&1
  claim_owner "$scratch/server.log"
  check_client_asset

  printf 'Stopping and recreating the Compose container.\n'
  compose_project stop stockpot >"$scratch/stop.log" 2>&1
  state=$(container_state "$id")
  [[ $state == 'exited exit=0' || $state == 'exited exit=0 health='* ]] \
    || fail 'Expected a clean container exit after stop.'
  compose_project up "${up_options[@]}" --force-recreate --wait --wait-timeout 120 </dev/null >"$scratch/recreate.log" 2>&1
  new_id=$(container_id)
  [[ $new_id != "$id" ]] || fail 'Compose did not replace the container.'
  new_volume=$(data_volume "$new_id") || fail 'Replacement lost its writable named volume.'
  [[ $new_volume == "$volume" ]] || fail 'Replacement used a different data volume.'
  check_health
  check_persisted_owner

  printf 'Backing up and restoring the claimed install in a separate Compose project.\n'
  check_backup_restore "$arch" "$new_id" "$volume"

  printf 'Restoring a daily backup in place.\n'
  check_daily_restore
  printf 'Compose smoke passed on %s.\n' "$arch"
}

# The HTTP functions can also be sourced for use with a locally built production server.
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  main "$@"
fi
