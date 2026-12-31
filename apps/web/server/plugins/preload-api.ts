import { definePlugin } from "nitro";

/**
 * Vercel starts a function right after a deploy, before anyone calls it.
 * Loading the API then takes about 600 ms off the first call.
 */
export default definePlugin(() => {
  // The build runs this too, to make pages, and the API opens connections.
  if (!process.env.TSS_PRERENDERING) {
    // If it fails, the first call fails the same way and reports it.
    import("../routes/api/rpc/[...]").catch(() => undefined);
  }
});
