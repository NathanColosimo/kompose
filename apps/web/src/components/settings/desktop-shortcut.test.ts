import { expect, test } from "bun:test";
import { pressedShortcut, shortcutLabel } from "./desktop-shortcut";

const press = (code: string, key: string, ...held: string[]) => ({
  altKey: held.includes("alt"),
  code,
  ctrlKey: held.includes("ctrl"),
  key,
  metaKey: held.includes("meta"),
  shiftKey: held.includes("shift"),
});

test("a shortcut is written with the system's own keys", () => {
  expect(shortcutLabel("CommandOrControl+Shift+K", "mac")).toBe("⌘⇧K");
  expect(shortcutLabel("CommandOrControl+Shift+K", "linux")).toBe(
    "Ctrl+Shift+K"
  );
  expect(shortcutLabel("Super+Alt+Space", "windows")).toBe("Win+Alt+Space");
});

test("the keys pressed become a shortcut the system can register", () => {
  const { accelerator } = pressedShortcut(
    press("KeyK", "K", "ctrl", "shift"),
    "windows"
  );
  expect(accelerator).toBe("CommandOrControl+Shift+K");
  // Option types another character, Shift another sign than the key's digit.
  expect(pressedShortcut(press("KeyK", "˚", "alt"), "mac").accelerator).toBe(
    "Alt+K"
  );
  expect(
    pressedShortcut(press("Digit1", "!", "ctrl", "shift"), "linux").accelerator
  ).toBe("CommandOrControl+Shift+1");
});

test("a French keyboard's A is A on Windows, and the key in Q's place on macOS", () => {
  expect(
    pressedShortcut(press("KeyQ", "a", "ctrl"), "windows").accelerator
  ).toBe("CommandOrControl+A");
  expect(pressedShortcut(press("KeyQ", "a", "meta"), "mac").accelerator).toBe(
    "CommandOrControl+Q"
  );
});

test("modifiers alone, and Shift with a letter, are not a shortcut yet", () => {
  expect(
    pressedShortcut(press("AltLeft", "Alt", "ctrl", "alt"), "linux")
  ).toEqual({ accelerator: null, held: "CommandOrControl+Alt" });
  expect(
    pressedShortcut(press("KeyK", "K", "shift"), "linux").accelerator
  ).toBeNull();
});
