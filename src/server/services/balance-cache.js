import { choosePriority } from "../console/events.js";
import { toolSettings } from "../console/settings.js";
import { balancesOf } from "./balance.js";
import { BAL_CACHE_TTL_MS, bjDateKey } from "../shared/time.js";

// Cache API 在每个边缘节点独立缓存，跨北京时间零点时换键。
function cacheKey(url) {
  return new Request(new URL("/__balance/v3/" + bjDateKey(), url.origin));
}

export async function invalidateBalance(url) {
  const cache = globalThis.caches?.default;
  if (cache) await cache.delete(cacheKey(url)).catch(() => false);
}

export async function dashboardBalance(env, url, ctx) {
  const cache = globalThis.caches?.default;
  const key = cacheKey(url);
  if (cache && url.searchParams.get("force") !== "1") {
    const cached = await cache
      .match(key)
      .then((res) => res?.json())
      .catch(() => null);
    if (cached?.at && Date.now() - cached.at < BAL_CACHE_TTL_MS) return cached;
  }
  const balance = await balancesOf(env);
  const settings = await toolSettings(env).catch(() => null);
  if (settings?.priority.enabled) {
    balance.preferred = await choosePriority(env, balance, settings).catch(() => null);
  }
  const failed = Object.values(balance.platforms).some((p) => p.error || p.rows?.some((row) => row.err));
  if (cache && !failed) {
    const response = Response.json(balance, {
      headers: { "Cache-Control": "max-age=" + Math.floor(BAL_CACHE_TTL_MS / 1000) },
    });
    ctx.waitUntil(cache.put(key, response).catch(() => null));
  }
  return balance;
}
