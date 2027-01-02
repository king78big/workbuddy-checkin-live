import { json, readBody } from "../shared/http.js";
import { getAccount, listAccounts, saveIndexedAccount } from "./accounts.js";
import { randomId } from "../shared/encoding.js";
import { authHeader, jwtExpSec, wbFetch } from "./client.js";
import { regionOf } from "./config.js";
import { uidFromToken } from "./activity.js";
import { bjDateKey } from "../shared/time.js";

// 仅匹配同一地区、同一官方账号。旧版扫码记录可能只有官方登录结果中的账号标识。
function sameWbIdentity(previous, current) {
  if (!previous || regionOf(previous.region).key !== current.region) return false;
  const oldUid = String(previous.uid || uidFromToken(previous.accessToken) || "").trim();
  const newUid = String(current.uid || "").trim();
  const oldUin = String(previous.uin || "").trim();
  const newUin = String(current.uin || "").trim();
  if (oldUin && newUin && oldUin !== newUin) return false;
  return !!oldUid && oldUid === newUid;
}

async function findWbIdentity(env, current) {
  if (!current.uid) return null;
  let match = null;
  for (const entry of await listAccounts(env)) {
    if (entry.region && entry.region !== current.region) continue;
    const old = await getAccount(env, entry.id);
    if (!sameWbIdentity(old, current)) continue;
    if (match) throw Error("该身份对应多个账号，请在需要更新的账号旁点「重新登录」");
    match = old;
  }
  return match;
}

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
  }
) {
  const rg = regionOf(region);
  const id = keepId || randomId(9);
  // 覆盖已有账号时保留签到成绩（lastState / streak / total / totalSigned 等），
  // 否则重新导入一次就把历史清空，界面上的连签与积分会归零。
  const prev = keepId ? await getAccount(env, keepId).catch(() => null) : null;
  if (keepId && !prev) throw Error("未能读取原账号，请刷新后重试");
  if (prev && !sameWbIdentity(prev, { uid, uin, region: rg.key }))
    throw Error("当前登录与原账号不一致，已保留原账号");
  // 备注名是用户自己起的，重新导入时不能拿服务端昵称把它盖掉（只在新建时取昵称）。
  let name = String(label ?? "")
    .trim()
    .slice(0, 40);
  if (!name && prev && prev.label) name = String(prev.label).slice(0, 40);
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
    accessExp: Number(accessExp) || 0,
  };
  // 去重由同一区域的账号身份决定，新记录不再保留轮换前的凭据。
  delete acct.prevRefreshToken;
  if (prev) {
    if (
      prev.lastState === "token_dead" ||
      (prev.lastState === "error" && /续期|登录验证|401/.test(prev.lastMsg || ""))
    ) {
      const signed = prev.lastOkDate === bjDateKey();
      acct.lastState = signed ? "already" : "new";
      acct.lastMsg = signed ? "今日已签" : "登录已更新，等待签到";
    }
    if (prev.banState === "token_dead") {
      acct.banState = "";
      acct.banCode = acct.banMsg = acct.banProbe = null;
    }
  }
  await saveIndexedAccount(env, acct);
  if (prev) await env.WB_KV.delete("login-needed:" + acct.id).catch(() => null);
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

async function handleLoginStart(request, env) {
  const body = await readBody(request);
  const accountId = String(body.accountId || "").trim();
  const target = accountId ? await getAccount(env, accountId) : null;
  if (accountId && !target) return json({ error: "原账号不存在，请刷新列表" }, 404);
  const region = regionOf(body.region || target?.region).key;
  if (target && regionOf(target.region).key !== region)
    return json({ error: "登录区域与原账号不一致" }, 409);
  const { state, authUrl } = await requestLoginState(region);
  await env.WB_KV.put(`login:${state}`, JSON.stringify({ ts: Date.now(), region, accountId }), {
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
  let box;
  try {
    box = JSON.parse(known);
  } catch {
    return json({ error: "登录信息无效，请重新获取二维码" }, 400);
  }
  const region = regionOf(box?.region).key;
  const accountId = String(box?.accountId || "");
  const r = await pollLoginToken(state, region);
  if (r.pending) return json({ status: "pending" });
  const rt = String(r.tokens.refreshToken ?? "").trim();
  if (!rt) return json({ error: "登录成功但服务端没返回 refreshToken" }, 502);
  const accessToken = r.tokens.accessToken;
  const info = await fetchSelfInfo(accessToken, region);
  const uid = String(uidFromToken(accessToken) || info?.uid || "").trim();
  const uin = String(info?.uin || "").trim();
  const identity = { uid, uin, region };
  let previous;
  try {
    previous = accountId ? await getAccount(env, accountId) : await findWbIdentity(env, identity);
  } catch (e) {
    return json({ error: e.message || "读取账号失败" }, 503);
  }
  if (accountId && (!previous || !sameWbIdentity(previous, identity))) {
    await env.WB_KV.delete(`login:${state}`).catch(() => null);
    return json(
      {
        error: previous
          ? "未能确认是同一账号，未覆盖任何记录。请使用原账号重新登录。"
          : "原账号已删除，请刷新列表",
      },
      previous ? 409 : 404
    );
  }
  let acct;
  try {
    acct = await persistAccount(env, {
      ...identity,
      accessToken,
      refreshToken: rt,
      accessExp:
        jwtExpSec(accessToken) ||
        (Number(r.tokens.expiresIn) > 0
          ? Math.floor(Date.now() / 1000) + Number(r.tokens.expiresIn)
          : 0),
      keepId: previous?.id || "",
      label: previous?.label || info?.nickname || "",
    });
  } catch (e) {
    return json({ error: e.message }, 503);
  }
  await env.WB_KV.delete(`login:${state}`).catch(() => null);
  return json({
    status: "ok",
    id: acct.id,
    label: acct.label,
    region: acct.region,
    reconnected: !!previous,
  });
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
    const pick = arr.find((x) => x && x.lastLogin === true) || (arr.length === 1 ? arr[0] : null);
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

export { sameWbIdentity, persistAccount, fetchSelfInfo, handleLoginPoll, handleLoginStart };
