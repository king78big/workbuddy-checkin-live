import {
  b64encode,
  b64urlDecode,
  b64urlEncode,
  dec,
  enc,
  randomHex,
  randomId,
} from "../shared/encoding.js";
import { json, readBody } from "../shared/http.js";
import { openRecord, saveIndexedAccount, sealRecord } from "./accounts.js";
import { traeFetch } from "./client.js";
import {
  AUTHORIZE_BASE,
  CALLBACK_LOCAL,
  EP,
  LOGIN_LATEST,
  LOGIN_TTL,
  OAUTH_APP_ID,
  OAUTH_APP_VERSION,
  OAUTH_PLUGIN_VERSION,
  TRAE_LINE,
} from "./config.js";
import { ecdsaAlg } from "./identity.js";

const b64std = (buf) => b64encode(buf);
function toPem(der, label) {
  const b = b64std(der);
  const lines = b.match(/.{1,64}/g) || [];
  return `-----BEGIN ${label}-----
${lines.join("\n")}
-----END ${label}-----`;
}

async function genDeviceIdentity() {
  const kp = await crypto.subtle.generateKey(ecdsaAlg, true, ["sign", "verify"]);
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", kp.privateKey);
  const spki = await crypto.subtle.exportKey("spki", kp.publicKey);
  return {
    privateKeyPem: toPem(pkcs8, "PRIVATE KEY"),
    publicKeyPem: toPem(spki, "PUBLIC KEY"),
  };
}

function genDeviceId() {
  const a = crypto.getRandomValues(new Uint8Array(15));
  let s = String(1 + (a[0] % 9));
  for (let i = 1; i < 15; i++) s += String(a[i] % 10);
  return s;
}

async function pkcePair() {
  const verifier = randomHex(32);
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(verifier));
  return { verifier, challenge: b64urlEncode(digest) };
}

function qsQuote(v) {
  return encodeURIComponent(String(v)).replace(/%2F/g, "/");
}

function buildAuthorizeUrl(o) {
  const params = [
    ["login_version", "1"],
    ["auth_from", o.authFrom],
    ["login_channel", "native_ide"],
    ["plugin_version", OAUTH_PLUGIN_VERSION],
    ["auth_type", "local"],
    ["client_id", o.clientId],
    ["redirect", "0"],
    ["login_trace_id", o.trace],
    ["auth_callback_url", o.callback],
    ["machine_id", o.machineId],
    ["device_id", o.deviceId],
    ["x_device_id", o.deviceId],
    ["x_machine_id", o.machineId],
    ["x_device_brand", "PC"],
    ["x_device_type", "Windows"],
    ["x_os_version", "10.0.19045"],
    ["x_env", ""],
    ["x_app_version", OAUTH_APP_VERSION],
    ["x_app_type", "stable"],
    ["code_challenge", o.challenge],
    ["code_challenge_method", "S256"],
    ["channel_name", "common"],
  ];
  return AUTHORIZE_BASE + "/authorization?" + params.map(([k, v]) => k + "=" + qsQuote(v)).join("&");
}

function hostBase(h) {
  const s = String(h || "").trim();
  if (!s) return "https://api.trae.cn";
  if (/^https?:\/\//i.test(s)) return s.replace(/\/+$/, "");
  return "https://" + s.replace(/\/+$/, "");
}

function deepFind(obj, keys, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 6) return "";
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  for (const v of Object.values(obj)) {
    const r = deepFind(v, keys, depth + 1);
    if (r) return r;
  }
  return "";
}

const ACCESS_KEYS = ["AccessToken", "access_token", "token", "Jwt", "JWT"];
const REFRESH_KEYS = ["RefreshToken", "refresh_token"];
const NICK_KEYS = [
  "Nickname",
  "nickname",
  "NickName",
  "nick_name",
  "UserName",
  "userName",
  "user_name",
  "username",
  "ScreenName",
  "screen_name",
  "DisplayName",
  "displayName",
  "display_name",
  "Name",
  "name",
];
function pickNickname(obj, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 5) return "";
  for (const k of NICK_KEYS) {
    const v = obj[k];
    if (typeof v === "string") {
      const s = v.trim();
      if (s && s.length <= 32 && !/^(pc|windows|web|ide|trae|unknown)$/i.test(s)) return s;
    }
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") {
      const r = pickNickname(v, depth + 1);
      if (r) return r;
    }
  }
  return "";
}

function nicknameFromJwt(tok) {
  const parts = String(tok || "").split(".");
  if (parts.length < 3) return "";
  try {
    return pickNickname(JSON.parse(dec.decode(b64urlDecode(parts[1]))));
  } catch {
    return "";
  }
}

function describeExchangeErr(json3, text, status) {
  const err = json3?.ResponseMetadata?.Error || json3?.error || {};
  const code = err.Code ?? json3?.code;
  const msg =
    (err.Data && err.Data["__Message.error"]) ||
    err.Message ||
    json3?.message ||
    json3?.msg ||
    String(text || "").slice(0, 160);
  return `code=${code ?? "?"} ${msg} (HTTP ${status})`;
}

async function exchangeAuthCode({ authCode, verifier, device, clientId, platform, host }) {
  const dev = {
    DeviceID: String(device.deviceId || ""),
    MachineID: String(device.machineId || ""),
    PlatformCode: platform,
    DeviceType: "PC",
    DeviceName: "PC",
    DeviceModel: "",
    ClientVersion: OAUTH_APP_VERSION,
    DevicePublicKey: String(device.publicKeyPem || ""),
    DeviceBrand: "",
    DeviceCPU: "",
    OSInfo: "Windows",
    OSVersion: "10.0.19045",
  };
  const baseHeaders = {
    Accept: "*/*",
    "User-Agent": "Trae/" + OAUTH_APP_VERSION,
    "x-device-id": dev.DeviceID,
    "x-app-id": OAUTH_APP_ID,
    "x-platform-code": platform,
  };
  const variants = [
    {
      tag: "DeviceInfo",
      url: hostBase(host) + EP.exchange,
      headers: { ...baseHeaders, "x-cloudide-token": "" },
      body: {
        ClientID: clientId,
        AuthCode: authCode,
        CodeVerifier: verifier,
        DeviceInfo: dev,
        IDEVersion: OAUTH_APP_VERSION,
      },
    },
    {
      tag: "AuthCode",
      url: EP.exchangeLegacy,
      headers: baseHeaders,
      body: {
        ClientID: clientId,
        AuthCode: authCode,
        CodeVerifier: verifier,
        DeviceID: dev.DeviceID,
        PlatformCode: platform,
      },
    },
    {
      tag: "Code",
      url: EP.exchangeLegacy,
      headers: baseHeaders,
      body: {
        ClientID: clientId,
        Code: authCode,
        CodeVerifier: verifier,
        DeviceID: dev.DeviceID,
        PlatformCode: platform,
      },
    },
  ];
  const errors = [];
  for (const v of variants) {
    const {
      status,
      json: json3,
      text,
    } = await traeFetch(v.url, {
      method: "POST",
      headers: v.headers,
      body: JSON.stringify(v.body),
    });
    const refreshToken = deepFind(json3, REFRESH_KEYS);
    const accessToken = deepFind(json3, ACCESS_KEYS);
    if (refreshToken) {
      return {
        tokens: { refreshToken, accessToken },
        tag: v.tag,
        name: pickNickname(json3) || nicknameFromJwt(accessToken),
      };
    }
    if (accessToken) {
      errors.push(
        `${v.tag}: 响应只有 AccessToken，没有 RefreshToken（无法续期）${describeExchangeErr(json3, text, status)}`
      );
    } else {
      errors.push(`${v.tag}: ${describeExchangeErr(json3, text, status)}`);
    }
  }
  throw new Error("登录失败 → " + errors.join(" | "));
}

const loginKey = (trace) => `login:${trace}`;
async function putLoginSession(env, sess) {
  await env.TRAE_KV.put(loginKey(sess.trace), await sealRecord(env, sess), { expirationTtl: LOGIN_TTL });
  await env.TRAE_KV.put(LOGIN_LATEST, sess.trace, { expirationTtl: LOGIN_TTL });
}

async function getLoginSession(env, trace) {
  const raw = await env.TRAE_KV.get(loginKey(trace));
  if (!raw) return null;
  try {
    return await openRecord(env, raw);
  } catch {
    return null;
  }
}

async function saveScannedAccount(env, { label, refreshToken, device, clientId, platform }) {
  const rt = String(refreshToken || "").trim();
  if (!rt) throw new Error("登录响应里没有 refreshToken");
  const id = randomId(9);
  const acct = {
    id,
    label:
      String(label || "")
        .trim()
        .slice(0, 40) || `Trae-${String(device.deviceId || "").slice(-4)}`,
    refreshToken: rt,
    deviceId: String(device.deviceId || ""),
    machineId: String(device.machineId || ""),
    privateKeyPem: String(device.privateKeyPem || ""),
    publicKeyPem: String(device.publicKeyPem || ""),
    deviceName: "PC",
    deviceModel: "",
    deviceBrand: "",
    deviceType: "Windows",
    osInfo: "Windows",
    osVersion: "10.0.19045",
    clientId: String(clientId || ""),
    platformCode: String(platform || ""),
    source: "scan",
    createdAt: Date.now(),
    lastState: "new",
    lastMsg: "扫码登录，尚未运行",
    cooldownUntil: 0,
  };
  await saveIndexedAccount(env, acct);
  return acct;
}

function parseCallbackParams(url) {
  const q = url.searchParams;
  let authCode = "";
  const raw = q.get("authCodeInfo");
  if (raw) {
    try {
      authCode = String(JSON.parse(raw).AuthCode || "").trim();
    } catch {}
  }
  if (!authCode) authCode = String(q.get("code") || q.get("AuthCode") || "").trim();
  let refreshToken = "";
  for (const k of ["refreshToken", "refresh_token", "RefreshToken"]) {
    const v = String(q.get(k) || "")
      .trim()
      .replace(/^"+|"+$/g, "");
    if (v) {
      refreshToken = v;
      break;
    }
  }
  return {
    authCode,
    refreshToken,
    trace: String(q.get("loginTraceID") || q.get("login_trace_id") || q.get("state") || "").trim(),
    host: String(q.get("host") || "").trim(),
    name: String(q.get("name") || q.get("nickname") || q.get("userName") || "").trim(),
    uid: String(q.get("uid") || "").trim(),
    error: String(q.get("error") || "").trim(),
  };
}

async function completeLogin(env, sess, p) {
  if (sess.status === "ok") return { ok: true, label: sess.label, id: sess.accountId, repeat: true };
  let refreshToken = p.refreshToken;
  let via = "callback";
  let nick = p.name || nicknameFromJwt(p.refreshToken);
  if (!refreshToken) {
    if (!p.authCode) throw new Error("回调里既没有 AuthCode 也没有 refreshToken");
    const r = await exchangeAuthCode({
      authCode: p.authCode,
      verifier: sess.verifier,
      device: sess,
      clientId: sess.clientId,
      platform: sess.platform,
      host: p.host,
    });
    refreshToken = r.tokens.refreshToken;
    via = r.tag;
    nick = nick || r.name;
  }
  const label = String(nick || p.uid || "").trim() || `Trae-${String(sess.deviceId || "").slice(-4)}`;
  const acct = await saveScannedAccount(env, {
    label,
    refreshToken,
    device: sess,
    clientId: sess.clientId,
    platform: sess.platform,
  });
  sess.status = "ok";
  sess.label = acct.label;
  sess.accountId = acct.id;
  sess.via = via;
  sess.error = "";
  await putLoginSession(env, sess);
  return { ok: true, label: acct.label, id: acct.id, via };
}

function escHtml(s) {
  return String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]
  );
}

function oauthPage(title, detail, ok, label = "") {
  const payload = JSON.stringify({ type: "trae-login", ok: !!ok, label: String(label || "") }).replace(
    /</g,
    "\\u003c"
  );
  const color = ok ? "#0d8a61" : "#bf3529";
  const bg = ok ? "rgba(13,138,97,.10)" : "rgba(191,53,41,.10)";
  const icon = ok
    ? '<path d="M4.5 12.6l4.6 4.6L19.5 6.8"/>'
    : '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>';
  const html =
    '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escHtml(title) +
    '</title><style>*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:#eef1f5;color:#0c141d;padding:24px}.c{width:min(420px,92vw);background:#fff;border:1px solid rgba(15,23,42,.09);border-radius:18px;padding:28px;text-align:center;box-shadow:0 18px 44px -24px rgba(15,23,42,.35)}.m{width:52px;height:52px;margin:0 auto 16px;border-radius:16px;display:grid;place-items:center;background:' +
    bg +
    "}.m svg{width:26px;height:26px;fill:none;stroke:" +
    color +
    ';stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}h1{font-size:19px;margin:0 0 8px;letter-spacing:-.01em}p{margin:0;color:#5e6a78;font-size:13.5px;word-break:break-word}.tip{margin-top:18px;font-size:12px;color:#8b98a7}</style></head><body><div class="c"><div class="m"><svg viewBox="0 0 24 24">' +
    icon +
    "</svg></div><h1>" +
    escHtml(title) +
    "</h1><p>" +
    escHtml(detail) +
    '</p><div class="tip">' +
    (ok ? "窗口将自动关闭" : "可以关闭此窗口，回到控制台重试") +
    "</div></div><script>try{if(window.opener)window.opener.postMessage(" +
    payload +
    ",'*')}catch(e){}" +
    (ok ? "setTimeout(function(){try{window.close()}catch(e){}},1400);" : "") +
    "<\/script></body></html>";
  return new Response(html, {
    status: ok ? 200 : 400,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function handleLoginStart(request, env) {
  const callback = CALLBACK_LOCAL;
  const device = await genDeviceIdentity();
  const deviceId = genDeviceId();
  const machineId = randomHex(16);
  const { verifier, challenge } = await pkcePair();
  const trace = randomHex(8);
  const authUrl = buildAuthorizeUrl({
    authFrom: TRAE_LINE.authFrom,
    clientId: TRAE_LINE.clientId,
    trace,
    callback,
    deviceId,
    machineId,
    challenge,
  });
  const sess = {
    trace,
    line: "trae",
    verifier,
    callback,
    deviceId,
    machineId,
    privateKeyPem: device.privateKeyPem,
    publicKeyPem: device.publicKeyPem,
    clientId: TRAE_LINE.clientId,
    platform: TRAE_LINE.platform,
    status: "pending",
    createdAt: Date.now(),
  };
  await putLoginSession(env, sess);
  return json({
    ok: true,
    trace,
    authUrl,
    callback,
    deviceId,
    line: "trae",
    label: TRAE_LINE.label,
  });
}

async function handleOauthCallback(request, env) {
  const url = new URL(request.url);
  const p = parseCallbackParams(url);
  if (!p.authCode && !p.refreshToken && !p.error && !p.trace) {
    return new Response("ok", {
      headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
    });
  }
  if (p.error) return oauthPage("授权未完成", p.error, false);
  let trace = p.trace;
  if (!trace) trace = String((await env.TRAE_KV.get(LOGIN_LATEST)) || "");
  if (!trace) return oauthPage("登录会话丢失", "找不到对应的登录会话，请回到控制台重新发起", false);
  const sess = await getLoginSession(env, trace);
  if (!sess) return oauthPage("登录会话已过期", "二维码有效期 15 分钟，请回到控制台重新获取", false);
  try {
    const r = await completeLogin(env, sess, p);
    return oauthPage(
      r.repeat ? "这个二维码已经用过了" : "登录成功",
      `已保存为「${r.label}」`,
      true,
      r.label
    );
  } catch (e) {
    sess.status = "error";
    sess.error = e.message;
    await putLoginSession(env, sess);
    return oauthPage("登录未完成", e.message, false);
  }
}

async function handleLoginPoll(request, env) {
  const url = new URL(request.url);
  const trace = String(url.searchParams.get("trace") || "").trim();
  if (!trace) return json({ error: "缺少 trace" }, 400);
  const sess = await getLoginSession(env, trace);
  if (!sess) return json({ status: "expired" });
  return json({
    status: sess.status || "pending",
    label: sess.label || "",
    error: sess.error || "",
    accountId: sess.accountId || "",
    via: sess.via || "",
  });
}

async function handleLoginClaim(request, env) {
  const body = await readBody(request);
  const text = String(body.url || body.text || "").trim();
  if (!text) return json({ error: "请粘贴回调地址" }, 400);
  let u;
  try {
    u = new URL(text);
  } catch {
    try {
      const tail = text.startsWith("?") ? text : text.replace(/^[?/]+/, "");
      u = new URL("https://placeholder.local/" + tail);
    } catch {
      return json({ error: "这不像是回调地址" }, 400);
    }
  }
  const p = parseCallbackParams(u);
  if (!p.authCode && !p.refreshToken) {
    return json({ error: "地址里没找到 authCodeInfo / code，请复制完整地址（含 ? 之后的部分）" }, 400);
  }
  let trace = p.trace || String((await env.TRAE_KV.get(LOGIN_LATEST)) || "");
  if (!trace) return json({ error: "没有待完成的登录会话，请先点「添加账号」" }, 400);
  const sess = await getLoginSession(env, trace);
  if (!sess) return json({ error: "登录会话已过期，请重新发起" }, 400);
  try {
    const r = await completeLogin(env, sess, p);
    return json({ ok: true, label: r.label, id: r.id, via: r.via });
  } catch (e) {
    sess.status = "error";
    sess.error = e.message;
    await putLoginSession(env, sess);
    return json({ error: e.message }, 502);
  }
}
export {
  handleLoginClaim,
  handleLoginPoll,
  handleLoginStart,
  handleOauthCallback,
  hostBase,
  nicknameFromJwt,
};
