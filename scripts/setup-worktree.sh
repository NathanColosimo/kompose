#!/bin/sh
# Make this checkout ready to work in: copy the git-ignored .env files from the
# main checkout, then install packages. Safe to run again: with nothing to do
# it takes under 0.1 s. T3 Code runs it for a new worktree (t3.json) and git
# runs it after a checkout, a merge or a rebase (scripts/git-hook.sh). By hand,
# run it from inside the checkout. Arguments go to `bun install`.
set -eu

# As a git hook this inherits git's own GIT_DIR, which would send the commands
# below to the wrong checkout.
unset $(git rev-parse --local-env-vars)

git_dir=$(git rev-parse --path-format=absolute --git-common-dir)
main=$(dirname "$git_dir")
here=$(git rev-parse --show-toplevel)
cd "$here"

# Git runs this script after a checkout, a merge or a rebase once the clone's
# config names scripts/git-hook.sh as a hook for each (git 2.54 or later). A
# checkout whose branch has no such file skips it. They are not files in
# .git/hooks because `git lfs install` fails on a hook file it did not write.
if ! git config get hook.setup-post-rewrite.event >/dev/null; then
    for hook in post-checkout post-merge post-rewrite; do
        git config set "hook.setup-$hook.command" "[ ! -f scripts/git-hook.sh ] || sh scripts/git-hook.sh $hook" &&
            git config set "hook.setup-$hook.event" "$hook" && continue
        # The last one stays unset, so the next run tries again.
        echo "setup-worktree: could not add the $hook hook" >&2
        break
    done
fi

# The main checkout's git-ignored .env files that this one lacks.
if [ "$main" != "$here" ]; then
    git -C "$main" ls-files --others --ignored --exclude-standard --directory |
        grep -E '(^|/)\.env[^/]*$' |
        while read -r file; do
            [ -e "$file" ] && continue
            mkdir -p "$(dirname "$file")"
            cp "$main/$file" "$file"
        done
fi

# On btrfs, a checkout with no node_modules starts from a snapshot of the one
# saved for the same install, so a worktree writes a few megabytes instead of
# every package again. The saved ones live in the main checkout's .git, which
# is on the worktrees' drive. If a step here fails, the install below does the
# work.
saved=
if [ ! -e node_modules ] && command -v btrfs >/dev/null && [ "$(stat -f -c %T .)" = btrfs ]; then
    # Everything an install reads.
    stamp=$({
        bun --version
        cat "${XDG_CONFIG_HOME:-$HOME}/.bunfig.toml" 2>/dev/null || :
        git ls-files -z -- bun.lock bunfig.toml package.json '*/package.json' | xargs -0 cat
    } | git hash-object --stdin)
    saved=$git_dir/saved-node_modules/$stamp
    if [ -d "$saved/node_modules" ]; then
        btrfs subvolume snapshot "$saved/node_modules" node_modules >/dev/null && touch "$saved" || :
        saved=
    else
        btrfs subvolume create node_modules >/dev/null || saved=
    fi
fi

# Over a snapshot this only links each workspace's packages.
bun install "$@"

# The rest saves this install for later worktrees, and a failure there must not
# fail the setup. Only an install into an empty folder is saved: Bun never
# removes a package, so any other would hand packages this lockfile dropped to
# every new worktree. mkdir lets one of two first installs save, and a snapshot
# appears whole.
[ -n "$saved" ] || exit 0
set +e
mkdir -p "$(dirname "$saved")" && mkdir "$saved" 2>/dev/null || exit 0
btrfs subvolume snapshot node_modules "$saved/node_modules" >/dev/null || rmdir "$saved"
# Drop the ones no worktree has started from in a week. Renamed first, so a
# worktree never starts from one that is half deleted.
find "$(dirname "$saved")" -mindepth 1 -maxdepth 1 -mtime +7 | while read -r old; do
    mv "$old" "$old.old" && rm -rf "$old.old"
done
exit 0
