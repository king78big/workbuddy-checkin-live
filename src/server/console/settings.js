import { nvOpen } from "../notifications/channels.js";
import { bjDateKey } from "../shared/time.js";

// Console settings are encrypted separately from account records. Logs only contain counts.
const TOOL_KEY = "console:v1";
const LOG_PREFIX = "console:event:";
async function toolSettings(env) {
  const raw = await env.KV.get(TOOL_KEY);
  const saved = raw ? await nvOpen(env, raw) : {};
  return {
    start: "08:10",
    end: "08:10",
    groups: {},
    priority: { enabled: false, days: 3 },
    relay: { enabled: false },
    hook: { enabled: false, url: "" },
    ...saved,
  };
}
function publicTools(env, t, preferred = {}) {
  const { start, end, groups, priority } = t;
  return {
    start,
    end,
    groups,
    priority,
    preferred,
    relay: {
      enabled: t.relay.enabled,
      available: typeof env.NOTIFY_RELAY?.fetch === "function",
      configured: !!t.relay.url,
      host: t.relay.url ? new URL(t.relay.url).hostname : "",
      fingerprint: t.relay.fingerprint || "",
    },
    hook: {
      enabled: t.hook.enabled,
      configured: !!t.hook.url,
      host: t.hook.url ? new URL(t.hook.url).hostname : "",
    },
  };
}
async function consoleEvent(env, text) {
  const at = Date.now();
  try {
    const key = LOG_PREFIX + (9999999999999 - at) + "-" + crypto.randomUUID();
    await env.KV.put(key, "1", {
      expirationTtl: 60 * 86400,
      metadata: { at, text: text.slice(0, 160) },
    });
  } catch {
    console.warn("console event unavailable");
  }
}
function validSlot(s) {
  return typeof s === "string" && /^(?:[01]\d|2[0-3]):[0-5][05]$/.test(s);
}
async function scheduledSlot(event, env) {
  const ts = Number(event.scheduledTime) || Date.now();
  const local = new Date(ts + 8 * 3600000).toISOString().slice(11, 16);
  let config;
  try {
    config = await toolSettings(env);
  } catch {
    return local === "08:10" ? "start" : "";
  }
  if (local === config.start) return "start";
  if (local === config.end && !(await env.KV.get("daydone:" + bjDateKey(ts)))) return "retry";
  return "";
}
function checkedUrl(input) {
  let u;
  try {
    u = new URL(input);
  } catch {
    throw Error("请填写完整的 HTTPS 回调地址");
  }
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    u.hash ||
    !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(u.hostname) ||
    /(?:^|\.)(?:local|internal|localhost|lan|home|test|invalid|example|onion)$/i.test(u.hostname) ||
    u.href.length > 2048
  )
    throw Error("仅支持公网 HTTPS 域名，不能包含身份字段或自定义端口");
  return u.href;
}
function toolHex(buf) {
  return Array.from(new Uint8Array(buf), (v) => v.toString(16).padStart(2, "0")).join("");
}
export {
  LOG_PREFIX,
  TOOL_KEY,
  checkedUrl,
  consoleEvent,
  publicTools,
  scheduledSlot,
  toolHex,
  toolSettings,
  validSlot,
};
