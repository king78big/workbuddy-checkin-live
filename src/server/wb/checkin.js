import { json } from "../shared/http.js";
import { unsavedCheckin } from "../shared/records.js";
import { conciseMessage } from "../shared/status.js";
import { creditValue, numOr } from "../shared/time.js";
import { getAccount, listAccounts, safePutAccount } from "./accounts.js";
import { growthActivate, resourceSummary } from "./activity.js";
import { authHeader, checkinStatus, doCheckin, wbAuthorized, wbFetch } from "./client.js";
import { regionOf } from "./config.js";

// 控制台会定时刷新余额。只有明确需要重新授权时才暂停后台查询，正常签到仍独立执行。
// 提示与当前登录记录关联，续期、成功签到或重新扫码后旧提示自动失效。
const LOGIN_NOTICE_SECONDS = 30 * 60;

function loginRevision(acct) {
  return [acct.tokenRefreshedAt || 0, acct.lastOkDate || "", acct.createdAt || 0].join("/");
}

async function warnLogin(env, acct, error) {
  const notice = {
    revision: loginRevision(acct),
    until: Date.now() + LOGIN_NOTICE_SECONDS * 1000,
    message: conciseMessage(error.message),
  };
  await env.WB_KV.put("login-needed:" + acct.id, JSON.stringify(notice), {
    expirationTtl: LOGIN_NOTICE_SECONDS,
  }).catch(() => null);
}

async function recentLoginWarning(env, acct) {
  try {
    const notice = JSON.parse(await env.WB_KV.get("login-needed:" + acct.id));
    if (notice?.revision === loginRevision(acct) && notice.until > Date.now()) return notice.message;
  } catch {}
  return "";
}

async function signinOne(env, acct, { force = false } = {}) {
  const now = Date.now();
  const today = new Date(now + 8 * 3600 * 1e3).toISOString().slice(0, 10);
  const region = regionOf(acct.region).key;
  const signedBefore = acct.lastOkDate === today;
  if (!force && acct.lastOkDate === today && acct.lastCredit != null) {
    return { id: acct.id, label: acct.label, region, state: "skipped", msg: "今日已完成" };
  }
  const isIntl = region === "intl";
  const base = { id: acct.id, label: acct.label, region };
  let result, tokens;
  try {
    ({ result, tokens } = await wbAuthorized(env, acct, region, false, (token) =>
      doCheckin(token, region)
    ));
  } catch (e) {
    if (e.fatal) await warnLogin(env, acct, e);
    acct.lastState = e.fatal ? "token_dead" : "error";
    acct.lastMsg =
      e.status === 401 && !e.fatal ? "登录验证未通过 (401)，请稍后重试" : conciseMessage(e.message);
    acct.lastRun = now;
    const saved = !e.storage && (await safePutAccount(env, acct));
    return { ...base, state: acct.lastState, msg: acct.lastMsg, saved };
  }
  // 国际版额外发一句话点亮成长热力墙（保号）；失败不影响签到结果
  if (isIntl && result.state === "checked") {
    try {
      const g = await growthActivate(tokens.accessToken, region);
      if (g && g.state !== "error") acct.growthScore = g.score ?? acct.growthScore ?? null;
    } catch {}
  }
  let streak = null;
  let total = null;
  // 上游当日实发积分：「今日已签」时本次请求拿不到 credit，只能从活动状态里取
  let todayCredit = null;
  {
    try {
      // total_credits 是「累计签到获得量」（= streak_days × daily_credit），不是余额；
      // 余额必须取资源汇总的 TotalCredits，否则界面会把累计值当成剩余积分显示。
      const rs0 = await resourceSummary(tokens.accessToken, region).catch(() => null);
      if (rs0) {
        total = rs0.total;
        acct.plan = rs0.plan;
        acct.paid = rs0.paid;
      }
      const st = await checkinStatus(tokens.accessToken, region);
      if (st.ok) {
        streak = st.data.streak_days ?? null;
        // total_credits 是累计签到积分，余额接口不可用时保留上一笔余额快照。
        // today_credit 是当日已发放的积分（含补签、连签奖励），比 daily_credit 更贴近真实增量。
        // 只认正数：上游在「今天还没发分」时可能给 0 占位，若当成有效值回填，
        // 会把先前记下的真实 +100 覆盖成 +0。
        const tc = creditValue(st.data.today_credit);
        if (tc !== null && tc > 0) todayCredit = tc;
        if (
          (st.data.today_checked_in === true || st.data.checked_in_today === true) &&
          result.state === "error"
        ) {
          result = { state: "already", credit: 0 };
        }
      }
    } catch {}
  }
  acct.lastRun = now;
  if (streak != null) acct.streak = streak;
  if (total != null) acct.total = total;
  if (result.state === "error") {
    acct.lastState = "error";
    acct.lastMsg = conciseMessage("签到失败 code=" + result.code + " " + (result.msg || ""));
  } else {
    acct.lastState = result.state;
    // 未下发积分时不估算，不沿用昨日积分，也不抹掉当天已确认过的值。
    acct.lastCredit =
      (result.state === "checked" ? result.credit : null) ??
      todayCredit ??
      (signedBefore ? acct.lastCredit : null);
    acct.lastMsg = acct.lastCredit == null ? "今日已签" : "+" + acct.lastCredit + " 积分";
    acct.lastOkDate = today;
    if (result.state === "checked" && !signedBefore) acct.totalSigned = (acct.totalSigned ?? 0) + 1;
    if (isIntl && result.state === "checked") acct.growthKept = true;
  }
  const wbSaved = await safePutAccount(env, acct);
  if (!wbSaved && result.state !== "error") return unsavedCheckin(base);
  return {
    id: acct.id,
    label: acct.label,
    region,
    state: acct.lastState,
    saved: wbSaved,
    msg: acct.lastMsg,
    streak,
    total,
    plan: acct.plan ?? null,
  };
}

async function handleProbe(request, env, onlyId) {
  const out = [];
  var metaList = await listAccounts(env);
  if (onlyId)
    metaList = metaList.filter(function (x) {
      return String((x && x.id) || "") === String(onlyId);
    });
  for (const meta of metaList) {
    const acct = await getAccount(env, meta.id);
    if (!acct) continue;
    const row = {
      id: acct.id,
      label: acct.label,
      region: regionOf(acct.region).key,
      tokenRefreshedAt: acct.tokenRefreshedAt || null,
      authMode: acct.authMode === "token" ? "token" : "refresh",
    };
    const warning = await recentLoginWarning(env, acct);
    if (warning) {
      out.push({ ...row, needsLogin: true, error: warning });
      continue;
    }
    try {
      const probeDay = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10);
      const statusPath = "/v2/billing/meter/checkin-activity-status";
      const { tokens: t, result: activity } = await wbAuthorized(
        env,
        acct,
        row.region,
        true,
        async (token) => {
          try {
            const r = await wbFetch(statusPath, {
              headers: { ...authHeader(token), "X-Domain": regionOf(row.region).domain },
              region: row.region,
            });
            return r.json;
          } catch (e) {
            if (e.status === 401) throw e;
            return "ERR " + conciseMessage(e.message);
          }
        }
      );
      // 用已有状态查询结果修复当天重复签到造成的错误；不修改历史、连签和累计计数。
      if (
        activity?.code === 0 &&
        (activity.data?.today_checked_in === true || activity.data?.checked_in_today === true) &&
        ["error", "token_dead"].includes(acct.lastState) &&
        acct.lastOkDate === probeDay &&
        new Date(Date.now() + 8 * 36e5).toISOString().startsWith(probeDay)
      ) {
        acct.lastState = "already";
        if (acct.lastCredit == null && Number(activity.data.today_credit) > 0)
          acct.lastCredit = Number(activity.data.today_credit);
        acct.lastMsg = acct.lastCredit == null ? "今日已签" : "+" + acct.lastCredit + " 积分";
        row.reconciled = await safePutAccount(env, acct);
        if (!row.reconciled) row.error = "签到已确认，记录未能保存";
      }
      row.tokenRefreshedAt = acct.tokenRefreshedAt || null;
      const at = t.accessToken;
      row.fromCache = t.fromCache === true;
      row.refreshIssue = t.refreshIssue || null;
      try {
        const p = String(at).split(".");
        if (p.length === 3) {
          const j = JSON.parse(atob(p[1].replace(/-/g, "+").replace(/_/g, "/")));
          row.accessExp = j.exp || null;
        }
      } catch {}
      // PageSize 必须给足：上游默认只回 50 条，而一个账号的积分包能到 50+（签到一次一个包），
      // 真实余额经常正好落在第 50 条之后，截断就会把「有余额的包」整段丢掉。
      const pk = {
        PageNumber: 1,
        PageSize: 100,
        Status: [0, 3],
        OnlyValidPeriod: true,
        IsDisplayTotalInfo: true,
        OrderBy: "endTime",
        SortBy: "asc",
      };
      const calls = [["/billing/meter/get-user-resource-summary", "{}"]];
      row.calls = { [statusPath]: activity };
      const domHeader = { ...authHeader(at), "X-Domain": regionOf(row.region).domain };
      for (const [p, body] of calls) {
        try {
          const r = await wbFetch(p, { headers: domHeader, body, region: row.region });
          row.calls[p] = r.json;
        } catch (e) {
          row.calls[p] = "ERR " + String((e && e.message) || e).slice(0, 140);
        }
      }
      try {
        const sum = row.calls["/billing/meter/get-user-resource-summary"] || {};
        const codes = ((sum.data && sum.data.Packages) || []).map((x) => x.PackageCode).filter(Boolean);
        for (const p of [
          "/billing/meter/get-user-resource-paid-packages",
          "/billing/meter/get-user-resource-free-packages",
        ]) {
          // 分页拿全：PageSize=100 已经够大，但 TotalCount 可能更大，
          // 拿到的包数不够 TotalCount 就继续翻页（上游不收 PageSize>=500）。
          const accs = [];
          let totalCount = null;
          for (let page = 1; page <= 8; page++) {
            let r;
            try {
              r = await wbFetch(p, {
                headers: domHeader,
                body: JSON.stringify(Object.assign({}, pk, { PageNumber: page, PackageCodes: codes })),
                region: row.region,
              });
            } catch (e) {
              if (page === 1) row.calls[p] = "ERR " + String((e && e.message) || e).slice(0, 140);
              break;
            }
            const d = (r && r.json && r.json.data) || {};
            const got = Array.isArray(d.Accounts) ? d.Accounts : [];
            const tc = numOr(d.TotalCount);
            if (tc !== null) totalCount = tc;
            for (const x of got) accs.push(x);
            if (!got.length || got.length < (pk.PageSize || 50)) break;
            if (totalCount !== null && accs.length >= totalCount) break;
          }
          row.calls[p] = {
            code: 0,
            msg: "OK",
            data: { Accounts: accs, TotalCount: totalCount === null ? accs.length : totalCount },
          };
        }
      } catch {}
    } catch (e) {
      row.error = conciseMessage(e?.message || e);
      if (e.fatal) {
        row.needsLogin = true;
        await warnLogin(env, acct, e);
      }
    }
    out.push(row);
  }
  return json({ accounts: out }, 200);
}

async function handleRun(request, env, force, onlyId) {
  let list = await listAccounts(env);
  // 按单个账号跑：让账号多的场景能拆成多次独立调用，
  // 避开单 invocation 50 次 subrequest 上限
  if (onlyId) list = list.filter((x) => String((x && x.id) || "") === String(onlyId));
  const results = [];
  for (const meta of list) {
    const a = await getAccount(env, meta.id);
    if (!a) continue;
    try {
      results.push(await signinOne(env, a, { force }));
    } catch (e) {
      results.push({ id: a.id, label: a.label, state: "error", msg: e.message });
    }
  }
  const summary = {
    at: new Date(Date.now() + 8 * 36e5).toISOString().replace("Z", " +08:00"),
    accounts: results.length,
    checked: results.filter((r) => r.state === "checked").length,
    already: results.filter((r) => r.state === "already" || r.state === "skipped").length,
    failed: results.filter((r) => r.state === "error" || r.state === "token_dead").length,
    results,
  };
  return json(summary);
}
export { handleProbe, handleRun, signinOne };
