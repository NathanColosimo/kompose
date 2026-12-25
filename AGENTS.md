# Kompose

- `documents/` has a design note per feature (`ci-cd.md`, `caching.md`, `mobile.md`, `tag-system.md`, ...). Read the matching one before changing that area.
- Before changing `.github/workflows/`, read `documents/ci-cd.md`, including "Testing workflow changes".
- To run or test a change, use this checkout's sandbox: `bun sandbox up` builds it and serves it at its own address with its own database, and `bun sandbox down` removes it. It can't reach real services. See `documents/sandbox.md`. Never stop or restart Docker or Portless: every other checkout's sandbox runs on them.
- A note in `documents/` holds what the code doesn't say: an invariant that isn't visible where it must be kept, a platform or library quirk and the reason for its workaround, what was tried and dropped, a number a decision rests on, how to run, test or release something, a deliberate product rule. Don't describe the UI, list files or props, or record history. If the code or a comment beside it can say it, put it there. When a change makes a paragraph untrue, fix or delete it; don't add a paragraph that describes what the change did. Most changes need no edit to the docs.
