import type { StorageAdapter } from "@kompose/state/storage";
import * as SecureStore from "expo-secure-store";

export const storage: StorageAdapter = {
  getItem: SecureStore.getItemAsync,
  setItem: SecureStore.setItemAsync,
};
