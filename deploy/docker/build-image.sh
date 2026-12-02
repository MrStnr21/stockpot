#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 The stockpot authors

set -euo pipefail

usage() {
  printf '%s\n' 'Usage: bash deploy/docker/build-image.sh <amd64|arm64> push <image>|load <tag>' >&2
  exit 1
}

[[ $# == 3 ]] || usage
arch=$1 mode=$2 ref=$3
machine=$(uname -sm)
case "$arch:$machine" in
  'amd64:Linux x86_64' | 'arm64:Linux aarch64') ;;
  *) usage ;;
esac

: "${BUILDKIT_IMAGE:?}" "${GITHUB_SHA:?}" "${GITHUB_SERVER_URL:?}" "${GITHUB_REPOSITORY:?}" "${VERSION:?}"
: "${IMAGE_DESCRIPTION:?}"
[[ $(git rev-parse HEAD) == "$GITHUB_SHA" ]] || { printf '%s\n' 'Checkout does not match GITHUB_SHA.' >&2; exit 1; }
case "$mode" in
  push)
    [[ $ref == "ghcr.io/${GITHUB_REPOSITORY,,}" ]] || usage
    output=(--output "type=image,name=$ref,push-by-digest=true,name-canonical=true,push=true,oci-mediatypes=true")
    ;;
  load)
    [[ $ref =~ ^[a-z0-9][a-z0-9./_-]*:[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$ && ${ref##*:} == "$VERSION" ]] || usage
    output=(--load --tag "$ref")
    ;;
  *) usage ;;
esac

created=$(TZ=UTC git show -s --format=%cd --date=iso-strict-local "$GITHUB_SHA")
source_url="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY"
scratch=$(mktemp -d)
builder=''
trap 'rm -rf -- "$scratch"; if [[ -n $builder ]]; then docker buildx rm "$builder" >&2; fi' EXIT
builder=$(docker buildx create --driver docker-container --driver-opt "image=$BUILDKIT_IMAGE")
docker buildx build --builder "$builder" --platform "linux/$arch" \
  --no-cache --provenance=false --sbom=false --metadata-file "$scratch/build.json" \
  --label 'org.opencontainers.image.title=stockpot' \
  --label "org.opencontainers.image.description=$IMAGE_DESCRIPTION" \
  --label "org.opencontainers.image.source=$source_url" \
  --label "org.opencontainers.image.url=$source_url" \
  --label 'org.opencontainers.image.licenses=AGPL-3.0-or-later' \
  --label "org.opencontainers.image.version=$VERSION" \
  --label "org.opencontainers.image.revision=$GITHUB_SHA" \
  --label "org.opencontainers.image.created=$created" \
  "${output[@]}" . >&2

if [[ $mode == push ]]; then
  digest=$(jq -er '."containerimage.digest" | strings | select(test("^sha256:[0-9a-f]{64}$"))' "$scratch/build.json")
  ref="$ref@$digest"
fi
printf '%s\n' "$ref"
