import { json } from "../shared/http.js";
import { getAccount, listAccounts, safePutAccount } from "./accounts.js";
import { uidFromToken } from "./activity.js";
import { applyWbSession, ensureAccessToken } from "./client.js";
import { regionOf } from "./config.js";

// billing 类接口对封禁账号照常返回 200，只有 chat 接口才会拒，
// 所以判封禁必须发一次最小流式请求：读到第一块就断开，几乎不耗额度。
const BAN_MARKERS = ["账号存在异常行为", "restricted due to unusual activity"];
function banVerdictText(j) {
  if (!j || typeof j !== "object") return "";
  const parts = [];
  for (const f of ["displayMsg", "displayTips", "msg"]) {
    const v = j[f];
    if (v == null) continue;
    if (typeof v === "string") parts.push(v);
    else if (typeof v === "object") {
      if (v.zh) parts.push(String(v.zh));
      if (v.en) parts.push(String(v.en));
    }
  }
  return parts.join(" ").toLowerCase();
}

function banDisplay(j) {
  if (!j || typeof j !== "object") return "";
  const dm = j.displayMsg;
  if (dm && typeof dm === "object") {
    if (dm.zh) return String(dm.zh);
    if (dm.en) return String(dm.en);
  } else if (typeof dm === "string" && dm.trim()) return dm.trim();
  if (typeof j.msg === "string" && j.msg.trim() && j.msg.trim() !== "request illegal")
    return j.msg.trim();
  const dt = j.displayTips;
  if (dt && typeof dt === "object") {
    if (dt.zh) return String(dt.zh);
    if (dt.en) return String(dt.en);
  }
  return "";
}

async function detectBan(at, uid, region) {
  const rg = regionOf(region);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3e4);
  try {
    const headers = {
      Authorization: `Bearer ${at}`,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      "User-Agent": "WorkBuddy/1.0",
      "X-Domain": rg.domain,
      "X-No-Enterprise-Id": "1",
      "X-No-Department-Info": "1",
    };
    if (uid) headers["X-User-Id"] = String(uid);
    const res = await fetch(`${rg.api}/v2/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: rg.activeModel || "deepseek-v4.1-flash",
        messages: [{ role: "user", content: "hi" }],
        max_tokens: 1,
        stream: true,
      }),
      signal: ctrl.signal,
    });
    const status = res.status;
    let text = "";
    if (status === 200) {
      try {
        const rd = res.body && res.body.getReader();
        if (rd) {
          const first = await rd.read();
          if (first && first.value) text = new TextDecoder().decode(first.value).slice(0, 400);
          rd.cancel().catch(() => null);
        }
      } catch {}
    } else {
      text = String(await res.text().catch(() => "")).slice(0, 800);
    }
    let j = null;
    try {
      j = JSON.parse(text);
    } catch {}
    let code = 0;
    if (j && typeof j === "object") {
      const c1 = Number(j.code);
      const c2 = j.error && typeof j.error === "object" ? Number(j.error.code) : NaN;
      const c3 =
        j.error && j.error.data && typeof j.error.data === "object" ? Number(j.error.data.code) : NaN;
      code = [c1, c2, c3].find((x) => Number.isFinite(x) && x !== 0) || 0;
    }
    const verdict = (banVerdictText(j) + " " + text).toLowerCase();
    const hitBan = BAN_MARKERS.some((m) => verdict.indexOf(m.toLowerCase()) >= 0);
    const shown = banDisplay(j);
    let resetAt = 0;
    if (j && typeof j === "object") {
      const ra = Number(j.resetAt);
      // 上游 resetAt 是秒级时间戳，也兼容毫秒
      if (Number.isFinite(ra) && ra > 0) resetAt = Math.round(ra > 1e12 ? ra : ra * 1e3);
    }
    if (status === 403 && code === 11140 && hitBan)
      return { state: "banned", code, msg: shown || "账号存在异常行为，已被限制使用" };
    if (status === 403 && code === 11140)
      return { state: "restricted", code, msg: shown || "请求被策略拒绝" };
    if (code === 14018) return { state: "exhausted", code, msg: shown || "积分已用尽" };
    if (status === 429) return { state: "rate", code, msg: shown || "限流", resetAt };
    if (status === 200) return { state: "ok", code: 0, msg: "" };
    if (status === 401) return { state: "unknown", code: 401, msg: "聊天接口鉴权失败" };
    return { state: "unknown", code, msg: shown || "HTTP " + status };
  } catch (e) {
    return { state: "unknown", code: 0, msg: String((e && e.message) || e).slice(0, 160) };
  } finally {
    clearTimeout(timer);
  }
}

async function handleBanCheck(request, env, onlyId) {
  let list = await listAccounts(env);
  if (onlyId) list = list.filter((x) => String((x && x.id) || "") === String(onlyId));
  const out = [];
  for (const meta of list) {
    const a = await getAccount(env, meta.id);
    if (!a) continue;
    const region = regionOf(a.region).key;
    const row = { id: a.id, label: a.label, region };
    try {
      const t = await ensureAccessToken(env, a, region, true);
      await applyWbSession(env, a, t, true);
      const v = await detectBan(t.accessToken, a.uid || uidFromToken(t.accessToken), region);
      // 同 Trae 侧：状态没变就不写，否则每小时一轮把 KV 写入额度烧光。
      const changed =
        a.banState !== v.state ||
        (a.banMsg || "") !== (v.msg || "") ||
        (a.banCode || null) !== (v.code || null) ||
        (a.banResetAt || null) !== (v.resetAt || null);
      a.banState = v.state;
      a.banMsg = v.msg;
      a.banCode = v.code || null;
      a.banCheckedAt = Date.now();
      a.banResetAt = v.resetAt || null;
      if (changed) row.saved = await safePutAccount(env, a);
      row.banState = v.state;
      row.banMsg = v.msg;
      row.banCode = v.code || null;
      row.banResetAt = v.resetAt || null;
    } catch (e) {
      row.banState = "unknown";
      row.banMsg = String((e && e.message) || e).slice(0, 160);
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
