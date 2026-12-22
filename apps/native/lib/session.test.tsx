import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { googleAccountsDataAtom } from "@kompose/state/atoms/google-data";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "@kompose/state/atoms/plugin-connections";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import type { QueryClient } from "@tanstack/react-query";
import {
  defaultScheduler,
  notifyManager,
  useQueryClient,
} from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { Temporal } from "temporal-polyfill";
import type { Button as NativeButton } from "@/components/ui/button";

let user: string | null;
const browser = Promise.withResolvers<{ error: null }>();
mock.module("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: user && { user: { id: user } } }),
    getCookie: () => "",
    getLastUsedLoginMethod: () => null,
    signIn: { social: () => browser.promise },
  },
}));
const deletion = Promise.withResolvers<Response>();
// Keep both lists pending so the first render cannot be masked by a refresh.
const pending = new Promise<never>(() => undefined);
mock.module("@/lib/env", () => ({
  env: { EXPO_PUBLIC_SERVER_URL: "https://fixture.invalid" },
}));
const rpc = mock((url: string) =>
  url.endsWith("/tasks/delete") ? deletion.promise : pending
);
mock.module("expo/fetch", () => ({ fetch: rpc }));

let client: QueryClient;
let deleteTask: ReturnType<typeof useTasks>["deleteTask"];
const renders: string[][] = [];
function Stack() {
  client = useQueryClient();
  const tasks = useTasks();
  deleteTask = tasks.deleteTask;
  const accounts = useAtomValue(googleAccountsDataAtom);
  renders.push([
    ...accounts.map((account) => account.accountId),
    ...(tasks.tasksQuery.data?.map((task) => task.title) ?? []),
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
  router: {},
  useNavigationContainerRef: mock(),
}));
mock.module("react-native", () => ({
  ActivityIndicator: mock(),
  Alert: { alert: mock() },
  AppState: { addEventListener: () => ({ remove: mock() }) },
  Platform: { OS: "ios" },
  ScrollView: childrenOnly,
  StyleSheet: { absoluteFill: {} },
  View: childrenOnly,
  useWindowDimensions: () => ({ height: 800, width: 400 }),
}));
mock.module("react-native-gesture-handler", () => ({
  GestureHandlerRootView: childrenOnly,
}));
mock.module("expo-secure-store", () => ({}));
mock.module("expo-status-bar", () => ({ StatusBar: () => null }));
mock.module("@/components/composer", () => ({ pageSlid: mock() }));
const Button = mock((_props: ComponentProps<typeof NativeButton>) => null);
mock.module("expo-linking", () => ({ createURL: (path: string) => path }));
mock.module("lucide-react-native", () => ({ AlertCircle: null }));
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
  NAV_THEME: { light: { colors: { card: "white" } } },
}));
const { default: RootLayout } = await import("../app/_layout");

// React DOM needs only an event target because no host views are drawn.
let root: { render: (tree: ReactNode) => void; unmount: () => void };
function renderAs(id: string | null) {
  user = id;
  return act(async () => root.render(<RootLayout />));
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Reflect.set(globalThis, "window", { HTMLIFrameElement: class {} });
  notifyManager.setScheduler((notify) => notify());
  root = require("react-dom/client").createRoot({
    nodeType: 9,
    addEventListener: mock(),
  });
});
afterEach(async () => {
  await act(() => root.unmount());
  notifyManager.setScheduler(defaultScheduler);
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

test("after expiry the next account never sees old connections or a late task rollback", async () => {
  await renderAs("A");
  const id = "0193569a-5316-75d5-8220-dc489524d35c";
  const startDate = Temporal.Now.plainDateISO();
  const occurrenceId = `${id}@${startDate}`;
  const template = {
    id,
    startDate,
    title: "A task",
    startTime: null,
    dueDate: null,
    recurrence: { freq: "DAILY", interval: 1, count: 1 },
  };
  const snapshot = { standalone: [], series: [{ template, exceptions: [] }] };
  await act(() => {
    client.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, [
      { pluginId: "google-calendar", providerAccountId: "A" },
    ]);
    client.setQueryData(TASKS_QUERY_KEY, snapshot);
  });
  await renderAs("A");
  expect(renders.at(-1)).toEqual(["A", "A task"]);

  await act(async () => deleteTask.mutate({ id: occurrenceId, scope: "this" }));
  expect(renders.at(-1)).toEqual(["A"]);
  const previous = client;
  rpc.mockClear();
  await renderAs(null);
  await act(async () => deletion.reject(new Error("offline")));
  expect(previous.getQueryData(TASKS_QUERY_KEY)).toEqual(snapshot);
  expect(rpc).not.toHaveBeenCalled();

  renders.length = 0;
  await renderAs("B");
  expect(renders.length).toBeGreaterThan(0);
  expect(renders.flat()).toEqual([]);
  expect(client.isFetching({ queryKey: PLUGIN_CONNECTIONS_QUERY_KEY })).toBe(1);
});

test("both providers are available again after cancelling sign-in", async () => {
  await renderAs(null);
  const buttons = () => Button.mock.calls.slice(-2).map(([props]) => props);
  await act(() => {
    buttons()[0].onPress();
  });
  expect(buttons().map((button) => button.disabled)).toEqual([true, true]);
  // Expo resolves normally when the user cancels.
  await act(async () => browser.resolve({ error: null }));
  expect(buttons().map((button) => button.disabled)).toEqual([false, false]);
});
