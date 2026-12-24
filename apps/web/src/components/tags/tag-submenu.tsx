"use client";

import { useTags } from "@kompose/state/hooks/use-tags";
import { Tag } from "lucide-react";
import {
  ContextMenuCheckboxItem,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "../ui/context-menu";
import { TagGlyph } from "./tag-glyph";

/** In a task's right-click menu, or in that of several. */
export function TagSubmenu({
  isOn,
  onToggle,
}: {
  isOn: (tagId: string) => boolean;
  onToggle: (tagId: string) => void;
}) {
  const { tagsQuery } = useTags();
  return tagsQuery.data?.length ? (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <Tag />
        Tag
      </ContextMenuSubTrigger>
      <ContextMenuSubContent>
        {tagsQuery.data.map((tag) => (
          <ContextMenuCheckboxItem
            checked={isOn(tag.id)}
            key={tag.id}
            onSelect={() => onToggle(tag.id)}
          >
            <TagGlyph tag={tag} />
            <span className="truncate">{tag.name}</span>
          </ContextMenuCheckboxItem>
        ))}
      </ContextMenuSubContent>
    </ContextMenuSub>
  ) : null;
}
