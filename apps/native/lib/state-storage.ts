import type { StorageAdapter } from "@kompose/state/storage";
import * as SecureStore from "expo-secure-store";

export function createSecureStoreAdapter(): StorageAdapter {
  return {
    getItem: SecureStore.getItemAsync,
    setItem: SecureStore.setItemAsync,
  };
}
