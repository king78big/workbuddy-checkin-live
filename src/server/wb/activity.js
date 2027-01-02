import { b64urlDecode, dec, enc } from "../shared/encoding.js";
import { authHeader, wbFetch } from "./client.js";
import { regionOf } from "./config.js";
import { creditValue } from "../shared/time.js";

const DEVICE_ID_NAMESPACE = "dsh-connect-workbuddy/device/v1";

const DEVICE_SALT = "376c33ede0370998181d8014a08a300f74caf06c0087586881382492c9e6d924";
const WB_APP_VERSION = "5.8.3";
async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function deriveDeviceId(uid, purpose, salt) {
  return (await sha256Hex(`${DEVICE_ID_NAMESPACE}\0${salt}\0${purpose}\0${uid}`)).slice(0, 36);
}

function uidFromToken(at) {
  try {
    const part = String(at).split(".")[1];
    if (!part) return "";
    const obj = JSON.parse(dec.decode(b64urlDecode(part)));
    return String(obj?.sub ?? obj?.uid ?? "").trim();
  } catch {
    return "";
  }
}

async function growthHeaders(at, uid, region) {
  const rg = regionOf(region);
  const [machineId, sessionId] = await Promise.all([
    deriveDeviceId(uid, "machine", DEVICE_SALT),
    deriveDeviceId(uid, "session", DEVICE_SALT),
  ]);
  return {
    Authorization: `Bearer ${at}`,
    Accept: "application/json",
    "Content-Type": "application/json",
    "User-Agent": `WorkBuddy/${WB_APP_VERSION}`,
    "X-Requested-With": "XMLHttpRequest",
    "X-CodeBuddy-Request": "1",
    "Accept-Language": "en-US",
    Origin: rg.api,
    Referer: `${rg.api}/`,
    "X-User-Id": uid,
    "X-Domain": rg.domain,
    "X-Agent-Purpose": "conversation",
    "X-IDE-Name": "WorkBuddy",
    "X-IDE-Type": "WorkBuddy",
    "X-IDE-Version": WB_APP_VERSION,
    "X-Product": "WorkBuddy",
    "X-Machine-ID": machineId,
    "X-Session-ID": sessionId,
  };
}

async function growthGet(at, uid, region, barePath) {
  const rg = regionOf(region);
  const headers = await growthHeaders(at, uid, rg.key);
  for (const path of [`/v2${barePath}`, barePath]) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2e4);
    try {
      const res = await fetch(rg.api + path, { method: "GET", headers, signal: ctrl.signal });
      const text = await res.text();
      if (!res.ok) {
        if (res.status === 404) continue;
        return null;
      }
      let json3;
      try {
        json3 = JSON.parse(text);
      } catch {
        return null;
      }
      if (json3?.code !== 0) return null;
      return json3?.data && typeof json3.data === "object" ? json3.data : {};
    } catch {
      continue;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function fetchGrowthToday(at, uid, region) {
  const data = await growthGet(at, uid, region, "/activity/growth/heatmap");
  if (!data) return null;
  const t = data.today && typeof data.today === "object" ? data.today : null;
  if (!t) return null;
  return {
    date: typeof t.date === "string" ? t.date : "",
    isActive: t.is_active === true,
    score: typeof t.score === "number" ? t.score : 0,
    statusText: typeof t.status_text === "string" ? t.status_text : "",
  };
}

async function fetchGrowthStreak(at, uid, region) {
  const data = await growthGet(at, uid, region, "/activity/growth/streak");
  if (!data) return null;
  const streak = data.streak && typeof data.streak === "object" ? data.streak : {};
  return {
    days: typeof streak.days === "number" ? streak.days : 0,
    nextTier: typeof streak.next_tier === "string" ? streak.next_tier : "",
    nextTierRemaining: typeof streak.next_tier_remaining === "number" ? streak.next_tier_remaining : 0,
  };
}

async function acpFetch(url, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 6e4);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function acpJsonHeaders(token, ua, origin) {
  return {
    accept: "application/json, text/plain, */*",
    "content-type": "application/json",
    "x-codebuddy-request": "1",
    "x-client-platform": "web",
    "user-agent": ua,
    authorization: `Bearer ${token}`,
    origin,
    referer: `${origin.replace(/\/+$/, "")}/`,
  };
}

function resolveAcpEndpoint(link) {
  let value = String(link ?? "")
    .trim()
    .replace(/^http:\/\//, "https://")
    .replace(/\/+$/, "");
  if (!value) return "";
  if (/\/api\/v1\/acp$/.test(value) || /\/acp$/.test(value)) return value;
  return `${value}/api/v1/acp`;
}

function rpcResultFromSse(text, id) {
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    let parsed;
    try {
      parsed = JSON.parse(trimmed.slice(5).trim());
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object") continue;
    if (parsed.id !== id) continue;
    if (parsed.error !== void 0) throw new Error(`ACP RPC error: ${String(parsed.error).slice(0, 200)}`);
    return parsed.result && typeof parsed.result === "object" ? parsed.result : {};
  }
}

async function sendAcpSession(base, at, prompt, model, origin) {
  const ua = `WorkBuddy/${WB_APP_VERSION}`;
  let created;
  let lastError = "";
  for (const withPlugins of [true, false]) {
    const body = { prompt, model };
    if (withPlugins) body.plugins = [];
    try {
      const res = await acpFetch(`${base}/console/as/conversations/`, {
        method: "POST",
        headers: acpJsonHeaders(at, ua, origin),
        body: JSON.stringify(body),
      });
      if (res.ok) {
        created = await res.json();
        break;
      }
      lastError = `HTTP ${res.status}`;
      if (res.status !== 400 && res.status !== 404) break;
    } catch (e) {
      lastError = String(e);
      break;
    }
  }
  if (created === void 0) throw new Error(`ACP create conversation failed: ${lastError}`);
  const data = created?.data && typeof created.data === "object" ? created.data : created;
  const id = String(data?.id ?? data?.conversationId ?? data?.info?.id ?? "");
  if (!id) throw new Error("ACP create response had no conversation id");
  let session = data?.session && typeof data.session === "object" ? data.session : void 0;
  if (!session || typeof session.link !== "string" || typeof session.token !== "string") {
    const res = await acpFetch(`${base}/console/as/conversations/${encodeURIComponent(id)}/session`, {
      method: "GET",
      headers: acpJsonHeaders(at, ua, origin),
    });
    if (!res.ok) throw new Error(`ACP fetch session failed: HTTP ${res.status}`);
    const parsed = await res.json();
    session = parsed?.data && typeof parsed.data === "object" ? parsed.data : parsed;
  }
  const link = resolveAcpEndpoint(String(session?.link ?? session?.endpoint ?? ""));
  const sessionToken = String(session?.token ?? session?.accessToken ?? "");
  const sessionId = String(session?.sessionId ?? session?.session_id ?? "");
  if (!link || !sessionToken || !sessionId)
    throw new Error("ACP session response missing link/token/sessionId");
  const connRes = await acpFetch(link, {
    method: "GET",
    headers: { ...acpJsonHeaders(sessionToken, ua, origin), accept: "text/event-stream" },
  });
  const connectionId = connRes.headers.get("acp-connection-id") ?? "";
  if (!connectionId) throw new Error("ACP SSE response missing acp-connection-id");
  const rpc = async (method, params, rpcId) => {
    const res = await acpFetch(link, {
      method: "POST",
      headers: {
        ...acpJsonHeaders(sessionToken, ua, origin),
        accept: "application/json, text/event-stream",
        "acp-connection-id": connectionId,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: rpcId, method, params }),
    });
    if (!res.ok) throw new Error(`ACP RPC ${method} failed: HTTP ${res.status}`);
    rpcResultFromSse(await res.text(), rpcId);
  };
  await rpc(
    "initialize",
    {
      protocolVersion: 1,
      clientInfo: { name: "dsh-connect-workbuddy", version: "1.0" },
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        _meta: { "codebuddy.ai": { question: false, terminalOutput: false } },
      },
    },
    1
  );
  await rpc("session/prompt", { sessionId, prompt: [{ type: "text", text: prompt }] }, 2);
  try {
    await acpFetch(link, {
      method: "DELETE",
      headers: { ...acpJsonHeaders(sessionToken, ua, origin), "acp-connection-id": connectionId },
    });
  } catch {}
  return id;
}

/**
 * Parse the upstream `credits` string into a credit multiplier.
 * Observed forms: "x0.79 credits", "x0.05", "x0.00 credits", and absent.
 * Unparsable values yield undefined so an absent rate is never read as free.
 */
function parseCreditMultiplier(value) {
  if (typeof value !== "string") return void 0;
  const match = /x\s*([0-9]*\.?[0-9]+)/iu.exec(value);
  if (match === null) return void 0;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : void 0;
}

/**
 * Pick a free model for the international region's "keep-alive" message.
 *
 * Free means `creditMultiplier === 0` EXACTLY (an absent multiplier is NOT
 * free). Reads `/v3/config` as the CLI channel, which is the only channel
 * that publishes the `deepseek-v4.1-flash (x0.00)` row; the app channel hides
 * it and would leave the paid twin `deepseek-v4.1-flash-sg (x0.03)` as the
 * only candidate. Among free candidates the largest context window wins.
 *
 * When there is no free model, falls back to the lowest multiplier (cheapest),
 * breaking ties randomly. Returns undefined only when no rated model exists.
 */
async function fetchFreeModel(at, uid, region) {
  const rg = regionOf(region);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15e3);
  try {
    const res = await fetch(`${rg.api}/v3/config`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${at}`,
        Accept: "application/json",
        "User-Agent": "CLI/2.63.2 CodeBuddy/2.63.2",
        "X-User-Id": uid,
        "X-Domain": rg.domain,
        "X-Product": "SaaS",
        "X-Requested-With": "XMLHttpRequest",
        Origin: rg.api,
        Referer: `${rg.api}/`,
      },
      signal: ctrl.signal,
    });
    if (!res.ok) return void 0;
    const json3 = await res.json();
    if (json3?.code !== 0 || !json3?.data) return void 0;
    const data = json3.data;
    const byId = new Map();
    for (const m of Array.isArray(data.models) ? data.models : []) {
      if (!m || typeof m !== "object" || m.disabled === true) continue;
      const id = typeof m.id === "string" ? m.id : "";
      const input = Number(m.maxInputTokens) || 0;
      if (!id || input <= 0) continue;
      byId.set(id, { id, input, multiplier: parseCreditMultiplier(m.credits) });
    }
    let ids = null;
    for (const agent of Array.isArray(data.agents) ? data.agents : []) {
      if (agent && typeof agent === "object" && agent.name === "cli" && Array.isArray(agent.models)) {
        ids = agent.models.filter((x) => typeof x === "string");
        break;
      }
    }
    if (ids === null || ids.length === 0) ids = [...byId.keys()];
    // 1) Prefer a free model (multiplier exactly 0); largest context wins.
    let best;
    for (const id of ids) {
      const m = byId.get(id);
      if (!m || m.multiplier !== 0) continue;
      if (best === void 0 || m.input > best.input) best = m;
    }
    if (best !== void 0) return best.id;
    // 2) No free model: pick the lowest multiplier; ties broken randomly.
    const rated = [];
    for (const id of ids) {
      const m = byId.get(id);
      if (!m || typeof m.multiplier !== "number") continue;
      rated.push(m);
    }
    if (rated.length === 0) return void 0;
    let lowest = Infinity;
    for (const m of rated) {
      if (m.multiplier < lowest) lowest = m.multiplier;
    }
    const tied = rated.filter((m) => m.multiplier === lowest);
    const pick = tied[Math.floor(Math.random() * tied.length)];
    return pick?.id;
  } catch {
    return void 0;
  } finally {
    clearTimeout(timer);
  }
}

async function growthActivate(at, region) {
  const rg = regionOf(region);
  const uid = uidFromToken(at);
  if (!uid) return { state: "error", code: 0, msg: "无法从令牌解析uid" };
  const prompt = rg.activePrompt || "你好";
  let model = rg.activeModel || "deepseek-v4.1-flash";
  if (rg.key === "intl") {
    const freeModel = await fetchFreeModel(at, uid, rg.key);
    if (freeModel) model = freeModel;
  }
  const before = await fetchGrowthToday(at, uid, rg.key);
  if (before?.isActive === true) {
    return { state: "already", credit: 0, score: before.score, reply: before.statusText || "" };
  }
  let conversationId = "";
  try {
    conversationId = await sendAcpSession(rg.api, at, prompt, model, rg.api);
  } catch (e) {
    return { state: "error", code: 0, msg: String(e).slice(0, 300) };
  }
  for (let i = 0; i < 4; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, 1500));
    const now = await fetchGrowthToday(at, uid, rg.key);
    if (now?.isActive === true) {
      return {
        state: "checked",
        credit: 0,
        score: now.score,
        reply: now.statusText || "",
        conversationId,
      };
    }
  }
  return { state: "error", code: 0, msg: "ACP 会话已发送但 heatmap 仍未点亮", conversationId };
}

/** 国际版的余额/套餐信息（get-user-resource-summary），用于面板展示 */
async function resourceSummary(at, region = "cn") {
  const rg = regionOf(region);
  try {
    const { json: json3 } = await wbFetch("/billing/meter/get-user-resource-summary", {
      headers: { ...authHeader(at), "X-Domain": rg.domain },
      region: rg.key,
    });
    if (json3?.code !== 0 || !json3?.data) return null;
    const d = json3.data;
    const pkgs = (d.Packages || []).map((x) => ({
      name: x.PackageName || x.PackageCode || "",
      remain: creditValue(x.CycleRemainCapacity),
      unit: x.CapacityUnit || "",
    }));
    return {
      total: creditValue(d.TotalCredits),
      plan: d.SubscriptionPackageName || "",
      paid: d.IsPaidUser === true,
      pkgs,
    };
  } catch {
    return null;
  }
}
export { growthActivate, resourceSummary, uidFromToken };
