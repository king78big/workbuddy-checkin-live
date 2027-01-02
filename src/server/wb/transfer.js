import { json, readBody } from "../shared/http.js";
import { getAccount, listAccounts } from "./accounts.js";
import { jwtExpSec, refreshTokens } from "./client.js";
import { regionOf } from "./config.js";
import { fetchSelfInfo, persistAccount, sameWbIdentity } from "./login.js";
import { b64urlDecode, dec } from "../shared/encoding.js";

// 从 JWT 取任意声明：令牌导入的账号记录里可能没有 uid/昵称，
// 但 access_token 的 sub 就是 uid、nickname 就是账号昵称，导出时用它补齐。
function wbJwtClaim(token, key) {
  try {
    const seg = String(token || "").split(".")[1];
    if (!seg) return "";
    const o = JSON.parse(dec.decode(b64urlDecode(seg)));
    const v = o ? o[key] : "";
    return v === void 0 || v === null ? "" : String(v);
  } catch {
    return "";
  }
}
async function handleExportAccounts(request, env, onlyId) {
  const list = await listAccounts(env);
  const out = [];
  const meta = [];
  for (const meta0 of list) {
    if (onlyId && String(meta0.id) !== String(onlyId)) continue;
    const a = await getAccount(env, meta0.id);
    if (!a) continue;
    // 导出成 dsh-connect-workbuddy 插件的 transfer 格式（裸数组，每项一条凭据），
    // 让文件能直接在插件里“导入账号”，不必再走本站的令牌登录。
    // 契约：expiresAt 一族按毫秒；auth_raw.auth 里的同名项按秒（与桌面认证文件一致）。
    const reg = a.region === "intl" ? "intl" : "cn";
    const domain = reg === "intl" ? "www.workbuddy.ai" : "www.codebuddy.cn";
    const accTok = a.accessToken || "";
    const refTok = a.refreshToken || "";
    const expSec = Number(a.accessExp || 0) || jwtExpSec(accTok);
    const refExpSec = jwtExpSec(refTok);
    // 令牌登录导入的账号记录里常常没有存 uid/uin，导出前从 JWT 补齐，
    // 否则插件按 uid 去重会认不出是同一个号，导入后变成重复条目。
    const jwtUid = wbJwtClaim(accTok, "sub");
    const jwtNick = wbJwtClaim(accTok, "nickname");
    const uidOut = String(a.uid || jwtUid || "");
    const nickOut =
      a.label !== void 0 && a.label !== null && String(a.label) !== "" ? String(a.label) : jwtNick;
    const rec = {
      access_token: accTok,
    };
    if (refTok) rec.refresh_token = refTok;
    if (uidOut) rec.uid = uidOut;
    if (nickOut) rec.nickname = nickOut;
    if (domain) rec.domain = domain;
    if (expSec > 0) rec.expiresAt = expSec * 1e3;
    if (refExpSec > 0) rec.refreshExpiresAt = refExpSec * 1e3;
    rec.auth_raw = {
      auth: {
        accessToken: accTok,
        refreshToken: refTok,
        expiresAt: expSec,
        ...(refExpSec > 0 ? { refreshExpiresAt: refExpSec } : {}),
        domain,
      },
      account: {
        uid: uidOut,
        ...(nickOut ? { nickname: nickOut } : {}),
        ...(a.uin ? { uin: String(a.uin) } : {}),
      },
    };
    out.push(rec);
    meta.push({ id: a.id, label: nickOut || "", region: reg });
  }
  return json({
    platform: "wb",
    count: out.length,
    exportedAt: Date.now(),
    format: "workbuddy-transfer",
    accounts: out,
    meta,
  });
}
function normalizeTokenAccounts(raw) {
  const arr = Array.isArray(raw) ? raw : [raw];
  const out = [];
  for (const r of arr) {
    if (r == null) continue;
    if (typeof r === "string") {
      const t = r.trim();
      if (t.length > 40)
        out.push({ accessToken: t, refreshToken: "", uid: "", nickname: "", uin: "", expiresAt: 0 });
      continue;
    }
    if (typeof r !== "object") continue;
    const auth = r.auth_raw?.auth || r.auth || r;
    const acc = r.auth_raw?.account || r.account || r;
    const at = String(
      auth.access_token || auth.accessToken || r.access_token || r.accessToken || r.token || ""
    ).trim();
    const rt2 = String(
      auth.refresh_token || auth.refreshToken || r.refresh_token || r.refreshToken || ""
    ).trim();
    if (!at && !rt2) continue;
    // 只有当 at 短且也没有 rt 时才丢弃；
    // 否则会把\u201C只粘了 refresh_token\u201D的合法账号连同 rt 一起丢掉。
    if (at && at.length < 20 && !rt2) continue;
    out.push({
      accessToken: at,
      refreshToken: rt2,
      uid: String(acc.uid || r.uid || "").trim(),
      nickname: String(acc.nickname || r.nickname || "").trim(),
      uin: String(acc.uin || r.uin || "").trim(),
      domain: String(r.domain || auth.domain || "").toLowerCase(),
    });
  }
  const seen = new Set();
  return out.filter((a) => {
    // 仅过滤同一输入，不依据昵称或未经确认的 UID 合并。
    const k = a.refreshToken || a.accessToken;
    if (!k) return false;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * token 登录：直接粘贴 access_token / refresh_token 录入账号，不走扫码。
 * 先试着用 refresh 换一次（能换说明长期可用）；换不动但 access_token 未过期，按 token 模式录入。
 */
async function handleLoginToken(request, env) {
  const body = await readBody(request);
  let payload = body;
  if (typeof body.text === "string") {
    const txt = body.text.trim();
    if (!txt) return json({ error: "内容为空" }, 400);
    try {
      payload = JSON.parse(txt);
    } catch {
      // 多行输入按行拆；但不能拿逗号分隔 ——
      // JSON 里的\u201C,\u201D会把它切碎成碎片，碎片里的 access_token
      // 碰巧仍像 JWT（含 2 个点号），于是被当成合法账号写进库。
      const segs = txt
        .split(/[\r\n;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (segs.some((s) => /[{}[\]]/.test(s))) {
        return json({ error: "内容看起来是 JSON 但格式有误（如多余逗号），请检查后重试" }, 400);
      }
      payload = segs;
    }
  } else if (Array.isArray(body.accounts)) {
    payload = body.accounts;
  }
  const list = normalizeTokenAccounts(payload);
  if (!list.length) return json({ error: "没解析出账号（缺 access_token）" }, 400);
  const region = regionOf(body.region).key;
  const existing = await listAccounts(env);
  const existingFull = [];
  for (const m of existing) {
    const a = await getAccount(env, m.id);
    if (a) existingFull.push(a);
  }
  const results = [];
  for (const item of list) {
    const row = { uid: item.uid, nickname: item.nickname, ok: false, msg: "", id: null };
    let tokens = null;
    // 只向所属区域提交显式提供的续期凭据，不跨区重试。
    const issuer =
      wbJwtClaim(item.accessToken, "iss") || wbJwtClaim(item.refreshToken, "iss") || item.domain || "";
    const usedRegion = issuer.includes("workbuddy.ai")
      ? "intl"
      : issuer.includes("codebuddy.cn") || issuer.includes("copilot.tencent.com")
        ? "cn"
        : region;
    if (item.refreshToken) {
      try {
        tokens = await refreshTokens(item.refreshToken, usedRegion);
      } catch (error) {
        row.msg = error.fatal ? "续期不可用，请重新登录" : "暂时无法续期，请稍后重试";
      }
    }
    let authMode = "refresh";
    const accessToken = tokens ? tokens.accessToken : item.accessToken;
    const refreshToken = tokens?.refreshToken || "";
    // expiresIn 是 exp-iat（iat 比现在早 8 小时），不能直接 now+expiresIn，优先用 JWT 自己的 exp
    const accessExp = tokens
      ? jwtExpSec(tokens.accessToken) || Math.floor(Date.now() / 1e3) + (Number(tokens.expiresIn) || 0)
      : jwtExpSec(item.accessToken);
    if (!tokens) {
      if (!accessExp || accessExp <= Math.floor(Date.now() / 1e3)) {
        row.msg = row.msg || "access_token 已过期且 refresh_token 不可用";
        results.push(row);
        continue;
      }
      authMode = "token";
      row.msg = "access_token 可用，但无法自动续期（到期后需重新粘贴）";
    }
    const self = await fetchSelfInfo(accessToken, usedRegion);
    if (!tokens && !self?.uid) {
      row.msg = "未能向官方确认账号身份，请通过扫码登录";
      results.push(row);
      continue;
    }
    const uid = String(self?.uid || wbJwtClaim(accessToken, "sub") || "");
    const uin = String(self?.uin || "");
    const identity = { uid, uin, region: usedRegion };
    if (item.uid && uid && item.uid !== uid) {
      row.msg = "导入资料与官方账号不一致，已取消保存";
      results.push(row);
      continue;
    }
    const matches = existingFull.filter((a) => sameWbIdentity(a, identity));
    if (matches.length > 1) {
      row.msg = "找到多个同身份记录，请在对应账号旁点「重新登录」";
      results.push(row);
      continue;
    }
    const dup = matches[0];
    const nickname = dup?.label || item.nickname || self?.nickname || "";
    let acct;
    try {
      acct = await persistAccount(env, {
        refreshToken,
        label: nickname,
        accessToken,
        region: usedRegion,
        uid,
        uin,
        authMode,
        accessExp,
        keepId: dup ? dup.id : "",
      });
    } catch (e) {
      row.msg = e.message;
      results.push(row);
      continue;
    }
    if (acct.authMode === "refresh" && !tokens) row.msg = "已保留原账号的续期配置";
    row.ok = true;
    row.id = acct.id;
    row.label = acct.label;
    row.region = acct.region;
    row.dup = !!dup;
    if (dup) existingFull[existingFull.indexOf(dup)] = acct;
    else existingFull.push(acct);
    results.push(row);
  }
  const okCount = results.filter((r) => r.ok).length;
  const rootKv = env.ROOT_KV || env.KV || null;
  if (okCount && rootKv) await rootKv.delete("bal:cache").catch(() => null);
  return json({
    ok: okCount > 0,
    imported: okCount,
    total: results.length,
    results,
  });
}
export { handleExportAccounts, handleLoginToken };
