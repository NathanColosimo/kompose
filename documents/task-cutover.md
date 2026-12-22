# Repeating task cutover

Run the conversion offline against a scratch restore first. Use the API
environment with a direct Postgres connection. The audit reads legacy
columns only. The conversion needs the template and occurrence columns
from the storage migration.

```sh
bun run --cwd packages/api audit:task-series America/New_York
bun run --cwd packages/api convert:task-series America/New_York --apply
```

Use the owner's timezone for overdue counts. A gap might be a skip or a
move. Review every flagged series before passing its ID as an additional
argument after `--apply`. Those series lose repetition and keep their
task content, timestamps and tags as standalone tasks with new IDs.
Existing standalone tasks keep their IDs. Stop if that would affect
too many series. The command repeats the audit under a write lock and
requires an exact list of ambiguous series. Run it once, before the new
app creates any templates. A legacy rule with no parent can look like a
new template. The command refuses a database with saved occurrences.

The web release promotes automatically. Land the storage expansion first.
Schedule a maintenance window for the switch. Have the new clients ready,
pause task and tag traffic including MCP and widgets, drain in-flight
writes, back up and repeat the rehearsal against that backup. Run the
audit and conversion before allowing the new routes to serve traffic.
The transaction lock alone cannot keep an old deployment from writing
again after commit.

Compare the old dates through the old horizon, completion times and tag
edits with the new projection. Check the extra overdue work beyond the old
52-date limit. Old occurrence IDs expire. Refresh widgets, reload open tabs,
update native clients and repeat agent searches. Restore the backup together
with the previous release if verification fails before reopening. Once new
writes have landed, repair forward to preserve them.

Legacy columns remain until old deployments have retired, per the
[release policy](./ci-cd.md#migrations-expand-only).
