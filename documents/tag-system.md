# Tag system

Tags are user-defined labels (name, icon, and optional color) that can be attached to tasks. The
data model uses a `tag` table plus a `task_tag` join table. Task queries return
full tag objects through SQL joins.

## Colors

A tag's color is a name from a fixed palette (`tagColorNames` in
`packages/api/src/routers/tag/contract.ts`), stored in `tag.color`; null
means no color. The swatches live in `packages/api/src/routers/tag/colors.ts`:
ten pastels at one OKLCH lightness and chroma, so no tag outshouts another
and they sit at the same strength as the pastelized Google colors. Storing
the name, not the hex, lets the swatches be retuned without a migration.

- Calendar: a task takes the color of its first tag that has one
  (`taskTagSwatch`) and draws like an event, through the web's
  `event-surface` utility or native's `useEventSurface`. Timed blocks with no
  colored tag stay plain cards.
- Icons: `TagGlyph` (web and native `components/tags/`) draws a tag's icon
  in its color. On light paper a pastel can't be seen, and mixed with black
  they all turned grey, so there it's the same hue, darker and stronger
  (`--tag-ink` in `index.css`, `inkColor` in the phone's `color-mix.ts`). The
  sidebar rail, task rows, pickers, and the command bar use it.

## Elsewhere

- Which tasks a tag's list holds, and their order:
  [state.md](./state.md#task-presentation-rules).
- Reading tags from typed text, and `#` suggestions:
  [command-bar.md](./command-bar.md#create-task).

