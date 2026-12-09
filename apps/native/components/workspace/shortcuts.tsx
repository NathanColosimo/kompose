import type { ReactNode } from "react";
import { createContext, use, useEffect, useRef, useState } from "react";
import type { KeyCommand } from "@/modules/key-commands";
import { KeyCommands } from "@/modules/key-commands";

/** A day count as the View menu names it: "1 Day", "3 Days", "Week". */
export function dayCountTitle(days: number) {
  if (days === 7) {
    return "Week";
  }
  return days === 1 ? "1 Day" : `${days} Days`;
}

/**
 * The workspace's hardware keyboard shortcuts, in the order a held Command
 * key lists them. They follow iPadOS and Calendar where those have one, and
 * the web's (documents/hotkeys.md) otherwise. Those with a `menu` are in the
 * menu bar too, in that menu.
 */
const COMMANDS: KeyCommand[] = [
  {
    id: "new-task",
    input: "n",
    menu: "file",
    modifiers: ["command"],
    title: "New Task",
  },
  {
    id: "new-event",
    input: "n",
    menu: "file",
    modifiers: ["command", "shift"],
    title: "New Event",
  },
  {
    id: "find",
    input: "f",
    menu: "edit",
    modifiers: ["command"],
    title: "Search Tasks",
  },
  {
    id: "today",
    input: "t",
    menu: "go",
    modifiers: ["command"],
    title: "Go to Today",
  },
  {
    id: "go-to-date",
    input: "t",
    menu: "go",
    modifiers: ["command", "shift"],
    title: "Go to Date…",
  },
  {
    id: "previous",
    input: "left",
    menu: "go",
    modifiers: ["command"],
    title: "Previous Days",
  },
  {
    id: "next",
    input: "right",
    menu: "go",
    modifiers: ["command"],
    title: "Next Days",
  },
  // The web's keys for the same, kept out of the list.
  { hidden: true, id: "previous", input: "left", modifiers: [], title: "" },
  { hidden: true, id: "next", input: "right", modifiers: [], title: "" },
  {
    hidden: true,
    id: "previous-day",
    input: "left",
    modifiers: ["shift"],
    title: "",
  },
  {
    hidden: true,
    id: "next-day",
    input: "right",
    modifiers: ["shift"],
    title: "",
  },
  ...[1, 2, 3, 4, 5, 6, 7].map(
    (days): KeyCommand => ({
      id: `days-${days}`,
      input: String(days),
      menu: "view",
      modifiers: ["command"],
      title: dayCountTitle(days),
    })
  ),
  {
    id: "month",
    input: "m",
    menu: "view",
    modifiers: ["command", "shift"],
    title: "Month",
  },
  {
    id: "agenda",
    input: "a",
    menu: "view",
    modifiers: ["command", "shift"],
    title: "Agenda",
  },
  {
    id: "inbox",
    input: "1",
    menu: "go",
    modifiers: ["command", "option"],
    title: "Inbox",
  },
  {
    id: "today-list",
    input: "2",
    menu: "go",
    modifiers: ["command", "option"],
    title: "Today’s Tasks",
  },
  {
    id: "upcoming",
    input: "3",
    menu: "go",
    modifiers: ["command", "option"],
    title: "Upcoming Tasks",
  },
  {
    id: "sidebar",
    input: "s",
    menu: "view",
    modifiers: ["command", "control"],
    title: "Hide Sidebar",
  },
  {
    id: "settings",
    input: ",",
    menu: "settings",
    modifiers: ["command"],
    title: "Settings…",
  },
  {
    id: "save",
    input: "\r",
    menu: "file",
    modifiers: ["command"],
    title: "Save",
  },
  {
    id: "close-page",
    input: "w",
    menu: "file",
    modifiers: ["command"],
    title: "Close Page",
  },
  {
    id: "palette",
    input: "k",
    menu: "edit",
    modifiers: ["command"],
    title: "Search and Commands",
  },
  { hidden: true, id: "close", input: "escape", modifiers: [], title: "" },
];

/** The shortcuts the command palette offers, by their titles. */
export const PALETTE_COMMANDS = COMMANDS.filter(
  (command) =>
    !(
      command.hidden ||
      ["close-page", "find", "palette", "save"].includes(command.id)
    )
);

const MODIFIER_GLYPHS = [
  ["control", "⌃"],
  ["option", "⌥"],
  ["shift", "⇧"],
  ["command", "⌘"],
] as const;
const KEY_GLYPHS: Record<string, string> = {
  "\r": "↩",
  left: "←",
  right: "→",
};

/** A shortcut as a menu shows it: "⌥⌘1", "⇧⌘N". */
export function shortcutLabel(command: KeyCommand) {
  const modifiers = MODIFIER_GLYPHS.filter(([name]) =>
    command.modifiers.includes(name)
  )
    .map(([, glyph]) => glyph)
    .join("");
  return modifiers + (KEY_GLYPHS[command.input] ?? command.input.toUpperCase());
}

/** By shortcut, its handlers on screen; the last drawn answers it. */
type Handlers = Map<string, (() => void)[]>;

/**
 * By shortcut, how its menu-bar item shows what is on: a checkmark (the
 * view shown), or a title that says what it will do ("Hide Sidebar").
 */
interface ShortcutState {
  checked?: boolean;
  title?: string;
}

const ShortcutsContext = createContext<{
  changed: () => void;
  handlers: Handlers;
  states: Map<string, ShortcutState>;
} | null>(null);

/**
 * Answers the workspace's keyboard shortcuts. Each is handled by the screen
 * that owns what it does, through `useShortcuts`; where two on screen
 * handle one (Esc, say, in a page over the workspace), the one drawn last
 * does. Only those with a handler on screen are offered, in the menu bar
 * and the held Command key's list: File's Save showed with no page open,
 * and did nothing.
 */
export function Shortcuts({ children }: { children: ReactNode }) {
  const handlers = useRef<Handlers>(new Map()).current;
  const states = useRef(new Map<string, ShortcutState>()).current;
  const [handled, setHandled] = useState("");
  const [registry] = useState(() => ({
    changed: () =>
      setHandled(
        JSON.stringify([
          [...handlers.entries()]
            .filter(([, runs]) => runs.length > 0)
            .map(([id]) => id)
            .sort(),
          [...states.entries()].sort(),
        ])
      ),
    handlers,
    states,
  }));
  const commands = useCommandsHandled(handled, states);
  return (
    <ShortcutsContext value={registry}>
      <KeyCommands
        commands={commands}
        onCommand={(id) => handlers.get(id)?.at(-1)?.()}
      >
        {children}
      </KeyCommands>
    </ShortcutsContext>
  );
}

/**
 * The commands with a handler, each with its state; the same list while
 * `handled` (their ids and states) is the same.
 */
function useCommandsHandled(
  handled: string,
  states: Map<string, ShortcutState>
) {
  const [kept, setKept] = useState({ commands: COMMANDS, handled });
  if (kept.handled !== handled) {
    const ids = new Set<string>(handled ? JSON.parse(handled)[0] : []);
    setKept({
      commands: COMMANDS.filter((command) => ids.has(command.id)).map(
        (command) => ({ ...command, ...states.get(command.id) })
      ),
      handled,
    });
  }
  return kept.commands;
}

/**
 * A command's title as the menu bar shows it now: "Hide Sidebar" while the
 * sidebar is shown.
 */
export function useShortcutTitle() {
  const registry = use(ShortcutsContext);
  return (command: KeyCommand) =>
    registry?.states.get(command.id)?.title ?? command.title;
}

/** Runs the shortcut `id` as its keys would (see `Shortcuts`). */
export function useRunShortcut() {
  const registry = use(ShortcutsContext);
  return (id: string) => registry?.handlers.get(id)?.at(-1)?.();
}

/**
 * Runs `handlers[id]` for the shortcut `id` while this screen is drawn: a
 * screen hands over all of its shortcuts at once.
 */
export function useShortcuts(handlers: Record<string, () => void>) {
  const registry = use(ShortcutsContext);
  const latest = useRef(handlers);
  latest.current = handlers;
  const ids = Object.keys(handlers).join(" ");
  useEffect(() => {
    if (!registry) {
      return;
    }
    const byId = registry.handlers;
    const runs = ids.split(" ").map((id) => {
      const run = () => latest.current[id]?.();
      byId.set(id, [...(byId.get(id) ?? []), run]);
      return [id, run] as const;
    });
    registry.changed();
    return () => {
      for (const [id, run] of runs) {
        byId.set(
          id,
          (byId.get(id) ?? []).filter((other) => other !== run)
        );
      }
      registry.changed();
    };
  }, [ids, registry]);
}

/**
 * Shows in the menu bar what is on (`ShortcutState`), for the shortcuts in
 * `states`, while this screen is drawn.
 */
export function useShortcutStates(states: Record<string, ShortcutState>) {
  const registry = use(ShortcutsContext);
  const key = JSON.stringify(states);
  useEffect(() => {
    if (!registry) {
      return;
    }
    const shown: Record<string, ShortcutState> = JSON.parse(key);
    for (const [id, state] of Object.entries(shown)) {
      registry.states.set(id, state);
    }
    registry.changed();
    return () => {
      for (const id of Object.keys(shown)) {
        registry.states.delete(id);
      }
      registry.changed();
    };
  }, [key, registry]);
}
