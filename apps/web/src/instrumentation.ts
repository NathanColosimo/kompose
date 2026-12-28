import "zod/compile";

/**
 * Register telemetry before Next.js creates root request spans, or they are lost.
 * See documents/otel.md.
 */
export async function register() {
  // Next.js reads this on every fetch. Set in code so every deployment has it.
  process.env.NEXT_OTEL_FETCH_DISABLED = "1";
  await import("@kompose/api/telemetry");
}
