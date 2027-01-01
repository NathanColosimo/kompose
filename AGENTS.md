# Kompose

## Rules

- **Ask before adding a package** to any `package.json`, dev, test and type packages included. First look for a way with what is installed. A research branch that will never be merged may add them.
- **Where an event, a repeat or a clock change has an unclear case, do what Google Calendar does.** Don't ask about it, and don't go looking for rare ones unless they lose data on an ordinary day.
- **An edit shows at once, in its final form, and doesn't jump when the server answers.** Don't drop an optimistic update to save code. The few edits that wait are named in `documents/`.
- **Save titles and notes as they were typed.** Don't fix capitals or spelling.
- **Don't add new storage of tasks, events, the query cache or the session on a device.** That waits for the local-first work.
- **Generate a migration for every schema change, and give it a name that says what it does,** such as `bun run db:generate --name add-task-color`. Commit what it makes. Don't write those files by hand; edit the SQL only to move data. First read "Migrations: expand only" in `documents/ci-cd.md`.
- **Calendar events are moving into our own tables.** Before changing how events are saved, read "Later: calendar tables" in `documents/plugins.md` and ask whether the move replaces the change.

## Notes

- `documents/` has a design note per feature (`ci-cd.md`, `caching.md`, `mobile.md`, `tag-system.md`, ...). Read the matching one before changing that area.
- Effect 4 and TanStack Start changed a lot from what you may remember. Before writing code with them, read the guide the installed version ships: `packages/api/node_modules/effect/AGENTS.md`, `apps/web/node_modules/@tanstack/react-start/skills/react-start/SKILL.md`.
- Before changing `.github/workflows/`, read `documents/ci-cd.md`, including "Testing workflow changes".
- A note in `documents/` holds what the code doesn't say: an invariant that isn't visible where it must be kept, a platform or library quirk and the reason for its workaround, what was tried and dropped, a number a decision rests on, how to run, test or release something, a deliberate product rule. Don't describe the UI, list files or props, or record history. If the code or a comment beside it can say it, put it there. When a change makes a paragraph untrue, fix or delete it; don't add a paragraph that describes what the change did. Most changes need no edit to the docs.
