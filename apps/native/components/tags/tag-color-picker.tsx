import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { tagColorNames } from "@kompose/api/routers/tag/contract";
import { tagColors } from "@kompose/state/tag-colors";
import { Check, X } from "lucide-react-native";
import { View } from "react-native";
import { FormChoice, FormChoiceGrid } from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

interface TagColorPickerProps {
  onChange: (value: TagSelect["color"]) => void;
  value: TagSelect["color"];
}

/** The tag palette, plus "No color". The chosen one has a ring. */
export function TagColorPicker({ value, onChange }: TagColorPickerProps) {
  return (
    <FormChoiceGrid>
      <FormChoice
        accessibilityLabel="No color"
        onPress={() => onChange(null)}
        selected={value === null}
      >
        <View
          className={cn(
            "flex-1 items-center justify-center rounded-full border-2",
            value === null ? "border-foreground" : "border-border"
          )}
        >
          <Icon as={X} className="text-muted-foreground" size={18} />
        </View>
      </FormChoice>
      {tagColorNames.map((color) => {
        const { label, swatch } = tagColors[color];
        const isActive = value === color;
        return (
          <FormChoice
            accessibilityLabel={label}
            key={color}
            onPress={() => onChange(color)}
            selected={isActive}
          >
            <View
              className={cn(
                "flex-1 rounded-full border-2 p-[3px]",
                isActive ? "border-foreground" : "border-transparent"
              )}
            >
              <View
                className="flex-1 items-center justify-center rounded-full"
                style={{ backgroundColor: swatch }}
              >
                {isActive ? (
                  <Icon as={Check} className="text-black/70" size={18} />
                ) : null}
              </View>
            </View>
          </FormChoice>
        );
      })}
    </FormChoiceGrid>
  );
}
