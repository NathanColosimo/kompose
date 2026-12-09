import "../global.css";

import type { StateConfig } from "@kompose/state/config";
import { errorMessage } from "@kompose/state/errors";
import { StateProvider } from "@kompose/state/state-provider";
import { QueryClientProvider } from "@tanstack/react-query";
import { Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import React from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  useWindowDimensions,
  View,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { EditorWarmUp } from "@/components/form/warm-up";
import { ReminderSync } from "@/components/reminders/reminder-sync";
import { SocialAuthButtons } from "@/components/social-auth-buttons";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import {
  InspectorStack,
  RememberTasksTab,
} from "@/components/workspace/inspector";
import { useNativeRealtimeSync } from "@/hooks/use-realtime-sync";
import { setAndroidNavigationBar } from "@/lib/android-navigation-bar";
import { authClient } from "@/lib/auth-client";
import { restoreColorScheme, useColorScheme } from "@/lib/color-scheme-context";
import { useIsWorkspace } from "@/lib/layout";
import {
  usePageScreenOptions,
  useShortSheetScreenOptions,
} from "@/lib/stack-options";
import { createSecureStoreAdapter } from "@/lib/state-storage";
import { NAV_THEME } from "@/lib/theme";
import { orpc, queryClient } from "@/utils/orpc";

export const unstable_settings = {
  initialRouteName: "(tabs)",
};

/** A full-screen message and one action, for when no session is loaded. */
function SessionGateScreen({
  children,
  message,
  title,
}: {
  children: React.ReactNode;
  message: string;
  title: string;
}) {
  const { isDarkColorScheme } = useColorScheme();
  return (
    <View className="bg-background flex-1 items-center justify-center p-6">
      <StatusBar style={isDarkColorScheme ? "light" : "dark"} />
      <View className="gap-6">
        <View className="items-center gap-2">
          <Text className="text-foreground text-2xl font-bold">{title}</Text>
          <Text className="text-muted-foreground text-center">{message}</Text>
        </View>
        {children}
      </View>
    </View>
  );
}

const IS_PAD = Platform.OS === "ios" && Platform.isPad;

/**
 * On an iPad, the phone's layout keeps the width it was drawn at. A window
 * made full size from a phone's width grows before the workspace is drawn
 * in it; meanwhile the phone's page stays its width at the right, where
 * the workspace's inspector will show it, rather than stretched across the
 * screen or alone in the middle.
 */
function HeldWidth({ children, held }: { children: ReactNode; held: boolean }) {
  const { width } = useWindowDimensions();
  return held ? (
    <View className="flex-1 self-end" style={{ width }}>
      {children}
    </View>
  ) : (
    children
  );
}

function RootLayoutContent() {
  const { colorScheme, isDarkColorScheme } = useColorScheme();
  const {
    data: session,
    error: sessionError,
    isPending: isSessionPending,
    refetch: refetchSession,
  } = authClient.useSession();
  const sessionUser = session?.user;
  useNativeRealtimeSync(sessionUser?.id);
  // Better Auth clears the error and reports pending while it checks again,
  // so this is what keeps the failed screen up during a retry.
  const [isRetryingSession, startSessionRetry] = React.useTransition();

  React.useEffect(() => {
    setAndroidNavigationBar(colorScheme);
  }, [colorScheme]);

  const theme = isDarkColorScheme ? NAV_THEME.dark : NAV_THEME.light;
  // A wide window opens a task's or an event's page beside the workspace.
  const isWorkspace = useIsWorkspace();
  const RootStack = isWorkspace ? InspectorStack : Stack;
  const pageOptions = usePageScreenOptions();
  const shortSheetOptions = useShortSheetScreenOptions();

  // A session saved on the phone shows the app at once, while the check with
  // the server is still running and after one fails.
  if (sessionUser) {
    // The theme reaches every native header, so iOS draws header glass for
    // the active scheme instead of always for light.
    return (
      <ThemeProvider value={theme}>
        <View className="bg-background flex-1">
          <StatusBar style={isDarkColorScheme ? "light" : "dark"} />
          <HeldWidth held={IS_PAD && !isWorkspace}>
            <RootStack>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="task/new" options={pageOptions} />
              <Stack.Screen name="task/[id]" options={pageOptions} />
              <Stack.Screen name="tag/new" options={shortSheetOptions} />
              <Stack.Screen name="tag/[id]" options={shortSheetOptions} />
              <Stack.Screen name="event" options={pageOptions} />
              {/* A sheet on a phone. In the workspace it opens in the
                  inspector, a page there as a task's or an event's is. */}
              <Stack.Screen
                name="workout/[id]"
                options={isWorkspace ? pageOptions : shortSheetOptions}
              />
            </RootStack>
          </HeldWidth>
          <RememberTasksTab isWorkspace={isWorkspace} />
          <EditorWarmUp />
          <ReminderSync />
        </View>
      </ThemeProvider>
    );
  }

  // A failed check doesn't say the user is signed out, so it offers a retry
  // instead of the sign-in screen.
  if (sessionError || isRetryingSession) {
    return (
      <SessionGateScreen
        message="Kompose couldn't be reached. Check your connection and try again."
        title="Couldn't check your sign-in"
      >
        <Button
          loading={isRetryingSession}
          onPress={() => startSessionRetry(() => refetchSession())}
        >
          Try again
        </Button>
      </SessionGateScreen>
    );
  }

  if (isSessionPending) {
    return (
      <View className="bg-background flex-1 items-center justify-center">
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <SessionGateScreen
      message="Sign in to access your calendar and tasks"
      title="Welcome to Kompose"
    >
      <SocialAuthButtons />
    </SessionGateScreen>
  );
}

const storage = createSecureStoreAdapter();

const stateConfig: StateConfig = {
  notifyError: (error: Error) => {
    Alert.alert(errorMessage(error));
  },
  orpc,
};

export default function RootLayout() {
  React.useEffect(() => {
    restoreColorScheme();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <StateProvider config={stateConfig} storage={storage}>
        {/* Keep the gesture root stable; Uniwind applies theme changes globally. */}
        <GestureHandlerRootView className="flex-1">
          <RootLayoutContent />
        </GestureHandlerRootView>
      </StateProvider>
    </QueryClientProvider>
  );
}
