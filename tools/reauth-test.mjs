import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { wbEnv } from "../src/server/shared/bindings.js";
import { getAccount, listAccounts, saveIndexedAccount } from "../src/server/wb/accounts.js";
import { regionOf } from "../src/server/wb/config.js";
import { WorkBuddy } from "../src/server/wb/routes.js";

const random = () => randomBytes(12).toString("hex");

// 仅模拟历史账号里可读的 sub 字段，不使用真实登录数据。
function sampleAccess(uid, expiresIn) {
  const claims = { sub: uid, exp: Math.floor(Date.now() / 1000) + expiresIn, sample: random() };
  return "fixture." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".offline";
}

function fixture(t, region = "cn") {
  const db = new Map();
  const calls = [];
  const unexpected = [];
  const states = new Set();
  const profile = { uid: random(), nickname: "模拟昵称-" + random(), lastLogin: true };
  const tokens = {
    accessToken: sampleAccess(profile.uid, 3600),
    refreshToken: "offline-" + random(),
    expiresIn: 3600,
  };
  const faults = { writePrefix: "", pending: false };
  const kv = {
    async get(key) {
      return db.get(key) ?? null;
    },
    async put(key, value) {
      if (faults.writePrefix && key.startsWith(faults.writePrefix))
        throw new Error("simulated KV failure");
      db.set(key, value);
    },
    async delete(key) {
      db.delete(key);
    },
    async list({ prefix }) {
      const keys = [...db.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
  const env = wbEnv({ KV: kv, MASTER_KEY: randomBytes(32).toString("base64"), ADMIN_TOKEN: random() });

  // 所有请求在内存中完成。即使业务层捕获了异常，未配置的请求仍会让测试失败。
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const action = request.method + " " + url.pathname;
    calls.push(action);
    if (url.origin === regionOf(region).api) {
      if (action === "POST /v2/plugin/auth/state") {
        const state = random();
        states.add(state);
        return Response.json({ code: 0, data: { state, authUrl: "https://login.invalid/" + state } });
      }
      if (action === "GET /v2/plugin/auth/token" && states.has(url.searchParams.get("state"))) {
        return Response.json(faults.pending ? { code: 11217 } : { code: 0, data: tokens });
      }
      if (
        action === "GET /v2/accounts" &&
        request.headers.get("Authorization") === "Bearer " + tokens.accessToken
      )
        return Response.json({ code: 0, data: { accounts: [profile] } });
    }
    unexpected.push(action);
    throw new Error("Unexpected offline request");
  });
  t.after(() => assert.deepEqual(unexpected, []));

  async function request(path, data) {
    const req = new Request("https://console.invalid/api/login/" + path, {
      method: data ? "POST" : "GET",
      headers: { "X-Admin-Token": env.ADMIN_TOKEN, "Content-Type": "application/json" },
      body: data ? JSON.stringify(data) : undefined,
    });
    const response = await WorkBuddy.fetch(req, env, {});
    const text = await response.text();
    assert.ok(!text.includes(tokens.accessToken) && !text.includes(tokens.refreshToken));
    return { code: response.status, body: JSON.parse(text) };
  }
  const start = (accountId) => request("start", { region, accountId });
  const poll = (state) => request("poll?state=" + encodeURIComponent(state));
  async function begin(accountId) {
    const { code, body } = await start(accountId);
    assert.equal(code, 200);
    assert.ok(states.has(body.state));
    return body.state;
  }
  async function seed(overrides = {}) {
    const original = {
      id: random(),
      region,
      uid: profile.uid,
      label: "我的备注-" + random(),
      accessToken: sampleAccess(overrides.uid || profile.uid, -3600),
      refreshToken: "old-" + random(),
      lastState: "token_dead",
      lastMsg: "旧登录已失效",
      banState: "token_dead",
      banCode: 401,
      banMsg: "旧登录已失效",
      createdAt: Date.now() - 90 * 86400000,
      lastOkDate: "2026-12-30",
      lastCredit: 25,
      total: 384.5,
      totalSigned: 65,
      streak: 44,
      ...overrides,
    };
    await saveIndexedAccount(env, original);
    return original;
  }
  const records = () =>
    [...db].filter(([key]) => key === "wb:index:accounts" || key.startsWith("wb:acct:"));
  return {
    profile,
    tokens,
    faults,
    calls,
    seed,
    start,
    begin,
    poll,
    records,
    importProfile: (data) => request("token", data),
    read: (id) => getAccount(env, id),
    list: () => listAccounts(env),
  };
}

async function expectReconnected(f, original, response) {
  assert.equal(response.code, 200);
  assert.equal(response.body.status, "ok");
  assert.equal(response.body.reconnected, true);
  assert.equal(response.body.id, original.id);
  const account = await f.read(original.id);
  for (const key of [
    "id",
    "region",
    "label",
    "createdAt",
    "lastOkDate",
    "lastCredit",
    "total",
    "totalSigned",
    "streak",
  ])
    assert.equal(account[key], original[key], key);
  assert.equal(account.uid, f.profile.uid);
  assert.notEqual(account.lastState, "token_dead");
  assert.notEqual(account.banState, "token_dead");
  assert.notEqual(account.lastMsg, original.lastMsg);
  assert.ok(account.accessToken === f.tokens.accessToken);
  assert.ok(account.refreshToken === f.tokens.refreshToken);
  const index = await f.list();
  assert.equal(index.length, 1);
  assert.equal(index[0].id, original.id);
  assert.equal(index[0].label, original.label);
}

test("指定原账号扫码，等待期间不改数据，成功后保留备注、历史与原 ID", async (t) => {
  const f = fixture(t);
  const old = await f.seed();
  const before = f.records();
  const state = await f.begin(old.id);
  f.faults.pending = true;
  const pending = await f.poll(state);
  assert.equal(pending.code, 200);
  assert.equal(pending.body.status, "pending");
  assert.deepEqual(f.records(), before);
  f.faults.pending = false;
  await expectReconnected(f, old, await f.poll(state));
});

test("指定账号扫码时即使昵称相同也拒绝不同 UID，原记录不变", async (t) => {
  const f = fixture(t);
  const old = await f.seed({ uid: random(), label: f.profile.nickname });
  const before = f.records();
  const response = await f.poll(await f.begin(old.id));
  assert.equal(response.code, 409);
  assert.notEqual(response.body.status, "ok");
  assert.deepEqual(f.records(), before);
});

test("当日已签后重新登录保留当天成果，使用官方账号资料识别 UID", async (t) => {
  t.mock.method(Date, "now", () => Date.UTC(2030, 0, 2, 18));
  const f = fixture(t);
  f.tokens.accessToken = "opaque-fixture-" + random();
  const old = await f.seed({ lastOkDate: "2030-01-03" });
  await expectReconnected(f, old, await f.poll(await f.begin(old.id)));
  assert.equal((await f.read(old.id)).lastState, "already");
});

test("无法核实官方身份时，即使昵称相同也不覆盖指定账号", async (t) => {
  const f = fixture(t);
  const old = await f.seed({ label: f.profile.nickname });
  const before = f.records();
  f.profile.uid = "";
  f.tokens.accessToken = "opaque-fixture-" + random();
  const result = await f.poll(await f.begin(old.id));
  assert.equal(result.code, 409);
  assert.deepEqual(f.records(), before);
});

test("指定账号不存在时返回 404，地区不匹配时返回 409", async (t) => {
  const f = fixture(t, "intl");
  const old = await f.seed({ region: "cn" });
  const before = f.records();
  assert.equal((await f.start(random())).code, 404);
  assert.equal((await f.start(old.id)).code, 409);
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.records(), before);
});

test("未指定账号时按同一地区和官方 UID 自动找回原账号", async (t) => {
  const f = fixture(t, "intl");
  const old = await f.seed();
  await expectReconnected(f, old, await f.poll(await f.begin()));
});

test("旧账号缺少 UID 时兼容旧 accessToken 中的 sub", async (t) => {
  const f = fixture(t);
  const old = await f.seed({ uid: "" });
  await expectReconnected(f, old, await f.poll(await f.begin()));
});

test("存在多条相同身份的历史记录时不自动选择或覆盖任何一条", async (t) => {
  const f = fixture(t);
  await f.seed();
  await f.seed();
  const before = f.records();
  const result = await f.poll(await f.begin());
  assert.ok(result.code >= 400);
  assert.notEqual(result.body.status, "ok");
  assert.deepEqual(f.records(), before);
});

test("同一 UID 在国内版与国际版分别保存，重复扫码只更新当前地区", async (t) => {
  const f = fixture(t, "intl");
  const old = await f.seed({ region: "cn" });
  const { code, body } = await f.poll(await f.begin());
  assert.equal(code, 200);
  assert.equal(body.status, "ok");
  assert.equal(body.reconnected, false);
  assert.notEqual(body.id, old.id);
  assert.equal((await f.read(body.id)).region, "intl");
  const second = await f.poll(await f.begin());
  assert.equal(second.code, 200);
  assert.equal(second.body.reconnected, true);
  assert.equal(second.body.id, body.id);
  assert.deepEqual(await f.read(old.id), old);
  assert.equal((await f.list()).length, 2);
});

test("普通扫码遇到同名不同 UID 的账号时新增记录，不覆盖同名账号", async (t) => {
  const f = fixture(t);
  const old = await f.seed({ uid: random(), label: f.profile.nickname });
  const { code, body } = await f.poll(await f.begin());
  assert.equal(code, 200);
  assert.equal(body.status, "ok");
  assert.equal(body.reconnected, false);
  assert.notEqual(body.id, old.id);
  assert.equal((await f.read(body.id)).uid, f.profile.uid);
  assert.deepEqual(await f.read(old.id), old);
  assert.equal((await f.list()).length, 2);
});

test("原账号密文保存失败时不返回成功，也不写入新索引", async (t) => {
  const f = fixture(t);
  const old = await f.seed();
  const state = await f.begin(old.id);
  const before = f.records();
  f.faults.writePrefix = "wb:acct:";
  t.mock.method(console, "log", () => {});
  const result = await f.poll(state);
  assert.equal(result.code, 503);
  assert.notEqual(result.body.status, "ok");
  assert.deepEqual(f.records(), before);
});

test("索引写入失败时提示存储异常，不误报登录成功", async (t) => {
  const f = fixture(t);
  const state = await f.begin();
  f.faults.writePrefix = "wb:index:accounts";
  const result = await f.poll(state);
  assert.equal(result.code, 503);
  assert.notEqual(result.body.status, "ok");
  assert.ok(result.body.error);
});

test("重复导入同一区域已确认的旧账号，不发送额外续期请求，保留原备注和历史", async (t) => {
  const f = fixture(t);
  const old = await f.seed({ uid: "", accessToken: sampleAccess(f.profile.uid, -3600) });
  const result = await f.importProfile({ access_token: f.tokens.accessToken, nickname: "新昵称" });
  assert.equal(result.body.imported, 1);
  assert.equal(result.body.results[0].id, old.id);
  assert.equal(result.body.results[0].dup, true);
  assert.equal((await f.read(old.id)).label, old.label);
  assert.equal((await f.read(old.id)).totalSigned, old.totalSigned);
  assert.equal((await f.list()).length, 1);
  assert.deepEqual(f.calls, ["GET /v2/accounts"]);
});

test("导入资料与官方身份不一致时保留原记录", async (t) => {
  const f = fixture(t);
  await f.seed();
  const before = f.records();
  const result = await f.importProfile({
    access_token: f.tokens.accessToken,
    uid: "not-the-same-account",
  });
  assert.equal(result.body.imported, 0);
  assert.match(result.body.results[0].msg, /不一致/);
  assert.deepEqual(f.records(), before);
});
