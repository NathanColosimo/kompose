import { linkToFollow } from "@/components/tasks/open-editor";

/** Expo Router asks this before it follows a link the system hands the app. */
export function redirectSystemPath({ path }: { path: string }) {
  return linkToFollow(path);
}
