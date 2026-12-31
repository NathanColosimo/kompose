#!/bin/sh
# Prepare a new git worktree for work: copy the git-ignored .env files from the
# main checkout, then install dependencies. T3 Code runs the main checkout's
# copy of this when it creates a worktree (see t3.json), so it also covers a
# branch that predates this file. By hand, run it from inside the worktree.
set -eu

main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
here=$(git rev-parse --show-toplevel)

if [ "$main" != "$here" ]; then
    # Agent tools keep their own worktrees under .claude/worktrees in the main
    # checkout. Their .env copies are not this project's config.
    (cd "$main" && find . \( -name node_modules -o -name .git -o -path ./.claude/worktrees \) -prune \
        -o -name '.env*' ! -name '*.example' -type f -print) |
        while read -r file; do
            [ -e "$here/$file" ] && continue
            git -C "$main" check-ignore -q "$file" || continue
            mkdir -p "$here/$(dirname "$file")"
            cp "$main/$file" "$here/$file"
        done
fi

cd "$here"
# On Linux, Bun hardlinks every file from its cache. On btrfs those links get
# write-heavy once many worktrees hold them: over 1 GB written for one install
# on a hard disk, which stalls it for everyone else. Copy mode makes btrfs share
# the file data instead, as macOS does by default: about 150 MB on the same
# disk. Bun ignores `backend` in bunfig.toml, so it has to be the flag.
if [ "$(uname)" = Linux ] && [ "$(stat -f -c %T .)" = btrfs ]; then
    bun install --backend=copyfile
else
    bun install
fi
