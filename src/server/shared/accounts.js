import { json, readBody } from "./http.js";
import { saveAccountRecord } from "./records.js";

const INDEX_KEY = "index:accounts";
const acctKey = (id) => `acct:${id}`;

// 只在模块级保存平台配置。KV 与密钥每次取自当前请求的 env。
function createAccountStore({
  binding,
  openRecord,
  sealRecord,
  defaultRegion,
  writeError = "putAccount failed:",
}) {
  async function getAccount(env, id) {
    const raw = await env[binding].get(acctKey(id));
    return raw ? openRecord(env, raw) : null;
  }

  async function putAccount(env, acct) {
    await saveAccountRecord(env[binding], acctKey(acct.id), acct, await sealRecord(env, acct));
  }

  // 签到成功但持久化失败时，由调用方通过 saved 字段单独报告。
  async function safePutAccount(env, acct) {
    try {
      await putAccount(env, acct);
      return true;
    } catch (e) {
      console.log(writeError, String(e?.message || e));
      return false;
    }
  }

  async function saveIndex(env, list) {
    await env[binding].put(INDEX_KEY, JSON.stringify(list));
    if (!env.ROOT_KV) return;
    // 增删账号后同时失效旧版余额缓存和当天的整批完成标记。
    await env.ROOT_KV.delete("bal:cache").catch(() => null);
    const today = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10);
    await env.ROOT_KV.delete("daydone:" + today).catch(() => null);
  }

  function indexEntry(id, acct) {
    return {
      id,
      label: acct?.label || id.slice(0, 8),
      ...(defaultRegion ? { region: acct?.region || defaultRegion } : {}),
      createdAt: acct?.createdAt || 0,
    };
  }

  async function listAccounts(env) {
    const kv = env[binding];
    const raw = await kv.get(INDEX_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];

    // 旧版可能写入重复项。保留第一份原始元数据，避免丢失平台扩展字段。
    const seen = new Set();
    const list = [];
    for (const entry of parsed) {
      if (!entry?.id || seen.has(entry.id)) continue;
      list.push(entry);
      seen.add(entry.id);
    }
    let changed = list.length !== parsed.length;

    // KV.list 单独计费。只在索引缺失或没有有效条目时扫描，扫描结果仅用于补全。
    if (!list.length) {
      const scan = await kv.list({ prefix: "acct:" }).catch(() => null);
      for (const key of scan?.keys || []) {
        const id = String(key.name || "").replace(/^acct:/, "");
        if (!id || seen.has(id)) continue;
        const acct = await getAccount(env, id).catch(() => null);
        list.push(indexEntry(id, acct));
        seen.add(id);
        changed = true;
      }
    }
    if (changed) await saveIndex(env, list).catch(() => null);
    return list;
  }

  async function saveIndexedAccount(env, acct, { existingList, rename = false } = {}) {
    // 先读索引，避免空索引自愈时扫到刚写入的账号。主记录写入成功后才更新索引。
    const list = existingList ?? (await listAccounts(env));
    const at = list.findIndex((item) => item.id === acct.id);
    if (rename && at < 0) throw Error("账号列表已变化，请刷新后重试");
    if (!(await safePutAccount(env, acct))) throw Error("账号未保存，请检查存储后重试");
    const next = list.slice();
    const meta = rename ? { label: acct.label } : indexEntry(acct.id, acct);
    if (at < 0) next.push(meta);
    else next[at] = { ...next[at], ...meta };
    try {
      await saveIndex(env, next);
    } catch {
      // 不回滚已保存的账号，避免覆盖刚完成轮换的凭据。
      throw Error("账号已保存，索引未同步，请刷新检查");
    }
  }

  async function handleRename(request, env) {
    const body = await readBody(request);
    const id = String(body.id ?? "").trim();
    const label = String(body.label ?? "")
      .trim()
      .slice(0, 40);
    if (!id) return json({ error: "缺少 id" }, 400);
    if (!label) return json({ error: "备注不能为空" }, 400);
    const acct = await getAccount(env, id);
    if (!acct) return json({ error: "账号不存在" }, 404);
    try {
      await saveIndexedAccount(env, { ...acct, label }, { rename: true });
      return json({ ok: true, id, label });
    } catch (e) {
      return json({ error: e.message }, 503);
    }
  }

  return {
    getAccount,
    handleRename,
    putAccount,
    safePutAccount,
    listAccounts,
    saveIndex,
    saveIndexedAccount,
  };
}

export { acctKey, createAccountStore };
