import { choosePriority } from "../console/events.js";
import { toolSettings } from "../console/settings.js";
import { balancesOf } from "./balance.js";
import { platformAccounts, selfCall } from "./self-call.js";
import { traeEnv, wbEnv } from "../shared/bindings.js";
import { HIST_KEEP_DAYS, HIST_LOG_PREFIX, bjDateKey, numOr, round2 } from "../shared/time.js";
import { Trae } from "../trae/routes.js";
import { WorkBuddy } from "../wb/routes.js";

// 同一天重试失败时，只能整批保留同一组账号已经采集到的完整余额。
// 不拼接两次的部分结果，旧版仅有小计的快照也不能被当作完整样本。
function retainCompleteBalance(entry, previous) {
  if (entry.bal !== null || !entry.n || !Number.isFinite(previous.bal)) return;
  if (!Array.isArray(previous.accs) || previous.accs.length !== entry.n) return;
  const byId = new Map(previous.accs.map((a) => [String(a?.id), a?.bal]));
  if (byId.size !== entry.n || !entry.accs.every((a) => Number.isFinite(byId.get(a.id)))) return;
  const sum = [...byId.values()].reduce((total, value) => total + value, 0);
  // 逐个余额和总数独立舍入时，每个数最多相差半个分位。
  if (Math.abs(sum - previous.bal) > (entry.n + 1) * 0.005 + 1e-8) return;
  entry.bal = previous.bal;
  entry.balanceAt = previous.balanceAt ?? null;
  entry.balanceCount = entry.n;
  for (const account of entry.accs) account.bal = byId.get(account.id);
}

async function snapshotHistory(env, nowTs) {
  const day = bjDateKey(nowTs);
  const out = { day, platforms: {} };
  if (!env.KV) return out;
  const pairs = [
    ["trae", Trae, traeEnv(env)],
    ["wb", WorkBuddy, wbEnv(env)],
  ];
  let balLive = null;
  try {
    balLive = await balancesOf(env);
  } catch {
    balLive = null;
  }
  for (const [key, mod, e] of pairs) {
    try {
      const accounts = await platformAccounts(mod, e, env, "/" + key);
      let gain = 0,
        bal = 0,
        balanceCount = 0,
        signed = 0,
        failures = 0,
        streak = 0;
      const platform = balLive?.platforms?.[key];
      const liveRows = !platform?.error && Array.isArray(platform?.rows) ? platform.rows : [];
      const liveById = new Map(liveRows.map((row) => [String(row.id), row]));
      const accs = [];
      for (const a of accounts) {
        // 只统计「今天确实签到过」的账号：lastCredit 是上一次签到的快照值，
        // 不加日期限定会把昨天的 +100 反复滚进今天的 gain。
        const signedToday = a.signedToday === true || a.lastOkDate === day;
        const g = signedToday ? numOr(a.lastCredit) : null;
        if (g !== null) gain += g;
        const live = liveById.get(String(a.id));
        const b = !live?.err && !live?.needsLogin && Number.isFinite(live?.remain) ? live.remain : null;
        if (b !== null) {
          bal += b;
          balanceCount++;
        }
        accs.push({
          id: String(a.id || ""),
          label: String(a.label || a.id || ""),
          bal: b === null ? null : round2(b),
        });
        if (a.signedToday === true || a.lastOkDate === day) signed++;
        const st = numOr(a.streak);
        if (st !== null && st > streak) streak = st;
        if (!signedToday && a.lastRun?.startsWith(day) && ["error", "token_dead"].includes(a.lastState))
          failures++;
      }
      const entry = {
        d: day,
        gain: round2(gain),
        bal: balanceCount && balanceCount === accounts.length ? round2(bal) : null,
        balanceCount,
        balanceAt: balanceCount ? balLive.at : null,
        accs,
        n: accounts.length,
        s: signed,
        f: failures,
        k: streak,
      };
      const logKey = HIST_LOG_PREFIX + key;
      let log = [];
      const raw = await env.KV.get(logKey);
      if (raw) {
        try {
          log = JSON.parse(raw) || [];
        } catch {
          log = [];
        }
      }
      if (!Array.isArray(log)) log = [];
      const at = log.findIndex((x) => x && x.d === day);
      if (at >= 0) {
        const prev = log[at] || {};
        entry.gain = round2(Math.max(numOr(prev.gain) || 0, entry.gain));
        entry.s = Math.max(numOr(prev.s) || 0, entry.s);
        entry.k = Math.max(numOr(prev.k) || 0, entry.k);
        retainCompleteBalance(entry, prev);
        log[at] = entry;
      } else {
        log.push(entry);
      }
      log.sort((a, b) => String(a && a.d).localeCompare(String(b && b.d)));
      if (log.length > HIST_KEEP_DAYS) log = log.slice(log.length - HIST_KEEP_DAYS);
      await env.KV.put(logKey, JSON.stringify(log));
      out.platforms[key] = entry;
    } catch (err) {
      out.platforms[key] = { error: String((err && err.message) || err) };
    }
  }
  if (balLive)
    await toolSettings(env)
      .then((t) => choosePriority(env, balLive, t))
      .catch(() => null);
  return out;
}

async function recordNotifyStatus(env, result) {
  if (!env.KV) return;
  const status = {
    at: result && result.at ? result.at : bjDateKey(Date.now()),
    ts: Date.now(),
    ok: !(result && result.notifyError) && !(result && result.notifySkipped),
    skipped: !!(result && result.notifySkipped),
    errors: result && result.notifyError ? result.notifyError : null,
  };
  try {
    await env.KV.put("notify:last", JSON.stringify(status));
  } catch {}
}

// 有绑定时把快照放到独立请求中，给多账号余额查询留出完整的子请求配额。
async function requestSnapshot(env) {
  if (!env.CRON_SECRET || (!env.SELF && !env.SELF_ORIGIN)) return snapshotHistory(env);
  const report = await selfCall(env, "/api/snapshot");
  if (report?.error) console.warn("snapshot", report.error);
  return report;
}

export { recordNotifyStatus, requestSnapshot, snapshotHistory };
