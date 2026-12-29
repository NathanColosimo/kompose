# Kompose

- `documents/` has a design note per feature (`ci-cd.md`, `caching.md`, `mobile.md`, `tag-system.md`, ...). Read the matching one before changing that area.
- Before changing `.github/workflows/`, read `documents/ci-cd.md`, including "Testing workflow changes".
- A note in `documents/` holds what the code doesn't say: an invariant that isn't visible where it must be kept, a platform or library quirk and the reason for its workaround, what was tried and dropped, a number a decision rests on, how to run, test or release something, a deliberate product rule. Don't describe the UI, list files or props, or record history. If the code or a comment beside it can say it, put it there. When a change makes a paragraph untrue, fix or delete it; don't add a paragraph that describes what the change did. Most changes need no edit to the docs.

## Parallel checks and benchmarks

- When several agents work on one change, split the focused checks between them. Have one agent run the full checks on the final diff. When memory is tight, `bun run type-check --concurrency=2` still checks all workspaces.
- Start synthetic benchmarks with a small input. Run one memory-heavy benchmark at a time and cap its memory before scaling up. On Linux with systemd, prefix the command with `systemd-run --user --scope --quiet -p MemoryMax=2G -p MemorySwapMax=0 --` to limit the whole process tree to 2 GiB without swap.
