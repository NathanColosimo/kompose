import { redis } from "@kompose/redis";
import { ratelimit } from "@orpc/ratelimit";
import { BaseRedisRateLimiter } from "@orpc/ratelimit/base-redis";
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
 * Baseline protection against runaway clients or compromised accounts. All of
 * a person's devices and agents share it. documents/services.md has the
 * reason for the number.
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

/** The global rate limit. `authed` (index.ts) runs it after `requireAuth` for every router. */
export const globalRateLimit = ratelimit<{ user: User }, unknown>({
  key: ({ context }) => context.user.id,
  limiter: globalLimiter,
});

export const mapsRateLimit = ratelimit<{ user: User }, unknown>({
  key: ({ context }) => context.user.id,
  limiter: mapsLimiter,
});
