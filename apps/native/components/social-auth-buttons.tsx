import { useMutation } from "@tanstack/react-query";
import { createURL } from "expo-linking";
import { AlertCircle } from "lucide-react-native";
import { View } from "react-native";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { authClient } from "@/lib/auth-client";

const providers = [
  { id: "google", name: "Google", variant: "default" },
  { id: "apple", name: "Apple", variant: "outline" },
] as const;

type SocialProvider = (typeof providers)[number];

export function SocialAuthButtons() {
  const lastUsedMethod = authClient.getLastUsedLoginMethod();
  const signIn = useMutation<void, unknown, SocialProvider>({
    mutationFn: async (provider) => {
      // Expo resolves normally on cancellation, without a session.
      const { error } = await authClient.signIn.social({
        callbackURL: createURL(""),
        errorCallbackURL: createURL("settings"),
        provider: provider.id,
      });
      if (error) {
        throw error;
      }
    },
  });

  return (
    <View className="gap-4">
      {signIn.isError ? (
        <Alert icon={AlertCircle} variant="destructive">
          <AlertTitle>Sign in failed</AlertTitle>
          <AlertDescription>
            {signIn.error instanceof Error
              ? signIn.error.message
              : `Failed to sign in with ${signIn.variables.name}`}
          </AlertDescription>
        </Alert>
      ) : null}

      {providers.map((provider) => (
        <Button
          disabled={signIn.isPending}
          key={provider.id}
          loading={signIn.isPending && signIn.variables.id === provider.id}
          onPress={() => signIn.mutate(provider)}
          variant={provider.variant}
        >
          <View className="flex-row items-center gap-2">
            <Text>Continue with {provider.name}</Text>
            {lastUsedMethod === provider.id ? (
              <Badge style={{ paddingHorizontal: 8, paddingVertical: 4 }}>
                Last used
              </Badge>
            ) : null}
          </View>
        </Button>
      ))}
    </View>
  );
}
