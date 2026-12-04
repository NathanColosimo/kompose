#!/usr/bin/env bash
# Usage: shipped-newer.sh <shipped tag>
#
# Succeeds when the tag already marks a commit newer than this run's
# ($GITHUB_SHA is behind it on main), so shipping this run would move the
# target backwards. Fails when the target should ship: the tag is missing, is
# this commit (a rerun), or is older.
#
# Release jobs take their turn in the order they reach the concurrency group,
# not in commit order, so a run for an older commit can come after a newer
# one's. Needs full history and current tags (checkout with fetch-depth: 0).
set -euo pipefail

tag=$1
shipped=$(git rev-parse --verify --quiet "refs/tags/$tag^{commit}") || exit 1
[[ "$shipped" != "$GITHUB_SHA" ]] || exit 1
git merge-base --is-ancestor "$GITHUB_SHA" "$shipped" || exit 1
echo "::notice::Not shipping ${GITHUB_SHA:0:8}: $tag is already at the newer ${shipped:0:8}."
