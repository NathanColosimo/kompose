import { useTags } from "@kompose/state/hooks/use-tags";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import { EditorValue } from "@/components/editor-line";
import { Badge } from "@/components/ui/badge";
import {
  Command,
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

/** A task's tags, to press for the list of all. Without any, the word "Tags". */
export function TagPicker({
  onChange,
  onOpenChange,
  value,
}: {
  onChange: (next: string[]) => void;
  onOpenChange: (open: boolean) => void;
  value: string[];
}) {
  const { createTag, tagsQuery } = useTags();
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const tags = tagsQuery.data ?? [];
  const selected = tags.filter((tag) => value.includes(tag.id));
  const name = text.trim();
  const typed = name.toLowerCase();
  // "work" is Work before Homework.
  const found = tags
    .filter((tag) => tag.name.toLowerCase().includes(typed))
    .toSorted(
      (a, b) =>
        Number(b.name.toLowerCase().startsWith(typed)) -
        Number(a.name.toLowerCase().startsWith(typed))
    );

  return (
    <Popover
      onOpenChange={(isOpen) => {
        setText("");
        onOpenChange(isOpen);
      }}
    >
      <PopoverTrigger asChild>
        <EditorValue className="text-muted-foreground flex flex-wrap items-center gap-1.5">
          <span className={selected.length > 0 ? "sr-only" : undefined}>
            Tags
          </span>
          {selected.map((tag) => (
            <Badge
              className="text-foreground gap-1.5 text-xs"
              key={tag.id}
              variant="secondary"
            >
              <TagGlyph className="size-3" tag={tag} />
              {tag.name}
            </Badge>
          ))}
        </EditorValue>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-0">
        <Command
          onKeyDown={(event) => {
            // It saves the task, and doesn't pick a tag first.
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
            }
          }}
          shouldFilter={false}
        >
          <CommandInput
            aria-label="Find or make a tag"
            onValueChange={setText}
            placeholder="Find or make a tag"
            ref={field}
            value={text}
          />
          {/* One height above its line, where a shorter list would move the field. */}
          <CommandList className="mt-1 h-52 in-data-[side=bottom]:h-auto in-data-[side=bottom]:max-h-52">
            {found.map((tag) => (
              <CommandItem
                data-checked={value.includes(tag.id)}
                key={tag.id}
                onSelect={() => {
                  // The new tag's answer adds to the tags picked before it.
                  if (createTag.isPending) {
                    return;
                  }
                  onChange(
                    value.includes(tag.id)
                      ? value.filter((id) => id !== tag.id)
                      : [...value, tag.id]
                  );
                  // The next name replaces it. Enter again takes the tag off.
                  field.current?.select();
                }}
                value={tag.id}
              >
                <TagGlyph className="text-muted-foreground size-4" tag={tag} />
                <span className="truncate text-sm">{tag.name}</span>
              </CommandItem>
            ))}
            {name && !found.some((tag) => tag.name.toLowerCase() === typed) ? (
              <CommandItem
                disabled={createTag.isPending}
                onSelect={() => {
                  field.current?.select();
                  createTag.mutate(
                    { icon: "Tag", name },
                    { onSuccess: ({ id }) => onChange([...value, id]) }
                  );
                }}
                value="new"
              >
                <Plus className="size-4" />
                <span className="truncate text-sm">
                  New tag &ldquo;{name}&rdquo;
                </span>
              </CommandItem>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
