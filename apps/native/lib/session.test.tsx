import { beforeEach, expect, mock, onTestFinished, test, vi } from "bun:test";
import { googleAccountsDataAtom } from "@kompose/state/atoms/google-data";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "@kompose/state/atoms/plugin-connections";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import type { QueryClient } from "@tanstack/react-query";
import {
  defaultScheduler,
  notifyManager,
  useQueryClient,
} from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Button as NativeButton } from "@/components/ui/button";
import { createTestRoot } from "@/test/render";

let user: string | null;
let check: { error: Error | null; isPending: boolean };
let browser: PromiseWithResolvers<{ error: null }>;
mock.module("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: user && { user: { id: user } }, ...check }),
    getCookie: () => "",
    getLastUsedLoginMethod: () => null,
    signIn: { social: () => browser.promise },
  },
}));
const deletion = Promise.withResolvers<Response>();
// Keep both lists pending so the first render cannot be masked by a refresh.
const pending = Promise.withResolvers<never>().promise;
mock.module("@/lib/env", () => ({
  env: { EXPO_PUBLIC_SERVER_URL: "https://fixture.invalid" },
}));
const rpc = mock((url: string) =>
  url.endsWith("/tasks/delete") ? deletion.promise : pending
);
mock.module("expo/fetch", () => ({ fetch: rpc }));

let client: QueryClient;
let deleteTask: ReturnType<typeof useTaskMutations>["deleteTask"];
const renders: string[][] = [];
function Stack() {
  client = useQueryClient();
  const tasks = useTasksQuery();
  ({ deleteTask } = useTaskMutations());
  const accounts = useAtomValue(googleAccountsDataAtom);
  renders.push([
    ...accounts.map((account) => account.accountId),
    ...(tasks.data?.map((task) => task.title) ?? []),
  ]);
  return null;
}
Stack.Screen = mock();

// Mount the real gate and state providers without drawing native views.
const childrenOnly = ({ children }: { children: ReactNode }) => children;
mock.module("expo-router", () => ({
  SplashScreen: { preventAutoHideAsync: mock() },
  Stack,
  ThemeProvider: childrenOnly,
  useNavigationContainerRef: mock(),
}));
mock.module("react-native", () => ({
  Alert: { alert: mock() },
  AppState: { addEventListener: () => ({ remove: mock() }) },
  Platform: { OS: "ios" },
  ScrollView: childrenOnly,
  StyleSheet: { absoluteFill: {} },
  View: childrenOnly,
  useWindowDimensions: () => ({ height: 800, width: 400 }),
}));
mock.module("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ right: 0 }),
}));
mock.module("react-native-gesture-handler", () => ({
  GestureHandlerRootView: childrenOnly,
}));
mock.module("expo-secure-store", () => ({}));
mock.module("expo-status-bar", () => ({ StatusBar: () => null }));
mock.module("@/components/composer", () => ({ pageSlid: mock() }));
const Button = mock((_props: ComponentProps<typeof NativeButton>) => null);
mock.module("expo-linking", () => ({ createURL: (path: string) => path }));
mock.module("lucide-react-native/icons/circle-exclamation-point", () => ({
  default: null,
}));
mock.module("@/components/ui/button", () => ({ Button }));
mock.module("expo-image", () => ({ Image: mock() }));
mock.module("@/components/ui/alert", () => ({
  Alert: mock(),
  AlertDescription: mock(),
  AlertTitle: mock(),
}));
mock.module("@/components/ui/text", () => ({ Text: () => null }));
mock.module("@/components/workspace/inspector", () => ({
  InspectorStack: Stack,
}));
mock.module("@/hooks/use-widget-sync", () => ({ useWidgetSync: mock() }));
mock.module("expo-navigation-bar", () => ({ NavigationBar: {} }));
mock.module("@/lib/color-scheme-context", () => ({
  restoreColorScheme: () => Promise.resolve(),
  useColorScheme: () => ({ colorScheme: "light" }),
}));
mock.module("@/lib/stack-options", () => ({
  usePageScreenOptions: mock(),
  useShortSheetScreenOptions: mock(),
}));
mock.module("@/lib/theme", () => ({
  NAV_THEME: { light: {} },
}));
const { default: RootLayout } = await import("../app/_layout");

let root: ReturnType<typeof createTestRoot>;
function renderAs(id: string | null) {
  user = id;
  return act(async () => root.render(<RootLayout />));
}

beforeEach(() => {
  check = { error: null, isPending: false };
  browser = Promise.withResolvers();
  root = createTestRoot();
  notifyManager.setScheduler((notify) => notify());
  onTestFinished(() => notifyManager.setScheduler(defaultScheduler));
});

test("after expiry the next account never sees old connections, and sends nothing of the last one's", async () => {
  const list = {
    repeats: { rules: [], taken: [] },
    tasks: [{ id: "t", title: "A task" }],
  };
  await renderAs("A");
  await act(() => {
    client.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, [
      { pluginId: "google-calendar", providerAccountId: "A" },
    ]);
    client.setQueryData(TASKS_QUERY_KEY, list);
  });
  await renderAs("A");
  expect(renders.at(-1)).toEqual(["A", "A task"]);

  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  await act(async () => deleteTask.mutate({ id: "t", scope: "this" }));
  expect(renders.at(-1)).toEqual(["A"]);
  await act(async () => deletion.reject(new TypeError("offline")));
  rpc.mockClear();
  await renderAs(null);
  expect(rpc).not.toHaveBeenCalled();

  renders.length = 0;
  await renderAs("B");
  expect(renders.length).toBeGreaterThan(0);
  expect(renders.flat()).toEqual([]);
  expect(client.isFetching({ queryKey: PLUGIN_CONNECTIONS_QUERY_KEY })).toBe(1);

  // When the delete would be sent again.
  await act(async () => {
    vi.advanceTimersByTime(1000);
  });
  expect(rpc.mock.calls.map(([url]) => url)).not.toContain(
    "https://fixture.invalid/api/rpc/tasks/delete"
  );
});

test("both providers are available again after cancelling sign-in", async () => {
  await renderAs(null);
  const buttons = () => Button.mock.calls.slice(-2).map(([props]) => props);
  await act(() => {
    buttons()[0]?.onPress();
  });
  expect(buttons().map((button) => button.disabled)).toEqual([true, true]);
  // Expo resolves normally when the user cancels.
  await act(async () => browser.resolve({ error: null }));
  expect(buttons().map((button) => button.disabled)).toEqual([false, false]);
});

test("a screen stays up, busy, while the sign-in is checked again", async () => {
  const buttons = () => Button.mock.calls.map(([props]) => props);
  const checkAgain = () => {
    check = { error: null, isPending: true };
    Button.mockClear();
    return renderAs(null);
  };
  await checkAgain();
  expect(buttons()).toEqual([]);

  check = { error: new Error("offline"), isPending: false };
  await renderAs(null);
  await checkAgain();
  expect(buttons().map(({ loading }) => loading)).toEqual([true]);

  check = { error: null, isPending: false };
  await renderAs(null);
  await checkAgain();
  expect(buttons().map(({ loading }) => loading)).toEqual([false, false]);
  await act(async () => buttons()[0]?.onPress());
  await act(async () => browser.resolve({ error: null }));
  await checkAgain();
  expect(buttons().map(({ loading }) => loading)).toEqual([true, false]);
  expect(buttons().map(({ disabled }) => disabled)).toEqual([true, true]);
});
