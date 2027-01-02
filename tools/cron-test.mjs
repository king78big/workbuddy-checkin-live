import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

const entry = process.argv[2]
  ? pathToFileURL(process.argv[2])
  : new URL("../worker.js", import.meta.url);
const { default: worker } = await import(entry);

// 只模拟平台边界。定时入口、配置读写、快照路由和通知汇总均走发布版代码。
function fixture(t) {
  const db = new Map();
  const pending = [],
    calls = [],
    notices = [],
    dispatches = [],
    unexpected = [];
  const accounts = {
    trae: { id: "sample-a", lastCredit: 50 },
    wb: { id: "sample-b", lastCredit: 25 },
  };
  let now = Date.parse("2027-01-01T00:00:00+08:00");
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const endpoint = new URL(url);
    if (endpoint.hostname === "api.github.com" && endpoint.pathname.endsWith("/dispatches")) {
      dispatches.push(JSON.parse(options.body).ref);
      return new Response(null, { status: 204 });
    }
    if (endpoint.hostname === "api.telegram.org" && endpoint.pathname.endsWith("/sendMessage")) {
      notices.push(JSON.parse(options.body).text);
      return Response.json({ ok: true });
    }
    unexpected.push(endpoint.hostname);
    throw new Error("禁止外部访问");
  });
  t.after(() => assert.deepEqual(unexpected, []));
  const ctx = { waitUntil: (promise) => pending.push(promise) };
  const env = {
    ADMIN_TOKEN: "test",
    CRON_SECRET: "test-cron",
    MASTER_KEY: randomBytes(32).toString("base64"),
    GH_REPO: "example/offline",
    GH_WORKFLOW: "test.yml",
    GH_PAT: "fixture",
    GH_REF: "test",
    TG_BOT_TOKEN: "fixture",
    TG_CHAT_ID: "fixture",
    KV: {
      async get(key) {
        return db.get(key) ?? null;
      },
      async put(key, value) {
        db.set(key, value);
      },
      async delete(key) {
        db.delete(key);
      },
    },
    SELF: {
      async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === "/api/snapshot") return worker.fetch(request, env, ctx);
        const [, platform, , action] = url.pathname.split("/");
        const account = accounts[platform];
        if (account && (action === "list" || action === "probe"))
          return Response.json({ accounts: [account] });
        if (
          account &&
          action === "run" &&
          url.searchParams.get("id") === account.id &&
          !url.searchParams.has("force")
        ) {
          calls.push(platform);
          const day = new Date(now + 8 * 36e5).toISOString().slice(0, 10);
          let state = account.lastOkDate === day ? "skipped" : "checked";
          if (platform === "wb" && modes.empty) return Response.json({ results: [] });
          if (platform === "wb" && modes.fail) state = "error";
          account.lastState = state;
          account.lastRun = day + "T00:00:00";
          if (state === "checked") account.lastOkDate = day;
          if (platform === "wb" && modes.midnight) now += 6 * 60_000;
          return Response.json({ results: [{ id: account.id, state }] });
        }
        unexpected.push(url.pathname);
        throw new Error("未配置的自调用");
      },
    },
  };
  const modes = {};
  async function setSchedule(start, end) {
    const response = await worker.fetch(
      new Request("https://example.test/api/tools", {
        method: "POST",
        headers: { "X-Admin-Token": env.ADMIN_TOKEN, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "schedule", start, end }),
      }),
      env,
      ctx
    );
    assert.equal(response.status, 200);
  }
  async function tick(time) {
    now = Date.parse(time + ":00+08:00");
    await worker.scheduled({ scheduledTime: now }, env, ctx);
    while (pending.length) await Promise.all(pending.splice(0));
  }
  const history = (platform) => JSON.parse(db.get("hist:log:" + platform) || "[]");
  return { db, modes, calls, notices, dispatches, setSchedule, tick, history };
}

test("北京时间跨年、失败补签、同日快照合并和次日重新签到", async (t) => {
  const s = fixture(t);
  await s.setSchedule("00:05", "00:15");
  s.modes.fail = true;
  await s.tick("2027-01-01T00:00");
  assert.equal(s.dispatches.length + s.calls.length + s.notices.length, 0);
  await s.tick("2027-01-01T00:05");
  assert.deepEqual(s.calls, ["trae", "wb"]);
  assert.deepEqual(s.dispatches, ["test"]);
  assert.equal(s.db.has("daydone:2027-01-01"), false);
  assert.equal(s.history("wb")[0].f, 1);
  assert.equal(s.history("wb")[0].gain, 0);
  assert.match(s.notices[0], /WorkBuddy.*0\/1/);
  s.modes.fail = false;
  await s.tick("2027-01-01T00:10");
  assert.equal(s.calls.length, 2);
  await s.tick("2027-01-01T00:15");
  assert.ok(s.db.get("daydone:2027-01-01"));
  assert.equal(s.history("wb").length, 1);
  assert.equal(s.history("wb")[0].gain, 25);
  assert.equal(s.history("wb")[0].f, 0);
  assert.equal(s.history("trae")[0].gain, 50);
  assert.equal(s.notices.length, 2);
  assert.equal(s.dispatches.length, 1);
  await s.tick("2027-01-02T00:05");
  assert.ok(s.db.get("daydone:2027-01-02"));
  const calls = s.calls.length;
  await s.tick("2027-01-02T00:15");
  assert.equal(s.calls.length, calls);
  assert.equal(s.notices.length, 3);
  assert.deepEqual(s.dispatches, ["test", "test"]);
  assert.deepEqual(
    s.history("trae").map((row) => row.d),
    ["2027-01-01", "2027-01-02"]
  );
});

test("默认 08:10 已完成时仅补快照，保留开始时的 GitHub 分派", async (t) => {
  const s = fixture(t);
  s.db.set("daydone:2027-01-01", "1");
  await s.tick("2027-01-01T08:10");
  assert.equal(s.calls.length + s.notices.length, 0);
  assert.deepEqual(s.dispatches, ["test"]);
  assert.equal(s.history("wb")[0].d, "2027-01-01");
});

test("某个账号的分派结果缺失时仍能在结束时补签", async (t) => {
  const s = fixture(t);
  await s.setSchedule("08:10", "08:25");
  s.modes.empty = true;
  await s.tick("2027-01-01T08:10");
  assert.equal(s.db.has("daydone:2027-01-01"), false);
  s.modes.empty = false;
  await s.tick("2027-01-01T08:25");
  assert.ok(s.db.get("daydone:2027-01-01"));
  assert.equal(s.history("wb")[0].gain, 25);
});

test("跨午夜完成的任务不能提前标记次日已完成", async (t) => {
  const s = fixture(t);
  await s.setSchedule("23:55", "23:55");
  s.modes.midnight = true;
  await s.tick("2027-01-01T23:55");
  assert.equal(s.db.has("daydone:2027-01-02"), false);
});
