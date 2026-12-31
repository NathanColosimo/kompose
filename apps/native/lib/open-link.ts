import { Alert, Linking } from "react-native";

/** Opens `url` in its app or the browser. */
export function openLink(url: string) {
  Linking.openURL(url).catch(() => Alert.alert("Couldn't open the link"));
}
