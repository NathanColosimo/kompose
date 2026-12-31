import type { Dispatch, ReactNode, SetStateAction } from "react";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { KeyCommands } from "@/modules/key-commands";

/** UIKit's key ("left", "\r", a character), then the modifiers held with it. */
type Key = [input: string, ...modifiers: ("command" | "shift")[]];

/**
 * The workspace's keys by what they run: the web's (documents/hotkeys.md),
 * and the command bar's own.
 */
const KEYS: Record<string, Key[]> = {
  "command-bar": [["k", "command"]],
  save: [["\r", "command"]],
  "new-event": [["c"]],
  "days-1": [["1"]],
  "days-2": [["2"]],
  "days-3": [["3"]],
  "days-4": [["4"]],
  "days-5": [["5"]],
  "days-6": [["6"]],
  week: [["7"], ["w"]],
  today: [["t"]],
  inbox: [["i"]],
  sidebar: [["l"]],
  previous: [["left"]],
  next: [["right"]],
  "previous-day": [["left", "shift"]],
  "next-day": [["right", "shift"]],
  close: [["escape"]],
  // The Mac's Delete key.
  delete: [["\b"]],
  up: [["up"]],
  down: [["down"]],
};

/** What a screen runs, by `KEYS`' ids. */
type Handlers = Record<string, () => void>;

type Screens = { alone: boolean; handlers: Handlers }[];

/** Does nothing outside the workspace: the phone has no shortcuts. */
const SetScreensContext = createContext<Dispatch<SetStateAction<Screens>>>(
  () => undefined
);

/**
 * Runs what a screen handles, under a card too: the command bar's
 * "new-event", and its "new-task", which has no key.
 */
export const RunShortcutContext = createContext<(id: string) => void>(
  () => undefined
);

function run(id: string, screens: Screens) {
  for (const { handlers } of screens) {
    handlers[id]?.();
  }
}

/**
 * Answers the workspace's keys from a hardware keyboard: each by every
 * screen drawn that handles it (`t` is the calendar's and the sidebar's).
 */
export function Shortcuts({ children }: { children: ReactNode }) {
  const [screens, setScreens] = useState<Screens>([]);
  const card = screens.find((screen) => screen.alone);
  const answering = card ? [card] : screens;
  const commands = Object.entries(KEYS).flatMap(([id, keys]) =>
    answering.some(({ handlers }) => handlers[id])
      ? keys.map(([input, ...modifiers]) => ({
          id,
          input,
          modifiers,
          // A card's field has the focus while its keys are pressed.
          typing: card !== undefined,
        }))
      : []
  );
  const runShortcut = useCallback((id: string) => run(id, screens), [screens]);
  return (
    <SetScreensContext value={setScreens}>
      <RunShortcutContext value={runShortcut}>
        <KeyCommands commands={commands} onCommand={(id) => run(id, answering)}>
          {children}
        </KeyCommands>
      </RunShortcutContext>
    </SetScreensContext>
  );
}

/**
 * Runs `handlers` for their keys while this screen is drawn in the
 * workspace. An `alone` screen is a card over the rest (Settings, the
 * command bar): only its keys are answered, as under the web's dialogs.
 */
export function useShortcuts(handlers: Handlers, alone = false) {
  const setScreens = use(SetScreensContext);
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  // The keys are set again when the ids change, not for each new function.
  const ids = Object.keys(handlers).join(",");
  useEffect(() => {
    const screen = {
      alone,
      handlers: Object.fromEntries(
        ids
          .split(",")
          .filter(Boolean)
          .map((id) => [id, () => latest.current[id]?.()])
      ),
    };
    setScreens((all) => [...all, screen]);
    return () => setScreens((all) => all.filter((each) => each !== screen));
  }, [alone, ids, setScreens]);
}
