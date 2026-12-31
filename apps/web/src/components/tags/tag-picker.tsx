import { useTags } from "@kompose/state/hooks/use-tags";
import { Check } from "lucide-react";
import { EditorValue } from "@/components/editor-line";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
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
  const { tagsQuery } = useTags();
  const tags = tagsQuery.data ?? [];
  const selected = tags.filter((tag) => value.includes(tag.id));

  return (
    <Popover onOpenChange={onOpenChange}>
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
      <PopoverContent align="start" className="w-60 p-2">
        {tags.length === 0 ? (
          <div className="text-muted-foreground p-2 text-xs">
            Create a tag at the bottom of the sidebar to get started.
          </div>
        ) : (
          <div className="space-y-1">
            {tags.map((tag) => {
              const isSelected = value.includes(tag.id);
              return (
                <button
                  aria-pressed={isSelected}
                  className={cn(
                    "hover:bg-muted flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                    isSelected && "bg-muted"
                  )}
                  key={tag.id}
                  onClick={() =>
                    onChange(
                      isSelected
                        ? value.filter((id) => id !== tag.id)
                        : [...value, tag.id]
                    )
                  }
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
  );
}
