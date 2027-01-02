import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import * as Expiry from "../src/shared/expiry.js";
import { snapshotHistory } from "../src/server/services/history.js";

const now = Date.parse("2027-01-02T00:00:00Z");
const today = "2027-01-02";
const accounts = ["a", "b", "c", "d"].map((id) => ({
  id,
  label: "测试 " + id,
  total: 9999,
  signedToday: true,
  lastCredit: 25,
}));
const partial = {
  at: now,
  platforms: {
    trae: { rows: [] },
    wb: {
      total: 9988,
      rows: [
        { id: "a", remain: 12.25 },
        { id: "b", remain: 0 },
        { id: "c", remain: 7777, needsLogin: true, err: "<html>拒绝</html>" },
        { id: "d", remain: null, needsLogin: true },
        { id: "deleted", remain: 1234 },
      ],
    },
  },
};

function dashboard() {
  const nodes = {};
  for (const id of ["balTop", "balMeta", "accountList", "balanceDialog", "balanceTitle", "balanceDetail"]) {
    nodes["#" + id] = {
      querySelector: () => null,
      innerHTML: "",
      replaceChildren() { this.innerHTML = ""; },
    };
  }
  const calls = [];
  const handlers = {};
  const dialog = nodes["#balanceDialog"];
  const detail = nodes["#balanceDetail"];
  dialog.open = false;
  dialog.showModal = () => { assert.equal(dialog.open, false); dialog.open = true; };
  dialog.addEventListener = (name, callback) => { handlers[name] = callback; };
  dialog.close = () => { dialog.open = false; handlers.close?.(); };
  const scope = {
    Expiry,
    Date: class extends Date { static now() { return now; } },
    document: {
      querySelector: (s) => nodes[s],
      addEventListener(name, fn) { handlers[name] = fn; },
    },
    setInterval() {},
    api: async () => null,
    renderExpiry() {},
    renderAccounts() { calls.push("render"); },
    MutationObserver: class {
      constructor(callback) { this.update = callback; }
      observe() {}
      disconnect() {}
    },
  };
  const code = ["core", "time", "trends", "balance"]
    .map((name) =>
      readFileSync(new URL("../src/client/scripts/" + name + ".js", import.meta.url), "utf8")
    )
    .join("\n;\n");
  runInNewContext(code, scope);
  scope.state.tok = "demo";
  scope.state.data = { trae: { accounts: [] }, wb: { accounts } };
  function open(key) {
    handlers.click({
      target: { closest: (selector) =>
        selector === "[data-account-detail]" ? { dataset: { accountDetail: key } } : null },
    });
  }
  return { scope, nodes, calls, dialog, detail, open };
}

test("两平台跨日回包只计入新的一天，筛选不改变总数，旧余额和续登状态单独标记", () => {
  const { scope, nodes } = dashboard();
  for (const id of ["statAll", "statGain", "statBan", "banCnt", "cntTrae", "cntWb"]) nodes["#" + id] = {};
  nodes["#statAll"].parentElement = { style: { setProperty() {} } };
  const list = nodes["#accountList"];
  list.addEventListener = () => {};
  list.contains = () => false;
  const code = ["status", "accounts"].map(name =>
    readFileSync(new URL("../src/client/scripts/" + name + ".js", import.meta.url), "utf8")
  ).join("\n;\n");
  runInNewContext(code, scope);
  scope.setAccounts("wb", {
    today, accounts: [{ id: "c", label: "<样例>", total: 50, lastOkDate: today, lastCredit: 25 }],
  });
  scope.setAccounts("trae", {
    today: "2027-01-01",
    accounts: [{ id: "c", label: "旧记录", lastOkDate: "2027-01-01", lastCredit: 500, hasKeys: true }],
  });
  scope.updateBalanceSnapshot(partial);
  assert.equal(nodes["#statAll"].textContent, "1 / 2");
  assert.equal(nodes["#statGain"].textContent, "+25");
  assert.match(list.innerHTML, /旧记录/);
  assert.match(list.innerHTML, /&lt;样例&gt;/);
  assert.match(list.innerHTML, /data-wb-reauth="c"/);
  assert.match(list.innerHTML, /上次记录/);
  assert.doesNotMatch(list.innerHTML, /<样例>|500|拒绝|7777/);
  scope.state.tab = "trae";
  scope.renderAccounts();
  assert.doesNotMatch(list.innerHTML, /样例|data-wb-reauth/);
  assert.equal(nodes["#statAll"].textContent, "1 / 2");
});

test("首页只显示两个平台汇总，缺失时只标小计，零余额也计入户数", () => {
  const { scope, nodes, dialog, detail } = dashboard();
  scope.updateBalanceSnapshot(partial);
  const top = nodes["#balTop"].innerHTML;
  assert.equal((top.match(/class="bal-chip"/g) || []).length, 2);
  assert.match(top, /12\.25/);
  assert.match(top, /2 户小计 · 缺 2 户/);
  assert.doesNotMatch(top, /9988|7777|9999|1234|拒绝|deleted|测试|<svg/);
  assert.equal(nodes["#balMeta"].textContent, "08:00");
  assert.equal(scope.state.balTotal.wb, null);
  assert.equal(scope.state.balRows.wb.c.remain, null);
  assert.equal(scope.state.balRows.wb.c.needsLogin, true);
  assert.equal(scope.state.balRows.wb.b.remain, 0);
  assert.equal(dialog.open, false);
  assert.equal(detail.innerHTML, "");
});

test("仅允许打开当前账号，按时序列出有效包，关闭后清空详情", () => {
  const { scope, nodes, dialog, detail, open } = dashboard();
  const snapshot = structuredClone(partial);
  snapshot.platforms.wb.rows[0].packs = [
    { name: "未知日期", left: 1.25 },
    { name: "次日", exp: (now + 864e5) / 1000, left: 6, n: 2 },
    { name: "<包名>", exp: now + 3600e3, left: 3 },
    { name: "估算", days: 4, left: 2 },
    { name: "已过期", exp: now, left: 111 },
    { name: "已用光", exp: now + 60000, left: 0 },
  ];
  scope.updateBalanceSnapshot(snapshot);
  open("wb|deleted");
  open("other|a");
  open("trae|a");
  assert.equal(dialog.open, false);
  open("wb|a");
  assert.equal(dialog.open, true);
  assert.equal(nodes["#balanceTitle"].textContent, "WorkBuddy · 测试 a");
  assert.match(detail.innerHTML, /<strong>12\.25<\/strong>/);
  assert.match(detail.innerHTML, /&lt;包名&gt;.*2027-01-02 09:00.*次日 × 2.*2027-01-03 08:00.*约 2027-01-06 08:00.*未标注/s);
  assert.doesNotMatch(detail.innerHTML, /测试 a|<包名>|已过期|已用光|9999|7777|1234/);
  dialog.close();
  assert.equal(detail.innerHTML, "");
  open("wb|b");
  assert.match(detail.innerHTML, /<strong>0<\/strong>/);
  assert.doesNotMatch(detail.innerHTML, /未知日期/);
  scope.state.data.wb = { accounts: [] };
  scope.updateBalanceSnapshot(snapshot);
  assert.equal(dialog.open, false);
});

test("漏行、普通失败和重新登录分别显示，打开的详情随实时余额刷新", () => {
  const { scope, nodes, detail, open } = dashboard();
  scope.updateBalanceSnapshot(partial);
  open("wb|c");
  assert.match(detail.innerHTML, /需重新登录/);
  assert.doesNotMatch(detail.innerHTML, /7777|拒绝/);
  const snapshot = structuredClone(partial);
  const rows = snapshot.platforms.wb.rows;
  rows.splice(2, 2, { id: "c", remain: 7777, err: "临时错误详情" });
  scope.updateBalanceSnapshot(snapshot);
  assert.match(nodes["#balTop"].innerHTML, /缺 2 户/);
  assert.match(detail.innerHTML, /查询失败/);
  assert.doesNotMatch(detail.innerHTML, /重新登录|临时错误详情|7777/);
  open("wb|d");
  assert.match(detail.innerHTML, /暂无数据/);
  rows.splice(2, 1, { id: "c", remain: 2 }, { id: "d", remain: 3 });
  scope.updateBalanceSnapshot(snapshot);
  assert.equal(scope.state.balTotal.wb, 17.25);
  assert.match(nodes["#balTop"].innerHTML, /4 户合计/);
  assert.match(detail.innerHTML, /<strong>3<\/strong>/);
});

test("余额或首选账号切换时推迟刷新正在改名的账号表", () => {
  const { scope, nodes, calls } = dashboard();
  const table = nodes["#accountList"];
  table.querySelector = () => ({});
  scope.state.tools = { priority: { enabled: true }, preferred: {} };
  const snapshot = { ...partial, preferred: { wb: "a" } };
  scope.updateBalanceSnapshot(snapshot);
  assert.equal(scope.state.tools.preferred.wb, "a");
  assert.deepEqual(calls, []);
  table.querySelector = () => null;
  table._balanceObserver.update();
  assert.deepEqual(calls, ["render"]);
  scope.updateBalanceSnapshot(snapshot);
  assert.deepEqual(calls, ["render"]);
});

test("两平台共用一张表，每次变更只重绘一次，同 ID 的详情互不影响", () => {
  const { scope, calls, nodes, open, detail } = dashboard();
  scope.state.data.trae.accounts = [{ id: "a", label: "Trae 示例" }];
  const snapshot = structuredClone(partial);
  snapshot.platforms.trae.rows = [{ id: "a", remain: 10 }];
  scope.updateBalanceSnapshot(snapshot);
  assert.deepEqual(calls, ["render"]);
  open("trae|a");
  assert.equal(nodes["#balanceTitle"].textContent, "Trae · Trae 示例");
  snapshot.platforms.trae.rows[0].remain = 5;
  scope.updateBalanceSnapshot(snapshot);
  assert.deepEqual(calls, ["render", "render"]);
  assert.match(detail.innerHTML, /<strong>5<\/strong>/);
  assert.doesNotMatch(detail.innerHTML, /12\.25/);
  assert.equal(scope.state.balRows.trae.a.remain, 5);
  assert.equal(scope.state.balRows.wb.a.remain, 12.25);
});

test("只画所选账号近七天记录，缺口不补零、不复制、不跨天连线", () => {
  const { scope, detail, open, dialog } = dashboard();
  scope.updateBalanceSnapshot(partial);
  scope.renderTrend({
    today,
    series: {
      wb: [
        { d: "2026-12-01", accs: [{ id: "c", bal: 5555 }] },
        { d: "2026-12-30", accs: [{ id: "c", bal: 88 }] },
        { d: "2026-12-31", accs: [{ id: "c", bal: null }, { id: "a", bal: 3333 }] },
        { d: "2027-01-01", accs: [{ id: "c", bal: 90 }] },
      ],
    },
  });
  assert.equal(dialog.open, false);
  assert.equal(detail.innerHTML, "");
  open("wb|c");
  assert.doesNotMatch(detail.innerHTML, /5555|3333|7777|9999|<polyline/);
  assert.match(detail.innerHTML, /2026-12-30 88 分，2027-01-01 90 分/);
  assert.match(detail.innerHTML, /<strong>—<\/strong>/);
  assert.match(scope.trendSparkBal([0, 4]), /<polyline/);
  assert.doesNotMatch(scope.trendSparkBal([0, null, 4]), /<polyline/);
  assert.doesNotMatch(scope.trendSparkBal([1, 2], ["2027-01-01", "2027-01-03"]), /<polyline/);
});

test("先看首页不取历史，点开明细再请求，切换账号复用数据", async () => {
  const { scope, open, dialog } = dashboard();
  const calls = [];
  scope.api = async (path) => {
    calls.push(path);
    return path === "/api/balance" ? partial : { series: { wb: [] } };
  };
  await scope.loadBal();
  await scope.loadTrend();
  assert.deepEqual(calls, ["/api/balance"]);
  open("wb|a");
  await scope.loadTrend();
  dialog.close();
  open("wb|b");
  await scope.loadTrend();
  assert.deepEqual(calls, ["/api/balance", "/api/history?days=7"]);
});

test("旧快照没有积分包时只显示最后一批的剩余时间，按快照采样时间校正天数", () => {
  const { scope, open, detail } = dashboard();
  const snapshot = structuredClone(partial);
  snapshot.at = now - 3600e3;
  Object.assign(snapshot.platforms.wb.rows[0], { days: 1, lastDays: 4 });
  scope.updateBalanceSnapshot(snapshot);
  open("wb|a");
  assert.match(detail.innerHTML, /最晚一批 · 剩 3天23时/);
});

test("刷新失败时清空当前余额，旧请求迟到不能覆盖最新结果", async () => {
  const { scope, nodes, open, detail } = dashboard();
  let resolveOld;
  scope.api = () => new Promise((resolve) => { resolveOld = resolve; });
  const first = scope.loadBal();
  scope.api = async () => partial;
  await scope.loadBal();
  resolveOld({ platforms: {} });
  await first;
  assert.equal(scope.state.balRows.wb.a.remain, 12.25);
  open("wb|a");
  scope.api = async () => { throw Error("离线"); };
  await scope.loadBal();
  assert.equal(scope.state.balRows.wb.a.remain, null);
  assert.equal(nodes["#balMeta"].textContent, "重试");
  assert.doesNotMatch(detail.innerHTML, /离线|12\.25/);
});

test("重新登录或强制刷新进行中，自动更新复用新请求，不再读缓存", async () => {
  const { scope, nodes } = dashboard();
  const requests = [];
  let resolveRequest;
  scope.api = (path) => {
    requests.push(path);
    return new Promise((resolve) => { resolveRequest = resolve; });
  };
  const forced = scope.loadBal(true);
  const scheduled = scope.loadBal();
  assert.deepEqual(requests, ["/api/balance?force=1"]);
  assert.equal(nodes["#balMeta"].textContent, "更新中…");
  resolveRequest(partial);
  await Promise.all([forced, scheduled]);
  assert.equal(nodes["#balMeta"].textContent, "08:00");
  assert.equal(scope.state.balRows.wb.a.remain, 12.25);
});

function history(t) {
  const storage = new Map();
  let clock = now;
  let active = accounts;
  let probes = {};
  t.mock.method(Date, "now", () => clock);
  const network = t.mock.method(globalThis, "fetch", () => assert.fail("禁止外部请求"));
  const env = {
    KV: { get: async (key) => storage.get(key), put: async (key, value) => storage.set(key, value) },
    SELF: {
      async fetch(req) {
        const url = new URL(req.url);
        assert.equal(url.origin, "https://self.internal");
        if (url.pathname === "/trae/api/list") return Response.json({ accounts: [] });
        if (url.pathname === "/wb/api/list") return Response.json({ accounts: active });
        assert.equal(url.pathname, "/wb/api/probe");
        const id = url.searchParams.get("id");
        const balance = probes[id];
        const row = {
          id,
          needsLogin: balance === "login",
          error: balance === "error" ? "临时错误" : null,
          calls: {
            "/billing/meter/get-user-resource-summary": {
              data: { TotalCredits: balance === "login" ? 7777 : balance },
            },
          },
        };
        return Response.json({ accounts: [row] });
      },
    },
  };
  return async (values, list = accounts) => {
    clock += 1000;
    probes = values;
    active = list;
    const result = await snapshotHistory(env, clock);
    assert.equal(network.mock.callCount(), 0);
    const saved = JSON.parse(storage.get("hist:log:wb"));
    assert.equal(saved.length, 1);
    assert.deepEqual(result.platforms.wb, saved[0]);
    return saved[0];
  };
}

test("缺失数据时不将小计或上次签到值写为当天总额，积分和签到统计仍独立记录", async (t) => {
  const take = history(t);
  const row = await take({ a: 12.25, b: 0, c: "login", d: "error" });
  assert.equal(row.bal, null);
  assert.equal(row.balanceCount, 2);
  assert.deepEqual(
    row.accs.map((a) => a.bal),
    [12.25, 0, null, null]
  );
  assert.equal(row.gain, 100);
  assert.equal(row.s, 4);
});

test("同日完整样本不会被部分失败覆盖，删除或替换账号后不能继承旧总额", async (t) => {
  const take = history(t);
  const full = await take({ a: 10, b: 0, c: 20, d: 30 });
  const retry = await take({ a: 5, b: 0, c: "login", d: "error" });
  assert.equal(retry.bal, 60);
  assert.equal(retry.balanceAt, full.balanceAt);
  assert.deepEqual(retry.accs, full.accs);
  const changed = await take({ a: 10 }, [...accounts.slice(0, 3), { id: "e" }]);
  assert.equal(changed.bal, null);
  assert.equal(changed.balanceCount, 1);
  const empty = await take({}, []);
  assert.equal(empty.bal, null);
  assert.deepEqual(empty.accs, []);
});
