import { tagIconNames } from "@kompose/api/routers/tag/contract";
import { View } from "react-native";
import { FormChoice, FormChoiceGrid, VALUE_FILL } from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import type { TagIconName } from "./tag-icon-map";
import { tagIconMap } from "./tag-icon-map";

interface TagIconPickerProps {
  onChange: (value: TagIconName) => void;
  value: TagIconName;
}

/** Every tag icon in a circle; the chosen one is filled. */
export function TagIconPicker({ value, onChange }: TagIconPickerProps) {
  return (
    <FormChoiceGrid>
      {tagIconNames.map((name) => {
        const isActive = value === name;
        return (
          <FormChoice
            accessibilityLabel={`${name} icon`}
            key={name}
            onPress={() => onChange(name)}
            selected={isActive}
          >
            <View
              className={cn(
                "flex-1 items-center justify-center rounded-full",
                isActive ? "bg-foreground" : VALUE_FILL
              )}
            >
              <Icon
                as={tagIconMap[name]}
                className={isActive ? "text-background" : "text-foreground"}
                size={20}
              />
            </View>
          </FormChoice>
        );
      })}
    </FormChoiceGrid>
  );
}
