import { BUILD, PAGE } from "checkin:dashboard";
import { logPlatform } from "./console/events.js";
import { consoleApi } from "./console/management.js";
import {
  QQ_OPENID_HELPER,
  loadNotifyConfig,
  notifyChannels,
  notifyConfigForUi,
  saveNotifyConfig,
} from "./notifications/channels.js";
import { notifyRun } from "./notifications/report.js";
import { dashboardBalance, invalidateBalance } from "./services/balance-cache.js";
import { runAll } from "./services/checkin.js";
import { requestSnapshot, snapshotHistory } from "./services/history.js";
import { platformAccounts, selfCall } from "./services/self-call.js";
import { checkUpdate, pullUpdate } from "./services/updates.js";
import { traeEnv, wbEnv } from "./shared/bindings.js";
import { htmlResponse, json, repath, requireAdmin, requireCron } from "./shared/http.js";
import { HIST_KEEP_DAYS, HIST_LOG_PREFIX, bjDateKey } from "./shared/time.js";
import { Trae } from "./trae/routes.js";
import { WorkBuddy } from "./wb/routes.js";

const router = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();
    try {
      if (path === "/" || path === "/index.html") return htmlResponse(PAGE);
      if (path === "/cron") {
        const c = requireCron(request, env);
        if (!c.ok) return c.res;
        const cronRun = await runAll(env, false);
        ctx.waitUntil(snapshotHistory(env).catch(() => null));
        return json(cronRun);
      }
      if (path === "/oauth/callback" && method === "GET")
        return await Trae.fetch(request, traeEnv(env), ctx);
      if (path === "/oauth/probe") {
        return new Response("ok", {
          headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
        });
      }
      if (path === "/api/tools" || path === "/api/tools/logs")
        return await consoleApi(request, env, ctx, path);
      if (path === "/api/ping" && method === "GET") {
        const a = requireAdmin(request, env);
        return a.ok ? json({ ok: true }) : a.res;
      }
      if (path === "/api/run-all" && method === "POST") {
        const a = requireAdmin(request, env);
        if (!a.ok) return a.res;
        const force = url.searchParams.get("force") === "1";
        const allRun = await runAll(env, force);
        if (!allRun.skipped) await invalidateBalance(url);
        ctx.waitUntil(requestSnapshot(env));
        // 封禁检测不再随签到自动触发：它会对每个账号打一次上游试探，
        // 既慢又会拉高风控概率。改为只在用户点「检测封禁」时才跑。
        return json(allRun);
      }
      if (path === "/api/bancheck" && method === "POST") {
        const auth = requireAdmin(request, env);
        if (!auth.ok) return auth.res;
        const onlyId = url.searchParams.get("id") || "";
        const list = (await platformAccounts(WorkBuddy, wbEnv(env), env, "/wb")) || [];
        const targets = onlyId ? list.filter((x) => String((x && x.id) || "") === String(onlyId)) : list;
        const rows = await Promise.all(
          targets.map(async (m) => {
            const id = String((m && m.id) || "");
            if (!id) return null;
            try {
              const d = await selfCall(env, "/wb/api/bancheck?id=" + encodeURIComponent(id), {});
              const r = Array.isArray(d.results) && d.results.length ? d.results[0] : null;
              return r || { id, label: (m && m.label) || id, banState: "unknown", banMsg: "无结果" };
            } catch (err) {
              return {
                id,
                label: (m && m.label) || id,
                banState: "unknown",
                banMsg: String((err && err.message) || err).slice(0, 160),
              };
            }
          })
        );
        const out = rows.filter(Boolean);
        return json({
          at: new Date(Date.now() + 8 * 36e5).toISOString().replace("Z", " +08:00"),
          accounts: out.length,
          banned: out.filter((r) => r.banState === "banned").length,
          results: out,
        });
      }
      if (path === "/api/export" && method === "POST") {
        const auth = requireAdmin(request, env);
        if (!auth.ok) return auth.res;
        // 每个平台一次独立调用：导出要解密全部账号记录，放在同一 invocation 里
        // 会和签到一样撞上 50 次 subrequest 上限。
        const onlyId = url.searchParams.get("id") || "";
        const q = onlyId ? "?id=" + encodeURIComponent(onlyId) : "";
        const pick = async (prefix) => {
          try {
            const d = await selfCall(env, prefix + "/api/export" + q, {});
            return d && Array.isArray(d.accounts)
              ? d
              : {
                  platform: prefix.replace("/", ""),
                  count: 0,
                  accounts: [],
                  error: d && d.error ? String(d.error) : "",
                };
          } catch (e) {
            return {
              platform: prefix.replace("/", ""),
              count: 0,
              accounts: [],
              error: String((e && e.message) || e),
            };
          }
        };
        const [trae, wb] = await Promise.all([pick("/trae"), pick("/wb")]);
        const total = (trae.accounts || []).length + (wb.accounts || []).length;
        return json({
          ok: true,
          version: BUILD,
          exportedAt: Date.now(),
          exportedAtText: new Date(Date.now() + 8 * 36e5).toISOString().replace("T", " ").slice(0, 19),
          total,
          trae,
          wb,
        });
      }
      if (path === "/api/balance" && method === "GET") {
        const auth = requireAdmin(request, env);
        if (!auth.ok) return auth.res;
        return json(await dashboardBalance(env, url, ctx));
      }
      if (path === "/api/update/check" && method === "GET") {
        const auth = requireAdmin(request, env);
        if (!auth.ok) return auth.res;
        const force = url.searchParams.get("force") === "1";
        const r = await checkUpdate(env, force);
        return json(r);
      }
      if (path === "/api/update/pull" && method === "POST") {
        const auth = requireAdmin(request, env);
        if (!auth.ok) return auth.res;
        const r = await pullUpdate(env);
        return json(r, r.ok ? 200 : 500);
      }
      if (path === "/api/history" && method === "GET") {
        const auth = requireAdmin(request, env);
        if (!auth.ok) return auth.res;
        const want = Math.max(1, Math.min(HIST_KEEP_DAYS, Number(url.searchParams.get("days")) || 30));
        const series = {};
        for (const key of ["trae", "wb"]) {
          let log = [];
          const raw = env.KV ? await env.KV.get(HIST_LOG_PREFIX + key) : null;
          if (raw) {
            try {
              log = JSON.parse(raw) || [];
            } catch {
              log = [];
            }
          }
          if (!Array.isArray(log)) log = [];
          series[key] = log.slice(-want);
        }
        let notifyLast = null;
        const nRaw = env.KV ? await env.KV.get("notify:last") : null;
        if (nRaw) {
          try {
            notifyLast = JSON.parse(nRaw);
          } catch {
            notifyLast = null;
          }
        }
        return json({ today: bjDateKey(Date.now()), days: want, series, notify: notifyLast });
      }
      if (path === "/api/snapshot" && method === "POST") {
        const c = requireCron(request, env);
        if (!c.ok) return c.res;
        return json(await snapshotHistory(env));
      }
      if (path === "/qq/openid-helper.mjs" && method === "GET") {
        return new Response(QQ_OPENID_HELPER, {
          headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" },
        });
      }
      if (path === "/api/notify" && method === "GET") {
        const a = requireAdmin(request, env);
        if (!a.ok) return a.res;
        return json(await notifyConfigForUi(env));
      }
      if (path === "/api/notify" && method === "POST") {
        const a = requireAdmin(request, env);
        if (!a.ok) return a.res;
        const body = await request.json().catch(() => ({}));
        const prev = await loadNotifyConfig(env);
        const pick = (next, key, fallback) => {
          const v = String(next?.[key] ?? "").trim();
          return v || String(fallback?.[key] ?? "");
        };
        const tIn = body.telegram || {};
        const qIn = body.qq || {};
        const cfg = {
          telegram: {
            enabled: tIn.enabled !== false,
            token: pick(tIn, "token", prev.telegram),
            chatId: String(tIn.chatId ?? "").trim(),
          },
          qq: {
            enabled: qIn.enabled !== false,
            appId: String(qIn.appId ?? "").trim(),
            secret: pick(qIn, "secret", prev.qq),
            openid: String(qIn.openid ?? "").trim(),
            sandbox: !!qIn.sandbox,
          },
        };
        await saveNotifyConfig(env, cfg);
        const ch = await notifyChannels(env);
        return json({ ok: true, channels: Object.keys(ch) });
      }
      if (path === "/api/notify/test" && method === "POST") {
        const a = requireAdmin(request, env);
        if (!a.ok) return a.res;
        const ch = await notifyChannels(env);
        if (!Object.keys(ch).length) {
          return json({ error: "还没有配置通知渠道：先在页面里把 Telegram 或 QQ 机器人填好" }, 400);
        }
        const demo = {
          at: new Date(Date.now() + 8 * 36e5).toISOString().replace("Z", " +08:00"),
          trae: { results: [{ label: "示例账号", state: "checked", msg: "+50 积分" }] },
          wb: { results: [{ label: "示例主号", state: "skipped", msg: "今日已完成" }] },
        };
        const r = await notifyRun(env, demo);
        return json({ ...r, channels: Object.keys(ch) });
      }
      if (path === "/trae" || path === "/wb") return Response.redirect(url.origin + "/", 302);
      if (path.startsWith("/trae/") || path.startsWith("/wb/")) {
        const isTrae = path.startsWith("/trae/");
        const mod = isTrae ? Trae : WorkBuddy;
        const platformEnv = isTrae ? traeEnv(env) : wbEnv(env);
        const subpath = path.slice(isTrae ? 5 : 3) || "/";
        const response = await mod.fetch(repath(request, subpath), platformEnv, ctx);
        if (response.ok && !url.searchParams.has("id")) {
          if (method === "POST" && subpath === "/api/run") ctx.waitUntil(requestSnapshot(env));
          if ((method === "POST" && !subpath.endsWith("/export")) || subpath.endsWith("/login/poll")) {
            ctx.waitUntil(logPlatform(env, path, response.clone()).catch(() => null));
            if (method === "POST" && !subpath.endsWith("/bancheck")) await invalidateBalance(url);
          }
        }
        return response;
      }
      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: e.message || String(e) }, 500);
    }
  },
};
export { router };
