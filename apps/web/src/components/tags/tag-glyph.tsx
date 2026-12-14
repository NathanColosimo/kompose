import { tagSwatch } from "@kompose/api/routers/tag/colors";
import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { tagIconMap } from "./tag-icon-map";

export function tagInk(swatch: string) {
  return `color-mix(in oklab, ${swatch} var(--tag-ink-mix), var(--foreground))`;
}

/** A tag's icon, drawn in the tag's color when it has one. */
export function TagGlyph({
  className,
  tag,
}: {
  className?: string;
  tag: Pick<TagSelect, "color" | "icon">;
}) {
  const Icon = tagIconMap[tag.icon];
  const swatch = tagSwatch(tag.color);
  return (
    <Icon
      aria-hidden
      className={className}
      // Inline, so the tint wins over the caller's muted text class.
      style={swatch ? { color: tagInk(swatch) } : undefined}
    />
  );
}
