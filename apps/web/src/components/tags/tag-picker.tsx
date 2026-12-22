"use client";

import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { useTags } from "@kompose/state/hooks/use-tags";
import { fold } from "@kompose/state/match-parts";
import { PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { TagGlyph } from "./tag-glyph";

interface TagPickerProps {
  onChange: (next: string[]) => void;
  value: string[];
}

export function TagPicker({ value, onChange }: TagPickerProps) {
  const { createTag, tagsQuery } = useTags();
  const tags = tagsQuery.data ?? [];
  const [search, setSearch] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const name = search.trim();
  const found = tags.filter((tag) => fold(tag.name).includes(fold(name)));
  const isNew = name && !found.some((tag) => fold(tag.name) === fold(name));

  // In the order picked, so a new one doesn't move the others. One being made
  // shows at once.
  const picked = [
    ...value.flatMap((id) => tags.find((tag) => tag.id === id) ?? []),
    ...(createTag.isPending
      ? [{ ...createTag.variables, color: null, id: "new" }]
      : []),
  ];

  const toggleTag = ({ id }: TagSelect) => {
    if (createTag.isPending) {
      return;
    }
    onChange(
      value.includes(id) ? value.filter((each) => each !== id) : [...value, id]
    );
    // The next tag's name replaces this one's.
    inputRef.current?.select();
  };

  const handleCreate = () => {
    if (createTag.isPending) {
      return;
    }
    createTag.mutate(
      { icon: "Tag", name },
      { onSuccess: (tag) => onChange([...value, tag.id]) }
    );
    inputRef.current?.select();
  };

  return (
    // The button comes first, so the list under it stays put as tags join.
    <div className="flex flex-wrap items-center gap-2">
      <Popover onOpenChange={(open) => open && setSearch("")}>
        <PopoverTrigger asChild>
          <Button size="sm" type="button" variant="outline">
            Add tags
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-60 p-0">
          <Command
            label="Tags"
            onKeyDown={(event) => {
              // ⌘Enter saves the task, from here too: it doesn't also pick a
              // tag, and it waits for one being made, which isn't on the task yet.
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                if (createTag.isPending) {
                  event.stopPropagation();
                }
              }
            }}
            shouldFilter={false}
            size="lg"
          >
            <CommandInput
              onValueChange={setSearch}
              placeholder="Find or make a tag…"
              ref={inputRef}
              value={search}
            />
            {/* One height, or a list above its button would move with each letter. */}
            <CommandList className="h-52 p-2">
              {found.map((tag) => {
                const isPicked = value.includes(tag.id);
                return (
                  <CommandItem
                    aria-checked={isPicked}
                    data-checked={isPicked}
                    key={tag.id}
                    onSelect={() => toggleTag(tag)}
                    value={tag.id}
                  >
                    <TagGlyph className="text-muted-foreground" tag={tag} />
                    <span className="truncate">{tag.name}</span>
                  </CommandItem>
                );
              })}
              {isNew ? (
                <CommandItem onSelect={handleCreate} value="create">
                  <PlusIcon className="text-muted-foreground" />
                  <span className="truncate">Create tag “{name}”</span>
                </CommandItem>
              ) : null}
              <CommandEmpty>Type a name to make your first tag.</CommandEmpty>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {picked.map((tag) => (
        <Badge className="gap-1.5" key={tag.id} variant="secondary">
          <TagGlyph className="size-3" tag={tag} />
          {tag.name}
        </Badge>
      ))}
    </div>
  );
}
