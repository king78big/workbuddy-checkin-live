import { choosePriority } from "../console/events.js";
import { toolSettings } from "../console/settings.js";
import { balancesOf } from "./balance.js";
import { platformAccounts, selfCall } from "./self-call.js";
import { traeEnv, wbEnv } from "../shared/bindings.js";
import { HIST_KEEP_DAYS, HIST_LOG_PREFIX, bjDateKey, numOr, round2 } from "../shared/time.js";
import { Trae } from "../trae/routes.js";
import { WorkBuddy } from "../wb/routes.js";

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
        bal = null,
        signed = 0,
        failures = 0,
        streak = 0;
      // 每账号的实时剩余优先用 balancesOf 的 rows.remain（字段已修正），避免用账号上次签到时的旧值
      const liveRows =
        balLive && balLive.platforms && balLive.platforms[key] ? balLive.platforms[key].rows || [] : [];
      const liveById = {};
      for (const r of liveRows) if (r && r.id) liveById[String(r.id)] = r;
      const accs = [];
      for (const a of accounts) {
        // 只统计「今天确实签到过」的账号：lastCredit 是上一次签到的快照值，
        // 不加日期限定会把昨天的 +100 反复滚进今天的 gain。
        const signedToday = a.signedToday === true || a.lastOkDate === day;
        const g = signedToday ? numOr(a.lastCredit) : null;
        if (g !== null) gain += g;
        const live = liveById[String(a.id || "")];
        const b =
          live && typeof live.remain === "number"
            ? live.remain
            : key === "trae"
              ? numOr(a.credits)
              : a.total !== void 0
                ? numOr(a.total)
                : numOr(a.totalCredit);
        if (b !== null) bal = (bal === null ? 0 : bal) + b;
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
      const liveTotal =
        balLive && balLive.platforms && balLive.platforms[key]
          ? numOr(balLive.platforms[key].total)
          : null;
      if (liveTotal !== null) bal = liveTotal;
      const entry = {
        d: day,
        gain: round2(gain),
        bal: bal === null ? null : round2(bal),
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
        // 类型必须严格检查：只看\u201C真值 + length\u201D会让字符串 "\u200B" 类脏值被当成数组继承下来，
        // 而且一旦进入 KV 就永远洗不掉（同天重复快照会一直把它搬回来）。
        if (entry.bal === null && typeof prev.bal === "number" && Number.isFinite(prev.bal))
          entry.bal = prev.bal;
        // 继承同一天更早的 accs 时必须按当前账号裁剪：
        // 否则删光账号后快照会把含已删账号的旧 accs 搬回来，
        // 趋势图就会给已删账号续命到 120 天。
        if (!entry.accs.length && Array.isArray(prev.accs) && prev.accs.length) {
          const curIds = new Set(accounts.map((x) => String((x && x.id) || "")));
          entry.accs = prev.accs.filter((x) => x && curIds.has(String(x.id || "")));
        }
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
