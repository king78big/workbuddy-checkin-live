import { notifyChannels, sendQQ, sendTelegram } from "./channels.js";
import { balancesOf } from "../services/balance.js";
import { EXPIRY_DAYS, collectDue } from "../../shared/expiry.js";

const PLATFORM_LABEL = { trae: "Trae", wb: "WorkBuddy" };

// 同一账号分批到期的积分按各自日期显示，避免将全部金额写到第一天。
function expiryLines(balances, now = Date.now()) {
  const { groups, cents } = collectDue(balances, null, now);
  if (!groups.length) return [];
  const lines = ["", `⏰ 未来 ${EXPIRY_DAYS} 天到期 · 共 ${cents / 100} 积分`];
  for (const group of groups.slice(0, 12)) {
    const parts = group.entries.slice(0, 6).map(({ until, amount, estimated }) => {
      const date = new Date(until + 8 * 36e5);
      const day = date.getUTCMonth() + 1 + "月" + date.getUTCDate() + "日";
      return (estimated ? "约 " : "") + day + " " + amount / 100 + " 分";
    });
    if (group.entries.length > 6) parts.push("另有 " + (group.entries.length - 6) + " 笔");
    lines.push(
      `   · ${PLATFORM_LABEL[group.platform]} ${group.label} · ${group.name} · ${parts.join("、")}`
    );
  }
  if (groups.length > 12) lines.push("   · 其余到期明细请查看控制台");
  return lines;
}

function tally(d) {
  const rs = Array.isArray(d?.results) ? d.results : [];
  let ok = 0,
    skip = 0,
    bad = 0;
  for (const r of rs) {
    if (r.state === "checked") ok++;
    else if (r.state === "skipped" || r.state === "already") skip++;
    else bad++;
  }
  return { ok, skip, bad, total: rs.length };
}

function formatReport(result, balances) {
  const lines = [];
  const at = String(result.at || "").replace(" +08:00", "");
  lines.push("📋 签到完成 · " + (at ? at.slice(5, 16) : ""));
  let anyBad = false;
  for (const key of ["trae", "wb"]) {
    const d = result[key];
    const name = PLATFORM_LABEL[key];
    if (!d) continue;
    if (d.error) {
      lines.push(`${name}  \u274C ${String(d.error).slice(0, 90)}`);
      anyBad = true;
      continue;
    }
    const t = tally(d);
    if (!t.total) {
      lines.push(`${name}  — 没有账号`);
      continue;
    }
    const mark = t.bad ? "⚠️" : "✅";
    if (t.bad) anyBad = true;
    const done = t.ok + t.skip;
    const extra = [];
    if (t.ok) extra.push(`新签 ${t.ok}`);
    if (t.skip) extra.push(`已签 ${t.skip}`);
    if (t.bad) extra.push(`失败 ${t.bad}`);
    const suffix = extra.length > 1 || t.skip || t.bad ? " \xB7 " + extra.join(" \xB7 ") : "";
    lines.push(`${name}  ${mark} ${done}/${t.total}${suffix}`);
    for (const r of (d.results || []).slice(0, 6)) {
      if (r.state === "checked" && r.msg)
        lines.push("   \xB7 " + r.label + " " + String(r.msg).slice(0, 60));
      else if (r.state !== "checked" && r.state !== "skipped" && r.msg) {
        lines.push("   \xB7 " + r.label + " " + String(r.msg).slice(0, 60));
      }
    }
    if ((d.results || []).length > 6) lines.push("   · …还有 " + (d.results.length - 6) + " 个");
  }
  if (anyBad) lines.push("", "需要处理的部分可以打开控制台看一眼。");
  lines.push(...expiryLines(balances));
  return lines.join("\n");
}

async function notifyRun(env, result) {
  const ch = await notifyChannels(env);
  if (!ch.telegram && !ch.qq) return { skipped: true };
  let bal = null;
  try {
    bal = await balancesOf(env);
  } catch (e) {
    bal = null;
  }
  const text = formatReport(result, bal);
  const jobs = [];
  if (ch.telegram)
    jobs.push(
      sendTelegram(ch.telegram, text).then(
        () => null,
        (e) => "Telegram：" + (e.message || e)
      )
    );
  if (ch.qq)
    jobs.push(
      sendQQ(ch.qq, text).then(
        () => null,
        (e) => "QQ：" + (e.message || e)
      )
    );
  const errors = (await Promise.all(jobs)).filter(Boolean);
  return errors.length ? { errors } : { ok: true, channels: Object.keys(ch) };
}
export { expiryLines, notifyRun, tally };
