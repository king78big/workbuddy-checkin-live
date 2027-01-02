import { json } from "../shared/http.js";
import { getAccount, listAccounts, safePutAccount } from "./accounts.js";
import { needsTraeLogin, renewTrae } from "./checkin.js";
import { chatHeaders, creditsOf, traeFetch, ugHeaders } from "./client.js";
import {
  AUTH_FAIL_CODES,
  BAN_MARKERS,
  CHAT_API,
  CHAT_EXHAUST_CODES,
  CHAT_GATED_CODES,
  CHAT_PATH,
  CHAT_RATE_CODES,
  CHAT_RISK_CODES,
  CHAT_TRANSIENT_CODES,
  CHAT_UNSUPPORTED_CODES,
  CODE_RATE,
  EP,
  EXHAUST_CODES,
  PROBE_FUNCTIONS,
  PROBE_MODEL,
  PROBE_TARGETS,
  REQ_BODY,
} from "./config.js";
import { jwtExp } from "./identity.js";

function traeCode(j) {
  if (!j || typeof j !== "object") return 0;
  const c1 = Number(j.code);
  if (Number.isFinite(c1) && c1 !== 0) return c1;
  const err = j.error && typeof j.error === "object" ? j.error : null;
  const c2 = err ? Number(err.code) : NaN;
  if (Number.isFinite(c2) && c2 !== 0) return c2;
  const meta = j.ResponseMetadata && j.ResponseMetadata.Error;
  const c3 = meta ? Number(meta.Code) : NaN;
  if (Number.isFinite(c3) && c3 !== 0) return c3;
  return 0;
}

function traeShown(j) {
  if (!j || typeof j !== "object") return "";
  for (const k of ["message", "msg", "displayMsg", "displayTips"]) {
    const v = j[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (v && typeof v === "object") {
      if (v.zh) return String(v.zh);
      if (v.en) return String(v.en);
    }
  }
  const meta = j.ResponseMetadata && j.ResponseMetadata.Error;
  if (meta && typeof meta.Message === "string" && meta.Message.trim()) return meta.Message.trim();
  return "";
}

function traeVerdict(j, text) {
  return (traeShown(j) + " " + String(text || "")).toLowerCase();
}

// 从 SSE 文本里取出所有带 code 的帧。chat 网关永远 200 + event-stream，
// 只看 HTTP 状态码会把「被限流」和「正常出字」判成同一个结果。
// 必须收全部而不是只收第一个：3004 出现在 request_wait_in_queue /
// progress_notice 之后的 error 事件里，只取首帧会把它漏掉。
function sseCodes(text) {
  const s = String(text || "");
  const out = [];
  for (const line of s.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith("data:")) continue;
    const raw = t.slice(5).trim();
    if (!raw || raw === "[DONE]") continue;
    let j = null;
    try {
      j = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!j || typeof j !== "object") continue;
    const code = Number(j.code);
    if (Number.isFinite(code) && code !== 0) {
      out.push({ code, message: String(j.message || ""), extra: j.extra ?? null });
    }
  }
  return out;
}

// 兼容旧调用：只取第一个
function sseFirstCode(text) {
  const all = sseCodes(text);
  return all.length ? all[0] : null;
}

// 真实的 chat 探活：返回 { kind, code, message, bytes }，kind 取值见下方分支。
// 一次只花 1 个最小请求；不做多模型轮询，避免把探活变成额外配额消耗。
// 单个 function 打一发探活，返回这一发的判定 + 全部 code（诊断用）。
async function chatProbeOnce(token, acct, fnName, modelName) {
  const useModel = modelName || PROBE_MODEL;
  const body = JSON.stringify({
    messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
    model: useModel,
    config_name: useModel,
    function: fnName,
    stream: true,
    session_id: crypto.randomUUID(),
  });
  const res = await traeFetch(CHAT_API + CHAT_PATH, {
    headers: chatHeaders(token, acct),
    body,
    timeout: 25e3,
  });
  const text = String(res.text || "");
  const bytes = text.length;
  const hits = sseCodes(text);
  const codes = hits.map((x) => x.code);
  const hit = hits.length ? hits[0] : null;
  const firstMsg = (hits.find((x) => x.message) || {}).message || "";
  const pack = { fn: fnName, codes, bytes, status: res.status };
  if (res.status === 429) return Object.assign(pack, { kind: "rate", code: 429, message: firstMsg });
  if (res.status === 401 || res.status === 403) {
    return Object.assign(pack, { kind: "chat_auth", code: res.status, message: "聊天接口拒绝访问" });
  }
  // 一帧里可能有多个 code（队列提示 + 最终 error）。按「严重度优先」而不是「出现顺序」
  // 判：先看有没有限流/配额，再看风控/瞬时/名单类，最后才回 unknown。
  // 只按顺序取第一个是之前漏掉 3004 的直接原因。
  const has = (arr) => arr.some((c) => codes.indexOf(c) >= 0);
  const pick = (arr) => hits.find((x) => arr.indexOf(x.code) >= 0) || null;
  if (has(CHAT_RATE_CODES)) {
    const h = pick(CHAT_RATE_CODES);
    return Object.assign(pack, { kind: "rate", code: h.code, message: h.message || firstMsg });
  }
  if (has(CHAT_EXHAUST_CODES)) {
    const h = pick(CHAT_EXHAUST_CODES);
    return Object.assign(pack, { kind: "exhausted", code: h.code, message: h.message || firstMsg });
  }
  if (has(CHAT_RISK_CODES)) {
    const h = pick(CHAT_RISK_CODES);
    return Object.assign(pack, { kind: "restricted", code: h.code, message: h.message || firstMsg });
  }
  if (has(CHAT_TRANSIENT_CODES)) {
    const h = pick(CHAT_TRANSIENT_CODES);
    return Object.assign(pack, { kind: "transient", code: h.code, message: h.message || firstMsg });
  }
  if (has(CHAT_GATED_CODES)) {
    const h = pick(CHAT_GATED_CODES);
    return Object.assign(pack, { kind: "gated", code: h.code, message: h.message || firstMsg });
  }
  if (has(CHAT_UNSUPPORTED_CODES)) {
    const h = pick(CHAT_UNSUPPORTED_CODES);
    return Object.assign(pack, { kind: "unsupported", code: h.code, message: h.message || firstMsg });
  }
  if (hit)
    return Object.assign(pack, { kind: "unknown", code: hit.code, message: hit.message || firstMsg });
  // 没有任何错误帧、且有正文字节 → 真的能出字
  // SSE 规范里 "event:" 后的空格是可选的，上游两种写法都出现过，别写死。
  if (bytes > 0 && /event:\s*(metadata|output|timing_cost|done)/.test(text)) {
    return Object.assign(pack, { kind: "ok", code: 0, message: "" });
  }
  return Object.assign(pack, { kind: "unknown", code: 0, message: "" });
}

// 探活：把「用户真实会用到的每条通道」都打一发，再综合定案。
//
// 2026-12-13 修复：旧实现「第一个返回账号级结论的就 return」，只要
// solo_work_lite/glm-5.2 出字就判 ok —— 而用户实际跑的是

// lite/glm-5.2 上也回 4011，所以旧代码并非「探不到」，而是**先命中了
// 别的 function 就停了**，从未真正探到那条会 4011 的通道。
//
// 新规则：
//   · rate / exhausted / restricted 是账号级状态；聊天鉴权结果不代表签到状态。
//     命中即刻定案（省请求，且坏消息优先，不会被后面的 ok 洗白）。
//   · ok 不再提前返回：ok 只证明「这条通道能出字」，不能证明「账号没被限流」。
//     继续把剩下的通道打完，最后才综合。
//   · 全部通道都 ok → ok；有坏消息 → 用最严重的那条；全是名单类
//     （gated/unsupported/transient）→ 按原优先级给结论。
const CHAT_BAD_RANK = { rate: 5, exhausted: 4, restricted: 3 };

async function chatProbe(token, acct) {
  const tries = [];
  const seen = new Set();
  const targets =
    PROBE_TARGETS && PROBE_TARGETS.length
      ? PROBE_TARGETS
      : PROBE_FUNCTIONS.map(function (f) {
          return { fn: f, model: PROBE_MODEL };
        });
  let worst = null;
  let worstRank = -1;
  let okHit = null;
  let last = null;
  for (const t of targets) {
    const key = t.fn + "|" + t.model;
    if (seen.has(key)) continue;
    seen.add(key);
    let r;
    try {
      r = await chatProbeOnce(token, acct, t.fn, t.model);
    } catch (e) {
      r = {
        fn: t.fn,
        kind: "unknown",
        code: 0,
        message: String((e && e.message) || e).slice(0, 160),
        codes: [],
        bytes: 0,
        status: 0,
      };
    }
    tries.push({
      fn: r.fn,
      model: t.model,
      kind: r.kind,
      code: r.code,
      codes: r.codes,
      status: r.status,
      bytes: r.bytes,
    });
    last = r;
    const rank = CHAT_BAD_RANK[r.kind];
    if (rank) {
      if (rank > worstRank) {
        worstRank = rank;
        worst = r;
      }
      // 限流是最严重且最常见的坏消息，命中即停，不必再打后面的通道
      if (r.kind === "rate") break;
      continue;
    }
    if (r.kind === "ok" && !okHit) okHit = r;
  }
  if (worst) return Object.assign({}, worst, { tries });
  if (okHit) return Object.assign({}, okHit, { tries });
  return Object.assign({}, last || { kind: "unknown", code: 0, message: "", codes: [], bytes: 0 }, {
    tries,
  });
}

// 限流/配额的到期时间：上游中文网关若在正文里写了「将在 YYYY-MM-DD HH:MM:SS UTC+8 重置」
// 就照抄；没写就返回 0。返回 0 意味着「上游没说何时恢复」，调用方必须如实说不知道，
// 不能自己编一个倒计时——Trae 的 4011 正文本身就不带任何时间。
function parseResetAt(msg) {
  const s = String(msg || "");
  const re = /(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\s*UTC\s*([+-])(\d{1,2})(?::?(\d{2}))?/i;
  const m = re.exec(s);
  if (!m) return 0;
  const off = (m[7] === "-" ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9] || 0));
  const utc = Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6])
  );
  if (!Number.isFinite(utc)) return 0;
  return utc - off * 6e4;
}

// 探活的唯一真相来源是 chat 网关：签到状态端点（EP.status）只反映签到活动，
// 账号被 chat 限流时它照样回 200，这正是之前「已经被限流但页面不显示」的根因。
async function detectBan(token, acct) {
  let probe;
  try {
    probe = await chatProbe(token, acct);
  } catch (e) {
    return {
      state: "unknown",
      code: 0,
      msg: String((e && e.message) || e).slice(0, 160),
      resetAt: 0,
      credits: null,
    };
  }
  let credits = null;
  try {
    credits = await creditsOf(token, acct);
  } catch {
    credits = null;
  }
  const mark = (state, code, msg, resetAt) => ({
    state,
    code: code || 0,
    msg: String(msg || "").slice(0, 200),
    resetAt: resetAt || parseResetAt(msg) || 0,
    credits,
    probe: probe.tries || [{ fn: probe.fn, kind: probe.kind, code: probe.code, codes: probe.codes }],
  });
  if (probe.kind === "rate") {
    return mark("rate", probe.code || CODE_RATE, probe.message || "上游限流（chat 探活命中）");
  }
  if (probe.kind === "exhausted") {
    return mark("exhausted", probe.code, probe.message || "积分已用尽");
  }
  if (probe.kind === "restricted") {
    return mark("restricted", probe.code, probe.message || "风控临时限制");
  }
  if (probe.kind === "unknown" && probe.code) {
    // 认不出的 code 仍要如实反映，不能静默当成功
    return mark("unknown", probe.code, probe.message || "code " + probe.code);
  }
  // gated / unsupported 说的是「探活模型」而不是账号本身：
  // 这时退回签到状态端点复核，别把一个好好的账号标成受限。
  let st;
  try {
    st = await traeFetch(EP.status, { headers: ugHeaders(token, acct), body: REQ_BODY });
  } catch (e) {
    return mark("unknown", 0, String((e && e.message) || e).slice(0, 160));
  }
  const j = st.json;
  const code = traeCode(j);
  const verdict = traeVerdict(j, st.text);
  const shown = traeShown(j);
  if (st.status === 429 || code === CODE_RATE) {
    return mark("rate", code || CODE_RATE, shown || "限流");
  }
  if (EXHAUST_CODES.indexOf(code) >= 0) {
    return mark("exhausted", code, shown || "积分已用尽");
  }
  // 封禁文案优先于「令牌失效」：被封号时上游同样回鉴权失败，只认 code 会误判成掉令牌
  if (BAN_MARKERS.some((m) => verdict.indexOf(m.toLowerCase()) >= 0)) {
    return mark("banned", code, shown || "账号存在异常行为，已被限制使用");
  }
  if (st.status === 403) {
    return mark("restricted", code, shown || "请求被策略拒绝");
  }
  if (AUTH_FAIL_CODES.indexOf(code) >= 0 || st.status === 401) {
    return mark("unknown", code || st.status, "签到状态接口鉴权失败，请重试签到");
  }
  if (code !== 0) {
    return mark("unknown", code, shown || "code " + code);
  }
  if (j && j.enable === false) {
    return mark("restricted", 0, "签到活动未对该账号开放");
  }
  if (!j || st.status >= 400 || probe.kind === "chat_auth") {
    return mark(
      "unknown",
      probe.code || st.status,
      probe.kind === "chat_auth" ? "聊天接口拒绝访问，签到单独判断" : "状态查询暂不可用"
    );
  }
  const left =
    typeof credits === "number" ? credits : j && typeof j.credits === "number" ? j.credits : null;
  if (typeof left === "number" && left <= 0) {
    return mark("exhausted", 0, "积分已用尽");
  }
  // chat 探活能出字 = 真的可用；此时若被 gated/unsupported 挡住只是探活模型的问题，
  // 在 msg 里说清楚，state 仍然是 ok。
  const note =
    probe.kind === "ok"
      ? ""
      : "探活通道 " +
        (probe.tries || [])
          .map(function (t) {
            return t.fn + "/" + (t.model || PROBE_MODEL);
          })
          .join("、") +
        " 都不可用（" +
        probe.kind +
        " " +
        (probe.code || "") +
        "），已改用签到状态判定";
  return { state: "ok", code: 0, msg: note, resetAt: 0, credits: left, probe: probe.tries || [] };
}

async function handleBanCheck(request, env, onlyId) {
  let list = await listAccounts(env);
  if (onlyId) list = list.filter((x) => String((x && x.id) || "") === String(onlyId));
  const out = [];
  for (const meta of list) {
    const a = await getAccount(env, meta.id);
    if (!a) continue;
    const row = { id: a.id, label: a.label };
    try {
      let token = String(a.accessToken || "");
      const exp = jwtExp(token);
      if (!token || !exp || exp * 1e3 - Date.now() < 12e4) {
        token = await renewTrae(env, a, true);
      }
      const v = await detectBan(token, a);
      // KV 每日写入有硬上限（免费 1000 次），每小时无条件回写会把额度烧完，
      // 然后签到结果写不进去、索引也无法自愈。只有状态真变了才落库。
      const changed =
        a.banState !== v.state ||
        (a.banMsg || "") !== (v.msg || "") ||
        (a.banCode || null) !== (v.code || null) ||
        (a.banResetAt || null) !== (v.resetAt || null);
      a.banState = v.state;
      a.banMsg = v.msg || "";
      a.banCode = v.code || null;
      a.banCheckedAt = Date.now();
      a.banResetAt = v.resetAt || null;
      // 探测轨迹留在账号上：出问题时能直接看到「哪个 function 回了哪个 code」，
      // 不用再让用户复现一次。
      if (Array.isArray(v.probe)) a.banProbe = v.probe.slice(0, 4);
      if (typeof v.credits === "number") a.credits = Math.round(v.credits * 100) / 100;
      if (changed) row.saved = await safePutAccount(env, a);
      row.banState = v.state;
      row.banMsg = a.banMsg;
      row.banCode = a.banCode;
      row.banResetAt = a.banResetAt;
      row.banProbe = a.banProbe || null;
      row.credits = a.credits == null ? null : a.credits;
    } catch (e) {
      const msg = String((e && e.message) || e).slice(0, 160);
      // 只有「刷新令牌被上游拒绝」才算掉令牌；网络类异常保持 unknown，别把账号标死
      const isAuth = needsTraeLogin(msg);
      a.banCode = isAuth ? Number(msg.match(/code=(\d+)/)?.[1]) || null : null;
      a.banState = isAuth ? "token_dead" : "unknown";
      a.banMsg = msg;
      a.banCheckedAt = Date.now();
      a.banResetAt = null;
      a.banProbe = null;
      row.saved = !e.storage && (await safePutAccount(env, a));
      row.banState = a.banState;
      row.banMsg = msg;
      row.banResetAt = null;
      row.banProbe = null;
    }
    out.push(row);
  }
  return json({
    at: new Date(Date.now() + 8 * 36e5).toISOString().replace("Z", " +08:00"),
    accounts: out.length,
    banned: out.filter((r) => r.banState === "banned").length,
    results: out,
  });
}
export { detectBan, handleBanCheck };
