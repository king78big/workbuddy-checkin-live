import { expMs, DAY_MS } from "../../shared/expiry.js";
import { traeEnv, wbEnv } from "../shared/bindings.js";
import { numOr } from "../shared/time.js";
import { Trae } from "../trae/routes.js";
import { WorkBuddy } from "../wb/routes.js";
import { platformAccounts, selfCall } from "./self-call.js";

// 每个账号单独探测，避免一个 Worker 调用承担所有上游请求。
async function probeAll(env, prefix, mod, e) {
  const accounts = await platformAccounts(mod, e, env, prefix);
  const rows = await Promise.all(
    accounts.map(async (meta) => {
      const id = String(meta?.id ?? "");
      if (!id) return null;
      const base = { id, label: meta.label || id };
      try {
        const data = await selfCall(env, prefix + "/api/probe?id=" + encodeURIComponent(id), {
          method: "GET",
          body: null,
        });
        const row = Array.isArray(data.accounts) ? data.accounts[0] : null;
        return row ? { ...base, ...row } : { ...base, error: data.error || "未取得余额" };
      } catch (err) {
        return { ...base, error: String(err?.message || err) };
      }
    })
  );
  return rows.filter(Boolean);
}

function credits(value) {
  return typeof value === "number" || typeof value === "string" ? numOr(value) : null;
}

// 仅消除二进制加减产生的尾差。先把每个包取两位小数会丢掉小额余额。
function decimalPlaces(value) {
  const [mantissa, exponent] = String(value).split("e");
  return (mantissa.split(".")[1]?.length || 0) - Number(exponent || 0);
}

function addCredits(a, b) {
  const digits = Math.max(0, decimalPlaces(a), decimalPlaces(b));
  return digits <= 100 ? Number((a + b).toFixed(digits)) : a + b;
}

function parseTrae(account) {
  const entitle = account.entitle?.data ?? account.entitle ?? {};
  const usage = entitle.usage_summary;
  let remain = credits(entitle.total_balance);
  if (remain === null) {
    const total = credits(usage?.total_amount);
    const consumed = credits(usage?.consumed_amount ?? 0);
    if (total !== null && consumed !== null) remain = Math.max(0, addCredits(total, -consumed));
  }
  const packs = [];
  const list = entitle.user_entitlement_pack_list;
  for (const p of Array.isArray(list) ? list : []) {
    const base = p?.entitlement_base_info;
    const limit = credits(base?.quota?.credits_limit);
    const used = credits(p?.usage?.credits_amount ?? 0);
    if (!(limit > 0) || used === null) continue;
    packs.push({
      name: String(p.display_desc || "积分包"),
      left: addCredits(limit, -used),
      exp: expMs(p.expire_time) || expMs(base.end_time) || null,
    });
  }
  return { remain, packs };
}

function parseWorkBuddy(account) {
  const calls = account.calls || {};
  const summary = calls["/billing/meter/get-user-resource-summary"]?.data;
  const remain = credits(summary?.TotalCredits);
  const unique = new Map();
  for (const path of [
    "/billing/meter/get-user-resource-free-packages",
    "/billing/meter/get-user-resource-paid-packages",
  ]) {
    const accounts = calls[path]?.data?.Accounts;
    for (const p of Array.isArray(accounts) ? accounts : []) {
      if (!p) continue;
      // 活动截止时间不代表积分有效期，只读资源包自己的扣减截止时间。
      const exp = expMs(p.DeductionEndTime) || null;
      const amounts = [p.CycleCapacityRemainPrecise, p.CycleCapacityRemain, p.CapacityRemain].map(
        credits
      );
      const rank = amounts.findIndex((v) => v !== null);
      if (rank < 0) continue;
      // 同一资源可能同时出现在免费包、付费包中，优先采信精度更高的记录，包括明确的 0。
      const key = JSON.stringify([
        String(p.ResourceId ?? ""),
        String(p.PackageCode ?? ""),
        exp,
        String(p.AccountId ?? ""),
      ]);
      if (unique.has(key) && unique.get(key).rank <= rank) continue;
      unique.set(key, {
        name: String(p.PackageName || p.PackageCode || "积分包"),
        exp,
        left: amounts[rank],
        rank,
      });
    }
  }
  return { remain, packs: [...unique.values()] };
}

function groupPacks(packs, now) {
  const groups = new Map();
  for (const { name, left, exp } of packs) {
    if (!(left > 0) || (exp && exp <= now)) continue;
    // 同名但到期时刻不同的包分别列出。无到期时间的包不得借用其他包的日期。
    const key = JSON.stringify([name, exp]);
    const existing = groups.get(key);
    if (existing) {
      existing.left = addCredits(existing.left, left);
      existing.n++;
    } else {
      groups.set(key, { name, left, exp, days: exp ? (exp - now) / DAY_MS : null, n: 1 });
    }
  }
  return [...groups.values()].sort((a, b) => (a.exp ?? Infinity) - (b.exp ?? Infinity));
}

function balanceRow(account, platform, now) {
  const parsed = platform === "trae" ? parseTrae(account) : parseWorkBuddy(account);
  const remain = parsed.remain;
  const empty = remain !== null && remain <= 0;
  const packs = empty ? [] : groupPacks(parsed.packs, now);
  const first = packs.find((p) => p.exp);
  const cutoff = now + 365 * DAY_MS;
  let last;
  let longTerm = 0;
  for (const pack of packs) {
    if (pack.exp && pack.exp <= cutoff) last = pack;
    else longTerm = addCredits(longTerm, pack.left);
  }
  return {
    id: String(account.id),
    label: account.label || account.id,
    remain,
    expireAt: first?.exp ?? null,
    days: first?.days ?? null,
    lastExpireAt: last?.exp ?? null,
    lastDays: last?.days ?? null,
    longTerm: longTerm || (platform === "wb" && remain > 0 ? 0 : null),
    note: empty ? "无可用积分" : first?.name || "",
    packs,
    err: account.error || null,
    ...(account.needsLogin === true ? { needsLogin: true } : {}),
  };
}

async function balancesOf(env) {
  const probes = await Promise.allSettled([
    probeAll(env, "/trae", Trae, traeEnv(env)),
    probeAll(env, "/wb", WorkBuddy, wbEnv(env)),
  ]);
  // 所有时间以同一采样点计算，探测期间刚好失效的包也不会进入快照。
  const at = Date.now();
  const platforms = {};
  for (const [index, key] of ["trae", "wb"].entries()) {
    const probe = probes[index];
    if (probe.status === "rejected") {
      platforms[key] = { error: String(probe.reason?.message || probe.reason) };
      continue;
    }
    const rows = probe.value.map((a) => balanceRow(a, key, at));
    let total = null;
    for (const row of rows) {
      if (row.remain !== null) total = addCredits(total ?? 0, row.remain);
    }
    platforms[key] = { unit: "积分", total, rows };
  }
  return { at, platforms };
}

export { balancesOf };
