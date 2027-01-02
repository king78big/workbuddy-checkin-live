import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as Expiry from "../src/shared/expiry.js";
import { expiryLines } from "../src/server/notifications/report.js";

const { DAY_MS: day, collectDue, dueEntries } = Expiry;
const now = Date.parse("2027-01-01T18:00:00Z");
const snapshot = (...rows) => ({ at: now, platforms: { wb: { rows } } });

test("只计未来 15 天的实际余额，校正旧快照并优先采用准确的到期时间", () => {
  const row = {
    expireAt: now + day,
    packs: [
      { left: 0, days: 3 },
      { left: 1, exp: now - 1, days: 5 },
      { left: 2, exp: now + 15 * day + 1, days: 15 },
      { left: 3, exp: now, days: 1 },
      { left: 4, exp: 0, days: null },
      { left: 5, exp: (now + day) / 1000, days: 100 },
      { left: 0.09, exp: now + day * 15 },
      { left: 7, days: 0.25 },
    ],
  };
  const entries = dueEntries(row, now - day / 2, now);
  assert.deepEqual(entries.map(e => e.amount), [500, 9]);
  assert.equal(dueEntries({ ...row, remain: 0 }, now, now).length, 0);
  assert.equal(dueEntries({ remain: 3, days: 1 }, now - day / 2, now)[0].remaining, day / 2);
});

test("同名账号按 ID 分开，聚合包计数与余额分开累加，已删除账号自动过滤", () => {
  const pack = { left: 8.08, exp: now + day, name: "签到", n: 2 };
  const fixture = snapshot(
    { id: "1", label: "旧名", packs: [{ ...pack, exp: now + day * 3 }, pack] },
    { id: "2", label: "小禾", packs: [pack] },
    { id: "3", label: "已删除", packs: [pack] }
  );
  const active = { wb: { accounts: [{ id: "1", label: "小禾" }, { id: "2", label: "小禾" }] } };
  const result = collectDue(fixture, active, now);
  assert.equal(result.count, 6);
  assert.equal(result.cents, 2424);
  assert.equal(result.owners, 2);
  assert.equal(result.groups.length, 2);
  assert.equal(result.groups[0].label, "小禾");
  assert.deepEqual(result.groups[0].entries.map(e => e.remaining), [day, 3 * day]);
});

test("通知按北京时间逐笔列出，同一账号的多笔积分不提前到期", () => {
  const fixture = snapshot({ id: "1", label: "小禾", packs: [
    { left: 5, exp: now + day }, { left: 8.55, exp: now + 2 * day }, { left: 40, exp: now - day }
  ] });
  const lines = expiryLines(fixture, now).join("\n");
  assert.match(lines, /共 13\.55 积分/);
  assert.match(lines, /1月3日 5 分、1月4日 8\.55 分/);
});

test("时间线保留大列表和小数，账号名称作为文本渲染", () => {
  const script = (name) =>
    readFileSync(new URL("../src/client/scripts/" + name + ".js", import.meta.url), "utf8");
  const code = ["core", "time", "expiry"].map(script).join("\n;\n");
  const { expiryMarkup } = runInNewContext(code + "\n;({expiryMarkup})", { Expiry });
  const data = snapshot({ id: "1", label: "<b>测试</b>", packs: Array.from({ length: 20 }, (_, i) => ({
    name: "奖励", left: 0.01, exp: now + (i + 1) * 3600000,
  })) });
  const summary = collectDue(data, null, now);
  const collapsed = expiryMarkup(summary, true, false);
  assert.match(collapsed, /aria-expanded="false"/);
  assert.match(collapsed, /查看全部 20 个积分包/);
  assert.equal((collapsed.match(/class="due-step/g) || []).length, 6);
  const full = expiryMarkup(summary, false, true);
  assert.equal((full.match(/class="due-step/g) || []).length, 20);
  assert.match(full, /&lt;b&gt;测试&lt;\/b&gt;/);
  assert.match(full, /0\.01<small>/);
  assert.equal(expiryMarkup({ count: 0 }), "");
});
