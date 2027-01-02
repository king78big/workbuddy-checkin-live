import { dueEntries } from "../../shared/expiry.js";
import { checkedUrl, consoleEvent, toolHex, toolSettings } from "./settings.js";
import { tally } from "../notifications/report.js";
import { platformAccounts } from "../services/self-call.js";
import { traeEnv, wbEnv } from "../shared/bindings.js";
import { bjDateKey } from "../shared/time.js";
import { Trae } from "../trae/routes.js";
import { WorkBuddy } from "../wb/routes.js";

async function postHook(env, t, summary, relay = false) {
  const cfg = relay ? t.relay : t.hook;
  if (!cfg.enabled) throw Error("请先启用并保存通知渠道");
  const service = relay && !cfg.url;
  if (service && !env.NOTIFY_RELAY?.fetch) throw Error("通知代理未绑定");
  const url = service ? "https://relay.internal/checkin" : checkedUrl(cfg.url);
  const body = JSON.stringify({ ...summary, at: Date.now(), id: crypto.randomUUID() });
  const headers = { "Content-Type": "application/json" };
  if (relay && cfg.key) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(cfg.key),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    headers["X-Checkin-Signature"] = toolHex(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  }
  const req = new Request(url, {
    method: "POST",
    redirect: "manual",
    headers,
    body,
    signal: AbortSignal.timeout(9000),
  });
  const res = await (service ? env.NOTIFY_RELAY.fetch(req) : fetch(req)).catch(() => null);
  if (!res?.ok) throw Error("回调未送达" + (res ? " (HTTP " + res.status + ")" : ""));
  await res.body?.cancel().catch(() => {});
}
function checkSummary(result) {
  return {
    event: "checkin",
    day: bjDateKey(Date.now()),
    trae: tally(result.trae),
    wb: tally(result.wb),
  };
}
async function logRun(env, result) {
  const s = checkSummary(result);
  const fmt = (r) => r.ok + r.skip + "/" + r.total;
  await consoleEvent(env, "签到完成 · Trae " + fmt(s.trae) + " · WorkBuddy " + fmt(s.wb));
  const t = await toolSettings(env);
  for (const relay of [false, true]) {
    if (!(relay ? t.relay : t.hook).enabled) continue;
    const name = relay ? "通知中继" : "Webhook";
    try {
      await postHook(env, t, s, relay);
      await consoleEvent(env, name + " 汇总已送达");
    } catch {
      await consoleEvent(env, name + " 汇总未送达");
    }
  }
}
async function choosePriority(env, bal, t) {
  const preferred = {};
  if (!t.priority.enabled) return preferred;
  for (const p of ["trae", "wb"]) {
    const rows = bal?.platforms?.[p]?.rows || [];
    if (!rows.length) continue;
    const accounts = await platformAccounts(
      p === "trae" ? Trae : WorkBuddy,
      p === "trae" ? traeEnv(env) : wbEnv(env),
      env,
      "/" + p
    );
    const ok = new Set(
      accounts
        .filter(
          (a) =>
            !["token_dead", "error"].includes(a.lastState) &&
            !["banned", "rate", "restricted", "exhausted", "token_dead"].includes(a.banState)
        )
        .map((a) => a.id)
    );
    const now = Date.now();
    const candidates = [];
    for (const row of rows) {
      if (!ok.has(row.id) || !(row.remain > 0)) continue;
      const first = dueEntries(row, bal.at, now, t.priority.days)[0];
      if (first) candidates.push({ id: row.id, until: first.until, remain: row.remain });
    }
    candidates.sort(
      (a, b) => a.until - b.until || b.remain - a.remain || String(a.id).localeCompare(String(b.id))
    );
    if (candidates.length) preferred[p] = candidates[0].id;
  }
  const previous = await env.KV.get("console:preferred");
  const val = JSON.stringify(preferred);
  if (val !== (previous || "{}")) {
    await env.KV.put("console:preferred", val);
    await consoleEvent(env, "已按剩余有效期调整控制台首选账号");
  }
  return preferred;
}
async function logPlatform(env, path, res) {
  const p = path.startsWith("/wb/") ? "WorkBuddy" : "Trae";
  const actions = {
    rename: "修改备注",
    remove: "删除账号",
    bancheck: "检测账号",
    "import-token": "导入账号",
    token: "导入账号",
    claim: "添加账号",
    poll: "扫码登录",
  };
  const action = path.split("/").pop();
  if (action === "run") {
    const n = tally(await res.json());
    return consoleEvent(env, p + " 签到 · 完成 " + (n.ok + n.skip) + "/" + n.total);
  }
  if (action === "poll" && (await res.json()).status !== "ok") return;
  if (actions[action]) await consoleEvent(env, p + " · " + actions[action]);
}
export { choosePriority, logPlatform, logRun, postHook };
