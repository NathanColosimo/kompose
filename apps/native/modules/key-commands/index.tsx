import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ReactNode, Ref } from "react";
import { useImperativeHandle, useRef, useState } from "react";
import type { ViewInstance, ViewProps } from "react-native";
import { Dimensions, View } from "react-native";
import type { MenuSource } from "./menu-place";
import { menuPlace } from "./menu-place";

/** A hardware keyboard shortcut. See `ios/KeyCommandsModule.swift`. */
export interface KeyCommand {
  /** Shown with a checkmark in the menu bar: the view that is on. */
  checked?: boolean;
  /** Left out of the list a held Command key brings up. */
  hidden?: boolean;
  id: string;
  /** A character, or "left", "right", "up", "down" or "escape". */
  input: string;
  /**
   * The menu bar's menu it is listed in (iPadOS 26 and later): File, Edit,
   * View, a Go menu, or the app menu's Settings. Left out, it is only a key.
   */
  menu?: "edit" | "file" | "go" | "settings" | "view";
  modifiers: ("command" | "control" | "option" | "shift")[];
  /** Shown in the list a held Command key brings up. */
  title: string;
  /**
   * Answered while a field is typed in too, though it has no modifier. A
   * key with none is otherwise the field's.
   */
  typing?: boolean;
}

interface NativeProps extends ViewProps {
  commands: KeyCommand[];
  onCommand: (event: { nativeEvent: { id: string } }) => void;
}

// An app built before this module has no such view; it then gets none.
const NativeKeyCommandsView = requireOptionalNativeModule("KeyCommands")
  ? requireNativeView<NativeProps>("KeyCommands")
  : null;

/** Answers `commands` from a hardware keyboard while `children` are shown. */
export function KeyCommands({
  children,
  commands,
  onCommand,
}: {
  children: ReactNode;
  commands: KeyCommand[];
  onCommand: (id: string) => void;
}) {
  if (!NativeKeyCommandsView) {
    return children;
  }
  return (
    <NativeKeyCommandsView
      commands={commands}
      onCommand={(event) => onCommand(event.nativeEvent.id)}
      style={{ flex: 1 }}
    >
      {children}
    </NativeKeyCommandsView>
  );
}

/** An item of a block's menu. */
export interface BlockMenuItem {
  destructive?: boolean;
  /** An SF Symbol's name. */
  icon?: string;
  id: string;
  title: string;
}

/** Shows or hides a `BlockMenu`'s menu. */
export interface BlockMenuHandle {
  dismiss: () => Promise<void>;
  present: () => Promise<void>;
}

interface NativeBlockMenuHandle {
  dismiss: () => Promise<void>;
  present: (from?: MenuSource) => Promise<void>;
}

interface BlockMenuProps extends ViewProps {
  items: BlockMenuItem[];
  onDismiss: () => void;
  onSelect: (event: { nativeEvent: { id: string } }) => void;
  ref: Ref<NativeBlockMenuHandle>;
  title?: string;
}

const NativeBlockMenu = NativeKeyCommandsView
  ? requireNativeView<BlockMenuProps>("KeyCommands", "BlockMenuView")
  : null;

/**
 * iOS's menu for the view it fills, or for `children` when it wraps them,
 * listing `items` with their icons under `title`, as a button's menu (the
 * edit menu before iOS 17.4). `present` opens it beside the view, or over
 * it where there is no room (`menuPlace`); a secondary click on the view
 * opens it at the pointer. Without the module (an app built before it),
 * only `children`.
 */
export function BlockMenu({
  children,
  items,
  onDismiss,
  onSelect,
  ref,
  title,
}: {
  children?: ReactNode;
  items: BlockMenuItem[];
  /** Closed with nothing picked. */
  onDismiss?: () => void;
  onSelect: (id: string) => void;
  ref: Ref<BlockMenuHandle>;
  /** What the items act on, above them. */
  title?: string;
}) {
  const view = useRef<NativeBlockMenuHandle>(null);
  // Measured for where the menu opens; the native view's ref can't be.
  const box = useRef<ViewInstance>(null);
  // The strip a menu beside the view opens from, while it is open.
  const [beside, setBeside] = useState<number | null>(null);
  const strip = useRef<NativeBlockMenuHandle>(null);
  const opening = useRef<{
    reject: (error: unknown) => void;
    resolve: () => void;
  } | null>(null);
  const itemCount = items.length;
  useImperativeHandle(
    ref,
    () => ({
      dismiss: () =>
        Promise.all([view.current?.dismiss(), strip.current?.dismiss()]).then(
          () => undefined
        ),
      present: () =>
        new Promise<void>((resolve, reject) => {
          const menu = view.current;
          if (!(menu && box.current)) {
            resolve();
            return;
          }
          box.current.measureInWindow((x, top, width, height) => {
            const place = menuPlace({
              height,
              itemCount,
              top,
              width,
              window: Dimensions.get("window"),
              x,
            });
            if ("beside" in place) {
              opening.current = { reject, resolve };
              setBeside(place.beside);
            } else {
              menu.present(place.from).then(resolve, reject);
            }
          });
        }),
    }),
    [itemCount]
  );
  // Once the strip is in the window: before, its menu doesn't open.
  const openBeside = () => {
    const promise = opening.current;
    if (!promise) {
      return;
    }
    opening.current = null;
    (strip.current?.present() ?? Promise.resolve()).then(
      promise.resolve,
      promise.reject
    );
  };
  if (!NativeBlockMenu) {
    return children ?? null;
  }
  const select = (event: { nativeEvent: { id: string } }) => {
    setBeside(null);
    onSelect(event.nativeEvent.id);
  };
  const dismissed = () => {
    setBeside(null);
    onDismiss?.();
  };
  return (
    <View collapsable={false} ref={box} style={children ? undefined : FILL}>
      <NativeBlockMenu
        items={items}
        onDismiss={dismissed}
        onSelect={select}
        ref={view}
        style={children ? undefined : FILL}
        title={title}
      >
        {children}
      </NativeBlockMenu>
      {beside === null ? null : (
        <NativeBlockMenu
          items={items}
          onDismiss={dismissed}
          onLayout={openBeside}
          onSelect={select}
          pointerEvents="none"
          ref={strip}
          style={{
            bottom: 0,
            left: beside,
            position: "absolute",
            top: 0,
            width: 1,
          }}
          title={title}
        />
      )}
    </View>
  );
}

const FILL = {
  bottom: 0,
  left: 0,
  position: "absolute",
  right: 0,
  top: 0,
} as const;
