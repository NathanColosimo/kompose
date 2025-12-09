# Mobile task editor

A task is created and edited on one page
(`apps/native/components/tasks/task-editor.tsx`, with its draft in
`apps/native/hooks/use-task-editor.ts`), pushed over the tabs. On the Tasks
tab a new task is typed into the composer instead, which opens the page
when asked. What every pushed page shares is in
[mobile.md](./mobile.md#pages-sheets-and-menus). How each part works, and
why, is in its comments; this note holds what they don't say.

## The composer

`TaskComposer`, on the card in `apps/native/components/composer.tsx`. That
file's comments say why the card goes to its place ahead of the keyboard,
what the first open of a launch does, and how ⤢ hands the draft to the page.

- A task that went to another list says so where the chips were. Not a
  toast: the tab bar's own notice is under the keyboard.
- The page that ⤢ opens doesn't focus its title: taking the keyboard back
  while the composer's was still leaving left the page scrolled, its title
  under the header's buttons.
- Tried and dropped:
  - on the first open of a launch, when no keyboard height is known yet,
    sending the card ahead to a guessed height: it stood over an empty gap;
  - asking for the keyboard at the press, without waiting a frame for the
    card to be drawn: the screen answered the touch about 200 ms later.

## Layout

- **Tags sit on the keyboard while the title has it** (`KeyboardRow`), and
  the form has no Tags card then, so the tags show once. React Native's
  `InputAccessoryView` was tried first, when the editor was a modal screen:
  opened with its field focused it never showed, and the field couldn't be
  focused again. It hasn't been tried on the page.
- **Alert** is offered only for a task with a start time, and the choice is
  the task's own, saved with it. What "Default" means, and what still
  depends on the phone in hand, is in [mobile.md](./mobile.md#reminders).

## Checklist

A task's checklist has no table or column: it is the Markdown task items
that its notes (`description`) start with
(`apps/native/components/tasks/checklist.ts`). The web app shows them as
the text they are, and whatever else writes `description` writes the
checklist with it.

```
- [x] Renew passport
- [ ] Book flights

Budget is in the shared sheet.
```

Not built: an item of several lines (pasted line breaks become spaces), and
showing the checklist on the web as anything but text.
