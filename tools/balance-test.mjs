import assert from "node:assert/strict";
import { test } from "node:test";
import { balancesOf } from "../src/server/services/balance.js";
import { DAY_MS, dueEntries } from "../src/shared/expiry.js";

const NOW = Date.parse("2027-01-02T00:00:00Z");
const at = (days) => NOW + days * DAY_MS;
const sec = (days) => at(days) / 1000;
const summary = "/billing/meter/get-user-resource-summary";
const free = "/billing/meter/get-user-resource-free-packages";
const paid = "/billing/meter/get-user-resource-paid-packages";
const activity = "/v2/billing/meter/checkin-activity-status";

// 让余额服务按正式流程逐个访问列表和探测接口。所有数据在本进程内生成。
async function snapshot(t, { trae = [], wb = [] }) {
  t.mock.method(Date, "now", () => NOW);
  const network = t.mock.method(globalThis, "fetch", () => assert.fail("禁止外部网络请求"));
  const data = { trae, wb };
  const SELF = {
    async fetch(request) {
      const url = new URL(request.url);
      assert.equal(url.origin, "https://self.internal");
      assert.equal(request.method, "GET");
      assert.equal(request.redirect, "manual");
      const [, key, , action] = url.pathname.split("/");
      const list = data[key];
      if (action === "list") return Response.json({ accounts: list.map(({ id }) => ({ id, label: id })) });
      assert.equal(action, "probe");
      const row = list.find((a) => a.id === url.searchParams.get("id"));
      if (row.fail) return new Response(null, { status: 503 });
      return Response.json({ accounts: [row] });
    },
  };
  const result = await balancesOf({ SELF });
  assert.equal(result.at, NOW);
  assert.equal(network.mock.callCount(), 0);
  return result.platforms;
}

function entitlement(exp, limit, used = 0, fallback) {
  return {
    display_desc: "签到积分",
    expire_time: exp,
    entitlement_base_info: { quota: { credits_limit: limit }, end_time: fallback },
    usage: { credits_amount: used },
  };
}
function resource(id, exp, precise, extra = {}) {
  return {
    ResourceId: id,
    PackageName: "每日积分",
    PackageCode: "daily",
    AccountId: "example",
    DeductionEndTime: exp,
    CycleCapacityRemainPrecise: precise,
    ...extra,
  };
}
function workBuddy(id, total, gifts = [], purchases = []) {
  return {
    id,
    calls: {
      [summary]: { data: { TotalCredits: total } },
      [free]: { data: { Accounts: gifts } },
      [paid]: { data: { Accounts: purchases } },
      [activity]: { data: { end_time: at(1), activity_name: "活动日期不能作为积分日期" } },
    },
  };
}

test("Trae 统一秒和毫秒，仅合并同名且到期时刻相同的包，按一年边界区分长期余额", async (t) => {
  const list = [
    entitlement(at(1), 50, "34.9968"),
    entitlement(String(sec(4)), 0.1),
    entitlement(at(4), 0.2),
    entitlement(null, 5, 0, sec(365)),
    entitlement(at(365) + 1, 3),
    entitlement(null, 2),
    entitlement(sec(-1), 50),
    entitlement(at(0), 60),
    entitlement(sec(0.5), 20, 20),
    entitlement(at(0.25), 10, 11),
  ];
  const { trae } = await snapshot(t, {
    trae: [
      { id: "alpha", entitle: { data: { total_balance: "25.3032", user_entitlement_pack_list: list } } },
      { id: "beta", entitle: { usage_summary: { total_amount: 50, consumed_amount: 49.9968 } } },
    ],
  });
  const [row, other] = trae.rows;
  assert.equal(row.remain, 25.3032);
  assert.equal(other.remain, 0.0032);
  assert.equal(trae.total, 25.3064);
  assert.equal(row.expireAt, at(1));
  assert.equal(row.days, 1);
  assert.equal(row.lastExpireAt, at(365));
  assert.equal(row.lastDays, 365);
  assert.equal(row.longTerm, 5);
  assert.deepEqual(row.packs.map((p) => [p.exp, p.left, p.n]), [
    [at(1), 15.0032, 1], [at(4), 0.3, 2], [at(365), 5, 1], [at(365) + 1, 3, 1], [null, 2, 1],
  ]);
  assert.deepEqual(dueEntries(row, NOW, NOW).map((e) => e.until), [at(1), at(4)]);
});

test("WorkBuddy 合并两路资源，优先使用高精度数据，明确的零不会退回旧余额", async (t) => {
  const gifts = [
    resource("a", sec(1), "0", { CapacityRemain: 100 }),
    resource("b", sec(2), "", { CycleCapacityRemain: "2.5", CapacityRemain: 100 }),
    resource("c", at(2), "0.0032"),
    resource("d", sec(3), null, { CapacityRemain: 3 }),
    resource("e", at(4), " ", { CapacityRemain: 5 }),
    resource("f", at(400), "1.125"),
    resource("g", null, 1),
    resource("expired", sec(-1), 30),
    resource("spent", at(1), "", { CycleCapacityRemain: 2 }),
  ];
  const purchases = [
    resource("a", at(1), null, { CapacityRemain: 100 }),
    resource("b", at(2), "2.1234"),
    resource("d", at(3), 3),
    resource("spent", sec(1), "0"),
  ];
  const { wb } = await snapshot(t, { wb: [workBuddy("gamma", "12.2516", gifts, purchases)] });
  const [row] = wb.rows;
  assert.equal(wb.total, 12.2516);
  assert.equal(row.remain, 12.2516);
  assert.equal(row.expireAt, at(2));
  assert.equal(row.lastExpireAt, at(4));
  assert.equal(row.longTerm, 2.125);
  assert.deepEqual(row.packs.map((p) => [p.exp, p.left, p.n]), [
    [at(2), 2.1266, 2], [at(3), 3, 1], [at(4), 5, 1], [at(400), 1.125, 1], [null, 1, 1],
  ]);
});

test("签到活动截止日期不能充当积分到期日期，零余额和过期包均不参与提醒", async (t) => {
  const { trae, wb } = await snapshot(t, {
    trae: [{ id: "zero", entitle: { total_balance: 0, user_entitlement_pack_list: [entitlement(sec(1), 1)] } }],
    wb: [
      workBuddy("empty", 0, [resource("a", at(1), 7)]),
      workBuddy("summary-only", 15),
      workBuddy("expired", 3, [resource("b", at(0), 3)]),
      workBuddy("undated", 7, [resource("c", undefined, 7)]),
    ],
  });
  for (const row of [...trae.rows, ...wb.rows]) {
    assert.equal(row.expireAt, null);
    assert.equal(row.lastExpireAt, null);
    assert.equal(row.days, null);
    assert.equal(row.lastDays, null);
    assert.doesNotMatch(row.note, /活动/);
    assert.deepEqual(dueEntries(row, NOW, NOW), []);
  }
  assert.equal(trae.total, 0);
  assert.deepEqual(trae.rows[0].packs, []);
  assert.deepEqual(wb.rows[0].packs, []);
  assert.deepEqual(wb.rows[2].packs, []);
  assert.equal(wb.rows[3].longTerm, 7);
});

test("缺失、空白、错误的余额保持未知，异常账号不影响同平台其他账号", async (t) => {
  const { trae, wb } = await snapshot(t, {
    trae: [
      { id: "a", entitle: { total_balance: " ", user_entitlement_pack_list: {} } },
      { id: "b", fail: true },
    ],
    wb: [workBuddy("c", undefined, [resource("x", at(3), 1)]), workBuddy("d", "  "), workBuddy("e", false)],
  });
  assert.equal(trae.total, null);
  assert.equal(wb.total, null);
  for (const row of [...trae.rows, ...wb.rows]) assert.equal(row.remain, null);
  assert.match(trae.rows[1].err, /503/);
  assert.equal(wb.rows[0].expireAt, at(3));
  assert.equal(wb.rows[0].packs[0].left, 1);
});

test("临期边界使用毫秒原值，避免把刚过期和超过 15 天的包算进来", async (t) => {
  const { wb } = await snapshot(t, {
    wb: [workBuddy("delta", 3, [
      resource("a", NOW - 1, 1), resource("b", NOW + 1, 1),
      resource("c", at(15), 1), resource("d", at(15) + 1, 1),
    ])],
  });
  const [row] = wb.rows;
  assert.equal(row.days, 1 / DAY_MS);
  assert.equal(row.lastExpireAt, at(15) + 1);
  assert.deepEqual(dueEntries(row, NOW, NOW).map((e) => e.until), [NOW + 1, at(15)]);
});
