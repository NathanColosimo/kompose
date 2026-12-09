import { atom, useAtom } from "jotai";
import { Search } from "lucide-react-native";
import type { Ref } from "react";
import { useImperativeHandle, useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import { TextInput, View } from "react-native";
import { Icon } from "@/components/ui/icon";
import { useColor } from "@/hooks/use-color";

/** What the Tasks list asks of its search field, the header's or the sidebar's. */
export interface SearchControls {
  cancelSearch: () => void;
  focus: () => void;
  setText: (text: string) => void;
}

/**
 * What is typed in the sidebar's search field. Held outside it, so the
 * rail can end a search: a list picked there is shown, not the results.
 */
const sidebarSearchAtom = atom("");

/**
 * The Tasks list's search text and its setter: the sidebar's field's, or,
 * in the phone's layout, the header's, which the screen holds itself.
 */
export function useSearchText(inSidebar: boolean) {
  const own = useState("");
  const sidebar = useAtom(sidebarSearchAtom);
  return inSidebar ? sidebar : own;
}

/** Ends a search in the sidebar, as picking a list does. */
export function useEndSidebarSearch() {
  const [text, setText] = useAtom(sidebarSearchAtom);
  return { end: () => setText(""), searching: text.trim() !== "" };
}

/**
 * The workspace sidebar's search field, under its title, always shown. The
 * header's own search field (`Stack.SearchBar`) sat 8 pt in from the
 * sidebar's edge as the app opened and 20 pt in once the inspector had
 * opened and closed, as UIKit worked its margins out again; this one keeps
 * one inset, the list's.
 */
export function SidebarSearch({ ref }: { ref: Ref<SearchControls> }) {
  const input = useRef<TextInputInstance>(null);
  const [text, setText] = useAtom(sidebarSearchAtom);
  const textColor = useColor("text");
  const placeholderColor = useColor("textMuted");
  useImperativeHandle(ref, () => ({
    cancelSearch: () => {
      setText("");
      input.current?.blur();
    },
    focus: () => input.current?.focus(),
    setText,
  }));
  return (
    <View className="bg-sidebar px-4 pt-1 pb-2">
      <View className="bg-card dark:bg-input h-9 flex-row items-center gap-1.5 rounded-full px-3">
        <Icon as={Search} className="text-muted-foreground" size={16} />
        <TextInput
          accessibilityLabel="Search tasks"
          autoCorrect={false}
          className="h-full flex-1 font-sans text-[17px]"
          clearButtonMode="while-editing"
          onChangeText={setText}
          placeholder="Search"
          placeholderTextColor={placeholderColor}
          ref={input}
          returnKeyType="search"
          style={{ color: textColor }}
          value={text}
        />
      </View>
    </View>
  );
}
