import { json, readBody } from "../shared/http.js";
import { getAccount, listAccounts } from "./accounts.js";
import { jwtExpSec, refreshTokens } from "./client.js";
import { regionOf } from "./config.js";
import { fetchSelfInfo, persistAccount } from "./login.js";

function wbJwtExpSec(token) {
  try {
    const part = String(token || "").split(".")[1] || "";
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const j = JSON.parse(new TextDecoder().decode(bytes));
    let v = Number(j.exp || 0) || 0;
    if (v > 1e12) v = Math.floor(v / 1e3);
    return v;
  } catch {
    return 0;
  }
}
// 从 JWT 取任意声明：令牌导入的账号记录里可能没有 uid/昵称，
// 但 access_token 的 sub 就是 uid、nickname 就是账号昵称，导出时用它补齐。
function wbJwtClaim(token, key) {
  try {
    const seg = String(token || "").split(".")[1];
    if (!seg) return "";
    const pad = seg.replace(/-/g, "+").replace(/_/g, "/");
    const b64 = pad + "===".slice((pad.length + 3) % 4);
    const o = JSON.parse(atob(b64));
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
    const expSec = Number(a.accessExp || 0) || wbJwtExpSec(accTok);
    const refExpSec = wbJwtExpSec(refTok);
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
      expiresAt: Number(auth.expiresAt || r.expiresAt || 0) || 0,
    });
  }
  const seen = new Set();
  return out.filter((a) => {
    // 去重键：优先 uid，其次 access_token 末 24 位，再其次 refresh_token 末 24 位；
    // 三者都没有就丢弃，避免空键把后面所有账号误判成重复。
    let k = a.uid ? "u:" + a.uid : "";
    if (!k && a.accessToken) k = "a:" + a.accessToken.slice(-24);
    if (!k && a.refreshToken) k = "r:" + a.refreshToken.slice(-24);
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
  let region = regionOf(body.region).key;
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
    // 区域由 token 自身决定：先看 JWT 的 iss，再退回请求里带的 region。
    // 不做「失败就换区」的无脑回退——CN token 打国际版会被 APISIX 网关 401（纯文本），
    // 既浪费请求，又会用后一次的错误盖掉真实原因。只有明确是网关拒绝时才换区试一次。
    //
    // iss 解析必须放在 rtCandidates 判断之外：否则国际版 token 一旦没有 refresh_token
    // （或长度不足 40），primary 会永远停在默认的 cn，接着拿它去读账号信息、永久 token_dead。
    let primary = region;
    try {
      const rawTok = String(item.refreshToken || item.accessToken || "");
      const pj = rawTok.split(".");
      if (pj.length === 3) {
        const b64 = pj[1].replace(/-/g, "+").replace(/_/g, "/");
        const js = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
        const iss = String(js.iss || "");
        if (iss.includes("workbuddy.ai")) primary = "intl";
        else if (iss.includes("codebuddy.cn") || iss.includes("copilot.tencent.com")) primary = "cn";
      }
    } catch {}
    // 区域提前定下来：后面即使不走续期（authMode=token），也要用对的区域读账号信息。
    let usedRegion = primary;
    // 用户从浏览器复制出来的可能是 refresh_token，也可能只是 access_token。
    // 两种都拿来试一次续期：能刷新成功就升级成可自动续期的账号（authMode=refresh），
    // 只有都刷不动时才退成「手贴 access_token」的一次性模式。
    const rtCandidates = [item.refreshToken, item.accessToken].filter((x) => x && String(x).length > 40);
    for (const cand of rtCandidates) {
      try {
        tokens = await refreshTokens(cand, primary);
        usedRegion = primary;
        row.msg = "";
        break;
      } catch (e) {
        row.msg = String((e && e.message) || e);
        // 纯文本 401 + APISIX 才是网关拒绝（区域选错了），这时才换区重试一次
        const gwReject =
          /(HTTP 401|HTTP 403)/.test(row.msg) &&
          /APISIX|Authorization Required|not JSON|\u4E0D\u662F JSON/i.test(row.msg);
        if (gwReject) {
          const other = primary === "cn" ? "intl" : "cn";
          try {
            tokens = await refreshTokens(cand, other);
            usedRegion = other;
            row.msg = "";
            break;
          } catch (e2) {
            row.msg = String((e2 && e2.message) || e2);
          }
        }
      }
    }
    let authMode = "refresh";
    let accessToken = tokens ? tokens.accessToken : item.accessToken;
    let refreshToken = tokens ? tokens.refreshToken || item.refreshToken : item.refreshToken;
    // expiresIn 是 exp-iat（iat 比现在早 8 小时），不能直接 now+expiresIn，优先用 JWT 自己的 exp
    let accessExp = tokens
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
    const uid = item.uid || (self && self.uid) || "";
    const uin = item.uin || (self && self.uin) || "";
    let nickname = item.nickname || (self && self.nickname) || "";
    // 查重必须用「用户粘进来的原始 token」比对。
    // 因为 refresh 会轮换 refresh_token，用刷新后的新值去比，老账号必然匹配不上，
    // 结果同一份 token 导一次就多一个账号。这里同时比原始输入与历史值两套。
    const inputRt = String(item.refreshToken || "");
    const inputAt = String(item.accessToken || "");
    // 同一批里可能重复：existingFull 会在每次成功写入后追加，保证批内去重
    const dup = existingFull.find(
      (a) =>
        (uid && a.uid === uid) ||
        (inputRt && (a.refreshToken === inputRt || a.prevRefreshToken === inputRt)) ||
        (refreshToken && (a.refreshToken === refreshToken || a.prevRefreshToken === refreshToken)) ||
        (inputAt && a.accessToken && a.accessToken === inputAt) ||
        (accessToken && a.accessToken && a.accessToken === accessToken)
    );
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
        // 记下轮换前的旧值，下次导入同一份原始 token 时还能认出来
        prevRefreshToken: inputRt && inputRt !== refreshToken ? inputRt : "",
      });
    } catch (e) {
      row.msg = e.message;
      results.push(row);
      continue;
    }
    row.ok = true;
    row.id = acct.id;
    row.label = acct.label;
    row.region = acct.region;
    row.dup = !!dup;
    existingFull.push(acct);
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
