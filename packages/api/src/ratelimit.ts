import { redis } from "@kompose/redis";
import { ratelimit } from "@orpc/ratelimit";
import { BaseRedisRateLimiter } from "@orpc/ratelimit/base-redis";
import { ORPCError } from "@orpc/server";
import type { User } from "better-auth";

class RedisRateLimiter extends BaseRedisRateLimiter {
  protected override evalScript(
    script: string,
    keys: string[],
    args: string[]
  ) {
    return redis.eval(script, keys.length, ...keys, ...args);
  }
}

/**
 * Baseline protection against runaway clients or compromised accounts.
 * documents/services.md has the reason for the number.
 */
const globalLimiter = new RedisRateLimiter({
  maxRequests: 600,
  prefix: "orpc:ratelimit:global:",
  window: 60_000,
});

/**
 * Maps search has a tighter limit because Places charges per request.
 */
const mapsLimiter = new RedisRateLimiter({
  maxRequests: 20,
  prefix: "orpc:ratelimit:maps:",
  window: 60_000,
});

/**
 * Cronometer locks an account after a few refused sign-ins, so more tries help
 * nobody.
 */
const signInLimiter = new RedisRateLimiter({
  maxRequests: 5,
  prefix: "orpc:ratelimit:sign-in:",
  window: 60_000,
});

/** The global rate limit. `authed` (index.ts) runs it after `requireAuth` for every router. */
export const globalRateLimit = ratelimit<{ user: User }, unknown>({
  key: ({ context }) => context.user.id,
  limiter: globalLimiter,
});

export const mapsRateLimit = ratelimit<{ user: User }, unknown>({
  key: ({ context }) => context.user.id,
  limiter: mapsLimiter,
});

/** For a route that signs in to another service with what the user typed. */
export const signInRateLimit = ratelimit<{ user: User }, unknown>({
  // Not a 429: the apps wait that out, and the form would say nothing.
  error: () =>
    new ORPCError("BAD_REQUEST", {
      message: "Too many tries. Wait a minute, then try again.",
    }),
  key: ({ context }) => context.user.id,
  limiter: signInLimiter,
});
