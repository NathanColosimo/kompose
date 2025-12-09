import { FormSection } from "@/components/form/form";
import { SettingsPage, SettingsRow } from "@/components/settings/settings-list";
import { Icon } from "@/components/ui/icon";
import { colorSchemeOptions, useColorScheme } from "@/lib/color-scheme-context";

export default function AppearanceScreen() {
  const { userPreference, setColorScheme } = useColorScheme();

  return (
    <SettingsPage>
      <FormSection footer="System follows your device's light or dark setting.">
        {colorSchemeOptions.map(({ icon, label, value }) => (
          <SettingsRow
            key={value}
            leading={<Icon as={icon} size={22} />}
            onPress={() => setColorScheme(value)}
            selected={userPreference === value}
            title={label}
          />
        ))}
      </FormSection>
    </SettingsPage>
  );
}
