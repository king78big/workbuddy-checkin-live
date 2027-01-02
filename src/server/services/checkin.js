import { logRun } from "../console/events.js";
import { notifyRun } from "../notifications/report.js";
import { recordNotifyStatus } from "./history.js";
import { platformAccounts, runPlatform, selfCall } from "./self-call.js";
import { traeEnv, wbEnv } from "../shared/bindings.js";
import { bjDateKey } from "../shared/time.js";
import { Trae } from "../trae/routes.js";
import { WorkBuddy } from "../wb/routes.js";

// 每个目标必须有一条对应的结果。列表刚更新时，子请求可能还看不到这个账号。
function accountResult(account, report) {
  const id = String(account?.id || "");
  const result =
    id && Array.isArray(report?.results) && report.results.find((row) => String(row?.id) === id);
  return (
    result || {
      id,
      label: account?.label || "未命名账号",
      state: "error",
      msg: report?.error || "未收到该账号的签到结果，请稍后重试",
    }
  );
}

async function dispatchAccount(env, prefix, account, force) {
  const id = String(account?.id || "");
  if (!id) return { results: [] };
  const query = "/api/run?id=" + encodeURIComponent(id) + (force ? "&force=1" : "");
  try {
    return await selfCall(env, prefix + query);
  } catch (err) {
    return { error: String(err?.message || err) };
  }
}

// 每个账号独立调用，避免账号数量增长耗尽单次调用的子请求配额。
async function runAllDistributed(env, force) {
  const out = {};
  const pairs = [
    ["trae", "/trae", Trae, traeEnv(env)],
    ["wb", "/wb", WorkBuddy, wbEnv(env)],
  ];
  for (const [key, prefix, mod, e] of pairs) {
    try {
      const accounts = await platformAccounts(mod, e, env, prefix);
      const reports = await Promise.all(
        accounts.map((account) => dispatchAccount(env, prefix, account, force))
      );
      // 自调用通道整体不可用时才走平台兜底，空结果留给补签时段处理。
      let all;
      if (reports.length && reports.every((report) => report?.error)) {
        const local = await runPlatform(mod, e, force);
        all = accounts.map((account) => accountResult(account, local));
      } else {
        all = accounts.map((account, i) => accountResult(account, reports[i]));
      }
      out[key] = {
        at: new Date(Date.now() + 8 * 36e5).toISOString().replace("Z", " +08:00"),
        accounts: all.length,
        checked: all.filter((r) => r.state === "checked").length,
        already: all.filter((r) => r.state === "already" || r.state === "skipped").length,
        failed: all.filter((r) => r.state === "error" || r.state === "token_dead").length,
        cooling: all.filter((r) => r.state === "rate" || r.state === "cooldown" || r.state === "pending")
          .length,
        results: all,
      };
    } catch (err) {
      out[key] = { error: String((err && err.message) || err) };
    }
  }
  return out;
}

function allDoneToday(result) {
  const okStates = ["checked", "already", "skipped"];
  let total = 0;
  for (const k of ["trae", "wb"]) {
    const d = result[k];
    if (!d) continue;
    if (d.error) return false;
    const rs = Array.isArray(d.results) ? d.results : [];
    for (const r of rs) {
      total++;
      if (r.saved === false || !okStates.includes(r.state)) return false;
    }
  }
  return total > 0;
}

async function runAll(env, force) {
  const startedDay = bjDateKey(Date.now());
  const doneKey = "daydone:" + startedDay;
  if (!force) {
    if (env.KV) {
      const done = await env.KV.get(doneKey).catch(() => null);
      if (done) {
        return {
          at: new Date(Date.now() + 8 * 36e5).toISOString().replace("Z", " +08:00"),
          daydone: true,
          skipped: true,
        };
      }
    }
  }
  const out = {};
  // 走逐账号分派（每个账号一次独立 invocation），
  // 而不是 mod.fetch() 同一次调用内跑完所有账号（会碰 50 次 subrequest 上限）。
  const distributed = await runAllDistributed(env, force);
  for (const key of ["trae", "wb"]) {
    out[key] = distributed[key] || { error: "no result" };
  }
  const result = {
    at: new Date(Date.now() + 8 * 36e5).toISOString().replace("Z", " +08:00"),
    ...out,
  };
  if (allDoneToday(result) && startedDay === bjDateKey(Date.now())) {
    result.daydone = true;
    if (env.KV) await env.KV.put(doneKey, "1", { expirationTtl: 172800 }).catch(() => null);
  }
  // 实际执行的批次都发送汇总，包括当天全部成功的批次。
  try {
    const n = await notifyRun(env, result);
    if (n && n.errors) result.notifyError = n.errors;
    else if (n && n.skipped) result.notifySkipped = true;
  } catch (err) {
    result.notifyError = [String(err.message || err)];
  }
  await logRun(env, result).catch(() => console.warn("summary unavailable"));
  await recordNotifyStatus(env, result);
  return result;
}
export { runAll };
