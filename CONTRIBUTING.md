# 开发指南

只想部署？仓库里的 `worker.js` 已打包，可直接按[安装文档](INSTALL.md)操作。修改功能请从 `src/` 开始，构建会覆盖 `worker.js` 和 `docs/index.html`。

## 本地构建与测试

使用 Node.js 22 或更高版本，在仓库根目录运行以下命令。

```sh
npm ci
npm run build
npm test
```

`npm ci` 用于首次安装或依赖变更。日常开发只需构建和测试。单独运行 `npm run check:build` 可核对生成文件与源码是否一致，不会改写文件。

测试使用模拟接口、内存 KV 和随机测试密钥。打开 `docs/index.html` 可用模拟账号检查页面。改动界面时，分别在窄屏和桌面检查账号筛选、余额明细、到期时间线，以及「添加账号」和「管理」两个入口。

## 从哪里改

| 路径 | 内容 |
| --- | --- |
| `src/client/` | 控制台页面、样式和交互。新增脚本或样式时，在 `tools/build.mjs` 中登记加载顺序 |
| `src/demo/overlay.html` | 演示数据和模拟接口，页面改动后同步验证 |
| `src/server/index.js`、`src/server/router.js` | HTTP 入口、路由和定时任务 |
| `src/server/trae/`、`src/server/wb/` | 各平台的登录、签到、检测和导入导出 |
| `src/server/shared/`、`src/server/services/` | 账号读写、授权、跨平台签到、余额、快照和更新 |
| `src/server/console/`、`src/server/notifications/` | 管理设置、日志、批量操作和通知 |
| `src/shared/` | 积分到期计算、控制台与本地升级脚本共用的上传逻辑 |
| `tools/` | 构建和回归测试。新增用例使用 `*-test.mjs` 文件名 |

## 发布前

1. 更新 `package.json` 版本号，重新构建并运行测试。提交源码、`worker.js` 和 `docs/index.html`。
2. 只用虚构数据制作演示和截图。密钥、账号导出、线上快照及浏览器配置留在仓库外。
3. 按[升级说明](INSTALL.md#升级与回滚)部署。GitHub Pages 发布后，可用 `node tools/verify-demo-page.mjs --live` 对比线上与本地演示页。派生仓库用 `DEMO_URL` 指定自己的地址。
