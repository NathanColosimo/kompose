#!/bin/sh
# Git runs this after it moves the checkout to another commit, through the
# hooks scripts/setup-worktree.sh sets in the clone's config: `git-hook.sh
# <hook> <the hook's arguments>`. It installs the packages that commit wants.
# It never fails the git command and says nothing unless the setup fails.
case $1 in
# $4 is 0 when the checkout only restored files.
post-checkout) [ "$4" = 1 ] || exit 0 ;;
# A rebase ends on other commits than the one post-checkout saw at its start.
post-rewrite) [ "$2" = rebase ] || exit 0 ;;
esac
# Where bun is not on the PATH, whatever made the checkout runs the setup itself.
command -v bun >/dev/null 2>&1 || exit 0
# A hook must not change tracked files, so the lockfile stays as it is.
output=$(sh scripts/setup-worktree.sh --frozen-lockfile 2>&1) ||
    printf '%s\n' "scripts/setup-worktree.sh failed:" "$output" >&2
exit 0
