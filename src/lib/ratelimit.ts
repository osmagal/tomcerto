import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

const memoryBuckets = new Map<string, number[]>();

let upstashLimiter: Ratelimit | null = null;
if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
  const redis = Redis.fromEnv();
  upstashLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "1 h"),
    prefix: "tomcerto:rl",
  });
}

export async function checkWriteRateLimit(identifier: string, limit = 10, windowSec = 3600): Promise<boolean> {
  if (upstashLimiter) {
    const res = await upstashLimiter.limit(identifier);
    return res.success;
  }

  const now = Date.now();
  const hits = (memoryBuckets.get(identifier) || []).filter((t) => now - t < windowSec * 1000);
  if (hits.length >= limit) {
    memoryBuckets.set(identifier, hits);
    return false;
  }
  hits.push(now);
  memoryBuckets.set(identifier, hits);
  return true;
}
