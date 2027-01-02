import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import worker from "../worker.js";

// 部分线上环境只支持 follow 和 manual，Node.js 默认的 Request 校验无法发现该差异。
const bundle = await readFile(new URL("../worker.js", import.meta.url), "utf8");
assert.doesNotMatch(bundle, /redirect\s*:\s*["']error["']/);

// 通过真实入口取得最终 HTML，检查打包转义后的每一块内联脚本。
const url = new URL("https://local.test/");
const response = await worker.fetch(new Request(url), {}, {});
assert.equal(response.status, 200);
assert.match(response.headers.get("content-type"), /text\/html/);
const live = await response.text();
const demo = await readFile(new URL("../docs/index.html", import.meta.url), "utf8");
const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

for (const [name, html] of [["worker", live], ["demo", demo]]) {
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length >= 3);
  scripts.forEach(([, code], index) => new Script(code, { filename: name + "-" + index + ".js" }));
  assert.ok(html.includes('class="ver-chip">v' + version + '</span>'));
  assert.doesNotMatch(html, /\{\{[A-Z_]+\}\}/);
  for (const id of ["pwd", "expSummary", "accountList", "balTop", "balanceDialog", "balanceDetail", "manageDialog", "addDialog", "toolbox", "exModal", "nvModal"]) {
    assert.ok(html.includes('id="' + id + '"'), name + " 页面缺失 " + id);
  }
  const ids = Array.from(html.matchAll(/\sid="([\w-]+)"/g), match => match[1]);
  assert.equal(new Set(ids).size, ids.length, name + " 存在重复元素 ID");
  assert.doesNotMatch(html, /id="(?:balList|trendGrid|panel-trae|panel-wb|list-trae|list-wb)"|data-run=/);
  assert.match(html, /sheet\.id = "tool-sheet"/);
  console.log(name, scripts.length, "个脚本通过语法检查");
}
assert.match(live, /signin-admin-pwd/);
assert.doesNotMatch(live, /signin-demo-pwd|id="demoTip"/);
assert.match(demo, /connect-src 'none'/);
assert.match(demo, /id="pwd" type="text" readonly/);
assert.match(demo, /signin-demo-pwd/);
assert.doesNotMatch(demo, /signin-admin-pwd|login\(saved\)/);
