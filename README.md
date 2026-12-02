# Trae + WorkBuddy 每日签到 · Cloudflare Worker（增强版）

把 **Trae** 和 **WorkBuddy** 两个平台的每日签到搬到云端：不用开电脑、不用装客户端、不用守时间。各登录一次把账号托管进去，之后 Worker 自己续期令牌、按时签到，签完给你发消息，页面上还能看到每个账号剩多少积分、什么时候到期。

全部代码在 `worker.js` 一个文件里，是打包产物，没有构建步骤、没有运行时依赖。

> **🔎 在线演示：https://king78big.github.io/workbuddy-checkin-live/**
> 和部署后的控制台**是同一份界面**（同一套 HTML/CSS/渲染逻辑），只是把后端换成了浏览器里的模拟数据。不用部署、不用登录，随便填个密码就进得去，签到、改名、删号、通知设置都能真的点。数据只存在你自己浏览器里（左下角有「重置」），不发任何网络请求，不含任何真实账号信息。

> **一键部署（推荐）：**

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/king78big/workbuddy-checkin-live)

点上面的按钮 → 登录 Cloudflare → 填 `ADMIN_TOKEN`（页面登录密码）、`MASTER_KEY`（加密密钥，下方有生成方法）和 `GH_PAT`（双通道，可选）→ 部署完成。KV 命名空间会**自动创建并绑定**，不用手动建。

> **使用前必读：本页底部的「免责协议」。** 这是非官方工具，接口均为逆向所得，账号风险自负。
>
> 想手动部署、或控制每个细节？看 [INSTALL.md](INSTALL.md)。
>
> 本项目基于 [ggzhzc/workbuddy-trae-checkin](https://github.com/ggzhzc/workbuddy-trae-checkin) 的部署产物做增强，不是原作的发布版。原作未声明开源许可，相关权利归原作者；如原作者提出异议，本项目将立即下架。

---

## 支持的平台

|        | Trae          | WorkBuddy     |
| ------ | ------------- | ------------- |
| 加账号   | 抖音扫码          | 微信扫码          |
| 签到内容  | 每日积分领取        | 每日签到          |
| 列表显示  | 剩余积分、最早到期     | 剩余积分、最早到期     |

两个平台共用一套部署、一套 `KV`，数据按 `trae:` / `wb:` 前缀隔离。

---

## 界面预览

下面的截图全部来自上面那个在线演示站，账号和积分都是演示数据。

| 登录 | 控制台 |
| --- | --- |
| ![登录](docs/screenshots/01-login.png) | ![控制台](docs/screenshots/02-dashboard.png) |

**账号与签到状态**（Trae）：

![Trae 账号](docs/screenshots/03-accounts-trae.png)

**账号与签到状态**（WorkBuddy，带连签天数与本期余量）：

![WorkBuddy 账号](docs/screenshots/04-accounts-wb.png)

**通知设置**（Telegram / QQ 机器人，已保存的密钥回显为「已配置 ·尾4位」）：

![通知设置](docs/screenshots/05-notify.png)

---

## 功能特性

1. **自动签到**：Cron 定时跑，或手动点「全部签到」、打 `/cron`、`/api/run-all`，同一套 `runAll()` 链路，签完必发汇总通知。
2. **每账号剩余积分 + 到期时间**：直接查平台资源接口，显示「还有余额的包里最早过期的那一个」，点开行内明细可看全部积分包。
3. **收益趋势**：每轮签到后把当日数据写进 KV `hist:log:{platform}`，滚动保留 120 天，前端画 30 天到账折线。
4. **通知结果可见**：每次通知结果写进 KV `notify:last`，页面右上角显示「通知 HH:MM 已发 / 失败」。
5. **双保险 GitHub 通道**：Worker 每次定时跑完，还会触发另一个仓库的 GitHub Actions workflow（见下文 Secrets 说明）。

---

## 架构与数据存储

- **单文件**：`worker.js` 是打包产物，直接部署，不能再交给 esbuild 二次打包。
- **两个平台模块**：`Trae`、`WorkBuddy` 两个模块各自处理登录态、令牌续期与签到；顶层 `index_default` 统一鉴权、调度、发通知、写快照。
- **KV 存储（统一 `env.KV` + 前缀）**：
  - `trae:*` / `wb:*`：各平台账号、登录态
  - `bal:cache`：余额缓存（2 分钟）
  - `hist:log:trae` / `hist:log:wb`：120 天签到历史
  - `notify:config` / `notify:last`：通知配置与最近结果
  - `daydone:*`：当日幂等标记（已签则跳过，不重复发通知）
- **加密**：账号令牌用 `MASTER_KEY` 经 HKDF-SHA256 派生子密钥后 AES-GCM 加密存进 KV，不落明文。
- **密钥的真相**：代码里 `traeEnv()` / `wbEnv()` 分别把 `TRAE_MASTER_KEY` / `WB_MASTER_KEY` 填成同一个 `env.MASTER_KEY`，`kvFor()` 也统一走 `env.KV` 加前缀。所以**实际生效的加密密钥只有一个 `MASTER_KEY`、存储只有一个 `KV` 命名空间**，不需要任何 `TRAE_*` / `WB_*` 之类的额外绑定或密钥。

---

## 环境要求

- 一个 Cloudflare 账号（免费版够用，Workers 免费额度每天 10 万次请求）
- 一键部署：只需浏览器登录 Cloudflare
- 方式一（wrangler）：本机能装 `wrangler`（通过 npm/pnpm）
- 方式二（`wb_deploy.mjs`）：本机有 Node.js
- 一个密码管理器：`MASTER_KEY` 与 `ADMIN_TOKEN` 丢了都只能重置

---

## 部署步骤

首选顶部的一键部署按钮；想手动控制细节，用下面的 wrangler 方式。两种方式部署的都是同一个 `worker.js` 打包产物。

### 方式一：`wrangler deploy --no-bundle`（手动）

`wrangler.toml` 已声明好唯一的 `KV` 绑定（id 留空，部署时自动创建）与 `[vars]`、Cron，改好自己的 Worker 名字后直接部署：

```bash
npm i -g wrangler
wrangler login
# KV id 留空即可，Cloudflare 会自动创建命名空间并绑定；
# 如需手动指定：wrangler kv namespace create KV，再把返回 id 填进 wrangler.toml
wrangler secret put ADMIN_TOKEN
wrangler secret put MASTER_KEY
wrangler secret put GH_PAT
wrangler deploy --no-bundle
```

> **`--no-bundle` 必须加**：`worker.js` 已经是打包产物，再让 esbuild 处理一遍只会引入风险。

### 方式二：`wb_deploy.mjs`（备选，纯 fetch，不需要 wrangler）

脚本读取环境变量并调用 Cloudflare API 上传脚本，需要这些环境变量：

| 环境变量 | 必需 | 说明 |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | ✅ | Cloudflare API 令牌 |
| `CLOUDFLARE_ACCOUNT_ID` | ✅ | 账户 ID，在 Cloudflare 控制台右侧栏可复制 |
| `CLOUDFLARE_KV_NAMESPACE_ID` | ✅ | KV 命名空间 `KV` 的 id（`wrangler kv namespace create KV` 获取） |

> 代码只使用 `env.KV` 一个绑定，脚本也只声明这一个，不再需要 `TRAE_KV` / `WB_KV`。KV 命名空间与 Secret 需先建好，详见 [INSTALL.md](INSTALL.md)。

```bash
export CLOUDFLARE_API_TOKEN='<你的令牌>'
export CLOUDFLARE_ACCOUNT_ID='<你的账户 id>'
export CLOUDFLARE_KV_NAMESPACE_ID='<KV id>'
node wb_deploy.mjs
```

Windows PowerShell 等价写法：

```powershell
$env:CLOUDFLARE_API_TOKEN='<你的令牌>'
$env:CLOUDFLARE_ACCOUNT_ID='<你的账户 id>'
$env:CLOUDFLARE_KV_NAMESPACE_ID='<KV id>'
node wb_deploy.mjs
```

> `wb_deploy.mjs` 会检查 PUT 响应状态：失败时打印 HTTP 状态与响应体，并以退出码 1 结束，可直接接 CI。

---

## Secrets 与变量说明

### Secrets

| Secret | 必需 | 说明 |
| --- | --- | --- |
| `ADMIN_TOKEN` | ✅ | 控制台登录密码 + 管理接口鉴权，自行设置，建议 16 位以上 |
| `MASTER_KEY` | ✅ | 唯一实际生效的加密密钥：32 字节随机值的 base64（44 字符，`=` 结尾），加密所有账号令牌。**丢失 = 全部重新扫码** |
| `GH_PAT` | ✅（用于双通道） | GitHub Personal Access Token，触发另一个仓库的 Actions workflow |
| `CRON_SECRET` | 可选 | `/cron` 独立鉴权密钥。**未配置时 `/cron` 直接返回 500，不再回退 `ADMIN_TOKEN`**；定时触发的 `scheduled` 不受影响 |

这三个 Secret（`ADMIN_TOKEN` / `MASTER_KEY` / `GH_PAT`）连同 `KV` 绑定，与 `package.json` 的 `cloudflare.bindings`、`.dev.vars.example` 完全一致。

生成 `MASTER_KEY`（浏览器 F12 → Console）：

```js
btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
```

结果一定是 **44 个字符、以 `=` 结尾**。

### 文本变量（vars）

| 变量 | 值 | 说明 |
| --- | --- | --- |
| `GH_REF` | `main` | 触发 workflow 的分支 |
| `GH_REPO` | `king78big/workbuddy-daily-actions` | 被触发的 GitHub 仓库 |
| `GH_WORKFLOW` | `workbuddy.yml` | 被触发的 workflow 文件名 |

Worker 的 `scheduled` 每次跑完签到后，会通过 `GH_PAT` 调用 GitHub Actions `dispatches` 接口触发 `king78big/workbuddy-daily-actions` 的 `workbuddy.yml`（`/trigger-github` 接口也可手动触发）。

### KV 命名空间绑定

`wrangler.toml` 只声明一个绑定：`KV`（id 留空，部署时自动创建）。代码统一走 `env.KV` 加前缀（`trae:` / `wb:`）隔离数据，不再需要 `TRAE_KV` / `WB_KV` 等额外绑定。

---

## 接口列表

鉴权方式：管理接口用 `X-Admin-Token` 请求头（或 `Authorization: Bearer <token>`）；`/cron` 用 `X-Cron-Secret` 请求头。**两者都不再接受 URL 查询参数**，密钥不会出现在访问日志和浏览器历史里。

| 路径 | 方法 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `/` 或 `/index.html` | GET | 页面内登录 | 控制台页面 |
| `/cron` | GET | Cron Secret | 手动触发全量签到（当日已签则幂等短路） |
| `/oauth/callback` | GET | 无 | Trae OAuth 回调 |
| `/oauth/probe` | GET | 无 | 探针，返回 `ok` |
| `/api/ping` | GET | ADMIN_TOKEN | 存活检查 |
| `/api/run-all` | POST | ADMIN_TOKEN | 手动全量签到（`?force=1` 强制） |
| `/api/balance` | GET | ADMIN_TOKEN | 各平台余额（`?force=1` 强制刷新，默认 2 分钟缓存） |
| `/api/history` | GET | ADMIN_TOKEN | 签到历史（`?days=N`）与最近通知状态 |
| `/api/snapshot` | POST | ADMIN_TOKEN | 写当日快照 |
| `/api/notify` | GET/POST | ADMIN_TOKEN | 读取 / 保存通知配置 |
| `/api/notify/test` | POST | ADMIN_TOKEN | 发送测试通知 |
| `/qq/openid-helper.mjs` | GET | 无 | QQ openid 辅助脚本 |
| `/trae` 或 `/wb` | GET | 无 | 302 重定向回首页 |
| `/trae/*` | * | 子模块自行鉴权 | 转发 Trae 平台接口（含 `/trae/api/run`） |
| `/wb/*` | * | 子模块自行鉴权 | 转发 WorkBuddy 平台接口 |
| `/trigger-github` | GET/POST | ADMIN_TOKEN | 触发 GitHub Actions workflow |
| 其它 | * | — | 返回 `{"error":"not found"}` 404 |

---

## 定时任务（Cron）

Cloudflare Cron **只认 UTC**，换算为 **北京时间 = UTC + 8**。`wrangler.toml` 默认已配：

| Cron | 北京时间 |
| --- | --- |
| `10 0 * * *` | 08:10 |

想一天跑多次可再加（每跑一次发一条通知）：

| Cron | 北京时间 |
| --- | --- |
| `10 0 * * *` | 08:10 |
| `17 4 * * *` | 12:17 |
| `37 15 * * *` | 23:37 |

配置位置：Worker → Settings → Triggers → Cron Triggers。签到接口幂等，多跑不会重复加分，但每次都会发一条通知；不想一天收多条，只留 `10 0 * * *` 即可。

---

## 常见问题

**定时任务为什么不发通知？**
先看页面右上角有没有「通知 HH:MM 失败」：有就是发出去了但对方拒收（QQ 配额用完等），没有就是没跑或没配通知。

**余额和客户端显示的差几十？**
接口返回的是实时值，页面有 2 分钟缓存（点右上角时间强制刷新）。点开账号行看积分包明细，能对上是哪一个包。

**`MASTER_KEY` 丢了会怎样？**
所有账号令牌解不开，等同于全部重新扫码。没有后门，找不回来。

**为什么只有一个 `MASTER_KEY`？**
代码里 `traeEnv()` / `wbEnv()` 都把平台子模块的 `*_MASTER_KEY` 填成同一个 `env.MASTER_KEY`，所以只需维护一个加密密钥。

---

## 免责协议

**使用本项目前请完整阅读。继续使用即视为无条件接受以下全部条款。**

1. **本项目与官方无关。** 与 Trae、WorkBuddy 及其任何关联公司、运营方均无任何关系，未获授权、未获认可、未获背书。名称仅用于描述功能对象。
2. **所有接口均为逆向所得。** 平台方随时可能修改接口、加密方式或风控策略，导致功能失效、账号异常或数据丢失，本项目不对可用性与稳定性作任何承诺。
3. **账号风险自负。** 自动签到、领取积分等行为可能违反平台服务条款，可能导致限流、清空积分、封禁账号。使用即视为你自愿承担全部后果，作者不承担任何责任。
4. **密钥与数据由你自行保管。** 所有账号令牌加密后存放在你自己的 Cloudflare KV 中，`MASTER_KEY` 一旦丢失无法找回。作者无法访问、不会收集、也无能力恢复你的任何数据。
5. **不作任何担保。** 本软件按「现状」提供，不附带任何明示或暗示的担保。因使用或无法使用本软件导致的任何直接、间接、附带、惩罚性损失，作者一律不承担责任。
6. **上游归属。** 核心代码来自 [ggzhzc/workbuddy-trae-checkin](https://github.com/ggzhzc/workbuddy-trae-checkin)，本项目是在其部署产物上做的增强，非原作者发布版。原作未声明开源许可，相关权利归原作者；如原作者提出异议，本项目将立即下架。
7. **禁止商用与售卖。** 不得将本项目或其修改版用于售卖、付费代部署、引流收费等商业用途，不得移除本免责协议。
8. **合规义务在使用者。** 你需自行确认所在地区法律与平台条款允许此类自动化操作，因违规产生的法律责任由你承担。

**不接受以上条款，请立即停止使用并删除本项目全部内容。**

---

## 附：仓库

- GitHub 仓库：https://github.com/king78big/workbuddy-checkin-live
- **在线演示（GitHub Pages，纯前端模拟）：https://king78big.github.io/workbuddy-checkin-live/**
- Release v2.0.0：https://github.com/king78big/workbuddy-checkin-live/releases/tag/v2.0.0
