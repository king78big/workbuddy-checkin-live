import { scheduledSlot } from "./console/settings.js";
import { requestSnapshot } from "./services/history.js";
import { runAll } from "./services/checkin.js";
import { router } from "./router.js";
import { dispatchGithub } from "./services/github.js";
import { json, requireAdmin } from "./shared/http.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/trigger-github") {
      const auth = requireAdmin(request, env);
      if (!auth.ok) return auth.res;
      const result = await dispatchGithub(env);
      return json({ at: new Date().toISOString(), result });
    }
    return router.fetch(request, env, ctx);
  },
  async scheduled(event, env, ctx) {
    const slot = await scheduledSlot(event, env);
    if (!slot) return;
    // 即便今日已完成，也要为趋势图补一份快照。
    ctx.waitUntil(
      (async () => {
        const result = await runAll(env, false);
        console.log("cron", result.skipped ? "snapshot only" : "check-in complete", result.at);
        await requestSnapshot(env);
      })()
    );
    if (slot === "start") {
      ctx.waitUntil(
        dispatchGithub(env)
          .then((r) => console.log("github:", r))
          .catch(() => console.warn("github: dispatch unavailable"))
      );
    }
  },
};
