#!/usr/bin/env bash
# Usage: upstream-release-base.sh <base-sha> <head-sha>
#
# Prints the commit of the newest upstream release tag that the pull request brings in: reachable
# from <head-sha> but not from <base-sha>. Prints nothing when there is none or when the upstream
# tags cannot be fetched, so callers then run their checks over the whole pull request.
#
# A fork sync pull request carries upstream's own commits and Crowdin catalog updates. Those were
# reviewed upstream, so the fork's commit and catalog policies judge only what sits on top of the
# release. Tags come from the official upstream repository, never from the pull request.
set -euo pipefail

base_sha="$1"
head_sha="$2"
upstream_url="https://github.com/bookorbit/bookorbit.git"
namespace="refs/upstream-releases"

if ! git fetch --quiet --no-tags "$upstream_url" "+refs/tags/v*:$namespace/v*" >/dev/null 2>&1; then
  echo "::warning::Could not fetch upstream release tags; checking the whole pull request." >&2
  exit 0
fi

while read -r ref; do
  commit="$(git rev-parse --verify --quiet "$ref^{commit}")" || continue
  if git merge-base --is-ancestor "$commit" "$head_sha" && ! git merge-base --is-ancestor "$commit" "$base_sha"; then
    echo "::notice::Upstream sync onto ${ref#"$namespace/"}: checking only the changes on top of it." >&2
    echo "$commit"
    exit 0
  fi
done < <(git for-each-ref --sort=-version:refname --format='%(refname)' "$namespace")
