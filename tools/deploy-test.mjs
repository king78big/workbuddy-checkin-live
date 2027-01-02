import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../worker.js";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readDeployedWorker, uploadWorker } from "../src/shared/deploy.js";

const target = { account: "local-test", script: "demo", token: "fixture" };
const code = 'var BUILD = "3.3.0";\n// 模拟打包结果\n';

test("上传只替换入口代码，读取回来的多段文件与本地一致", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push(url);
    assert.equal(options.redirect, "manual");
    if (options.method === "PUT") {
      assert.ok(url.endsWith("/scripts/demo/content"));
      assert.deepEqual([...options.body.keys()], ["metadata", "worker.js"]);
      assert.deepEqual(JSON.parse(await options.body.get("metadata").text()), {
        main_module: "worker.js",
      });
      assert.equal(await options.body.get("worker.js").text(), code);
      return Response.json({ success: true });
    }
    assert.ok(url.endsWith("/scripts/demo/content/v2"));
    const form = new FormData();
    form.append("worker.js", new Blob([code]), "worker.js");
    return new Response(form);
  });
  await uploadWorker(target, code);
  assert.equal(await readDeployedWorker(target), code);
  assert.equal(requests.length, 2);
});

test("上传失败时不回显响应体，HTTP 200 仍需明确成功", async (t) => {
  for (const status of [401, 200]) {
    const stub = t.mock.method(globalThis, "fetch", async () =>
      Response.json({ success: false, errors: ["private-example"] }, { status })
    );
    await assert.rejects(
      uploadWorker(target, code),
      (e) => e.message.includes("HTTP " + status) && !e.message.includes("private-example")
    );
    stub.mock.restore();
  }
});

test("无效目标、空代码或缺少版本号不发请求", async (t) => {
  const stub = t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected");
  });
  await assert.rejects(uploadWorker({ ...target, script: "invalid/name" }, code), /Worker 名称/);
  await assert.rejects(uploadWorker(target, ""), /版本/);
  await assert.rejects(uploadWorker(target, "test"), /版本/);
  assert.equal(stub.mock.callCount(), 0);
});

const current = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const next = Number(current.split(".")[0]) + 1 + ".0.0";

function mockRelease(t, version, changed = false) {
  const module = 'var BUILD = "' + version + '";\n//' + "测试".repeat(6000);
  const hash = createHash("sha1")
    .update("blob " + Buffer.byteLength(module) + "\0" + module)
    .digest("hex");
  let uploads = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.redirect, "manual");
    const address = new URL(url);
    if (address.hostname === "api.github.com") {
      if (address.pathname.endsWith("/commits")) return Response.json([]);
      return Response.json({
        encoding: "base64",
        content: Buffer.from(module).toString("base64"),
        sha: hash,
      });
    }
    if (address.hostname === "raw.githubusercontent.com")
      return new Response(module + (changed ? " " : ""));
    if (address.hostname === "api.cloudflare.com" && address.pathname.endsWith("/content")) {
      assert.equal(options.method, "PUT");
      assert.equal(await options.body.get("worker.js").text(), module);
      uploads++;
      return Response.json({ success: true });
    }
    throw new Error("未知请求");
  });
  const env = { ADMIN_TOKEN: "local", CF_ACCOUNT_ID: "fixture", CF_API_TOKEN: "test" };
  const request = async (pull = false) => {
    const path = pull ? "pull" : "check";
    const req = new Request("https://example.test/api/update/" + path, {
      method: pull ? "POST" : "GET",
      headers: { "X-Admin-Token": "local" },
    });
    return (await worker.fetch(req, env, {})).json();
  };
  return { request, uploads: () => uploads, bytes: Buffer.byteLength(module) };
}

for (const v of ["0.0.1", current]) {
  test("远端 " + v + " 不能触发低版本或同版本覆盖", async (t) => {
    const release = mockRelease(t, v);
    assert.equal((await release.request()).hasUpdate, false);
    assert.equal((await release.request(true)).ok, false);
    assert.equal(release.uploads(), 0);
  });
}

test("更新下载期间内容改变则取消提交", async (t) => {
  const release = mockRelease(t, next, true);
  assert.equal((await release.request(true)).ok, false);
  assert.equal(release.uploads(), 0);
});

test("更高版本且内容一致时上传一次，并返回实际 UTF-8 字节数", async (t) => {
  const release = mockRelease(t, next);
  assert.equal((await release.request()).hasUpdate, true);
  const result = await release.request(true);
  assert.equal(result.ok, true);
  assert.equal(result.bytes, release.bytes);
  assert.equal(release.uploads(), 1);
});

test("上传接口返回重定向时立即终止，不转交请求", async t => {
  const stub = t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(opts.redirect, "manual");
    return new Response(null, { status: 307, headers: { Location: "https://example.test/" } });
  });
  await assert.rejects(uploadWorker(target, code), /HTTP 307/);
  assert.equal(stub.mock.callCount(), 1);
});
