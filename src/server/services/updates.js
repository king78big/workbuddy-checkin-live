import { BUILD } from "checkin:dashboard";

import { uploadWorker } from "../../shared/deploy.js";

// 只提示更高版本。下载完成后还要校对 GitHub 返回的文件标识。
var UPDATE_REPO_FALLBACK = "king78big/workbuddy-checkin-live";
var UPDATE_BRANCH_FALLBACK = "main";
var UPDATE_CACHE_MS = 6e5;
var UPD_DEPLOYED_KEY = "upd:deployed";

function updRepo(env) {
  return String((env && env.UPDATE_REPO) || UPDATE_REPO_FALLBACK).trim();
}
function updBranch(env) {
  return String((env && env.UPDATE_BRANCH) || UPDATE_BRANCH_FALLBACK).trim();
}

// git 的 blob 哈希 = sha1("blob <字节数>\0" + 内容)。GitHub contents API 的 sha 正是它。
async function gitBlobSha(text) {
  const enc = new TextEncoder();
  const body = enc.encode(text);
  const head = enc.encode("blob " + body.length + "\0");
  const buf = new Uint8Array(head.length + body.length);
  buf.set(head, 0);
  buf.set(body, head.length);
  const d = await crypto.subtle.digest("SHA-1", buf);
  return Array.from(new Uint8Array(d))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function ghJson(url, env, timeout = 12e3) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const headers = {
      Accept: "application/vnd.github+json",
      "User-Agent": "workbuddy-checkin-worker",
    };
    // 公开仓库不强制要 token；带上 token 只是把限额从 60/小时 提到 5000/小时
    if (env && env.GH_PAT) headers.Authorization = `Bearer ${env.GH_PAT}`;
    const res = await fetch(url, { headers, signal: ctrl.signal, redirect: "manual" });
    const text = await res.text();
    let json3 = null;
    try {
      json3 = JSON.parse(text);
    } catch {}
    return { status: res.status, json: json3 };
  } finally {
    clearTimeout(timer);
  }
}

// 远端 worker.js 的 blob sha + 最近一次提交信息（提交信息只用来给横幅配一句说明）
async function remoteFile(env) {
  const repo = updRepo(env);
  const branch = updBranch(env);
  const f = await ghJson(
    `https://api.github.com/repos/${repo}/contents/worker.js?ref=${encodeURIComponent(branch)}`,
    env
  );
  if (f.status !== 200 || !f.json || !f.json.sha) {
    return { err: "GitHub 文件信息不可用 (HTTP " + f.status + ")" };
  }
  const sourceText =
    f.json.encoding === "base64" && f.json.content ? atob(f.json.content.replace(/\s/g, "")) : "";
  const out = {
    blob: String(f.json.sha),
    version: /var BUILD = "([^"]+)"/.exec(sourceText)?.[1] || "",
    size: Number(f.json.size) || 0,
    date: "",
    msg: "",
    url: String(f.json.html_url || ""),
  };
  const cm = await ghJson(
    `https://api.github.com/repos/${repo}/commits?sha=${encodeURIComponent(branch)}&path=worker.js&per_page=1`,
    env
  );
  if (cm.status === 200 && Array.isArray(cm.json) && cm.json.length) {
    const head = cm.json[0];
    out.date = String(head.commit?.author?.date || "");
    out.msg = String((head.commit?.message || "").split("\n")[0]).slice(0, 140);
    if (head.html_url) out.url = String(head.html_url);
  }
  return out;
}

async function deployedBlob(env) {
  if (env.KV) {
    try {
      const raw = await env.KV.get(UPD_DEPLOYED_KEY);
      if (raw) {
        const j = JSON.parse(raw);
        if (j && j.blob) return String(j.blob);
      }
    } catch {}
  }
  return "";
}

// 仅允许版本号上升，避免组件差异把当前站点降级。
function isNewBuild(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
  const parts = version.split(".").map(Number),
    current = BUILD.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (parts[i] !== current[i]) return parts[i] > current[i];
  return false;
}
// 结果写 KV 缓存，避免每次打开页面都打 GitHub。
async function checkUpdate(env, force) {
  const repo = updRepo(env);
  const branch = updBranch(env);
  const cacheKey = "upd:check:" + BUILD + ":" + repo + "@" + branch;
  if (env.KV && !force) {
    try {
      const raw = await env.KV.get(cacheKey);
      if (raw) {
        const c = JSON.parse(raw);
        if (c && c.at && Date.now() - c.at < UPDATE_CACHE_MS) return c;
      }
    } catch {}
  }
  const out = {
    at: Date.now(),
    repo,
    branch,
    localVersion: BUILD,
    localBlob: await deployedBlob(env),
    remoteBlob: "",
    remoteSize: 0,
    remoteDate: "",
    remoteMsg: "",
    remoteUrl: "",
    hasUpdate: false,
    reason: "",
    err: null,
  };
  try {
    const rf = await remoteFile(env);
    if (rf.err) {
      out.err = rf.err;
      return out;
    }
    out.remoteBlob = rf.blob;
    out.remoteSize = rf.size;
    out.remoteDate = rf.date;
    out.remoteMsg = rf.msg;
    out.remoteUrl = rf.url;
    out.remoteVersion = rf.version;
    out.hasUpdate = isNewBuild(rf.version) && out.localBlob !== rf.blob;
    out.reason = out.hasUpdate
      ? "可更新至 " + rf.version
      : rf.version
        ? "没有更高版本"
        : "未能确认远端版本";
  } catch (e) {
    out.err = String((e && e.message) || e).slice(0, 200);
  }
  if (env.KV) env.KV.put(cacheKey, JSON.stringify(out)).catch(() => null);
  return out;
}

// 仅在管理员确认后更新当前 Worker，使用独立的 Cloudflare 部署配置。
async function pullUpdate(env) {
  const repo = updRepo(env);
  const branch = updBranch(env);
  const token = String(env.CF_API_TOKEN || "");
  const account = String(env.CF_ACCOUNT_ID || "");
  const script = String(env.CF_SCRIPT_NAME || "workbuddy-checkin");
  if (!token || !account) {
    return { ok: false, error: "缺少 CF_API_TOKEN / CF_ACCOUNT_ID 绑定，无法自更新" };
  }
  const rf = await remoteFile(env);
  if (rf.err) return { ok: false, error: "查 GitHub 失败：" + rf.err };
  const rawUrl = `https://raw.githubusercontent.com/${repo}/${encodeURIComponent(branch)}/worker.js`;
  const r = await fetch(rawUrl, {
    headers: { "User-Agent": "workbuddy-checkin-worker" },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (r.status !== 200) {
    return { ok: false, error: "拉取 worker.js 失败 HTTP " + r.status };
  }
  const code = await r.text();
  if (!code || code.length < 10000 || !/var BUILD = "/.test(code)) {
    return { ok: false, error: "拉到的内容不像 worker.js（" + code.length + " 字节）" };
  }
  const blob = await gitBlobSha(code);
  const nextVersion = /var BUILD = "([^"]+)"/.exec(code)?.[1] || "";
  if (blob !== rf.blob || !isNewBuild(nextVersion))
    return { ok: false, error: "远端版本较旧或内容发生变化，已取消覆盖" };
  try {
    await uploadWorker({ account, script, token }, code);
  } catch (error) {
    return { ok: false, error: error.message || "部署失败" };
  }
  if (env.KV) {
    await env.KV.put(UPD_DEPLOYED_KEY, JSON.stringify({ blob, at: Date.now(), by: "one-click" })).catch(
      () => null
    );
    await env.KV.delete("upd:check:" + BUILD + ":" + repo + "@" + branch).catch(() => null);
  }
  return {
    ok: true,
    version: nextVersion,
    blob,
    bytes: new TextEncoder().encode(code).length,
    at: Date.now(),
  };
}
export { checkUpdate, pullUpdate };
