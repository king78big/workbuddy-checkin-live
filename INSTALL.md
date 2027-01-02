# 安装与使用

[返回首页](README.md) · [首次部署](#首次部署) · [添加账号](#添加账号) · [设置自动签到](#设置自动签到) · [升级与回滚](#升级与回滚) · [排查问题](#排查问题) · [接口速查](#接口速查)

部署前请阅读[免责协议](README.md#免责协议)。演示页只用模拟数据，自己的账号请添加到自己部署的 Worker。

## 首次部署

准备一个 Cloudflare 账号。仓库根目录的 `worker.js` 已经打包好，直接部署即可。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/king78big/workbuddy-checkin-live)

点击按钮，用 `main` 分支创建 Worker。部署后在 Cloudflare 检查下表中的设置。若更改了 Worker 名称，`SELF` 也要指向新名称。

| 名称 | 类型 | 如何填写 |
| --- | --- | --- |
| `ADMIN_TOKEN` | Secret | 控制台登录密码，同时用于管理接口。建议单独生成至少 16 位随机密码 |
| `MASTER_KEY` | Secret | 用于加密账号和通知配置。使用下方命令生成并妥善备份 |
| `KV` | KV 绑定 | 两个平台共用一个命名空间。新装时可自动创建，升级时继续用原命名空间 |
| `SELF` | 服务绑定 | 指向当前 Worker，用于分派签到、查询余额和写快照 |
| `SELF_ORIGIN` | 可选文本变量 | 已绑定 `SELF` 时留空。没有服务绑定时，只能填写自己的 Worker HTTPS 地址 |
| `CRON_SECRET` | 可选 Secret | 外部调用 `/cron` 或 `/api/snapshot` 时使用独立随机密钥。内置定时签到和快照可独立运行 |

在本机用 Node.js 生成一次 `MASTER_KEY`，结果为 32 字节随机值的 Base64 编码。**已有部署请沿用原密钥。** 丢失密钥后，已有记录将无法解密。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

### 使用 Wrangler 手动部署

在项目根目录打开 `wrangler.toml`，把 `name` 与 `SELF` 的 `service` 设成同一个 Worker 名。使用已有 KV 时，把命名空间 ID 填入 `[[kv_namespaces]]` 下的 `id`。

```sh
npm install --global wrangler
wrangler login
wrangler secret put ADMIN_TOKEN
wrangler secret put MASTER_KEY
wrangler deploy --no-bundle
```

需要外部定时调用时再运行 `wrangler secret put CRON_SECRET`。密钥通过交互提示输入，不要写入源码或 `wrangler.toml`。

## 添加账号

打开自己的 Worker 地址，用 `ADMIN_TOKEN` 登录。点「添加账号」，选择平台和登录方式。

| 平台 | 操作 |
| --- | --- |
| Trae | 点「打开官方登录页」，用抖音扫码。浏览器跳到 `127.0.0.1` 后，即使本地页面打不开，也可以将完整回调链接粘回弹窗。未自动提交时点「绑定账号」 |
| WorkBuddy 国内版 | 点「国内版登录」，在官方页面用微信扫码确认 |
| WorkBuddy 国际版 | 点「国际版登录」，在国际站登录对应账号 |
| 已有账号数据 | 在同一弹窗展开「导入令牌」。Trae 支持 `refreshToken` 或完整 JSON，WorkBuddy 支持单个 JSON 对象、数组或 `auth_raw`。只有 `access_token` 时，过期后需重新登录 |

在账号列表选择「全部」，点顶部「全部签到」验证结果。切换到「Trae」或「WorkBuddy」时，顶部按钮随之改变，只签到所选平台。点账号行的**剩余积分**查看趋势和明细。余额默认缓存 5 分钟，查询缺失时只汇总已知余额。

**WorkBuddy 重新登录**时，在原账号行点「重新登录」，用原区域的同一账号完成官方登录。匹配成功会保留备注、分组和签到历史。若扫错账号，原记录不变。确认当天还未完成时，可选中「WorkBuddy」再点顶部签到按钮。

在「管理」里可点「检测 Trae」或「检测 WorkBuddy」检查账号状态。「导出账号」生成的文件可能含登录凭据和设备密钥，请私下保管。公共设备使用完毕后点「管理 → 退出登录」。

## 设置自动签到

确认 Cloudflare 上的 Cron 触发器为 `*/5 * * * *`。Worker 每 5 分钟核对一次时间，实际签到时刻在「管理 → 定时设置」中填写。使用北京时间，起止时间须在同一天，按 5 分钟递增。

| 开始 | 结束 | 执行方式 |
| --- | --- | --- |
| 08:10 | 08:10 | 默认设置，每天签到一次 |
| 08:10 | 09:00 | 08:10 签到，09:00 对当天未完成的账号再试一次 |

当天已完成并记录积分的账号默认跳过。全部完成后，重复执行不会再次发送签到汇总。外部调用 `/cron` 不受上述时间限制。

如果还要触发自己的 GitHub Actions，在 Worker 中设置 `GH_REPO`、`GH_WORKFLOW`、`GH_REF` 和 Secret `GH_PAT`。只在每天开始时自动触发，补签时不重复派发。

## 通知与日志

打开「管理 → 通知设置」配置并测试通知。Telegram 需要 Bot Token 和 Chat ID，QQ 机器人需要 AppID、Secret 和私聊 OpenID。Webhook 和通知代理可把统计摘要发给自己的 HTTPS 服务，通知代理也支持 `NOTIFY_RELAY` 服务绑定。

到下一个执行时间后，在「管理 → 操作日志」中检查结果。日志保留 60 天，最多显示最近 100 条。签到历史最多保存 120 天的快照，未采集的日期会留空。

## 升级与回滚

**先确认原有 `KV` 和 `MASTER_KEY`，再更新代码。** 旧版升级还应确认 Cron 为 `*/5 * * * *`。只更新代码不会同步绑定和触发器。

| 方式 | 适用场景与操作 |
| --- | --- |
| Wrangler | 需要同步配置时，保留原来的绑定和变量，获取新版 `worker.js` 后运行 `wrangler deploy --no-bundle` |
| 本地脚本 | 已部署本项目，只替换代码。通过本机环境提供 `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID` 和目标 `CF_SCRIPT_NAME`。先运行 `node wb_deploy.mjs --check` 离线核对版本和目标，再运行 `node wb_deploy.mjs` 上传并验证 |
| 控制台更新 | 如果要从控制台更新，给 Worker 配置 Secret `CF_API_TOKEN` 和变量 `CF_ACCOUNT_ID`、`CF_SCRIPT_NAME`。默认从本仓库 `main` 检查更高版本，可用 `UPDATE_REPO` 和 `UPDATE_BRANCH` 指定自己的来源 |

两种代码更新方式的 `CF_SCRIPT_NAME` 默认为 `workbuddy-checkin`。自定义名称时请显式填写。自己修改了 `src/` 时，请先按[开发指南](CONTRIBUTING.md)构建和测试。

回滚可在 Cloudflare 的 Worker → Deployments 中选择旧版本，或先用 `wrangler versions list` 查找版本，再运行 `wrangler rollback <version-id>`。代码回滚不会恢复已删除的账号数据。

## 排查问题

| 现象 | 先检查什么 |
| --- | --- |
| 升级后账号消失或全部无法读取 | 核对 `KV` 指向原命名空间、`MASTER_KEY` 沿用原值。先不要删除账号 |
| 单个账号提示登录异常 | 聊天检测单次返回 401 或 403 不足以判断签到失败。查看本次签到结果，确认要求重新登录时再完成官方授权 |
| WorkBuddy 暂时没有余额 | 明确需要重新授权时，自动余额查询会暂停 30 分钟，定时签到仍会执行。检查原账号登录状态和 `SELF` 绑定 |
| 没收到通知 | 先查当天是否已完成，再核对定时设置、操作日志和对应渠道的测试结果 |
| 趋势为空 | 添加账号后需要积累快照。检查 `/api/history`、KV 写入情况和自调用绑定 |

## 接口速查

管理接口使用请求头 `X-Admin-Token`。定时接口使用 `X-Cron-Secret`。密钥不要放进网址。除特别标记外，下表均为管理接口。

| 方法和路径 | 用途 |
| --- | --- |
| `GET /api/ping` | 检查服务与管理密码 |
| `POST /api/run-all` | 全部签到，默认跳过已完成账号。支持 `?force=1` |
| `GET /api/balance` | 获取余额，`?force=1` 强制刷新 |
| `GET /api/history?days=7` | 读取历史快照和最近通知状态 |
| `GET /cron` | 定时接口，触发签到并写快照 |
| `POST /api/snapshot` | 定时接口，只写快照 |
| `GET /api/tools`、`POST /api/tools` | 读取或更改管理设置，执行批量操作 |
| `GET /api/tools/logs` | 最近的操作日志 |
| `GET /api/notify`、`POST /api/notify` | 读取或保存通知设置 |
| `POST /api/notify/test` | 发送测试通知 |
| `POST /api/bancheck`、`POST /api/export` | 分别检测 WorkBuddy 账号状态、导出两个平台的账号 |
| `GET /api/update/check`、`POST /api/update/pull` | 检查更新、更新 Worker 代码 |
| `POST /trigger-github` | 手动触发已配置的 GitHub Actions 工作流 |

平台接口以前缀 `/trae` 或 `/wb` 区分。例如 `POST /wb/api/run` 只签 WorkBuddy。下面的共用路径均需加上平台前缀。

| 方法和路径 | 用途 |
| --- | --- |
| `GET /api/list`、`GET /api/probe` | 账号列表和平台状态 |
| `POST /api/run`、`POST /api/bancheck` | 单平台签到和检测，支持 `?id=账号ID` |
| `POST /api/login/start`、`GET /api/login/poll?state=…` | 开始登录和查询结果。WorkBuddy 重新登录时在开始请求中传 `region` 和 `accountId` |
| `POST /api/rename`、`POST /api/export` | 修改备注和导出账号 |

Trae 的登录回调提交、导入和删除分别用 `POST /trae/api/login/claim`、`POST /trae/api/import-token`、`POST /trae/api/accounts/remove`。WorkBuddy 的导入和删除分别用 `POST /wb/api/login/token` 和 `POST /wb/api/remove`。

公开入口包括控制台 `/`、`/index.html`、Trae 授权回调 `/oauth/callback`、连通性检查 `/oauth/probe` 和 QQ 辅助脚本 `/qq/openid-helper.mjs`。
