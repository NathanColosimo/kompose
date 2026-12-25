"use client";

import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { useTags } from "@kompose/state/hooks/use-tags";
import { Check } from "lucide-react";
import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { TagGlyph } from "./tag-glyph";

interface TagPickerProps {
  id?: string;
  onChange: (next: string[]) => void;
  value: string[];
}

export function TagPicker({ id: triggerId, value, onChange }: TagPickerProps) {
  const { tagsQuery } = useTags();
  const tags = tagsQuery.data ?? [];
  const selectedTagIds = useMemo(() => new Set(value), [value]);

  const selectedTags = tags.filter((tag) => selectedTagIds.has(tag.id));

  const toggleTag = (tag: TagSelect) => {
    if (selectedTagIds.has(tag.id)) {
      onChange(value.filter((id) => id !== tag.id));
      return;
    }
    onChange([...value, tag.id]);
  };

  return (
    <div className="space-y-2">
      {selectedTags.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {selectedTags.map((tag) => (
            <Badge className="gap-1.5" key={tag.id} variant="secondary">
              <TagGlyph className="size-3" tag={tag} />
              {tag.name}
            </Badge>
          ))}
        </div>
      ) : (
        <div className="text-muted-foreground text-xs leading-5">
          No tags selected.
        </div>
      )}

      <Popover>
        <PopoverTrigger asChild>
          <Button id={triggerId} size="sm" type="button" variant="outline">
            Add tags
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-60 p-2">
          {tags.length === 0 ? (
            <div className="text-muted-foreground p-2 text-xs">
              Create a tag at the bottom of the sidebar to get started.
            </div>
          ) : (
            <div className="space-y-1">
              {tags.map((tag) => {
                const isSelected = selectedTagIds.has(tag.id);
                return (
                  <button
                    className={cn(
                      "hover:bg-muted flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                      isSelected ? "bg-muted" : ""
                    )}
                    key={tag.id}
                    onClick={() => toggleTag(tag)}
                    type="button"
                  >
                    <TagGlyph
                      className="text-muted-foreground size-4"
                      tag={tag}
                    />
                    <span className="flex-1 truncate">{tag.name}</span>
                    {isSelected ? <Check className="size-4" /> : null}
                  </button>
                );
              })}
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
