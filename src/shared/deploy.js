// 控制台与本地上传脚本共用。只提交已经打包好的模块，保留线上配置。
function scriptUrl(account, script) {
  if (!/^[A-Za-z0-9_-]+$/.test(account || "") || !/^[A-Za-z0-9_-]+$/.test(script || "")) {
    throw new Error("请检查 Cloudflare 账户 ID 和 Worker 名称");
  }
  return "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers/scripts/" + script;
}

function controlRequest(target, path, init = {}) {
  if (!target.token) throw new Error("缺少 Cloudflare API 令牌");
  return fetch(scriptUrl(target.account, target.script) + path, {
    ...init,
    headers: { Authorization: "Bearer " + target.token },
    redirect: "manual",
    signal: AbortSignal.timeout(30000),
  });
}

export async function uploadWorker(target, code) {
  if (!code || !/var BUILD = "\d+\.\d+\.\d+";/.test(code)) throw new Error("无法识别 worker.js 版本");
  const form = new FormData();
  const manifest = JSON.stringify({ main_module: "worker.js" });
  form.set("metadata", new Blob([manifest], { type: "application/json" }), "metadata.json");
  form.set("worker.js", new Blob([code], { type: "application/javascript+module" }), "worker.js");
  const response = await controlRequest(target, "/content", { method: "PUT", body: form });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success !== true) {
    throw new Error("Cloudflare 未确认部署成功 (HTTP " + response.status + ")");
  }
}

export async function readDeployedWorker(target) {
  const response = await controlRequest(target, "/content/v2");
  if (!response.ok) throw new Error("读取线上代码失败 (HTTP " + response.status + ")");
  if (!response.headers.get("content-type")?.includes("multipart")) return response.text();
  const entry = (await response.formData()).get("worker.js");
  if (!entry) throw new Error("目标 Worker 未包含单文件入口 worker.js");
  return typeof entry === "string" ? entry : entry.text();
}
