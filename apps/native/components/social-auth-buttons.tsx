import { useMutation } from "@tanstack/react-query";
import { createURL } from "expo-linking";
import AlertCircle from "lucide-react-native/icons/circle-exclamation-point";
import { View } from "react-native";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { authClient } from "@/lib/auth-client";

const providers = [
  { id: "google", name: "Google", variant: "default" },
  { id: "apple", name: "Apple", variant: "outline" },
] as const;

type SocialProvider = (typeof providers)[number];

export function SocialAuthButtons({
  isCheckingSession,
}: {
  isCheckingSession: boolean;
}) {
  const lastUsedMethod = authClient.getLastUsedLoginMethod();
  const lastUsed = providers.find(({ id }) => id === lastUsedMethod);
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

  const isSigningIn =
    signIn.isPending || (signIn.isSuccess && isCheckingSession);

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
          disabled={isSigningIn}
          key={provider.id}
          loading={isSigningIn && signIn.variables.id === provider.id}
          onPress={() => signIn.mutate(provider)}
          variant={provider.variant}
        >
          {`Continue with ${provider.name}`}
        </Button>
      ))}
      {lastUsed ? (
        <Text className="text-muted-foreground text-center text-sm">
          You last signed in with {lastUsed.name}.
        </Text>
      ) : null}
    </View>
  );
}
