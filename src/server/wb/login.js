import { json, readBody } from "../shared/http.js";
import { getAccount, saveIndexedAccount } from "./accounts.js";
import { randomId } from "../shared/encoding.js";
import { authHeader, wbFetch } from "./client.js";
import { regionOf } from "./config.js";

async function persistAccount(
  env,
  {
    refreshToken,
    label,
    accessToken,
    region = "cn",
    uid = "",
    uin = "",
    authMode = "refresh",
    accessExp = 0,
    keepId = "",
    prevRefreshToken = "",
  }
) {
  const rg = regionOf(region);
  const id = keepId || randomId(9);
  // 覆盖已有账号时保留签到成绩（lastState / streak / total / totalSigned 等），
  // 否则重新导入一次就把历史清空，界面上的连签与积分会归零。
  const prev = keepId ? await getAccount(env, keepId).catch(() => null) : null;
  if (keepId && !prev) throw Error("未能读取原账号，请刷新后重试");
  // 备注名是用户自己起的，重新导入时不能拿服务端昵称把它盖掉（只在新建时取昵称）。
  let name = String(label ?? "")
    .trim()
    .slice(0, 40);
  if (!name && prev && prev.label) name = String(prev.label).slice(0, 40);
  if (!name && accessToken) name = await fetchNickname(accessToken, rg.key);
  if (!name) name = `${rg.key === "intl" ? "Intl" : "账号"}-${id.slice(0, 4)}`;
  const acct = {
    ...(prev || {}),
    id,
    label: name,
    region: rg.key,
    refreshToken: refreshToken || (prev && prev.refreshToken) || "",
    createdAt: (prev && prev.createdAt) || Date.now(),
    lastState: (prev && prev.lastState) || "new",
    lastMsg: (prev && prev.lastMsg) || "尚未运行",
    verified: true,
    tokenRefreshedAt: Date.now(),
    uid: String(uid || (prev && prev.uid) || ""),
    uin: String(uin || (prev && prev.uin) || ""),
    // 已有 refresh_token 的账号不能被「只贴了 access_token 的重导入」降级成一次性模式，
    // 否则界面会误报「无法自动续期」，而续期能力其实还在。
    authMode:
      authMode === "token" && !(prev && prev.refreshToken && !refreshToken) ? "token" : "refresh",
    accessToken: String(accessToken || (prev && prev.accessToken) || ""),
    accessExp: Number(accessExp) || (prev && prev.accessExp) || 0,
    // 留着上一次的 refresh_token：它会随每次续期轮换，
    // 不记旧值的话，用户拿同一份 token 再导一次就认不出是同一个账号了。
    prevRefreshToken: String(prevRefreshToken || (prev && prev.refreshToken) || ""),
  };
  await saveIndexedAccount(env, acct);
  return acct;
}

async function requestLoginState(region = "cn") {
  const rg = regionOf(region);
  const { status, json: json3 } = await wbFetch("/v2/plugin/auth/state?platform=workbuddy", {
    headers: {
      "X-No-Authorization": "true",
      "X-No-User-Id": "true",
      "X-No-Enterprise-Id": "true",
      "X-No-Department-Info": "true",
      "X-Domain": rg.domain,
    },
    region: rg.key,
  });
  if (json3?.code !== 0 || !json3?.data?.state) {
    throw new Error(`申请登录态失败 code=${json3?.code} ${json3?.msg ?? ""} (HTTP ${status})`);
  }
  return { state: json3.data.state, authUrl: json3.data.authUrl };
}

async function pollLoginToken(state, region = "cn") {
  const rg = regionOf(region);
  const { status, json: json3 } = await wbFetch(
    `/v2/plugin/auth/token?state=${encodeURIComponent(state)}`,
    {
      method: "GET",
      headers: {
        "X-No-Authorization": "true",
        "X-No-User-Id": "true",
        "X-No-Enterprise-Id": "true",
        "X-No-Department-Info": "true",
        "X-Domain": rg.domain,
      },
      region: rg.key,
    }
  );
  if (json3?.code === 11217) return { pending: true };
  if (json3?.code === 0 && json3?.data?.accessToken) return { tokens: json3.data };
  throw new Error(`轮询登录结果失败 code=${json3?.code} ${json3?.msg ?? ""} (HTTP ${status})`);
}

async function fetchNickname(at, region = "cn") {
  const rg = regionOf(region);
  try {
    const { json: json3 } = await wbFetch("/v2/accounts", {
      method: "GET",
      headers: { ...authHeader(at), "X-Domain": rg.domain },
      region: rg.key,
    });
    const list = json3?.data?.accounts ?? json3?.data;
    const first = Array.isArray(list) ? list[0] : null;
    return String(first?.nickname ?? first?.nickName ?? "").trim();
  } catch {
    return "";
  }
}

async function handleLoginStart(request, env) {
  const body = await readBody(request);
  const region = regionOf(body.region).key;
  const { state, authUrl } = await requestLoginState(region);
  await env.WB_KV.put(`login:${state}`, JSON.stringify({ ts: Date.now(), region }), {
    expirationTtl: 900,
  });
  return json({ ok: true, state, authUrl, region });
}

async function handleLoginPoll(request, env) {
  const url = new URL(request.url);
  const state = String(url.searchParams.get("state") ?? "").trim();
  if (!state) return json({ error: "缺少 state" }, 400);
  const known = await env.WB_KV.get(`login:${state}`);
  if (!known) return json({ error: "登录会话已过期，请重新获取二维码" }, 400);
  let region = "cn";
  try {
    const box = JSON.parse(known);
    if (box && typeof box === "object" && box.region) region = regionOf(box.region).key;
  } catch {}
  const r = await pollLoginToken(state, region);
  if (r.pending) return json({ status: "pending" });
  const rt = String(r.tokens.refreshToken ?? "").trim();
  if (!rt) return json({ error: "登录成功但服务端没返回 refreshToken" }, 502);
  let acct;
  try {
    acct = await persistAccount(env, {
      refreshToken: rt,
      accessToken: r.tokens.accessToken,
      region,
    });
  } catch (e) {
    return json({ error: e.message }, 503);
  }
  await env.WB_KV.delete(`login:${state}`);
  return json({ status: "ok", id: acct.id, label: acct.label, region: acct.region });
}

/** 用 access token 查自己的 uid / 昵称 / uin */
async function fetchSelfInfo(at, region = "cn") {
  const rg = regionOf(region);
  try {
    const { json: json3 } = await wbFetch("/v2/accounts", {
      method: "GET",
      headers: { ...authHeader(at), "X-Domain": rg.domain },
      region: rg.key,
    });
    const list = json3?.data?.accounts ?? json3?.data;
    const arr = Array.isArray(list) ? list : [];
    const pick = arr.find((x) => x && x.lastLogin === true) || arr[0] || null;
    if (!pick) return null;
    return {
      uid: String(pick.uid ?? ""),
      nickname: String(pick.nickname ?? pick.nickName ?? "").trim(),
      uin: String(pick.uin ?? ""),
    };
  } catch {
    return null;
  }
}

/**
 * 把各种来路的账号 JSON 压平成 {accessToken, refreshToken, uid, nickname, uin, expiresAt}。
 * 兼容：{auth_raw:{auth,account}} / {auth,account} / 扁平 {access_token,...} / 裸 token 字符串。
 */
export { persistAccount, fetchSelfInfo, handleLoginPoll, handleLoginStart };
