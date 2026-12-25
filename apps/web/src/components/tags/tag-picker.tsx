"use client";

import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { useTags } from "@kompose/state/hooks/use-tags";
import { fold } from "@kompose/state/match-parts";
import { PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { uuidv7 } from "uuidv7";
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
    // The button comes first, so the list under it stays put as tags join.
    <div className="flex flex-wrap items-center gap-2">
      <Popover onOpenChange={(open) => open && setSearch("")}>
        <PopoverTrigger asChild>
          <Button size="sm" type="button" variant="outline">
            Add tags
          </Button>
        </PopoverTrigger>
        {/* Its room has the height of all tags (2.42rem each), so the field stays
            put while typing, also over the button. The box in it is as tall as
            the tags it shows. `pointerEvents` is inline, as over a modal popover
            Radix sets this one's to "auto". */}
        <PopoverContent
          align="start"
          className="overflow-visible bg-transparent p-0 shadow-none ring-0"
          style={{
            height: `min(18rem, ${5.25 + 2.42 * (tags.length || 2)}rem)`,
            pointerEvents: "none",
          }}
        >
          <Command
            className="ring-foreground/10 h-auto max-h-(--radix-popover-content-available-height) shrink-0 rounded-lg shadow-md ring-1"
            label="Tags"
            onKeyDown={(event) => {
              // ⌘Enter saves the task, from here too. It doesn't also pick a tag.
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
              }
            }}
            shouldFilter={false}
            size="lg"
            style={{ pointerEvents: "auto" }}
          >
            <CommandInput
              onValueChange={setSearch}
              placeholder="Find or make a tag…"
              ref={inputRef}
              value={search}
            />
            {/* Ends in the middle of a tag, so one sees that there are more. */}
            <CommandList className="max-h-55 p-2" label="Tags">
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

      {picked.map((tag) => (
        <Badge className="max-w-full gap-1.5" key={tag.id} variant="secondary">
          <TagGlyph className="size-3" tag={tag} />
          <span className="truncate">{tag.name}</span>
        </Badge>
      ))}
    </div>
  );
}
