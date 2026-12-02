import { Alert, View } from "react-native";
import {
  Avatar,
  SettingsGroup,
  SettingsPage,
  SettingsRow,
} from "@/components/settings/settings-list";
import { Text } from "@/components/ui/text";
import { authClient } from "@/lib/auth-client";
import { queryClient } from "@/utils/orpc";

function confirmSignOut() {
  Alert.alert("Sign out of Kompose?", undefined, [
    { style: "cancel", text: "Cancel" },
    {
      onPress: async () => {
        await authClient.signOut();
        // Not clear(): that leaves the shared atoms holding the data they
        // last read, and the next sign-in would show it.
        queryClient.resetQueries();
      },
      style: "destructive",
      text: "Sign out",
    },
  ]);
}

export default function AccountScreen() {
  const user = authClient.useSession().data?.user;
  // Signing out leaves this page up for a moment with no user to show.
  if (!user) {
    return null;
  }

  return (
    <SettingsPage>
      <View className="items-center gap-1 pt-2">
        <Avatar image={user.image} name={user.name} size={72} />
        <Text className="font-sans-medium mt-2 text-center text-xl">
          {user.name}
        </Text>
        <Text className="text-muted-foreground text-center text-[15px]">
          {user.email}
        </Text>
      </View>

      <SettingsGroup>
        <SettingsRow
          onPress={confirmSignOut}
          title="Sign out"
          tone="destructive"
        />
      </SettingsGroup>
    </SettingsPage>
  );
}
