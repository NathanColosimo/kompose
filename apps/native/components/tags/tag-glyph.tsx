import { tagSwatch } from "@kompose/api/routers/tag/colors";
import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { Icon } from "@/components/ui/icon";
import { inkColor } from "@/lib/color-mix";
import { useColorScheme } from "@/lib/color-scheme-context";
import { tagIconMap } from "./tag-icon-map";

/** A tag's icon, drawn in the tag's color when it has one. */
export function TagGlyph({
  className,
  size,
  tag,
}: {
  className?: string;
  size?: number;
  tag: Pick<TagSelect, "color" | "icon">;
}) {
  const { isDarkColorScheme } = useColorScheme();
  const IconComponent = tagIconMap[tag.icon];
  const swatch = tagSwatch(tag.color);
  if (!swatch) {
    return <Icon as={IconComponent} className={className} size={size} />;
  }
  return (
    <IconComponent
      color={isDarkColorScheme ? swatch : inkColor(swatch)}
      size={size ?? 14}
    />
  );
}
