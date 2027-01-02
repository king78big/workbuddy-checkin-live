import { randomId } from "../shared/encoding.js";
import { json, readBody } from "../shared/http.js";
import { getAccount, listAccounts, safePutAccount, saveIndexedAccount } from "./accounts.js";
import { refreshTokens } from "./client.js";
import { CLIENT_ID_IDE } from "./config.js";
import { jwtExp, jwtUid } from "./identity.js";
import { hostBase, nicknameFromJwt } from "./login.js";

async function handleImportToken(request, env) {
  const body = await readBody(request);
  const raw = body && (body.json !== void 0 ? body.json : body.text !== void 0 ? body.text : body);
  let items = [];
  if (typeof raw === "string") {
    const s = raw.trim();
    if (!s) return json({ error: "请粘入 refreshToken 或 .trae-auth.cn.json 内容" }, 400);
    try {
      const j = JSON.parse(s);
      items = Array.isArray(j) ? j : j.credentials || [j];
    } catch {
      // 裸 token 字符串：一段 refreshToken 直接当一条记录
      items = [{ refreshToken: s }];
    }
  } else if (Array.isArray(raw)) {
    items = raw;
  } else if (raw && typeof raw === "object") {
    items = raw.credentials || [raw];
  }
  if (!items.length) return json({ error: "没解析出任何账号" }, 400);

  const out = [];
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const rawIn = it.auth_raw && typeof it.auth_raw === "object" ? it.auth_raw : {};
    const devIn = rawIn.device && typeof rawIn.device === "object" ? rawIn.device : {};
    const authIn = rawIn.auth && typeof rawIn.auth === "object" ? rawIn.auth : {};
    const acctIn = rawIn.account && typeof rawIn.account === "object" ? rawIn.account : {};
    const rt = String(
      it.refreshToken || it.refresh_token || it.RefreshToken || authIn.refreshToken || ""
    ).trim();
    if (!rt) {
      out.push({ ok: false, error: "missing refreshToken" });
      continue;
    }
    const at = String(it.accessToken || it.access_token || authIn.accessToken || "").trim();
    const label =
      String(it.accountName || it.label || it.nickname || acctIn.username || "").trim() ||
      nicknameFromJwt(at) ||
      nicknameFromJwt(rt) ||
      "Trae-" + rt.slice(-4);
    const acct = {
      id: randomId(9),
      label: label.slice(0, 40),
      refreshToken: rt,
      accessToken: at,
      uid: String(it.uid || acctIn.userId || ""),
      // 没有设备私钥：refreshTokens() 会自动走 legacy 分支
      deviceId: String(it.deviceId || it.device_id || devIn.deviceId || ""),
      machineId: String(it.machineId || it.machine_id || devIn.machineId || ""),
      privateKeyPem: String(it.privateKeyPem || it.private_key_pem || devIn.privateKeyPem || ""),
      publicKeyPem: String(it.publicKeyPem || it.public_key_pem || devIn.publicKeyPem || ""),
      deviceName: String(devIn.deviceName || "PC"),
      deviceModel: String(devIn.deviceModel || ""),
      deviceBrand: String(devIn.deviceBrand || ""),
      deviceType: String(devIn.deviceType || "Windows"),
      osInfo: String(devIn.osInfo || "Windows"),
      osVersion: String(devIn.osVersion || "10.0.19045"),
      // 实测这类 RT 属于 IDE_PC(ono9krqynydwx5)，写进账号里让刷新优先用它
      clientId: String(it.clientId || devIn.clientId || CLIENT_ID_IDE),
      platformCode: String(it.platformCode || devIn.platformCode || "IDE_PC"),
      source: "token",
      createdAt: Date.now(),
      lastState: "new",
      lastMsg: "导入令牌，尚未运行",
      cooldownUntil: 0,
    };
    const list = await listAccounts(env);
    // 同一条 RT 重复导入时直接复用，避免界面上出现两个同源账号
    let dup = null;
    for (const m of list) {
      const old = await getAccount(env, m.id).catch(() => null);
      if (old && String(old.refreshToken || "") === rt) {
        dup = old;
        break;
      }
    }
    if (dup) {
      out.push({ ok: true, id: dup.id, label: dup.label, dedup: true });
      continue;
    }
    try {
      await saveIndexedAccount(env, acct, { existingList: list });
      out.push({ ok: true, id: acct.id, label: acct.label, dedup: false });
    } catch (e) {
      out.push({ ok: false, error: e.message });
    }
  }
  const count = out.filter((x) => x.ok).length;
  return json({ ok: count > 0, count, results: out });
}

async function buildTraeTransferRecord(env, a) {
  let accessToken = String(a.accessToken || "");
  let refreshToken = String(a.refreshToken || "");
  let expSec = jwtExp(accessToken) || Number(a.accessExp || 0) || 0;
  let refreshErr = "";
  const usable = !!accessToken && (!expSec || expSec * 1e3 - Date.now() > 6e4);
  if (!usable) {
    // 插件 transfer 格式要求顶层带 access_token，没有就用刷新令牌现换一次，
    // 换出来的新 refreshToken 必须落库（上游会轮换），否则下次刷新就失效了。
    try {
      const t = await refreshTokens(a);
      accessToken = String(t.accessToken || "");
      refreshToken = String(t.refreshToken || refreshToken);
      expSec = jwtExp(accessToken) || Number(a.accessExp || 0) || 0;
      a.refreshToken = refreshToken;
      a.accessToken = accessToken;
      a.accessExp = expSec;
      a.tokenRefreshedAt = Date.now();
      await safePutAccount(env, a);
    } catch (e) {
      refreshErr = String((e && e.message) || e);
    }
  }
  const host = hostBase(a.host || a.domain || "https://api.trae.cn");
  const isIntl =
    /trae\.ai$/i.test(host.replace(/^https?:\/\//i, "").replace(/\/.*$/, "")) ||
    /trae\.ai[:/]/i.test(host);
  const userRegion = isIntl ? "SG" : "CN";
  const edition = isIntl ? "sg" : "cn";
  const uid = String(a.uid || jwtUid(accessToken) || "");
  const nick = String(a.label || nicknameFromJwt(accessToken) || "")
    .trim()
    .slice(0, 40);
  const refExpSec = jwtExp(refreshToken);
  const rec = {
    access_token: accessToken,
  };
  if (refreshToken) rec.refresh_token = refreshToken;
  if (uid) rec.uid = uid;
  if (nick) rec.nickname = nick;
  rec.domain = host;
  if (expSec > 0) rec.expiresAt = expSec * 1e3;
  if (refExpSec > 0) rec.refreshExpiresAt = refExpSec * 1e3;
  // auth_raw 与 dsh-connect-trae 插件导出的写回文档同形：auth 里的时间为秒。
  // device 块是本站额外保留的设备凭证（插件只认 auth/account），
  // 让导出的文件再导回本站时不会丢掉设备签名能力。
  rec.auth_raw = {
    // 插件导入按 auth_raw.userRegion（顶层）判区，故顶层也带一份
    userRegion,
    auth: {
      accessToken,
      refreshToken,
      expiresAt: expSec,
      ...(refExpSec > 0 ? { refreshExpiresAt: refExpSec } : {}),
      host,
      userRegion,
    },
    account: {
      userId: uid,
      ...(nick ? { username: nick } : {}),
      ...(nick ? { accountName: nick } : {}),
      edition,
    },
  };
  const dev = {
    deviceId: a.deviceId || "",
    machineId: a.machineId || "",
    privateKeyPem: a.privateKeyPem || "",
    publicKeyPem: a.publicKeyPem || "",
    deviceName: a.deviceName || "",
    deviceModel: a.deviceModel || "",
    deviceBrand: a.deviceBrand || "",
    deviceType: a.deviceType || "",
    osInfo: a.osInfo || "",
    osVersion: a.osVersion || "",
    clientId: a.clientId || "",
    platformCode: a.platformCode || "",
  };
  const hasDev = Object.keys(dev).some(function (k) {
    return !!dev[k];
  });
  if (hasDev) rec.auth_raw.device = dev;
  return { rec, refreshErr };
}

async function handleExportAccounts(request, env, onlyId) {
  const list = await listAccounts(env);
  const out = [];
  const meta = [];
  for (const meta0 of list) {
    if (onlyId && String(meta0.id) !== String(onlyId)) continue;
    const a = await getAccount(env, meta0.id);
    if (!a) continue;
    // 导出成 dsh-connect-trae 插件的 transfer 格式：后端给裸记录数组 + 对齐用的 meta，
    // 前端只把记录数组序列化，文件就是插件 parseTransferFile 能直接吃的裸 JSON 数组。
    // 与 WorkBuddy 侧一致：expiresAt 一族按毫秒；auth_raw.auth 里的同名项按秒。
    const built = await buildTraeTransferRecord(env, a);
    out.push(built.rec);
    const m = {
      id: a.id,
      label: built.rec.nickname || a.label || "",
      region: built.rec.auth_raw.auth.userRegion,
    };
    if (built.refreshErr) {
      m.error =
        (a.label || a.id) +
        "：换取 access_token 失败（" +
        built.refreshErr.slice(0, 160) +
        "），该条导入时会被跳过";
    }
    meta.push(m);
  }
  return json({
    platform: "trae",
    count: out.length,
    exportedAt: Date.now(),
    format: "trae-transfer",
    accounts: out,
    meta,
  });
}
export { handleExportAccounts, handleImportToken };
