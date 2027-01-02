function kvScope(kv, prefix) {
  const strip = (keys) => (keys || []).map((x) => ({ ...x, name: String(x.name).slice(prefix.length) }));
  return {
    async get(k, o) {
      return kv.get(prefix + k, o);
    },
    async put(k, v, o) {
      return kv.put(prefix + k, v, o);
    },
    async delete(k) {
      return kv.delete(prefix + k);
    },
    async list(o = {}) {
      const r = await kv.list({ ...o, prefix: prefix + (o.prefix || "") });
      return { ...r, keys: strip(r.keys) };
    },
  };
}

function missingKV(hint) {
  const boom = () => {
    throw new Error(hint);
  };
  return { get: boom, put: boom, delete: boom, list: boom };
}

function kvFor(env, prefix) {
  if (env.KV) return kvScope(env.KV, prefix);
  return missingKV("未绑定 KV：请给 Worker 添加一个 KV 命名空间，变量名填 KV");
}

function traeEnv(env) {
  return {
    TRAE_KV: kvFor(env, "trae:"),
    TRAE_MASTER_KEY: env.MASTER_KEY,
    ADMIN_TOKEN: env.ADMIN_TOKEN,
    CRON_SECRET: env.CRON_SECRET,
    ROOT_KV: env.KV || null,
  };
}

function wbEnv(env) {
  return {
    WB_KV: kvFor(env, "wb:"),
    WB_MASTER_KEY: env.MASTER_KEY,
    ADMIN_TOKEN: env.ADMIN_TOKEN,
    CRON_SECRET: env.CRON_SECRET,
    ROOT_KV: env.KV || null,
  };
}
export { kvFor, traeEnv, wbEnv };
