import { json, requireAdmin, requireCron } from "../shared/http.js";
import {
  acctKey,
  getAccount,
  handleList,
  handleRemove,
  handleRename,
  listAccounts,
  putAccount,
  saveIndex,
} from "./accounts.js";
import { handleProbe, handleRun } from "./checkin.js";
import { handleLoginClaim, handleLoginPoll, handleLoginStart, handleOauthCallback } from "./login.js";
import { handleBanCheck } from "./status.js";
import { handleExportAccounts, handleImportToken } from "./transfer.js";

const PAGE2 =
  '<!DOCTYPE html><meta charset="utf-8"><title>控制台</title><p>控制台在根路径 <a href="/">/</a>。</p>';
const __mod = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();
    try {
      if (path === "/" || path === "/index.html") {
        return new Response(PAGE2, {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
      if (path === "/cron") {
        const c = requireCron(request, env);
        if (!c.ok) return c.res;
        return handleRun(request, env, false, url.searchParams.get("id") || "");
      }
      if (path === "/oauth/callback" && method === "GET") return handleOauthCallback(request, env);
      if (path === "/oauth/probe" && (method === "GET" || method === "HEAD")) {
        return new Response("ok", {
          headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
        });
      }
      if (!path.startsWith("/api/")) return json({ error: "not found" }, 404);
      const a = requireAdmin(request, env);
      if (!a.ok) return a.res;
      if (path === "/api/login/start" && method === "POST") return handleLoginStart(request, env);
      if (path === "/api/login/poll" && method === "GET") return handleLoginPoll(request, env);
      if (path === "/api/login/claim" && method === "POST") return handleLoginClaim(request, env);
      if (path === "/api/list" && method === "GET") return handleList(request, env);
      if (path === "/api/probe" && method === "GET")
        return handleProbe(request, env, url.searchParams.get("id") || "");
      if (path === "/api/bancheck" && method === "POST")
        return handleBanCheck(request, env, url.searchParams.get("id") || "");
      if (path === "/api/accounts/remove" && method === "POST") return handleRemove(request, env);
      if (path === "/api/export" && method === "POST")
        return handleExportAccounts(request, env, url.searchParams.get("id") || "");
      if (path === "/api/rename" && method === "POST") return handleRename(request, env);
      if (path === "/api/import-token" && method === "POST") return handleImportToken(request, env);
      if (path === "/api/run" && method === "POST") {
        const force = url.searchParams.get("force") === "1";
        return handleRun(request, env, force, url.searchParams.get("id") || "");
      }
      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: e.message || String(e) }, 500);
    }
  },
};
const Trae = { fetch: __mod.fetch, getAccount, putAccount, acctKey, listAccounts, saveIndex };
export { Trae };
