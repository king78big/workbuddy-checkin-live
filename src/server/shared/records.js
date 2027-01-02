import { b64decode, b64encode, dec, enc } from "./encoding.js";

// 只对同一请求内同一对象的两次写入限速，避免把跨请求的账号资料留在内存里。
const accountWriteAt = new WeakMap();
async function saveAccountRecord(kv, key, acct, payload) {
  const wait = (accountWriteAt.get(acct) || 0) + 1050 - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  try {
    await kv.put(key, payload);
  } catch (e) {
    if (!/429|too many writes to the same key/i.test(String(e?.message))) throw e;
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await kv.put(key, payload);
  }
  accountWriteAt.set(acct, Date.now());
}
function unsavedCheckin(base) {
  return { ...base, state: "pending", saved: false, msg: "上游已签到，记录未保存，请稍后刷新" };
}
function renewalSaveError() {
  return Object.assign(new Error("续期凭据未能保存，请检查 KV 后重新登录"), { storage: true });
}
// 保持旧版 v1 密文格式。平台分别传入各自的绑定名和 HKDF 上下文。
function recordCodec(binding, purpose) {
  async function deriveKey(env, salt) {
    const raw = env[binding];
    if (!raw) throw new Error("缺少 MASTER_KEY");
    let master;
    try {
      master = b64decode(raw.trim());
    } catch {
      throw new Error("MASTER_KEY 不是合法 base64");
    }
    if (master.length !== 32) throw new Error("MASTER_KEY 必须是 32 字节（base64 后 44 字符）");
    const base = await crypto.subtle.importKey("raw", master, "HKDF", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt, info: enc.encode(purpose) },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function sealRecord(env, obj) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(env, salt);
    const ct = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      enc.encode(JSON.stringify(obj))
    );
    return JSON.stringify({ v: 1, s: b64encode(salt), i: b64encode(iv), d: b64encode(ct) });
  }

  async function openRecord(env, text) {
    const box = JSON.parse(text);
    if (box.v !== 1) throw new Error("不认识的记录版本");
    const key = await deriveKey(env, b64decode(box.s));
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64decode(box.i) },
      key,
      b64decode(box.d)
    );
    return JSON.parse(dec.decode(pt));
  }

  return { sealRecord, openRecord };
}
export { recordCodec, renewalSaveError, saveAccountRecord, unsavedCheckin };
