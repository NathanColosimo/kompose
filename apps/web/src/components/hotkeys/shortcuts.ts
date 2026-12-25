interface Shortcut {
  does: string;
  /** Any of these does it, as react-hotkeys-hook writes them. */
  keys: readonly string[];
}

/**
 * The shortcuts, by the heading they have in the dialog "?" opens. The
 * handlers take their keys from here, so a shortcut and its line can't show
 * different keys. Only `tick` is just a line: its row in the agenda handles
 * Space itself.
 */
export const SHORTCUTS = {
  General: {
    commandBar: { does: "Search or run a command", keys: ["meta+k"] },
    createEvent: { does: "Create an event", keys: ["c"] },
    help: { does: "Show these shortcuts", keys: ["?"] },
  },
  Calendar: {
    today: { does: "Go to today and its tasks", keys: ["t"] },
    back: { does: "Go back", keys: ["arrowleft"] },
    forward: { does: "Go forward", keys: ["arrowright"] },
    backOneDay: { does: "Go back one day", keys: ["shift+arrowleft"] },
    forwardOneDay: { does: "Go forward one day", keys: ["shift+arrowright"] },
    dayCount: {
      does: "Show 1 to 6 days",
      keys: ["1", "2", "3", "4", "5", "6"],
    },
    week: { does: "Show the week", keys: ["7", "w"] },
    month: { does: "Show the month", keys: ["m"] },
    agenda: { does: "Show the agenda", keys: ["a"] },
  },
  Tasks: {
    inbox: { does: "Show the Inbox", keys: ["i"] },
    upcoming: { does: "Show Upcoming", keys: ["u"] },
    tick: { does: "Tick a task in the agenda", keys: ["space"] },
  },
  Sidebars: {
    left: { does: "Show or hide the left sidebar", keys: ["l"] },
    leftWhileTyping: { does: "Show or hide it while typing", keys: ["mod+b"] },
    right: { does: "Show or hide the right sidebar", keys: ["r"] },
    both: { does: "Show or hide both", keys: ["s"] },
  },
  Editing: {
    save: { does: "Save and close", keys: ["mod+enter"] },
    delete: { does: "Delete the task or event", keys: ["backspace", "delete"] },
  },
} satisfies Record<string, Record<string, Shortcut>>;
