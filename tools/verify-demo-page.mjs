import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";

// 可选的发布后验证。远端页面只作文本比较。
const local = await readFile(new URL("../docs/index.html", import.meta.url), "utf8");
const normalize = text => text.replace(/\r\n?/g, "\n").trim();
const version = html => /class="ver-chip">v([\d.]+)</.exec(html)?.[1];
assert.ok(version(local));
assert.ok(local.includes("进入演示") && local.includes("signin-demo-pwd"));
assert.ok(local.includes("due-track") && local.includes("collectDue"));
assert.ok(local.includes("connect-src 'none'") && !local.includes("signin-admin-pwd"));

if (process.argv.includes("--live")) {
  const url = new URL(process.env.DEMO_URL || "https://king78big.github.io/workbuddy-checkin-live/");
  url.searchParams.set("v", String(Date.now()));
  const response = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: "error" });
  if (!response.ok) throw Error("GitHub Pages 返回 HTTP " + response.status);
  const remote = await response.text();
  if (normalize(remote) !== normalize(local)) {
    throw Error(`演示页仍有差异，线上 ${version(remote) || "未知"}，本地 ${version(local)}`);
  }
  console.log("GitHub Pages 与本地演示页一致", version(remote));
} else {
  console.log("本地演示页检查通过", version(local));
}
