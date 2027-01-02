import { choosePriority, postHook } from "./events.js";
import {
  LOG_PREFIX,
  TOOL_KEY,
  checkedUrl,
  consoleEvent,
  publicTools,
  toolHex,
  toolSettings,
  validSlot,
} from "./settings.js";
import { nvSeal } from "../notifications/channels.js";
import { requestSnapshot } from "../services/history.js";
import { invalidateBalance } from "../services/balance-cache.js";
import { balancesOf } from "../services/balance.js";
import { selfCall } from "../services/self-call.js";
import { traeEnv, wbEnv } from "../shared/bindings.js";
import { json, requireAdmin } from "../shared/http.js";
import { conciseMessage } from "../shared/status.js";
import { bjDateKey } from "../shared/time.js";
import { Trae } from "../trae/routes.js";
import { WorkBuddy } from "../wb/routes.js";

function keyParts(key) {
  const m = /^(trae|wb):([a-zA-Z0-9_-]{1,100})$/.exec(String(key));
  if (!m) throw Error("账号标识无效");
  return m.slice(1);
}
async function editAccounts(env, b, t, ctx) {
  if (
    !Array.isArray(b.items) ||
    !b.items.length ||
    b.items.length > 10 ||
    !["rename", "remove", "run"].includes(b.op)
  )
    return json({ error: "请选择 1 至 10 个账号" }, 400);
  if (b.op === "remove" && b.confirm !== "DELETE") return json({ error: "请确认删除" }, 400);
  const rows = b.items.map(({ key, label }) => {
    const [p, id] = keyParts(key);
    return { key, p, id, label: String(label || "").trim() };
  });
  if (
    new Set(rows.map((x) => x.key)).size !== rows.length ||
    (b.op === "rename" && rows.some((r) => !r.label || r.label.length > 40))
  )
    return json({ error: "请检查重复账号和备注长度" }, 400);
  const results = [];
  let settingsChanged = false;
  for (const p of ["trae", "wb"]) {
    const items = rows.filter((r) => r.p === p);
    if (!items.length) continue;
    const mod = p === "trae" ? Trae : WorkBuddy;
    const e = p === "trae" ? traeEnv(env) : wbEnv(env);
    let list = await mod.listAccounts(e);
    const changed = [];
    for (const r of items) {
      const { key, id, label } = r;
      try {
        if (!list.some((a) => a.id === id)) throw Error();
        if (b.op === "run") {
          const d = await selfCall(env, "/" + p + "/api/run?id=" + encodeURIComponent(id), {});
          const hit = d.results?.find((a) => a.id === id);
          const ok = hit && ["checked", "already", "skipped"].includes(hit.state) && hit.saved !== false;
          results.push({
            key,
            ok: !!ok,
            msg:
              hit?.saved === false ? "写入未确认，请刷新" : conciseMessage(hit?.msg) || "未收到签到结果",
          });
          continue;
        }
        if (b.op === "remove") {
          await (e.WB_KV || e.TRAE_KV).delete(mod.acctKey(id));
          list = list.filter((x) => x.id !== id);
          if (t.groups[key]) {
            delete t.groups[key];
            settingsChanged = true;
          }
        } else {
          const acct = await mod.getAccount(e, id);
          if (!acct) throw Error();
          await mod.putAccount(e, { ...acct, label });
          list = list.map((x) => (x.id === id ? { ...x, label } : x));
        }
        changed.push(key);
      } catch {
        results.push({ key, ok: false, msg: "账号不可用或操作失败" });
      }
    }
    if (changed.length) {
      let ok = true;
      try {
        await mod.saveIndex(e, list);
      } catch {
        ok = false;
      }
      for (const key of changed)
        results.push({
          key,
          ok,
          msg: ok ? (b.op === "remove" ? "已删除" : "已改名") : "账号已变更，索引未确认",
        });
    }
  }
  if (settingsChanged) await env.KV.put(TOOL_KEY, await nvSeal(env, t)).catch(() => null);
  const op = { run: "补签", rename: "改名", remove: "删除" }[b.op];
  await consoleEvent(
    env,
    "批量" + op + " · 完成 " + results.filter((r) => r.ok).length + "/" + results.length
  );
  if (b.op === "run") ctx.waitUntil(requestSnapshot(env));
  return json({ results });
}
async function consoleApi(request, env, ctx, path) {
  const auth = requireAdmin(request, env);
  if (!auth.ok) return auth.res;
  if (path === "/api/tools/logs" && request.method === "GET") {
    const { keys } = await env.KV.list({ prefix: LOG_PREFIX, limit: 100 });
    return json({ logs: keys.map((k) => k.metadata).filter(Boolean) });
  }
  if (path !== "/api/tools") return json({ error: "路径无效" }, 404);
  const t = await toolSettings(env);
  let preferred = t.priority.enabled ? JSON.parse((await env.KV.get("console:preferred")) || "{}") : {};
  if (request.method === "GET") return json(publicTools(env, t, preferred));
  if (request.method !== "POST") return json({ error: "不支持的请求" }, 405);
  const b = await request.json().catch(() => null);
  if (!b || typeof b !== "object") return json({ error: "参数错误" }, 400);
  const enabled = b.enabled === true;
  let label = "";
  try {
    switch (b.action) {
      case "schedule":
        if (!validSlot(b.start) || !validSlot(b.end) || b.end < b.start)
          throw Error("请按 5 分钟间隔设置同一天的时间");
        t.start = b.start;
        t.end = b.end;
        label = "签到时间 " + t.start + " — " + t.end;
        break;
      case "batch": {
        const result = await editAccounts(env, b, t, ctx);
        if (result.ok) await invalidateBalance(new URL(request.url));
        return result;
      }
      case "group": {
        const name = String(b.name || "").trim();
        if (name.length > 32 || !Array.isArray(b.keys) || !b.keys.length || b.keys.length > 150)
          throw Error("分组名最多 32 字，请选择账号");
        for (const key of b.keys) {
          keyParts(key);
          if (name) t.groups[key] = name;
          else delete t.groups[key];
        }
        label = "账号分组 · " + b.keys.length + " 个账号";
        break;
      }
      case "priority":
        if (!Number.isInteger(+b.days) || +b.days < 1 || +b.days > 30) throw Error("请填写 1–30 天");
        t.priority = { enabled, days: +b.days };
        label = "临期首选" + (enabled ? "已开启" : "已关闭");
        preferred = {};
        break;
      case "relay": {
        const url = b.clear ? "" : String(b.url || "").trim() || t.relay.url || "";
        if (enabled && !url && !env.NOTIFY_RELAY?.fetch) throw Error("请填写自有通知中继地址");
        const key = b.clear ? "" : String(b.signingKey || "").trim() || t.relay.key || "";
        if (key && (key.length < 32 || key.length > 256)) throw Error("签名密钥应为 32 至 256 字符");
        const fingerprint = key
          ? toolHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))).slice(0, 16)
          : "";
        t.relay = { enabled, url: url ? checkedUrl(url) : "", key, fingerprint };
        label = "通知中继" + (enabled ? "已开启" : "已关闭");
        break;
      }
      case "hook": {
        const url = b.clear ? "" : String(b.url || "").trim() || t.hook.url;
        if (enabled && !url) throw Error("请先填写回调地址");
        t.hook = { enabled, url: url ? checkedUrl(url) : "" };
        label = "Webhook " + (enabled ? "已开启" : "已关闭");
        break;
      }
      case "testRelay":
      case "test":
        await postHook(env, t, { event: "test", day: bjDateKey(Date.now()) }, b.action === "testRelay");
        await consoleEvent(env, (b.action === "testRelay" ? "通知中继" : "Webhook") + " 测试已送达");
        return json(publicTools(env, t, preferred));
      default:
        throw Error("未知操作");
    }
  } catch (e) {
    if (b.action === "test" || b.action === "testRelay") await consoleEvent(env, "通知测试未送达");
    return json(
      { error: b.action === "batch" ? "批量操作遇到异常，请刷新后核对" : conciseMessage(e.message) },
      400
    );
  }
  await env.KV.put(TOOL_KEY, await nvSeal(env, t));
  if (b.action === "priority") {
    if (enabled) {
      try {
        preferred = await choosePriority(env, await balancesOf(env), t);
      } catch {
        await consoleEvent(env, "临期首选将在下次余额同步时刷新");
      }
    } else await env.KV.delete("console:preferred");
  }
  await consoleEvent(env, label);
  return json(publicTools(env, t, preferred));
}
export { consoleApi };
