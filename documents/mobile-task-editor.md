# Mobile task editor

A task is created and edited on one page
(`apps/native/components/tasks/task-editor.tsx`, with its draft in
`apps/native/hooks/use-task-editor.ts`), pushed over the tabs. What every
pushed page shares is in [mobile.md](./mobile.md#pages-sheets-and-menus).
How each part works, and why, is in its comments; this note holds what they
don't say.

## Layout

- **Tags sit on the keyboard while the title has it** (`KeyboardRow`), and
  the form has no Tags card then, so the tags show once. React Native's
  `InputAccessoryView` was tried first, when the editor was a modal screen:
  opened with its field focused it never showed, and the field couldn't be
  focused again. It hasn't been tried on the page.
