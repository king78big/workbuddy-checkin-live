import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { test } from "node:test";
import { setTimeout as scheduleTimeout } from "node:timers";
import { traeEnv, wbEnv } from "../src/server/shared/bindings.js";
import { checkState } from "../src/server/shared/status.js";
import * as traeAccounts from "../src/server/trae/accounts.js";
import { signinOne as signTrae } from "../src/server/trae/checkin.js";
import { detectBan as detectTrae } from "../src/server/trae/status.js";
import * as wbAccounts from "../src/server/wb/accounts.js";
import { handleProbe as probeWb, signinOne as signWb } from "../src/server/wb/checkin.js";
import { detectBan as detectWb } from "../src/server/wb/status.js";

const platforms = {
  trae: { bind: traeEnv, accounts: traeAccounts, sign: signTrae },
  wb: { bind: wbEnv, accounts: wbAccounts, sign: signWb },
};

// 北京时间已跨日，UTC 仍是前一天。固定时钟避免午夜执行时结果随机变化。
const now = Date.UTC(2030, 0, 2, 18, 0);
const today = "2030-01-03";
const yesterday = "2030-01-02";
const wbCheck = "daily-checkin";
const wbStatus = "checkin-activity-status";
const wbOK = [200, { code: 0, data: { credit: 25 } }];
const wbRenew = [
  200,
  { code: 0, data: { accessToken: "fixture-new", refreshToken: "fixture-new-r", expiresIn: 3600 } },
];
const denied = [401, "<html>denied</html>"];
const unavailable = [503, "<html>unavailable</html>"];
const signed = [200, { code: 0, data: { today_checked_in: true, today_credit: 25 } }];
const traeStatus = [200, { code: 0, checked_in: true, credits: 50 }];
const traeRenew = [200, { Result: { Token: "sample-new", RefreshToken: "fixture-new-r" } }];

// 每个用例只使用随机密钥和内存 KV。未配置的请求也绝不回退到真实网络。
async function setup(t, platform = "wb", override = {}, failWrite = false) {
  t.mock.restoreAll();
  t.mock.method(Date, "now", () => now);
  const calls = [];
  const writes = [];
  const delays = [];
  const unexpected = [];
  const count = (key) => calls.filter((k) => k === key).length;
  const endpoint = {
    [wbStatus]: unavailable,
    "get-user-resource-summary": [200, { code: 0, data: { Packages: [] } }],
    "get-user-resource-paid-packages": [200, { code: 0, data: { Accounts: [] } }],
    "get-user-resource-free-packages": [200, { code: 0, data: { Accounts: [] } }],
    status: unavailable,
    user_current_entitlement_list: unavailable,
  };
  t.mock.method(globalThis, "fetch", async (input) => {
    const key = new URL(input instanceof Request ? input.url : input).pathname.split("/").at(-1);
    calls.push(key);
    const item = endpoint[key];
    if (!item) {
      unexpected.push(key);
      throw new Error("Unconfigured mock endpoint: " + key);
    }
    const [status, body] = typeof item === "function" ? item(count(key)) : item;
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  });
  t.after(() => assert.deepEqual(unexpected, [], "all requests must use explicit fixtures"));
  t.mock.method(globalThis, "setTimeout", (callback, delay, ...args) => {
    // 省去同一 KV 键连续写入的实际等待，保留请求超时定时器的行为。
    if (delay > 1200) return scheduleTimeout(callback, delay, ...args);
    delays.push(delay);
    queueMicrotask(() => callback(...args));
  });
  if (failWrite) t.mock.method(console, "log", () => {});

  const account = {
    id: "sample",
    label: "离线样例",
    region: "cn",
    accessToken: "sample",
    accessExp: now / 1000 + 3600,
    authMode: "token",
    refreshToken: "fixture",
    lastOkDate: yesterday,
    lastCredit: 200,
    totalCredit: 300,
    totalSigned: 4,
    ...override,
  };
  const { bind, accounts, sign } = platforms[platform];
  const key = platform + ":acct:" + account.id;
  const store = new Map([[platform + ":index:accounts", JSON.stringify([{ id: account.id }])]]);
  const kv = {
    async get(k) {
      return store.get(k) ?? null;
    },
    async put(k, payload) {
      writes.push(k);
      if (failWrite) throw new Error("simulated KV unavailable");
      store.set(k, payload);
    },
    async delete(k) {
      store.delete(k);
    },
    async list({ prefix }) {
      const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
  const env = bind({ KV: kv, MASTER_KEY: randomBytes(32).toString("base64") });
  store.set(key, await accounts.sealRecord(env, account));
  const last = () => accounts.getAccount(env, account.id);
  return {
    account,
    calls,
    count,
    delays,
    endpoint,
    last,
    writes,
    async sign(force = false) {
      return sign(env, await last(), { force });
    },
    async probe() {
      const response = await probeWb(null, env);
      assert.equal(response.status, 200);
      return (await response.json()).accounts[0];
    },
  };
}

test("WorkBuddy handles 400 with known already codes and status credit", async (t) => {
  for (const code of [10001, 1001, "10001"]) {
    const f = await setup(t);
    f.endpoint[wbCheck] = [400, { code }];
    f.endpoint[wbStatus] = signed;
    assert.equal((await f.sign()).state, "already");
    const record = await f.last();
    assert.equal(record.lastCredit, 25);
    assert.equal(record.totalSigned, 4);
  }
});

test("WorkBuddy HTTP 500 with already-like JSON never succeeds", async (t) => {
  const f = await setup(t);
  f.endpoint[wbCheck] = [500, { code: 10001 }];
  assert.equal((await f.sign()).state, "error");
});

test("WorkBuddy refuses to invent rewards or carry them over from yesterday", async (t) => {
  for (const reply of [
    [200, { code: 0, data: {} }],
    [400, { code: 1001 }],
  ]) {
    const f = await setup(t);
    f.endpoint[wbCheck] = reply;
    await f.sign();
    assert.equal((await f.last()).lastCredit, null);
  }
  const f = await setup(t, "wb", { lastOkDate: today, lastCredit: 25 });
  f.endpoint[wbCheck] = [400, { code: 10001 }];
  await f.sign(true);
  assert.equal((await f.last()).lastCredit, 25);
});

test("WorkBuddy 401 on cached auth renews once and writes with a pause", async (t) => {
  const f = await setup(t);
  f.endpoint[wbCheck] = (i) => (i === 1 ? denied : wbOK);
  f.endpoint.refresh = wbRenew;
  const result = await f.sign();
  assert.equal(result.state, "checked");
  assert.equal(result.saved, true);
  assert.equal(f.count("refresh"), 1);
  assert.equal(f.count(wbCheck), 2);
  assert.equal((await f.last()).refreshToken, "fixture-new-r");
  assert.deepEqual(f.writes, ["wb:acct:sample", "wb:acct:sample"]);
  assert.ok(f.delays[0] > 800);
});

test("WorkBuddy invalid renewal is terminal, network 401 alone is not", async (t) => {
  for (const authMode of ["token", "refresh"]) {
    for (const [reply, state] of [
      [[400, { code: 20, msg: "invalid_grant" }], "token_dead"],
      [denied, "error"],
      [wbRenew, "error"],
    ]) {
      const f = await setup(t, "wb", { authMode });
      f.endpoint[wbCheck] = denied;
      f.endpoint.refresh = reply;
      const result = await f.sign();
      assert.equal(result.state, state);
      assert.equal(f.count("refresh"), 1);
      assert.doesNotMatch(result.msg, /<html>/);
    }
  }
});

test("WorkBuddy activity confirmation repairs only current failed records; no extra calls or repeated writes", async (t) => {
  for (const variant of ["ok", "old", "missing", "unchecked", "error", "normal"]) {
    const f = await setup(t, "wb", {
      lastOkDate: variant === "old" ? yesterday : today,
      lastState: variant === "normal" ? "checked" : variant === "missing" ? "token_dead" : "error",
      lastCredit: variant === "missing" ? null : 75,
    });
    f.endpoint[wbStatus] = signed;
    if (variant === "error") f.endpoint[wbStatus] = [400, { code: 1, data: signed[1].data }];
    if (variant === "unchecked")
      f.endpoint[wbStatus] = [200, { code: 0, data: { today_checked_in: false } }];
    const row = await f.probe();
    assert.equal(f.count(wbStatus), 1);
    assert.equal(f.count("refresh"), 0);
    if (["ok", "missing"].includes(variant)) {
      assert.equal(row.reconciled, true);
      const record = await f.last();
      assert.equal(record.lastState, "already");
      assert.equal(record.lastCredit, variant === "missing" ? 25 : 75);
      assert.equal(record.totalSigned, 4);
      await f.probe();
      assert.equal(f.writes.length, 1);
    } else {
      assert.equal(f.writes.length, 0);
    }
  }
});

test("WorkBuddy cached status 401 retries once and persists rotation", async (t) => {
  const f = await setup(t);
  f.endpoint[wbStatus] = (i) => (i === 1 ? denied : signed);
  f.endpoint.refresh = wbRenew;
  const row = await f.probe();
  assert.equal(row.fromCache, false);
  assert.equal(f.count("refresh"), 1);
  assert.equal(f.count(wbStatus), 2);
  assert.equal((await f.last()).refreshToken, "fixture-new-r");
});

test("Both platforms never claim success after failing to persist rotated auth or result", async (t) => {
  for (const platform of ["trae", "wb"]) {
    for (const rotate of [true, false]) {
      const f = await setup(t, platform, {}, true);
      f.endpoint.refresh = wbRenew;
      f.endpoint.ExchangeToken = traeRenew;
      f.endpoint[wbCheck] = (i) => (rotate && i === 1 ? denied : wbOK);
      f.endpoint.claim = (i) => (rotate && i === 1 ? denied : [200, { code: 0 }]);
      f.endpoint.status = traeStatus;
      const result = await f.sign();
      assert.equal(result.state, rotate ? "error" : "pending");
      assert.equal(result.saved, false);
      assert.equal(f.count(platform === "wb" ? wbCheck : "claim"), 1);
      assert.deepEqual(await f.last(), f.account);
    }
  }
});

test("TRAE distinguishes upstream failure and HTTP rate limiting", async (t) => {
  for (const [status, state] of [
    [502, "error"],
    [429, "rate"],
  ]) {
    const f = await setup(t, "trae");
    f.endpoint.claim = [status, "<html>temporary failure</html>"];
    const result = await f.sign();
    assert.equal(result.state, state);
    assert.match(result.msg, new RegExp(String(status)));
    assert.doesNotMatch(result.msg, /9074|html|重新登录/);
    assert.equal(f.count("ExchangeToken"), 0);
  }
});

test("TRAE expired or cached token only permits one renewal", async (t) => {
  for (const cached of [true, false]) {
    const f = await setup(t, "trae", { accessToken: cached ? "sample" : "" });
    f.endpoint.claim = denied;
    f.endpoint.ExchangeToken = traeRenew;
    const result = await f.sign();
    assert.equal(f.count("ExchangeToken"), 1);
    assert.equal(result.state, "error");
    assert.doesNotMatch(result.msg, /<html>/);
  }
});

test("TRAE counts confirmed reward only once and never uses yesterday as today", async (t) => {
  for (const available of [true, false]) {
    const f = await setup(t, "trae");
    f.endpoint.claim = [400, { code: 9095 }];
    if (available) f.endpoint.status = traeStatus;
    assert.equal((await f.sign()).state, "already");
    assert.equal((await f.last()).lastCredit, available ? 50 : null);
    await f.sign(true);
    assert.equal((await f.last()).totalCredit, available ? 350 : 300);
  }
  const f = await setup(t, "trae");
  f.endpoint.claim = [200, { code: 0 }];
  f.endpoint.status = traeStatus;
  await f.sign();
  await f.sign(true);
  const record = await f.last();
  assert.equal(record.totalCredit, 350);
  assert.equal(record.totalSigned, 5);
});

test("TRAE refresh rejection is distinguished from failed endpoint", async (t) => {
  for (const [reply, state] of [
    [[400, { ResponseMetadata: { Error: { Code: 20101 } } }], "token_dead"],
    [[500, "<html>unavailable</html>"], "error"],
  ]) {
    const f = await setup(t, "trae", { accessToken: "" });
    f.endpoint.ExchangeToken = reply;
    assert.equal((await f.sign()).state, state);
    assert.equal(f.count("ExchangeToken"), 1);
  }
});

test("TRAE and WorkBuddy chat 401/403 do not kill sign-in", async (t) => {
  for (const http of [401, 403]) {
    const f = await setup(t);
    f.endpoint.llm_utils_chat = [http, "<html>denied</html>"];
    f.endpoint.completions = [http, "<html>denied</html>"];
    f.endpoint.status = traeStatus;
    const trae = await detectTrae("sample", f.account);
    const wb = await detectWb("sample", "dummy", "cn");
    assert.notEqual(trae.state, "token_dead");
    assert.notEqual(wb.state, "token_dead");
    assert.ok(f.count("llm_utils_chat") > 0);
    assert.ok(f.count("completions") > 0);
    const prior = { ...f.account, lastState: "checked", lastRun: 2, banCheckedAt: 1, banCode: http };
    assert.equal(checkState(prior, "token_dead"), "");
  }
});

// 用 Node 标准库独立读写旧版 v1 样例，避免收发两端同时改错却仍能自洽。
test("Trae and WorkBuddy can read and write legacy v1 account envelopes", async () => {
  const master = randomBytes(32);
  const root = { MASTER_KEY: master.toString("base64") };
  const sample = { id: "sample", label: "模拟账号", lastCredit: 25 };
  for (const [platform, { accounts, bind }] of Object.entries(platforms)) {
    const env = bind(root);
    const purpose = platform + "-signin/v1/account";
    const keyFor = (salt) => hkdfSync("sha256", master, salt, purpose, 32);
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const writer = createCipheriv("aes-256-gcm", keyFor(salt), iv);
    const data = Buffer.concat([
      writer.update(JSON.stringify(sample)),
      writer.final(),
      writer.getAuthTag(),
    ]);
    const legacy = JSON.stringify({
      v: 1,
      s: salt.toString("base64"),
      i: iv.toString("base64"),
      d: data.toString("base64"),
    });
    assert.deepEqual(await accounts.openRecord(env, legacy), sample);

    const box = JSON.parse(await accounts.sealRecord(env, sample));
    assert.equal(box.v, 1);
    const newSalt = Buffer.from(box.s, "base64");
    const newIv = Buffer.from(box.i, "base64");
    const ciphertext = Buffer.from(box.d, "base64");
    assert.equal(newSalt.length, 16);
    assert.equal(newIv.length, 12);
    const reader = createDecipheriv("aes-256-gcm", keyFor(newSalt), newIv);
    reader.setAuthTag(ciphertext.subarray(-16));
    const clear = Buffer.concat([reader.update(ciphertext.subarray(0, -16)), reader.final()]);
    assert.deepEqual(JSON.parse(clear.toString("utf8")), sample);
  }
});

test("有效的国内版登录可直接签到，日常任务不主动轮换凭据", async (t) => {
  const f = await setup(t, "wb", { authMode: "refresh" });
  f.endpoint[wbCheck] = wbOK;
  f.endpoint[wbStatus] = signed;
  assert.equal((await f.sign()).state, "checked");
  assert.equal(f.count("refresh"), 0);
});

test("明确拒绝续期时暂停重复余额查询，定时签到仍独立确认", async (t) => {
  const f = await setup(t, "wb", { authMode: "refresh" });
  f.endpoint[wbStatus] = denied;
  f.endpoint.refresh = [401, { code: 12153, msg: "refresh token invalid" }];
  for (let n = 0; n < 3; n++) {
    const row = await f.probe();
    assert.equal(row.needsLogin, true);
    assert.match(row.error, /重新登录/);
  }
  assert.equal(f.count("refresh"), 1);
  assert.equal(f.count(wbStatus), 1);
  assert.equal((await f.last()).lastOkDate, yesterday);
  f.endpoint[wbCheck] = wbOK;
  f.endpoint[wbStatus] = signed;
  assert.equal((await f.sign()).state, "checked");
  assert.equal((await f.probe()).needsLogin, undefined);
  assert.equal(f.count("refresh"), 1);
});

test("临时网关错误和单次 401 不触发重新登录提示", async (t) => {
  for (const refreshToken of ["", "fixture"]) {
    const f = await setup(t, "wb", { refreshToken });
    f.endpoint[wbStatus] = denied;
    f.endpoint.refresh = unavailable;
    const row = await f.probe();
    assert.ok(row.error);
    assert.equal(row.needsLogin, undefined);
    assert.equal(f.writes.length, 0);
    assert.equal(f.count("refresh"), refreshToken ? 1 : 0);
  }
});
