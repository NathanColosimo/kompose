import type { QueryClient } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";

const QUERY_KEY = ["notification-permission"] as const;

/**
 * Whether iOS lets the app notify: `undetermined` until the user has been
 * asked, and undefined until iOS has answered. Every screen that shows it
 * reads the same copy, which `refreshNotificationPermission` reads again.
 */
export function useNotificationPermission() {
  return useQuery({
    queryFn: async () => (await Notifications.getPermissionsAsync()).status,
    queryKey: QUERY_KEY,
    staleTime: Number.POSITIVE_INFINITY,
  }).data;
}

/** The user can change the permission in iOS Settings while the app waits. */
export function refreshNotificationPermission(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: QUERY_KEY });
}

/** Shows the iOS permission question. iOS shows it only once. */
export async function requestNotificationPermission(queryClient: QueryClient) {
  const { status } = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: false, allowSound: true },
  });
  queryClient.setQueryData(QUERY_KEY, status);
}
