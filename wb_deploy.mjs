import { readFile } from "node:fs/promises";
import { readDeployedWorker, uploadWorker } from "./src/shared/deploy.js";

// 已有部署的代码升级入口。首次创建、调整绑定和定时触发器请使用 Wrangler。
async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== "--check")) {
    throw new Error("用法 node wb_deploy.mjs [--check]");
  }
  const code = await readFile(new URL("./worker.js", import.meta.url), "utf8");
  const { version } = JSON.parse(await readFile(new URL("./package.json", import.meta.url), "utf8"));
  if (!code.includes('var BUILD = "' + version + '";'))
    throw new Error("版本不一致，请先执行 npm run build");
  const target = {
    account: process.env.CLOUDFLARE_ACCOUNT_ID,
    script: process.env.CF_SCRIPT_NAME || "workbuddy-checkin",
    token: process.env.CLOUDFLARE_API_TOKEN,
  };
  console.log("Worker", target.script, "v" + version, Buffer.byteLength(code), "bytes");
  if (args.includes("--check")) return;
  if (!target.token || !target.account) {
    throw new Error("需要设置 CLOUDFLARE_API_TOKEN 和 CLOUDFLARE_ACCOUNT_ID");
  }
  const current = await readDeployedWorker(target);
  if (current === code) return console.log("线上代码已是当前版本");
  if (!/var BUILD = "/.test(current)) throw new Error("无法识别现有签到项目，已取消更新");
  await uploadWorker(target, code);
  if ((await readDeployedWorker(target)) !== code)
    throw new Error("线上代码与上传文件不一致，请复查部署");
  console.log("已验证线上代码，未提交绑定或定时配置");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
