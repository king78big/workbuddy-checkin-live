// 用固定时间验证主行显示全部积分耗尽的时刻，秒、毫秒精度分别覆盖。
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as Expiry from "../src/shared/expiry.js";
const source = readFileSync(new URL("../src/client/scripts/time.js", import.meta.url), "utf8");
const now = Date.parse("2027-01-01T00:00:00.500Z");
const clock = class extends Date {
  static now() {
    return now;
  }
};
const { liveExpText, balExpText } = runInNewContext(source + "\n;({liveExpText, balExpText})", {
  Date: clock,
  Expiry,
});
const D = 864e5;
let fail = 0;
function eq(got, want, label) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(
    (ok ? "  ✓ " : "  ✗ ") +
      label +
      "  => " +
      JSON.stringify(got) +
      (ok ? "" : "  want " + JSON.stringify(want))
  );
}

console.log("1) 多批积分：9.39 分 17.5 天后到期，其余 1150 分 30 天后到期");
eq(
  liveExpText({ expireAt: now + 17.52 * D, lastExpireAt: now + 30.05 * D }),
  ["30天1时", ""],
  "主行取最晚一批"
);

console.log("2) 只有一批（WB 样例 60.31 分，30 天）");
eq(liveExpText({ expireAt: now + 30.05 * D, lastExpireAt: now + 30.05 * D }), ["30天1时", ""], "单批");

console.log("3) 最晚一批 3 天内 -> 红");
eq(liveExpText({ expireAt: now + 1 * D, lastExpireAt: now + 2.4 * D }), ["2天9时", " bad"], "紧急档");

console.log("4) 最晚一批 10 天 -> 黄");
eq(liveExpText({ expireAt: now + 1 * D, lastExpireAt: now + 10.2 * D }), ["10天4时", " warn"], "预警档");

console.log("5) 最晚一批已过期 -> 已过期");
eq(liveExpText({ expireAt: now - 2 * D, lastExpireAt: now - 1 * D }), ["已过期", " bad"], "全过期");

console.log("6) 最晚一批超过一年 -> 长期");
eq(liveExpText({ expireAt: now + 2 * D, lastExpireAt: now + 400 * D }), ["长期", ""], "长期");

console.log("7) 没有 lastExpireAt（老快照）退回 expireAt");
eq(liveExpText({ expireAt: now + 7.3 * D }), ["7天7时", " warn"], "兼容老数据");

console.log("8) 没有时间戳 -> null，交给 balExpText 兜底");
eq(liveExpText({}), null, "无时间戳");

console.log("9) 兜底：只有 lastDays 时主行也用 lastDays");
eq(balExpText({ days: 17.52, lastDays: 30.05 }), ["30天1时", ""], "兜底取 lastDays");

console.log("10) 兜底：只有 days 时照旧（12.4 天仍在 15 天预警档内）");
eq(balExpText({ days: 12.4 }), ["12天9时", " warn"], "只有 days");

console.log("11) 秒级时间戳也能认（上游有的给秒）");
eq(
  liveExpText({
    expireAt: Math.floor((now + 17.5 * D) / 1000),
    lastExpireAt: Math.floor((now + 30 * D) / 1000),
  }),
  ["29天23时", ""],
  "秒级时间戳"
);

console.log(fail ? "\n✗ 失败 " + fail + " 项" : "\n✓ 全部通过");
process.exit(fail ? 1 : 0);
