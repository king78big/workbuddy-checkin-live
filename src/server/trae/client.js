import { randomHex } from "../shared/encoding.js";
import { conciseMessage } from "../shared/status.js";
import {
  API,
  CHAT_VERSION_CODE,
  CLIENT_ID_IDE,
  CLIENT_ID_OLD,
  CODE_OK,
  EP,
  IDE_VERSION,
  OAUTH_APP_ID,
  REQ_BODY,
  UA,
} from "./config.js";
import { buildProof, jwtUid } from "./identity.js";

async function traeFetch(path, { method = "POST", headers = {}, body = "{}", timeout = 2e4 } = {}) {
  const url = path.startsWith("http") ? path : API + path;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: method === "GET" ? void 0 : body,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json3 = null;
    try {
      json3 = JSON.parse(text);
    } catch {}
    return { status: res.status, json: json3, text };
  } finally {
    clearTimeout(timer);
  }
}

// chat 网关比 ug 端点严格得多：缺 x-machine-id / x-uid / x-app-id / x-plugin-channel /
// x-ide-version(-code) / X-Ide-Token / X-Cloudide-Token / trace 头，请求会被直接判成非法。
function chatHeaders(token, acct) {
  const traceId = randomHex(16);
  const h = {
    Authorization: "Cloud-IDE-JWT " + token,
    "X-Ide-Token": token,
    "X-Cloudide-Token": token,
    "X-User-Region": "CN",
    "User-Agent": UA,
    "Content-Type": "application/json",
    Accept: "text/event-stream",
    "x-plugin-channel": "icube-ai",
    "x-app-id": OAUTH_APP_ID,
    "x-app-version": IDE_VERSION,
    "x-ide-version": IDE_VERSION,
    "x-app-version-code": CHAT_VERSION_CODE,
    "x-ide-version-code": CHAT_VERSION_CODE,
    "x-custom-trace-id": traceId,
    "x-flow-traceparent": "04-" + traceId + "-" + traceId.slice(0, 16) + "-01",
    "request-traffic-type": "prod",
    "x-request-id": randomHex(16),
    "x-trae-request-id": randomHex(16),
  };
  const did = String(acct?.deviceId ?? "").trim();
  if (did) h["x-device-id"] = did;
  const mid = String(acct?.machineId ?? "").trim();
  if (mid) h["x-machine-id"] = mid;
  const uid = jwtUid(token);
  if (uid) h["x-uid"] = uid;
  h["x-device-type"] = String(acct?.deviceType || "Windows");
  h["x-os-version"] = String(acct?.osVersion || "10.0.19045");
  const brand = String(acct?.deviceBrand ?? "").trim();
  if (brand) h["x-device-brand"] = brand;
  return h;
}

function ugHeaders(token, acct) {
  const h = {
    Authorization: "Cloud-IDE-JWT " + token,
    "X-User-Region": "CN",
    "User-Agent": UA,
    "Content-Type": "application/json",
  };
  const did = String(acct?.deviceId ?? "").trim();
  if (did) h["x-device-id"] = did;
  h["x-device-type"] = String(acct?.deviceType || "Windows");
  h["x-os-version"] = String(acct?.osVersion || "10.0.19045");
  h["x-app-version"] = IDE_VERSION;
  const brand = String(acct?.deviceBrand ?? "").trim();
  if (brand) h["x-device-brand"] = brand;
  return h;
}

function explainRefreshErr(json3, text) {
  const err = json3?.ResponseMetadata?.Error || {};
  const code = err.Code;
  const hint =
    {
      20101: "续期凭据已失效，请重新登录",
      10101: "登录渠道不匹配，请使用原渠道重新登录",
      20405: "缺少设备凭据，请重新登录",
      20403: "设备凭据不匹配，请重新登录",
    }[code] || "服务暂不可用，请稍后重试";
  return hint + " (code=" + (Number(code) || "?") + ")";
}

async function refreshTokens(acct) {
  const rt = String(acct.refreshToken || "").trim();
  if (!rt) throw new Error("账号没有 refreshToken");
  const hasKeys = !!(acct.privateKeyPem && acct.publicKeyPem);
  if (!hasKeys) {
    // 无设备私钥（例如从 DSH 的 .trae-auth.cn.json 直接导入的 token）只能走 legacy
    // ExchangeToken。实测（2026-12-13）：
    //   ClientID=en1oxy7wnw8j9n → 400 / 10101 "refresh token is not matched to the client"
    //   ClientID=ono9krqynydwx5 → 200，正常返回 Token
    // 也就是说这条 RT 是发给 IDE_PC(ono9krqynydwx5) 的，写死老 clientId 会 100% 失败。
    // 改成按顺序试，谁先成功用谁；同时把轮换后的新 RT 带回去，否则下次刷新就作废。
    const legacyClients = [acct.clientId || CLIENT_ID_IDE, CLIENT_ID_OLD].filter(
      (v, i, arr) => v && arr.indexOf(v) === i
    );
    let legacyErr = null;
    for (const cid of legacyClients) {
      const body = JSON.stringify({
        ClientID: cid,
        RefreshToken: rt,
        ClientSecret: "-",
        UserID: "",
      });
      const r = await traeFetch(EP.exchangeLegacy, {
        headers: { Accept: "application/json", "User-Agent": UA },
        body,
      });
      const token = r.json?.Result?.Token;
      if (r.status < 400 && token) {
        return {
          accessToken: token,
          refreshToken: r.json.Result.RefreshToken || rt,
        };
      }
      legacyErr = r;
      if (Number(r.json?.ResponseMetadata?.Error?.Code) !== 10101) break;
    }
    throw new Error("刷新令牌失败: " + explainRefreshErr(legacyErr?.json, legacyErr?.text));
  }
  const combos = [
    [acct.clientId || CLIENT_ID_IDE, acct.platformCode || "IDE_PC"],
    [CLIENT_ID_OLD, "IDE_PC"],
    [CLIENT_ID_OLD, "SOLO_PC"],
  ].filter((v, i, arr) => arr.findIndex((x) => x[0] === v[0] && x[1] === v[1]) === i);
  let lastErr = null;
  for (const [clientId, platformCode] of combos) {
    let built;
    try {
      built = await buildProof(acct, EP.exchange, clientId, platformCode, rt);
    } catch (e) {
      throw new Error("设备签名失败（检查设备私钥）: " + e.message);
    }
    const body = JSON.stringify({
      ClientID: clientId,
      ClientSecret: "",
      RefreshToken: rt,
      DeviceInfo: built.info,
      DeviceProof: built.proof,
      IDEVersion: IDE_VERSION,
    });
    const r = await traeFetch(EP.exchange, {
      headers: { "x-cloudide-token": "" },
      body,
    });
    const token = r.json?.Result?.Token;
    if (r.status < 400 && token) {
      return { accessToken: token, refreshToken: r.json.Result.RefreshToken || rt };
    }
    lastErr = explainRefreshErr(r.json, r.text);
    if (![10101, 20403].includes(Number(r.json?.ResponseMetadata?.Error?.Code))) break;
  }
  throw new Error("刷新令牌失败: " + (lastErr || "未知错误"));
}

async function claim(token, acct) {
  const r = await traeFetch(EP.claim, { headers: ugHeaders(token, acct), body: REQ_BODY });
  if (!r.json)
    return { status: r.status, code: "?", msg: "非 JSON 响应 (HTTP " + r.status + ")", points: null };
  const data = r.json.data;
  // 2026-12-17 修复：上游签到接口早已不返回 data.points，实际下发的是 credits / extra_credits。
  // 只读 points 会导致「签到成功但 lastCredit=null、totalCredit 不涨」，面板看起来就是不签到。
  const pickGain = (o) => {
    if (!o || typeof o !== "object") return null;
    for (const k of ["points", "reward_credits", "gain", "amount", "today_credits", "credits"]) {
      const v = Number(o[k]);
      if (Number.isFinite(v) && v > 0) return v;
    }
    return null;
  };
  const points = pickGain(data) ?? pickGain(r.json);
  return {
    status: r.status,
    code: Number(r.json.code ?? -1),
    msg: conciseMessage(r.json.message || "HTTP " + r.status),
    points,
  };
}

async function statusOf(token, acct) {
  const r = await traeFetch(EP.status, { headers: ugHeaders(token, acct), body: REQ_BODY });
  if (!r.json) return { ok: false, code: "?", raw: String(r.text).slice(0, 160) };
  if (r.status >= 400) return { ok: false, code: r.json.code ?? -1, raw: String(r.text).slice(0, 160) };
  return {
    ok: r.json.code == null || Number(r.json.code) === CODE_OK,
    checked: r.json.checked_in === true,
    credits: typeof r.json.credits === "number" ? r.json.credits : null,
    extraCredits: typeof r.json.extra_credits === "number" ? r.json.extra_credits : null,
    didChecked: r.json.did_checked_in === true,
    enable: r.json.enable ?? null,
    code: r.json.code ?? -1,
  };
}

/**
 * 2026-12-17 修复：Trae 上游签到接口的返回结构变了。
 * 实测 checkin_credits/status 返回
 *   {checked_in:true, credits:50, extra_credits:100, did_checked_in:true, ...}
 * 已经没有 data.points；claim 也只回 code/message。
 * 这里按优先级算出「今天到底加了多少分」：
 *   1) claim 解析出的 points（老版本上游 / 未来字段回归时仍生效）
 *   2) status.extra_credits（当日额外奖励）
 *   3) status.credits（当日签到基础分）
 *   4) 余额差：本次 creditsOf 余额 - 上次记录余额（兜底，能抓到任何形式的入账）
 * 全部拿不到才返回 null（此时至少不写坏 totalCredit）。
 */
function resolveTraeGain(res, st, acct) {
  const pos = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const fromClaim = pos(res?.points);
  if (fromClaim !== null) return fromClaim;
  if (st && st.ok) {
    // 2026-12-17 实测：12-14 起 entitle 里每天只生成一个 50 分的「签到奖励」包，
    // 而 status 同时给出 credits:50 与 extra_credits:100。
    // 逐日对账（12-14~12-17 四个 50 包 = 200，加上 12-11~13 三个 100 包 = 300，
    // 再加 12-10 包剩余 50.0032）恰好等于上游 total_balance=550，
    // 说明当日真实入账 = credits（50），extra_credits 只是展示用的额外额度，不能叠加。
    const base2 = pos(st.credits);
    if (base2 !== null) return base2;
    const extra = pos(st.extraCredits);
    if (extra !== null) return extra;
  }
  return null;
}

async function creditsOf(token, acct) {
  const r = await traeFetch(EP.entitle, {
    headers: ugHeaders(token, acct),
    body: '{"require_usage": true}',
  });
  const d = r.json;
  if (!d) return null;
  const root = d.data || d;
  const us = root.usage_summary || {};
  const total = Number(us.total_amount || 0);
  const used = Number(us.consumed_amount || 0);
  if (total > 0) return total - used;
  const packs = root.user_entitlement_pack_list || [];
  let sum = 0;
  let found = false;
  for (const p of packs) {
    const limit = Number(p?.entitlement_base_info?.quota?.credits_limit || 0);
    const consumed = Number(p?.usage?.credits_amount || 0);
    if (limit > 0) {
      found = true;
      sum += Math.max(limit - consumed, 0);
    }
  }
  return found ? sum : null;
}

// ---- 封禁 / 限流 / 额度耗尽 判定 ----
export { chatHeaders, claim, creditsOf, refreshTokens, resolveTraeGain, statusOf, traeFetch, ugHeaders };
