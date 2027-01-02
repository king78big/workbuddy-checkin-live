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
  for (const id of ["balList", "balTop", "balMeta", "trendGrid", "trendMeta", "list-wb", "list-trae"]) {
    nodes["#" + id] = { contains: () => false, querySelector: () => null, innerHTML: "" };
  }
  const calls = [];
  const scope = {
    Expiry,
    document: { querySelector: (s) => nodes[s], addEventListener() {} },
    setInterval() {},
    renderExpiry() {},
    renderWb() {
      calls.push("wb");
    },
    renderTrae() {
      calls.push("trae");
    },
    MutationObserver: class {
      constructor(callback) {
        this.update = callback;
      }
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
  return { scope, nodes, calls };
}

test("两户缺失时只标小计，零余额仍计为已查，重新登录仅传账号 ID", () => {
  const { scope, nodes } = dashboard();
  scope.updateBalanceSnapshot(partial);
  const top = nodes["#balTop"].innerHTML;
  const list = nodes["#balList"].innerHTML;
  assert.match(top, /12\.25/);
  assert.match(top, /2 户小计 · 缺 2 户/);
  assert.doesNotMatch(top + list, /9988|7777|9999|1234|拒绝|deleted/);
  assert.equal(scope.state.balTotal.wb, null);
  assert.equal(scope.state.balRows.wb.c.remain, null);
  assert.equal(scope.state.balRows.wb.c.needsLogin, true);
  assert.equal(scope.state.balRows.wb.b.remain, 0);
  assert.equal((list.match(/data-wb-reauth=/g) || []).length, 2);
  assert.match(list, /<button type="button" class="reauth-link" data-wb-reauth="c">重新登录<\/button>/);
  assert.doesNotMatch(list, /data-k="wb\|c" onclick|stopPropagation/);
});

test("接口漏行和普通失败不会提示登录，完整数据恢复后正常合计", () => {
  const { scope, nodes } = dashboard();
  const snapshot = structuredClone(partial);
  const rows = snapshot.platforms.wb.rows;
  rows.splice(2, 2, { id: "c", remain: 7777, err: "临时错误详情" });
  scope.updateBalanceSnapshot(snapshot);
  assert.match(nodes["#balTop"].innerHTML, /缺 2 户/);
  assert.match(nodes["#balList"].innerHTML, /查询失败/);
  assert.match(nodes["#balList"].innerHTML, /暂无数据/);
  assert.doesNotMatch(nodes["#balList"].innerHTML, /重新登录|临时错误详情|7777/);
  rows.splice(2, 1, { id: "c", remain: 2 }, { id: "d", remain: 3 });
  scope.updateBalanceSnapshot(snapshot);
  assert.equal(scope.state.balTotal.wb, 17.25);
  assert.match(nodes["#balTop"].innerHTML, /4 户合计/);
});

test("余额或首选账号切换时推迟刷新正在改名的账号表", () => {
  const { scope, nodes, calls } = dashboard();
  const wb = nodes["#list-wb"];
  wb.querySelector = () => ({});
  scope.state.tools = { priority: { enabled: true }, preferred: {} };
  const snapshot = { ...partial, preferred: { wb: "a" } };
  scope.updateBalanceSnapshot(snapshot);
  assert.equal(scope.state.tools.preferred.wb, "a");
  assert.deepEqual(calls, []);
  wb.querySelector = () => null;
  wb._balanceObserver.update();
  assert.deepEqual(calls, ["wb"]);
  scope.updateBalanceSnapshot(snapshot);
  assert.deepEqual(calls, ["wb"]);
});

test("只刷新余额发生变化的平台，两个平台相同 ID 互不影响", () => {
  const { scope, calls } = dashboard();
  scope.state.data.trae.accounts = [{ id: "a", label: "Trae 示例" }];
  const snapshot = structuredClone(partial);
  snapshot.platforms.trae.rows = [{ id: "a", remain: 10 }];
  scope.updateBalanceSnapshot(snapshot);
  assert.deepEqual(calls, ["trae", "wb"]);
  snapshot.platforms.trae.rows[0].remain = 5;
  scope.updateBalanceSnapshot(snapshot);
  assert.deepEqual(calls, ["trae", "wb", "trae"]);
  assert.equal(scope.state.balRows.trae.a.remain, 5);
  assert.equal(scope.state.balRows.wb.a.remain, 12.25);
});

test("趋势只将可用余额显示为当前值，历史缺口不补零、不复制、不跨天连线", () => {
  const { scope, nodes } = dashboard();
  scope.updateBalanceSnapshot(partial);
  scope.renderTrend({
    today,
    series: {
      wb: [
        { d: "2026-12-30", accs: [{ id: "c", bal: 88 }] },
        { d: "2026-12-31", accs: [{ id: "c", bal: null }] },
        { d: "2027-01-01", accs: [{ id: "c", bal: 90 }] },
      ],
    },
  });
  const trend = nodes["#trendGrid"].innerHTML;
  assert.doesNotMatch(trend, /7777|9999|>90<|>88<|<polyline/);
  assert.match(trend, /历史记录至 01-01/);
  assert.match(trend, /—<span class="u">需重新登录/);
  assert.match(trend, />0<span class="u">剩余积分/);
  assert.match(scope.trendSparkBal([0, 4]), /<polyline/);
  assert.doesNotMatch(scope.trendSparkBal([0, null, 4]), /<polyline/);
  assert.doesNotMatch(scope.trendSparkBal([1, 2], ["2027-01-01", "2027-01-03"]), /<polyline/);
});

test("刷新失败时清空当前余额，旧请求迟到不能覆盖最新结果", async () => {
  const { scope, nodes } = dashboard();
  let resolveOld;
  scope.api = () =>
    new Promise((resolve) => {
      resolveOld = resolve;
    });
  const first = scope.loadBal();
  scope.api = async () => partial;
  await scope.loadBal();
  resolveOld({ platforms: {} });
  await first;
  assert.equal(scope.state.balRows.wb.a.remain, 12.25);
  scope.api = async () => {
    throw Error("离线");
  };
  await scope.loadBal();
  assert.equal(scope.state.balRows.wb.a.remain, null);
  assert.equal(nodes["#balMeta"].textContent, "刷新失败 · 重试");
  assert.doesNotMatch(nodes["#balList"].innerHTML, /离线|12\.25/);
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
