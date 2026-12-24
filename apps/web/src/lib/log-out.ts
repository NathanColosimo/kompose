import { toast } from "sonner";
import { authClient } from "./auth-client";

export async function logOut() {
  try {
    const { error } = await authClient.signOut();
    if (error) {
      toast.error(error.message || "Failed to sign out.");
      return;
    }
    // Not left to the dashboard layout: it only learns of the sign-out
    // from a session check, which can fail.
    window.location.replace("/login");
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "Failed to sign out.");
  }
}
