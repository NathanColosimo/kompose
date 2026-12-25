"use client";

import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { useTags } from "@kompose/state/hooks/use-tags";
import { fold } from "@kompose/state/match-parts";
import { PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { uuidv7 } from "uuidv7";
import { VALUE } from "@/components/editor-row";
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
import { cn } from "@/lib/utils";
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
  const newestValue = useRef(value);

  const name = search.trim();
  const at = (tag: TagSelect) => fold(tag.name).indexOf(fold(name));
  // "work" is Work before it is Homework.
  const found = tags
    .filter((tag) => at(tag) >= 0)
    .sort((a, b) => at(a) - at(b));
  // Without the list, the name might exist.
  const isNew =
    name &&
    tagsQuery.data &&
    !found.some((tag) => fold(tag.name) === fold(name));
  let empty = "Type a name to make your first tag.";
  if (!tagsQuery.data) {
    empty = tagsQuery.isError ? "Couldn’t load your tags." : "Loading tags…";
  }

  // In the order picked, so a new one doesn't move the others.
  const picked = value.flatMap((id) => tags.find((tag) => tag.id === id) ?? []);

  const change = (ids: string[]) => {
    newestValue.current = ids;
    onChange(ids);
  };

  const toggle = (id: string) => {
    change(
      value.includes(id) ? value.filter((each) => each !== id) : [...value, id]
    );
    // The next tag's name replaces this one's.
    inputRef.current?.select();
  };

  const handleCreate = () => {
    const id = uuidv7();
    toggle(id);
    // The form is on a later value by the time this fails.
    createTag
      .mutateAsync({ icon: "Tag", id, name })
      .catch(() => change(newestValue.current.filter((each) => each !== id)));
  };

  return (
    <Popover onOpenChange={(open) => open && setSearch("")}>
      <PopoverTrigger asChild>
        <Button
          aria-label={
            picked.length > 0
              ? `Tags: ${picked.map((tag) => tag.name).join(", ")}`
              : undefined
          }
          className={cn(
            VALUE,
            "h-auto min-h-7 flex-wrap py-1",
            picked.length === 0 && "text-muted-foreground"
          )}
          type="button"
          variant="ghost"
        >
          {picked.length > 0
            ? picked.map((tag) => (
                <Badge
                  className="max-w-full gap-1.5"
                  key={tag.id}
                  variant="secondary"
                >
                  <TagGlyph className="size-3" tag={tag} />
                  <span className="truncate">{tag.name}</span>
                </Badge>
              ))
            : "Add tags"}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="p-0">
        <Command
          label="Tags"
          onKeyDown={(event) => {
            // ⌘Enter saves the task, from here too. It doesn't also pick a tag.
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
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
          <CommandList className="h-52 p-2" label="Tags">
            {found.map((tag) => {
              const isPicked = value.includes(tag.id);
              return (
                <CommandItem
                  aria-checked={isPicked}
                  data-checked={isPicked}
                  key={tag.id}
                  onSelect={() => toggle(tag.id)}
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
            <CommandEmpty>{empty}</CommandEmpty>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
