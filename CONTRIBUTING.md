# 签到控制台开发指南

仓库根目录的 `worker.js` 可直接部署到 Cloudflare Workers。GitHub Pages 使用 `docs/index.html`。两份文件由同一套页面源码构建，修改功能请从 `src/` 开始。

## 在本地验证

使用 Node.js 22 或更高版本，在项目根目录运行以下命令。

```sh
npm ci
npm run build
npm test
```

`npm ci` 根据锁文件安装构建工具。测试使用模拟接口、随机测试密钥和内存 KV，覆盖旧账号记录兼容性、签到状态、按时执行、分批积分与管理工具。测试成功后，直接打开 `docs/index.html` 可体验模拟账号的操作。

## 代码位置

| 位置 | 职责 |
| --- | --- |
| `src/server/index.js`、`router.js` | Worker 的 HTTP 入口、定时事件和 API 路由 |
| `src/server/trae/`、`src/server/wb/` | 两个平台的登录、账号、签到、状态和导入导出 |
| `src/server/shared/` | KV 前缀、账号读写、记录格式、授权检查和基础工具 |
| `src/server/services/` | 跨平台签到、余额、快照、内部调用和 GitHub 更新 |
| `src/server/console/`、`notifications/` | 管理工具设置、日志、批量操作、通知渠道和汇总 |
| `src/shared/deploy.js` | 控制台与本地升级命令共用的代码上传接口 |
| `src/shared/expiry.js` | 时间戳换算、剩余时长、到期批次筛选和归组 |
| `src/client/` | 控制台页面、样式和交互脚本 |
| `src/demo/overlay.html` | GitHub Pages 使用的虚构账号和模拟接口 |
| `tools/build.mjs` | 按顺序装配前端资源、编译共享逻辑和 Worker |

浏览器脚本以普通内联脚本运行，弹窗绑定在相应的 HTML 元素之后。新增页面文件时，在 `tools/build.mjs` 的资源清单里登记。调整时间线时请同时验证秒级与毫秒级时间戳、同名不同期、小数积分、旧快照和已删除账号。

旧的 `refactor_worker.py` 命令现在转到 `tools/build.mjs`，可加 `--check` 检验产物。日常开发请直接使用 npm 命令。

## 发布

1. 修改 `package.json` 的版本号。已上线的控制台通过构建生成的版本标记判断是否有新版本。
2. 运行构建和测试。提交源码以及生成的 `worker.js` 和 `docs/index.html`，保持两者与源码一致。
3. 按 [安装文档](INSTALL.md) 部署并复核对应的 KV、Secret、SELF 服务绑定和定时触发器。升级沿用原有 KV 与 MASTER_KEY。
4. GitHub Pages 发布后，可运行 `node tools/verify-demo-page.mjs --live` 比对线上与本地的演示页。派生仓库可用环境变量 `DEMO_URL` 指定自己的地址。

本地凭据、账号导出、浏览器配置和线上快照请保存在仓库之外。演示页与文档截图只使用虚构数据。
