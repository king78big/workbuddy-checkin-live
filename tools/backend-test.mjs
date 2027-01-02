import { createHmac, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import w from "../worker.js";
import { Trae } from "../src/server/trae/routes.js";
import { WorkBuddy } from "../src/server/wb/routes.js";
import { traeEnv, wbEnv } from "../src/server/shared/bindings.js";
import { scheduledSlot } from "../src/server/console/settings.js";
import { choosePriority, logRun } from "../src/server/console/events.js";
const kv = new Map(),
  meta = new Map();
const env = {
  KV: {
    get: async (k) => kv.get(k),
    put: async (k, v, o) => {
      kv.set(k, v);
      meta.set(k, o?.metadata);
    },
    delete: async (k) => kv.delete(k),
    list: async ({ prefix }) => ({
      keys: Array.from(kv.keys())
        .filter((k) => k.startsWith(prefix))
        .map((name) => ({ name, metadata: meta.get(name) })),
    }),
  },
  ADMIN_TOKEN: "local-only",
  CRON_SECRET: "local-cron",
  MASTER_KEY: randomBytes(32).toString("base64"),
};
const tasks = [],
  ctx = {
    waitUntil(p) {
      tasks.push(p);
    },
  };
const logs = [];
globalThis.fetch = async (req) => {
  if (typeof req === "string") throw Error("external disabled");
  assert.equal(req.redirect, "manual");
  logs.push({ url: req.url, body: await req.text(), sig: req.headers.get("X-Checkin-Signature") });
  return new Response("ok");
};
env.SELF = {
  fetch: async (req) =>
    new URL(req.url).pathname === "/api/snapshot" ? Response.json({}) : w.fetch(req, env, ctx),
};
const req = async (path, b, code = 200, admin = true) => {
  const r = await w.fetch(
    new Request("https://local.test/api/" + path, {
      headers: { "X-Admin-Token": admin ? env.ADMIN_TOKEN : "", "Content-Type": "application/json" },
      method: b ? "POST" : "GET",
      body: b ? JSON.stringify(b) : undefined,
    }),
    env,
    ctx
  );
  const data = await r.json();
  assert.equal(r.status, code, JSON.stringify(data));
  return data;
};
const tools = (b, code) => req("tools", b, code);
const today = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10);
for (const [m, e] of [
  [Trae, traeEnv(env)],
  [WorkBuddy, wbEnv(env)],
]) {
  const list = [
    { id: "aa", label: "test 1" },
    { id: "bb", label: "test 2" },
  ];
  for (const user of list)
    await m.putAccount(e, { ...user, lastState: "checked", lastOkDate: today, lastCredit: 25 });
  await m.saveIndex(e, list);
}
// 存储失败不能通过更新索引让前端误以为备注已保存。
for (const platform of ["trae", "wb"]) {
  const saved = kv.get(platform + ":index:accounts");
  const write = env.KV.put;
  env.KV.put = async (name, ...args) => {
    if (name === platform + ":acct:aa") throw Error("模拟写入失败");
    return write(name, ...args);
  };
  const response = await w.fetch(new Request("https://local.test/" + platform + "/api/rename", {
    method: "POST",
    headers: { "X-Admin-Token": env.ADMIN_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify({ id: "aa", label: "提交失败" }),
  }), env, ctx);
  env.KV.put = write;
  assert.equal(response.status, 503);
  assert.equal(kv.get(platform + ":index:accounts"), saved);
}

await req("tools", null, 401, false);
await req("tools", { action: "batch" }, 401, false);
assert.equal((await tools()).start, "08:10");
const at = (time) => scheduledSlot({ scheduledTime: Date.parse(today + "T" + time + ":00+08:00") }, env);
assert.equal(await at("08:10"), "start");
assert.equal(await at("08:15"), "");
await tools({ action: "schedule", start: "25:90", end: "05:11" }, 400);
await tools({ action: "schedule", start: "07:05", end: "08:10" });
assert.equal(await at("07:05"), "start");
assert.equal(await at("08:10"), "retry");
kv.set("daydone:" + today, "1");
assert.equal(await at("08:10"), "");
const items = [
  { key: "wb:aa", label: "A改" },
  { key: "wb:bb", label: "B改" },
  { key: "trae:aa", label: "C改" },
];
let t = await tools({ action: "group", keys: items.map((x) => x.key), name: "个人" });
assert.equal(t.groups["trae:aa"], "个人");
const batch = (op, confirm, code = 200) => tools({ action: "batch", op, items, confirm }, code);
assert.ok((await batch("rename")).results.every((x) => x.ok));
assert.equal((await WorkBuddy.getAccount(wbEnv(env), "bb")).label, "B改");
assert.ok((await batch("run")).results.every((x) => x.ok));
await batch("remove", "", 400);
assert.equal((await WorkBuddy.listAccounts(wbEnv(env))).length, 2);
const prior = await choosePriority(
  env,
  {
    platforms: {
      wb: {
        rows: [
          { id: "aa", remain: 30, days: 2, packs: [{ days: 2, left: 30 }] },
          { id: "bb", remain: 40, days: 1, packs: [{ days: 1, left: 40 }] },
        ],
      },
    },
  },
  { priority: { enabled: true, days: 3 } }
);
assert.equal(prior.wb, "bb");
assert.ok((await batch("remove", "DELETE")).results.every((x) => x.ok));
assert.equal((await WorkBuddy.listAccounts(wbEnv(env))).length, 0);
assert.equal((await Trae.listAccounts(traeEnv(env))).length, 1);
for (const url of [
  "http://abc.com",
  "https://127.0.0.1",
  "https://[::1]/",
  "https://foo.local",
  "https://abc.com:9999",
])
  await tools({ action: "hook", enabled: true, url }, 400);
const key = "12345678".repeat(5);
t = await tools({
  action: "relay",
  enabled: true,
  url: "https://relay.example.org/not-visible",
  signingKey: key,
});
assert.equal(t.relay.fingerprint.length, 16);
assert.ok(!JSON.stringify(t).includes("not-visible"));
await tools({ action: "testRelay" });
assert.equal(logs[0].sig, createHmac("sha256", key).update(logs[0].body).digest("hex"));
await tools({ action: "hook", url: "https://hook.example.org/hide-url", enabled: true });
await tools({ action: "test" });
await logRun(env, {
  trae: { results: [{ state: "checked", label: "NEVER_SEND" }] },
  wb: { results: [] },
});
assert.equal(logs.length, 4);
assert.ok(!JSON.stringify(logs).includes("NEVER_SEND"));
const events = await req("tools/logs");
assert.ok(events.logs.length >= 8);
assert.ok(!JSON.stringify(events).includes("hide-url"));
assert.ok(!kv.get("console:v1").includes("hide-url"));
await Promise.all(tasks);
console.log(
  "PASS offline: authorization, encrypted settings, scheduling + daily gate, groups, batch rename/check/delete, priority, hook + signed relay, logging"
);
