import { kvFor } from "../shared/bindings.js";

var NOTIFY_TIMEOUT = 12e3;
var QQ_OPENID_HELPER = `#!/usr/bin/env node
/**
 * 取 QQ 机器人给你的 user_openid
 *
 * 用法： node openid-helper.mjs <AppID> <AppSecret>
 *
 * 原理：WebSocket 是客户端主动往外连，不需要域名、不需要备案。
 * 连上后用 intents(1<<25) 订阅「私聊 / 群里 @」事件，你给机器人发一条消息，
 * 脚本从事件里取出 author.user_openid 打印出来，然后自己退出。
 *
 * 只依赖 Node 18+（内置 fetch 和 WebSocket）。
 */
const [appId, secret] = process.argv.slice(2);

if (!appId || !secret) {
  console.error('用法: node openid-helper.mjs <AppID> <AppSecret>');
  process.exit(1);
}

const TOKEN_URL = 'https://bots.qq.com/app/getAppAccessToken';
const API = 'https://api.sgroup.qq.com';
const INTENTS_GROUP_AND_C2C = 1 << 25;

async function main() {
  console.log('1/3 换取 access_token…');
  const tr = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ appId, clientSecret: secret }),
  });
  const tj = await tr.json().catch(() => ({}));
  if (!tj.access_token) {
    console.error('\u2717 换取 token 失败：' + JSON.stringify(tj));
    console.error('  检查 AppID / AppSecret 是否正确。');
    process.exit(1);
  }

  console.log('2/3 获取 WebSocket 网关…');
  const gr = await fetch(API + '/gateway', {
    headers: { authorization: 'QQBot ' + tj.access_token },
  });
  const gj = await gr.json().catch(() => ({}));
  if (!gj.url) {
    console.error('\u2717 获取网关失败：' + JSON.stringify(gj));
    process.exit(1);
  }

  console.log('3/3 已连接，请现在用手机 QQ 给机器人发一条私聊消息…');
  console.log('    （60 秒内有效，收到后脚本会自己退出）');
  console.log('');

  const ws = new WebSocket(gj.url);
  let seq = null;
  let heartbeat = null;
  const timer = setTimeout(() => {
    console.error('\u2717 超时：60 秒内没收到消息。');
    console.error('  确认机器人已开通「私聊消息」权限，并且是直接私聊它。');
    cleanup(1);
  }, 60000);

  function cleanup(code) {
    clearTimeout(timer);
    if (heartbeat) clearInterval(heartbeat);
    try { ws.close(); } catch (e) {}
    setTimeout(() => process.exit(code), 80);
  }

  ws.onopen = () => console.log('   连接已建立，等待鉴权…');

  ws.onmessage = (ev) => {
    let p2;
    try { p2 = JSON.parse(ev.data); } catch (e) { return; }
    if (p2.s) seq = p2.s;

    if (p2.op === 10) {
      ws.send(JSON.stringify({
        op: 2,
        d: {
          token: 'QQBot ' + tj.access_token,
          intents: INTENTS_GROUP_AND_C2C,
          shard: [0, 1],
          properties: { $os: 'linux', $browser: 'node', $device: 'node' },
        },
      }));
      heartbeat = setInterval(() => {
        try { ws.send(JSON.stringify({ op: 1, d: seq })); } catch (e) {}
      }, 40000);
      return;
    }

    if (p2.op === 9) {
      console.error('\u2717 鉴权失败：intents 没权限。去 q.qq.com 确认机器人开通了「私聊消息」事件。');
      cleanup(1);
      return;
    }

    if (p2.op !== 0 || !p2.t) return;

    if (p2.t === 'READY') {
      console.log('   鉴权通过，正在等你发消息…');
      return;
    }

    const d = p2.d || {};
    const author = d.author || {};
    const oid = author.user_openid || author.member_openid || d.user_openid || '';
    if (oid) {
      console.log('');
      console.log('==============================================');
      console.log('\u2705 拿到了 OpenID：');
      console.log('');
      console.log('   ' + oid);
      console.log('');
      console.log('事件类型: ' + p2.t);
      console.log('==============================================');
      console.log('');
      console.log('把上面这串填进签到控制台 \u2192 通知 \u2192 QQ 机器人的「OpenID」，保存即可。');
      cleanup(0);
      return;
    }

    console.log('   收到事件 ' + p2.t + '，不是消息事件，继续等…');
  };

  ws.onerror = () => console.error('   连接异常，继续等待…');
}

main().catch((e) => {
  console.error('\u2717 ' + (e && e.message ? e.message : e));
  process.exit(1);
});
`;
var NOTIFY_KEY = "config";
function envNotifyDefaults(env) {
  const s = (k) => String(env?.[k] || "").trim();
  const cfg = {};
  if (s("TG_BOT_TOKEN") || s("TG_CHAT_ID")) {
    cfg.telegram = { enabled: true, token: s("TG_BOT_TOKEN"), chatId: s("TG_CHAT_ID") };
  }
  if (s("QQ_APP_ID") || s("QQ_OPENID")) {
    cfg.qq = {
      enabled: true,
      appId: s("QQ_APP_ID"),
      secret: s("QQ_APP_SECRET"),
      openid: s("QQ_OPENID"),
      sandbox: /^(1|true|yes)$/i.test(s("QQ_SANDBOX")),
    };
  }
  return cfg;
}

function nvB64(buf) {
  const b = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < b.length; i++) out += String.fromCharCode(b[i]);
  return btoa(out);
}

function nvUnb64(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function nvKey(env, salt) {
  const raw = String(env.MASTER_KEY || "").trim();
  if (!raw) throw new Error("缺少 MASTER_KEY");
  const master = nvUnb64(raw);
  if (master.length !== 32) throw new Error("MASTER_KEY 必须是 32 字节");
  const base = await crypto.subtle.importKey("raw", master, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info: new TextEncoder().encode("notify/v1/config") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function nvSeal(env, obj) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await nvKey(env, salt);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(obj))
  );
  return JSON.stringify({ v: 1, s: nvB64(salt), i: nvB64(iv), d: nvB64(ct) });
}

async function nvOpen(env, text) {
  const box = JSON.parse(text);
  const key = await nvKey(env, nvUnb64(box.s));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: nvUnb64(box.i) }, key, nvUnb64(box.d));
  return JSON.parse(new TextDecoder().decode(pt));
}

async function loadNotifyConfig(env) {
  try {
    const raw = await kvFor(env, "notify:").get(NOTIFY_KEY);
    if (raw) return await nvOpen(env, raw);
  } catch {}
  return envNotifyDefaults(env);
}

async function saveNotifyConfig(env, cfg) {
  await kvFor(env, "notify:").put(NOTIFY_KEY, await nvSeal(env, cfg));
}

async function notifyChannels(env) {
  const cfg = await loadNotifyConfig(env);
  const ch = {};
  const str = (v) => String(v || "").trim();
  const t = cfg.telegram || {};
  if (t.enabled !== false && str(t.token) && str(t.chatId)) {
    ch.telegram = { token: str(t.token), chatId: str(t.chatId) };
  }
  const q = cfg.qq || {};
  if (q.enabled !== false && str(q.appId) && str(q.secret) && str(q.openid)) {
    ch.qq = {
      appId: str(q.appId),
      secret: str(q.secret),
      openid: str(q.openid),
      sandbox: !!q.sandbox,
    };
  }
  return ch;
}

async function notifyConfigForUi(env) {
  const cfg = await loadNotifyConfig(env);
  const mask = (v) => (v ? "已配置 ·" + String(v).slice(-4) : "");
  const t = cfg.telegram || {};
  const q = cfg.qq || {};
  return {
    telegram: {
      enabled: t.enabled !== false,
      token: mask(t.token),
      chatId: t.chatId || "",
      tokenSet: !!t.token,
    },
    qq: {
      enabled: q.enabled !== false,
      appId: q.appId || "",
      secret: mask(q.secret),
      secretSet: !!q.secret,
      openid: q.openid || "",
      sandbox: !!q.sandbox,
    },
    fromEnv: !(await kvFor(env, "notify:").get(NOTIFY_KEY)),
  };
}

async function notifyFetch(url, { method = "POST", headers = {}, body, timeout = NOTIFY_TIMEOUT } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, {
      method,
      headers: { accept: "application/json", ...headers },
      body: body === void 0 ? void 0 : JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await r.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = {};
    }
    return { status: r.status, json: json, text };
  } finally {
    clearTimeout(timer);
  }
}

async function sendTelegram(cfg, text) {
  const r = await notifyFetch("https://api.telegram.org/bot" + cfg.token + "/sendMessage", {
    headers: { "content-type": "application/json" },
    body: { chat_id: cfg.chatId, text, disable_web_page_preview: true },
  });
  if (r.status >= 400 || r.json.ok === false) {
    throw new Error("Telegram HTTP " + r.status + "：" + (r.json.description || r.text.slice(0, 120)));
  }
}

var qqToken = null;
async function qqAccessToken(cfg) {
  if (qqToken && qqToken.appId === cfg.appId && qqToken.exp > Date.now()) return qqToken.token;
  const r = await notifyFetch("https://bots.qq.com/app/getAppAccessToken", {
    headers: { "content-type": "application/json" },
    body: { appId: cfg.appId, clientSecret: cfg.secret },
  });
  const token = r.json.access_token || r.json.accessToken;
  if (r.status >= 400 || !token) {
    throw new Error("QQ 换 access_token 失败 HTTP " + r.status + "：" + r.text.slice(0, 140));
  }
  const ttl = Number(r.json.expires_in || r.json.expiresIn || 7200);
  qqToken = { appId: cfg.appId, token, exp: Date.now() + Math.max(60, ttl - 120) * 1e3 };
  return token;
}

async function sendQQ(cfg, text) {
  const token = await qqAccessToken(cfg);
  const base = cfg.sandbox ? "https://sandbox.api.sgroup.qq.com" : "https://api.sgroup.qq.com";
  const r = await notifyFetch(base + "/v2/users/" + encodeURIComponent(cfg.openid) + "/messages", {
    headers: { "content-type": "application/json", authorization: "QQBot " + token },
    body: { content: text, msg_type: 0 },
  });
  if (r.status >= 400) {
    throw new Error("QQ 发送失败 HTTP " + r.status + "：" + (r.json.message || r.text.slice(0, 140)));
  }
}
export {
  QQ_OPENID_HELPER,
  loadNotifyConfig,
  notifyChannels,
  notifyConfigForUi,
  nvOpen,
  nvSeal,
  saveNotifyConfig,
  sendQQ,
  sendTelegram,
};
