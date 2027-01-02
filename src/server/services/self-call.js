async function runPlatform(mod, env, force) {
  const target = new URL("/api/run" + (force ? "?force=1" : ""), "https://self.internal");
  const req = new Request(target.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Admin-Token": String(env.ADMIN_TOKEN || "") },
    body: "{}",
  });
  const res = await mod.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({ error: "HTTP " + res.status }));
  return data;
}

// 只有显式配置的部署地址可以接收内部请求。优先使用受绑定约束的 SELF。
function selfOrigin(env) {
  const configured = String(env.SELF_ORIGIN || "").trim();
  if (!configured) throw new Error("请绑定 SELF 或配置 SELF_ORIGIN");
  const url = new URL(configured);
  if (url.protocol !== "https:" && !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    throw new Error("SELF_ORIGIN 需要使用 HTTPS");
  }
  return url.origin;
}

async function selfCall(env, path, opts = {}) {
  const headers = { "Content-Type": "application/json" };
  // 快照使用定时任务口令，其余管理接口使用管理员口令。
  if (path === "/api/snapshot") {
    if (!env.CRON_SECRET) throw new Error("请先配置 CRON_SECRET");
    headers["X-Cron-Secret"] = String(env.CRON_SECRET);
  } else if (env.ADMIN_TOKEN) {
    headers["X-Admin-Token"] = String(env.ADMIN_TOKEN);
  }
  const method = opts.method || "POST";
  const init = { method, headers };
  if (method !== "GET" && method !== "HEAD") {
    init.body = opts.body === void 0 ? "{}" : opts.body;
  }
  const rel = String(path || "/");
  const relPath = rel.charAt(0) === "/" ? rel : "/" + rel;
  if (!/^\/(?:api|trae|wb)\//.test(relPath)) throw new Error("自调用路径错误");
  const service = env.SELF && typeof env.SELF.fetch === "function";
  const base = service ? "https://self.internal" : selfOrigin(env);
  const request = new Request(base + relPath, { ...init, redirect: "manual" });
  const response = service ? await env.SELF.fetch(request) : await fetch(request);
  if (!response.ok) return { error: "自调用失败 (HTTP " + response.status + ")" };
  return response.json().catch(() => ({ error: "自调用的响应格式异常" }));
}

async function platformAccounts(mod, e, rootEnv, prefix) {
  if (rootEnv && prefix) {
    try {
      const d = await selfCall(rootEnv, prefix + "/api/list", { method: "GET", body: null });
      if (Array.isArray(d.accounts)) return d.accounts;
    } catch {}
  }
  const req = new Request("https://hist.internal/api/list", {
    method: "GET",
    headers: { "X-Admin-Token": String(e.ADMIN_TOKEN || "") },
  });
  const res = await mod.fetch(req, e, { waitUntil: () => {} });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(data.accounts)) throw new Error("读取账号列表失败");
  return data.accounts;
}
export { platformAccounts, runPlatform, selfCall };
