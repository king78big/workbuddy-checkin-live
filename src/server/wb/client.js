import { renewalSaveError } from "../shared/records.js";
import { safePutAccount } from "./accounts.js";
import { regionOf } from "./config.js";
import { creditValue } from "../shared/time.js";

async function wbFetch(
  path,
  { method = "POST", headers = {}, body = "{}", timeout = 2e4, region = "cn" } = {}
) {
  const base = regionOf(region).api;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(base + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "workbuddy-signin-worker/1.0",
        ...headers,
      },
      body: method === "GET" ? void 0 : body,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json3;
    try {
      json3 = JSON.parse(text);
    } catch {
      const err = new Error("服务返回非 JSON 响应 (HTTP " + res.status + ")");
      err.status = res.status;
      throw err;
    }
    if (
      !res.ok &&
      (res.status === 401 ||
        res.status === 403 ||
        res.status >= 429 ||
        !json3?.code ||
        json3?.code === "0")
    ) {
      const err = new Error("服务请求失败 (HTTP " + res.status + ")");
      err.status = res.status;
      err.code = Number(json3?.code) || null;
      if (path === "/v2/plugin/auth/token/refresh" && [400, 401, 403].includes(res.status))
        err.fatal = wbRefreshRejected(json3);
      throw err;
    }
    return { status: res.status, json: json3 };
  } finally {
    clearTimeout(timer);
  }
}

function wbRefreshRejected(j) {
  return /invalid_grant|refresh[ _-]?token.*(invalid|expired|revoked)|刷新令牌.*(失效|过期)/i.test(
    String(j?.error || "") + " " + String(j?.msg || "")
  );
}
async function refreshTokens(refreshToken, region = "cn") {
  const rg = regionOf(region);
  const { status, json: json3 } = await wbFetch("/v2/plugin/auth/token/refresh", {
    headers: {
      "X-Refresh-Token": refreshToken,
      "X-Auth-Refresh-Source": "plugin",
      "X-Domain": rg.domain,
    },
    region: rg.key,
  });
  if (status >= 400 || json3?.code !== 0 || !json3?.data?.accessToken) {
    const err = new Error("续期失败 (HTTP " + status + ")");
    err.code = Number(json3?.code) || null;
    err.status = status;
    err.fatal = wbRefreshRejected(json3);
    throw err;
  }
  const d = json3.data;
  return {
    accessToken: d.accessToken,
    refreshToken: d.refreshToken || refreshToken,
    expiresIn: Number(d.expiresIn) || 0,
    refreshExpiresIn: Number(d.refreshExpiresIn) || 0,
  };
}

/** 从 JWT 读 exp（秒级时间戳），读不出返回 0 */
function jwtExpSec(token) {
  try {
    const p = String(token || "").split(".");
    if (p.length !== 3) return 0;
    const b = p[1].replace(/-/g, "+").replace(/_/g, "/");
    const json3 = JSON.parse(atob(b + "=".repeat((4 - (b.length % 4)) % 4)));
    return Number(json3 && json3.exp) || 0;
  } catch {
    return 0;
  }
}

/**
 * 取一个可用的 access token。
 * - 默认（authMode=refresh）：拿 refreshToken 去换新的，行为与以前一致。
 * - token 模式（直接粘贴 access_token 录入）：先用未过期的缓存 token，
 *   过期了再用 refresh 换；两条都不行才抛 fatal。
 */
async function ensureAccessToken(env, acct, region, preferCache = false) {
  const now = Math.floor(Date.now() / 1e3);
  const cached = String(acct.accessToken || "");
  // 以 JWT 里的 exp 为准。服务端 expiresIn 是 exp-iat（iat 比 now 早 8 小时），
  // 用 now+expiresIn 会比真实过期时间晚 8 小时，拿它判断会放过已死的 token。
  const exp = jwtExpSec(cached) || Number(acct.accessExp) || 0;
  if ((preferCache || acct.authMode === "token") && cached && exp && exp - 120 > now) {
    return {
      accessToken: cached,
      refreshToken: acct.refreshToken || "",
      expiresIn: exp - now,
      fromCache: true,
    };
  }
  let lastErr = null;
  if (acct.refreshToken) {
    try {
      const t = await refreshTokens(acct.refreshToken, region);
      return { ...t, fromCache: false };
    } catch (e) {
      lastErr = e;
    }
  }
  if (cached && exp && exp > now) {
    return {
      accessToken: cached,
      refreshToken: acct.refreshToken || "",
      expiresIn: exp - now,
      fromCache: true,
      refreshIssue: lastErr
        ? { status: lastErr.status || null, code: Number(lastErr.code) || null, fatal: !!lastErr.fatal }
        : null,
    };
  }
  if (lastErr) throw lastErr;
  const err = new Error("登录已过期，缺少续期凭据，请重新登录");
  err.fatal = true;
  throw err;
}

function wbRenewalError(e) {
  if (e.storage) return e;
  const detail = [e.status ? "HTTP " + e.status : "", Number(e.code) ? "code=" + Number(e.code) : ""]
    .filter(Boolean)
    .join(", ");
  const msg = e.fatal ? "续期不可用，请重新登录" : "续期失败，请稍后重试";
  return Object.assign(new Error(msg + (detail ? " (" + detail + ")" : "")), { fatal: !!e.fatal });
}
async function applyWbSession(env, acct, t, persist) {
  if (t.fromCache) return;
  const rotated = !!t.refreshToken && t.refreshToken !== acct.refreshToken;
  acct.accessToken = t.accessToken;
  acct.accessExp =
    jwtExpSec(t.accessToken) || Math.floor(Date.now() / 1000) + (Number(t.expiresIn) || 0);
  if (rotated) acct.refreshToken = t.refreshToken;
  acct.tokenRefreshedAt = Date.now();
  if ((rotated || persist) && !(await safePutAccount(env, acct))) throw renewalSaveError();
}
// 只在缓存令牌被签到或状态接口明确拒绝时续期一次，聊天探测不触发重试。
async function wbAuthorized(env, acct, region, readOnly, call) {
  let t;
  try {
    t = await ensureAccessToken(env, acct, region, readOnly);
    await applyWbSession(env, acct, t, readOnly);
  } catch (e) {
    throw wbRenewalError(e);
  }
  try {
    return { tokens: t, result: await call(t.accessToken) };
  } catch (e) {
    if (e.status !== 401 || !t.fromCache) throw e;
    if (t.refreshIssue) throw wbRenewalError(t.refreshIssue);
    if (!acct.refreshToken) throw wbRenewalError({ fatal: true, status: 401 });
    try {
      t = { ...(await refreshTokens(acct.refreshToken, region)), fromCache: false };
      await applyWbSession(env, acct, t, true);
    } catch (refreshErr) {
      throw wbRenewalError(refreshErr);
    }
    return { tokens: t, result: await call(t.accessToken) };
  }
}
const authHeader = (at) => ({ Authorization: `Bearer ${at}` });
async function checkinStatus(at, region = "cn") {
  const rg = regionOf(region);
  const { json: json3 } = await wbFetch("/v2/billing/meter/checkin-activity-status", {
    headers: { ...authHeader(at), "X-Domain": rg.domain },
    region: rg.key,
  });
  if (json3?.code !== 0 || !json3?.data) {
    return { ok: false, code: json3?.code, msg: json3?.msg };
  }
  return { ok: true, data: json3.data };
}

async function doCheckin(at, region = "cn") {
  const rg = regionOf(region);
  const { status, json: json3 } = await wbFetch("/v2/billing/meter/daily-checkin", {
    headers: { ...authHeader(at), "X-Domain": rg.domain },
    region: rg.key,
  });
  if (status < 400 && json3?.code === 0) {
    const credit = json3.data?.credit;
    return {
      state: "checked",
      credit: credit == null || credit === "" ? null : creditValue(credit),
      raw: json3.data,
    };
  }
  // HTTP 400 也可能携带已签业务码。其他错误不能仅因响应有 JSON 就当成成功。
  if (status <= 400 && [10001, 1001].includes(Number(json3?.code))) {
    return { state: "already", credit: 0 };
  }
  return { state: "error", code: json3?.code, msg: json3?.msg };
}
export {
  applyWbSession,
  authHeader,
  checkinStatus,
  doCheckin,
  ensureAccessToken,
  jwtExpSec,
  refreshTokens,
  wbAuthorized,
  wbFetch,
};
