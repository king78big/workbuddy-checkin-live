import { json } from "../shared/http.js";
import { renewalSaveError, unsavedCheckin } from "../shared/records.js";
import { conciseMessage } from "../shared/status.js";
import { getAccount, listAccounts, safePutAccount } from "./accounts.js";
import {
  claim,
  creditsOf,
  refreshTokens,
  resolveTraeGain,
  statusOf,
  traeFetch,
  ugHeaders,
} from "./client.js";
import {
  CODE_ALREADY,
  CODE_OK,
  CODE_RATE,
  COOLDOWN_MIN,
  EP,
  PEAK_COOLDOWN_MIN,
  REQ_BODY,
} from "./config.js";
import { bjDateKey } from "../shared/time.js";
import { jwtExp } from "./identity.js";

const bjHour = (ms = Date.now()) => new Date(ms + 8 * 36e5).getUTCHours();
function cooldownMinutes() {
  return bjHour() === 0 ? PEAK_COOLDOWN_MIN : COOLDOWN_MIN;
}

async function renewTrae(env, acct, persist) {
  const t = await refreshTokens(acct);
  const rotated = t.refreshToken !== acct.refreshToken;
  acct.accessToken = t.accessToken;
  acct.refreshToken = t.refreshToken;
  acct.accessExp = jwtExp(t.accessToken);
  acct.tokenRefreshedAt = Date.now();
  if ((rotated || persist) && !(await safePutAccount(env, acct))) throw renewalSaveError();
  return t.accessToken;
}
function needsTraeLogin(msg) {
  return /code=(20101|10101|20403|20405)\b|账号没有 refreshToken/.test(String(msg));
}
async function signinOne(env, acct, { force = false } = {}) {
  const now = Date.now();
  const today = bjDateKey(now);
  const base = { id: acct.id, label: acct.label };
  if (!force && Number(acct.cooldownUntil || 0) > now) {
    const left = Math.ceil((acct.cooldownUntil - now) / 6e4);
    return { ...base, state: "cooldown", msg: `限流冷却中，约 ${left} 分钟` };
  }
  if (!force && acct.lastOkDate === today && acct.lastCredit != null) {
    return { ...base, state: "skipped", msg: "今日已完成" };
  }
  // 2026-12-17 修复：lastOkDate 已是今天但 lastCredit 为空时不再直接跳过，
  // 走一遍 claim/status 把当日增量补回来（上游返回 9095 已签，会落到 already 分支记账）。
  // 补不到也不会写坏数据；补到之后下次就会正常 skipped。
  let token = String(acct.accessToken || "");
  const exp = jwtExp(token);
  const usable = token && (!exp || exp * 1e3 - now > 12e4);
  let res;
  const signedBefore = acct.lastOkDate === today;
  try {
    if (!usable) token = await renewTrae(env, acct, false);
    res = await claim(token, acct);
    if (usable && (res.status === 401 || ([1001, 1002, 401].includes(res.code) && res.status < 403))) {
      token = await renewTrae(env, acct, false);
      res = await claim(token, acct);
    }
  } catch (e) {
    acct.lastState = needsTraeLogin(e.message) ? "token_dead" : "error";
    acct.lastMsg = conciseMessage(e.message);
    acct.lastRun = now;
    const saved = !e.storage && (await safePutAccount(env, acct));
    return { ...base, state: acct.lastState, msg: acct.lastMsg, saved };
  }
  acct.lastRun = now;
  if (res.status >= 500) {
    acct.lastState = "error";
    acct.lastMsg = `签到服务暂时不可用 (HTTP ${res.status})，请稍后重试`;
    const saved = await safePutAccount(env, acct);
    return { ...base, state: "error", msg: acct.lastMsg, saved };
  }
  if (res.code === CODE_RATE || res.status === 429) {
    const mins = cooldownMinutes();
    acct.cooldownUntil = now + mins * 6e4;
    acct.lastState = "rate";
    acct.lastMsg = `限流 ${res.status === 429 ? "HTTP 429" : CODE_RATE}，冷却 ${mins} 分钟`;
    const saved = await safePutAccount(env, acct);
    return { ...base, state: "rate", msg: acct.lastMsg, saved };
  }
  if (res.code === CODE_ALREADY && res.status <= 400) {
    if (!signedBefore) acct.lastCredit = null;
    acct.lastState = "already";
    acct.lastMsg = "今日已签";
    acct.lastOkDate = today;
    acct.cooldownUntil = 0;
    const st = await statusOf(token, acct).catch(() => null);
    acct.checkedIn = true;
    if (st?.ok && st.checked) {
      const bal = await creditsOf(token, acct).catch(() => null);
      acct.credits = bal ?? acct.credits ?? null;
      // 2026-12-17 修复：already 分支以前完全不写 lastCredit，
      // 导致「当天已签」的账号在历史里当日增量恒为 0。这里同样兜底记账。
      if (acct.lastCredit == null) {
        const g = resolveTraeGain(null, st, acct);
        if (g != null) {
          acct.lastCredit = g;
          acct.totalCredit = (acct.totalCredit ?? 0) + g;
        }
      }
    }
    const okA = await safePutAccount(env, acct);
    if (!okA) return unsavedCheckin(base);
    return {
      ...base,
      state: "already",
      msg: "今日已签",
      credits: acct.credits ?? null,
      points: acct.lastCredit ?? null,
      saved: okA,
    };
  }
  if (res.code !== CODE_OK || res.status >= 400) {
    acct.lastState = "error";
    acct.lastMsg =
      res.status === 401
        ? "登录验证未通过 (401)，请稍后重试"
        : conciseMessage("签到失败 code=" + res.code + " " + res.msg);
    const saved = await safePutAccount(env, acct);
    return { ...base, state: "error", msg: acct.lastMsg, saved };
  }
  let confirmed = false;
  let credits = null;
  let st = null;
  try {
    st = await statusOf(token, acct);
    if (st.ok) {
      confirmed = st.checked === true;
      credits = st.credits;
    }
  } catch {}
  if (!confirmed) {
    const bal2 = await creditsOf(token, acct).catch(() => null);
    acct.lastState = "pending";
    acct.lastMsg = "已提交，但回查未确认，等下轮再试";
    acct.credits = bal2 ?? acct.credits ?? null;
    acct.cooldownUntil = now + 12 * 6e4;
    const okP = await safePutAccount(env, acct);
    return { ...base, state: "pending", msg: acct.lastMsg, credits: acct.credits ?? null, saved: okP };
  }
  const bal = await creditsOf(token, acct).catch(() => null);
  // 2026-12-17 修复：res.points 为空时用 status 的 credits 兜底。
  // extra_credits 是展示用的额外额度，不能和 credits 相加（按上游余额逐日对账确认）。
  const oldGain = signedBefore ? acct.lastCredit : null;
  const gain = resolveTraeGain(res, st, acct) ?? oldGain;
  acct.lastState = "checked";
  acct.lastMsg = gain != null ? `+${gain} 积分` : "签到成功";
  acct.lastOkDate = today;
  acct.lastCredit = gain;
  if (oldGain == null) acct.totalCredit = (acct.totalCredit ?? 0) + (Number(gain) || 0);
  if (!signedBefore) acct.totalSigned = (acct.totalSigned ?? 0) + 1;
  acct.credits = bal ?? acct.credits ?? null;
  acct.checkedIn = true;
  acct.cooldownUntil = 0;
  const okS = await safePutAccount(env, acct);
  if (!okS) return unsavedCheckin(base);
  return {
    ...base,
    state: "checked",
    msg: acct.lastMsg,
    credits: acct.credits ?? null,
    points: gain,
    saved: okS,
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
    const row = { id: acct.id, label: acct.label, accessExp: acct.accessExp || null };
    try {
      let token = String(acct.accessToken || "");
      const exp = jwtExp(token) || Number(acct.accessExp || 0);
      const cached = !!token && (!exp || exp * 1e3 > Date.now() + 6e4);
      if (!cached) token = await renewTrae(env, acct, true);
      const readStatus = () => traeFetch(EP.status, { headers: ugHeaders(token, acct), body: REQ_BODY });
      let st = await readStatus();
      if (cached && st.status === 401) {
        token = await renewTrae(env, acct, true);
        st = await readStatus();
      }
      row.accessExp = acct.accessExp || null;
      if (st.status >= 400) throw new Error("状态查询失败 (HTTP " + st.status + ")");
      const en = await traeFetch(EP.entitle, {
        headers: ugHeaders(token, acct),
        body: '{"require_usage": true}',
      });
      row.status = st.json;
      row.entitle = en.json;
    } catch (e) {
      row.error = String((e && e.message) || e);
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
  return json({
    at: new Date(Date.now() + 8 * 36e5).toISOString().replace("Z", " +08:00"),
    accounts: results.length,
    checked: results.filter((r) => r.state === "checked").length,
    already: results.filter((r) => ["already", "skipped"].includes(r.state)).length,
    failed: results.filter((r) => ["error", "token_dead"].includes(r.state)).length,
    cooling: results.filter((r) => ["rate", "cooldown", "pending"].includes(r.state)).length,
    results,
  });
}
export { handleProbe, handleRun, needsTraeLogin, renewTrae, signinOne };
