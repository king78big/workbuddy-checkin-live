# Trae + WorkBuddy 每日签到 · Cloudflare Worker（增强版）

把 **Trae** 和 **WorkBuddy** 两个平台的每日签到搬到云端：不用开电脑、不用装客户端、不用守时间。各登录一次把账号托管进去，之后 Worker 自己续期令牌、按时签到，签完给你发消息，页面上还能看到每个账号剩多少积分、什么时候到期。

**直接部署**用仓库里的 `worker.js`，单文件、无运行时依赖，不用自己构建。**改代码**从 [`src/`](src/) 开始，构建和测试见[开发指南](CONTRIBUTING.md)。

 **与原版的区别**

 **+** 增加了更详细的积分显示

 **+** 增加原版没有的WorkBuddy国际版签到

 **+** 增加了账号access_token登录

 **+** WorkBuddy 和 Trae 账号封禁和限流显示

 **+** 增加了积分曲线更直观的展示了积分用量

 **+** 全新苹果风 UI（v3.1.0）：SF 系字体栈、大圆角卡片、毛玻璃顶栏、明暗双主题自动跟随系统、状态印章与到期预警重设计

 **+** 「即将到期」按账号和积分包分组，展开就能看清未来 15 天每批积分的到期时间和分值

 **-** 删除了Qoder相关代码和显示因为Qoder已停止免费送积分

token登录主要是为了方便接码获取到的账号[e接码](ejiema.com) [token获取器](https://github.com/king78big/workbuddy-token-get)

 **我正在使用的好用插件**

[WorkBuddy接入DSH插件](https://github.com/dingminhua/dsh-connect-workbuddy)

[trae接入DSH插件](https://github.com/dingminhua/dsh-connect-trae)

[dsh内置clash插件](https://github.com/king78big/dsh-clash-online) （虽然是我自己写的但是用WorkBuddy国际版时不翻墙不能用）


WorkBuddy和trae限流和账号封禁部分代码来自
[WorkBuddy接入DSH插件](https://github.com/dingminhua/dsh-connect-workbuddy)
[trae接入DSH插件](https://github.com/dingminhua/dsh-connect-trae)


> **🔎 在线演示：https://king78big.github.io/workbuddy-checkin-live/**
> 点击「进入演示」即可试用签到、账号管理和通知设置。演示页和正式控制台共用同一套界面，所有操作只影响浏览器中的模拟数据，可随时重置。

**一键部署（推荐使用 `main`，当前 v3.3.2）**

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/king78big/workbuddy-checkin-live)

点上面的按钮 → 登录 Cloudflare → 设置 `ADMIN_TOKEN`（页面登录密码）、`MASTER_KEY`（加密密钥，下方有生成方法）。部署后检查[自调用绑定](#自调用绑定self_origin--self)并配置 `CRON_SECRET`，用于写入历史快照和外部定时调用。只在启用 GitHub 双通道时配置 `GH_PAT`。

如需旧版，可[部署固定分支 `release-v3.1.0`](https://deploy.workers.cloudflare.com/?url=https://github.com/king78big/workbuddy-checkin-live/tree/release-v3.1.0)。该分支不含新版签到修复、管理工具和到期时间线。

> **使用前必读：本页底部的「免责协议」。** 这是非官方工具，接口均为逆向所得，账号风险自负。
>
> 想手动部署、或控制每个细节？看 [INSTALL.md](INSTALL.md)。
>
> 本项目基于 [ggzhzc/workbuddy-trae-checkin](https://github.com/ggzhzc/workbuddy-trae-checkin) 的部署产物做增强，不是原作的发布版。原作未声明开源许可，相关权利归原作者；如原作者提出异议，本项目将立即下架。

---

## 支持的平台

|        | Trae          | WorkBuddy     |
| ------ | ------------- | ------------- |
| 加账号   | 抖音扫码 / 导入令牌 | 国内版微信扫码 / 国际版官网登录 / 令牌登录 |
| 签到内容  | 每日积分领取        | 每日签到          |
| 列表显示  | 剩余积分、真实到期时间    | 剩余积分、真实到期时间    |

两个平台共用一套部署、一套 `KV`，数据按 `trae:` / `wb:` 前缀隔离。

---

## 界面预览

以下截图取自本地构建的演示页，使用虚构账号和积分。

| 登录 | 控制台 |
| --- | --- |
| ![登录](docs/screenshots/01-login.png) | ![控制台](docs/screenshots/02-dashboard.png) |

**即将到期**（未来 15 天，按北京时间显示，3 天内到期的积分优先提醒）

![按账号和积分包查看到期时间线](docs/screenshots/06-expiry.png)

**账号与签到状态**（Trae）：

![Trae 账号](docs/screenshots/03-accounts-trae.png)

**账号与签到状态**（WorkBuddy，带连签天数与本期余量）：

![WorkBuddy 账号](docs/screenshots/04-accounts-wb.png)

**通知设置**（Telegram / QQ 机器人，已保存的密钥回显为「已配置 ·尾4位」）：

![通知设置](docs/screenshots/05-notify.png)

---

## 功能特性

1. **自动签到**：默认每天北京时间 08:10 执行，也可点「全部签到」或调用 `/cron`、`/api/run-all`。默认跳过当天已完成且已记录积分的账号。当天全部完成后，重复调用不会再发汇总通知。
2. **令牌登录（v3.0.1 新增）**：不想扫码时，把 `access_token` / `refresh_token` 的 JSON 直接粘进 WorkBuddy 面板的「令牌登录」卡片，点「导入账号」即可，支持一次粘多个账号。详见下方[令牌登录](#令牌登录workbuddy)。
3. **每账号剩余积分 + 到期时间**：余额主行显示最晚一批剩余积分的可用时间，点开行内明细可看各批次。WorkBuddy 总余额使用 `get-user-resource-summary` 返回的 `TotalCredits`，面板分批明细优先使用 `CycleCapacityRemainPrecise`，国内版与国际版两个入口的账号统一展示。
4. **到期提醒**：「即将到期」按账号和积分包名称分组。展开时间线可以查看未来 15 天每批积分的到期时间（北京时间），看完可收起。3 天内到期的批次标为紧急，已过期积分不计入未来 15 天的合计。
5. **剩余积分趋势**：每轮签到后把当日数据写进 KV `hist:log:{trae|wb}`，滚动保留 120 天，前端读取最近 7 天，画剩余积分变化曲线并列出各账号当前余额。
6. **通知结果可见**：每次通知结果写进 KV `notify:last`，页面右上角显示「通知 HH:MM 已发 / 失败」。
7. **双保险 GitHub 通道**：配置后，只在每天的开始时间自动触发一次 GitHub Actions，补签时不重复触发。
8. **管理工具**：可设置签到时间、查操作日志、按分组筛选账号、批量补签或改名、导出近 7 天或 30 天的签到积分报表。开启「临期首选」后，各平台会置顶最早到期且仍有积分的可用账号，只改变控制台排序。

---

## 令牌登录（WorkBuddy）

扫码要用手机、二维码还会在 5–6 分钟后失效；有些时候手边只有一个能复制文本的环境，或者要一次性导入十几个账号。WorkBuddy 面板有一张「**令牌登录 · WorkBuddy**」卡片，用粘贴 token 的方式替代扫码。

### 怎么用

1. 正常登录 WorkBuddy 官网（国内版 `copilot.tencent.com` / 国际版 `www.workbuddy.ai`），从浏览器 DevTools 或你手上的导出文件里拿到 `access_token` / `refresh_token`。
2. 回到控制台 WorkBuddy 面板，把内容**整段**粘进卡片里的多行文本框。
3. 点「导入账号」，下面那行状态提示会逐个账号给出结果：`✅ 昵称（新增）`、`✅ 昵称（已更新）` 或 `❌ 昵称：原因`。

导入成功后会自动清空余额缓存 `bal:cache`，并刷新账号列表和趋势图，不用手动刷新页面。

### 支持的输入格式

| 格式 | 示例 |
| --- | --- |
| 单个对象 | `{"access_token":"...","refresh_token":"..."}` |
| 对象数组（一次导入多个账号） | `[{...},{...}]` |
| Chrome 扩展导出的整段 `auth_raw` 原样 JSON | 内含 `auth.auth` / `account` 嵌套结构，会自行下钻取值 |
| 不合法 JSON 的碎文本 | 按换行、逗号、分号切开，逐段尝试 |
| 只有 `access_token` | 没有 `refresh_token` 也能录入 |

最小可用的一条：

```json
{"access_token":"eyJhbGciOi...","refresh_token":"..."}
```

一次导入两个：

```json
[
  {"access_token":"eyJ...","refresh_token":"..."},
  {"access_token":"eyJ...","refresh_token":"..."}
]
```

### 背后做了什么

- 接口是 `POST /wb/api/login/token`，body 为 `{"text":"<你粘贴的内容>"}`，返回 `{ok, imported, total, results:[{uid,nickname,ok,msg,id,label,region,dup}]}`。
- 只向所属区域提交显式提供的续期凭据。未能确认身份的导入会提示重新登录。
- 通过同一区域的官方账号 ID 识别原记录，保留自定义备注和签到历史。同名的不同账号分别保存。
- 优先使用有效登录状态。接近到期或签到接口拒绝缓存时，使用已配置的刷新凭据尝试一次正常续期。

> 平台可以随时撤销登录授权。建议优先采用官方扫码登录，避免在聊天或公开仓库中粘贴登录数据。

## 架构与数据存储

- **源码与部署文件**：源码按模块放在 `src/`，构建时生成单文件 `worker.js` 和演示页 `docs/index.html`。部署时使用 `--no-bundle`，避免二次打包。
- **两个平台模块**：`Trae`、`WorkBuddy` 两个模块各自处理登录态、令牌续期与签到；顶层 `index_default` 统一鉴权、调度、发通知、写快照。
- **KV 存储（统一 `env.KV` + 前缀）**：
  - `trae:*` / `wb:*`：各平台账号、登录态
  - `hist:log:trae` / `hist:log:wb`：120 天签到历史
  - `notify:config` / `notify:last`：通知配置与最近结果
  - `daydone:*`：当日幂等标记（已签则跳过，不重复发通知）
- **余额缓存**：使用 Cloudflare Cache API，默认保存 5 分钟，点击「各账号剩余积分」右上角的更新时间可强制刷新。
- **加密**：账号令牌用 `MASTER_KEY` 经 HKDF-SHA256 派生子密钥后 AES-GCM 加密存进 KV，不落明文。
- **密钥的真相**：代码里 `traeEnv()` / `wbEnv()` 分别把 `TRAE_MASTER_KEY` / `WB_MASTER_KEY` 填成同一个 `env.MASTER_KEY`，`kvFor()` 也统一走 `env.KV` 加前缀。所以**实际生效的加密密钥只有一个 `MASTER_KEY`、存储只有一个 `KV` 命名空间**，不需要任何 `TRAE_*` / `WB_*` 之类的额外绑定或密钥。

---

## 环境要求

- 一个 Cloudflare 账号（免费版够用，Workers 免费额度每天 10 万次请求）
- 一键部署：只需浏览器登录 Cloudflare
- 方式一（wrangler）：本机能装 `wrangler`（通过 npm/pnpm）
- 方式二（`wb_deploy.mjs`）使用 Node.js 22 或更高版本，仅适用于升级已有部署
- 一个密码管理器：`MASTER_KEY` 与 `ADMIN_TOKEN` 丢了都只能重置

---

## 部署步骤

首选顶部的一键部署按钮；想手动控制细节，用下面的 wrangler 方式。两种方式部署的都是同一个 `worker.js` 打包产物。

### 方式一：`wrangler deploy --no-bundle`（手动）

`wrangler.toml` 已声明好唯一的 `KV` 绑定（id 留空，部署时自动创建）与 `[vars]`、Cron。把 `name` 和 `SELF` 绑定的 `service` 改成同一个 Worker 名，设置好 `SELF` 后可将 `SELF_ORIGIN` 留空。

```bash
npm i -g wrangler
wrangler login
# KV id 留空即可，Cloudflare 会自动创建命名空间并绑定；
# 如需手动指定：wrangler kv namespace create KV，再把返回 id 填进 wrangler.toml
wrangler secret put ADMIN_TOKEN
wrangler secret put MASTER_KEY
wrangler secret put CRON_SECRET
# 仅启用 GitHub 双通道时需要
# wrangler secret put GH_PAT
wrangler deploy --no-bundle
```

> **`--no-bundle` 必须加**：`worker.js` 已经是打包产物，再让 esbuild 处理一遍只会引入风险。

### 方式二 · 用 `wb_deploy.mjs` 升级已有 Worker

此命令只替换代码，保留现有 KV、Secret、服务绑定和定时触发器。首次部署或需要更改配置时请使用方式一。升级前核对自己的 Worker 名称，确认已在运行本项目。

| 环境变量 | 要求 | 用途 |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | 必填 | 读取和更新 Worker 代码。通过本地环境安全注入，无需写入源码 |
| `CLOUDFLARE_ACCOUNT_ID` | 必填 | Cloudflare 账户 ID |
| `CF_SCRIPT_NAME` | 可选 | 目标 Worker 名，默认 `workbuddy-checkin` |

在项目根目录先运行 `node wb_deploy.mjs --check`，离线检查包版本和目标名称。确认无误后运行 `node wb_deploy.mjs`。如果线上代码已经一致，脚本会跳过上传。上传后会重新读取线上代码并核对内容。失败时返回非零退出码。

### 修改源码后构建和自检

首次开发或依赖锁文件变化时，先用 `npm ci` 安装依赖。修改 `src/` 后，在仓库根目录构建并测试。直接改 `worker.js` 或 `docs/index.html` 的内容会在下次构建时被覆盖。

```bash
npm ci
npm run build
npm test
```

`npm run build` 同步生成 Worker 和演示页，`npm test` 会检查构建产物与源码是否一致。提交时请包含更新后的两个文件，方便其他人直接部署和预览。目录和测试说明见 [CONTRIBUTING.md](CONTRIBUTING.md)。

---

## Secrets 与变量说明

### Secrets

| Secret | 必需 | 说明 |
| --- | --- | --- |
| `ADMIN_TOKEN` | ✅ | 控制台登录密码 + 管理接口鉴权，自行设置，建议 16 位以上 |
| `MASTER_KEY` | ✅ | 唯一实际生效的加密密钥：32 字节随机值的 base64（44 字符，`=` 结尾），加密所有账号令牌。**丢失 = 全部重新扫码** |
| `GH_PAT` | 仅 GitHub 双通道需要 | GitHub Personal Access Token，触发另一个仓库的 Actions workflow |
| `CRON_SECRET` | 外部调用需要 | `/cron` 和 `/api/snapshot` 使用独立密钥。未配置时这两个接口不可用，内置定时签到仍可运行并直接写入快照 |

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

要启用双通道，先把 `GH_REPO`、`GH_REF` 和 `GH_WORKFLOW` 改成自己的仓库、分支和工作流，再配置 `GH_PAT`。Worker 在每天的开始时间发起调度，也可用 `/trigger-github` 手动触发。

### KV 命名空间绑定

`wrangler.toml` 只声明一个 KV 绑定：`KV`（id 留空，部署时自动创建）。代码统一走 `env.KV` 加前缀（`trae:` / `wb:`）隔离数据，不再需要 `TRAE_KV` / `WB_KV` 等额外绑定。

### 自调用绑定（`SELF_ORIGIN` + `SELF`）

请优先将 `SELF` 绑定到当前 Worker。`SELF_ORIGIN` 默认为空，只在没有 `SELF` 服务绑定时使用。

| 类型 | 名称 | 值 | 作用 |
| --- | --- | --- | --- |
| `plain_text` | `SELF_ORIGIN` | 例如 `https://checkin.example.com` | 可选。只填写自己的 Worker HTTPS 地址，供未配置 `SELF` 时使用 |
| `service` | `SELF` | 自己的 Worker 名（如 `workbuddy-checkin`） | 用于分派签到、刷新余额和记录历史快照 |

「全部签到」和「刷新余额」会将各账号的任务分派到独立的 Worker 调用，降低单次请求的子请求用量。建议使用 `SELF`，避免同域访问受限。

---

## 接口列表

管理接口使用 `X-Admin-Token` 请求头。`/cron` 和 `/api/snapshot` 使用 `X-Cron-Secret`。请勿将密钥放在 URL 中。

| 路径 | 方法 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `/` 或 `/index.html` | GET | 页面内登录 | 控制台页面 |
| `/cron` | GET | Cron Secret | 手动触发全量签到（当日已签则幂等短路） |
| `/oauth/callback` | GET | 无 | Trae OAuth 回调 |
| `/oauth/probe` | GET | 无 | 探针，返回 `ok` |
| `/api/ping` | GET | ADMIN_TOKEN | 存活检查 |
| `/api/run-all` | POST | ADMIN_TOKEN | 手动全量签到（`?force=1` 强制） |
| `/api/balance` | GET | ADMIN_TOKEN | 各平台余额（`?force=1` 强制刷新，默认 5 分钟缓存） |
| `/api/history` | GET | ADMIN_TOKEN | 签到历史（`?days=N`）与最近通知状态 |
| `/api/snapshot` | POST | Cron Secret | 只写当日快照，不发起签到 |
| `/api/tools` | GET/POST | ADMIN_TOKEN | 读取管理设置、保存配置或执行批量操作 |
| `/api/tools/logs` | GET | ADMIN_TOKEN | 最近 100 条操作记录 |
| `/api/update/check` | GET | ADMIN_TOKEN | 检查 GitHub 上是否有更高版本 |
| `/api/update/pull` | POST | ADMIN_TOKEN | 拉取新版本并更新 Worker 代码 |
| `/api/notify` | GET/POST | ADMIN_TOKEN | 读取 / 保存通知配置 |
| `/api/notify/test` | POST | ADMIN_TOKEN | 发送测试通知 |
| `/qq/openid-helper.mjs` | GET | 无 | QQ openid 辅助脚本 |
| `/trae` 或 `/wb` | GET | 无 | 302 重定向回首页 |
| `/trae/*` | * | 子模块自行鉴权 | 转发 Trae 平台接口（含 `/trae/api/run`） |
| `/wb/*` | * | 子模块自行鉴权 | 转发 WorkBuddy 平台接口（含 `/wb/api/login/token` 令牌登录） |
| `/trigger-github` | GET/POST | ADMIN_TOKEN | 触发 GitHub Actions workflow |
| 其它 | * | — | 返回 `{"error":"not found"}` 404 |

---

## 定时任务（Cron）

`wrangler.toml` 中的 `*/5 * * * *` 让 Worker 每 5 分钟核对一次时间。实际签到时间在控制台底部「管理工具 → 定时设置」里调整，按照北京时间填写，精确到 5 分钟，不能跨天。

| 开始时间 | 结束时间 | 执行方式 |
| --- | --- | --- |
| 08:10 | 08:10 | 默认每天只签一次 |
| 08:10 | 09:00 | 08:10 签到，09:00 只补签当天未完成的账号 |

旧版升级时，到 Worker → Settings → Triggers → Cron Triggers 将原触发器替换为 `*/5 * * * *`。其他时刻不会触发签到或 GitHub Actions。独立调用 `/cron` 不受面板时间限制。

---

## 常见问题

**账号需要重新登录时如何保留记录？**

在余额卡或 WorkBuddy 账号行点「重新登录」，使用对应的原账号完成官方登录。同区且官方账号 ID 一致时，系统原地更新登录状态。扫错账号不会覆盖记录。完成后可点「全部签到」补签，已确认完成且积分已记录的账号会跳过。历史记录由控制台保留，平台实际连签天数以官方为准。

单次 401、服务错误或聊天检测失败不足以判定令牌过期。只有登录已过期且无续期凭据，或平台明确拒绝续期，才会提示重新登录。

**定时任务为什么不发通知？**
先在「管理工具」核对定时设置和操作日志。当天已全部完成时会跳过重复签到和通知。若有失败记录，再检查通知配置、平台配额和渠道测试结果。

**余额和客户端显示的差几十？**
面板余额缓存 5 分钟，点击余额更新时间可立即刷新。WorkBuddy 总余额来自 `get-user-resource-summary` 的 `TotalCredits`，面板分批明细优先取 `CycleCapacityRemainPrecise`，缺失时依次取 `CycleCapacityRemain` 和 `CapacityRemain`。点开账号行可查看分批明细。

**令牌登录和扫码，我该用哪个？**
日常使用建议扫码。只导入访问令牌时，过期后需重新登录。

**趋势图为什么只有一条线/一个点？**
历史是每天签到后写进 `hist:log:{trae|wb}` 的，新加的账号第一天还没历史，先显示当前余额，并提示「从今天开始记录，每日签到后自动累积」。跑过几轮就有了。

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

## 变更日志

### v3.3.2

- WorkBuddy 可从余额或账号列表发起原账号重新登录，按区域和官方账号 ID 核对身份，保留备注与签到历史。
- 签到优先使用仍有效的登录状态。明确需要重新授权的账号会暂停自动余额查询 30 分钟，定时签到不受这一暂停影响。
- 查询不完整时仅显示已知余额的小计和缺失账号数。趋势图将未知值留空，账号表给旧余额标注「上次记录」。

### v3.3.1

- 修复部分 Worker 运行环境拒绝重定向参数而导致余额为空、更新检查失败的问题。内部请求、更新和回调按原地址请求，遇到重定向就报告失败。

### v3.3.0

- 将开发源码拆分到 `src/`，保留单文件部署。安装依赖后，用 `npm run build` 同步生成 `worker.js` 和 `docs/index.html`，用 `npm test` 检查构建一致性。
- 「即将到期」改为可展开、收起的时间线。按账号和包名归组，列出未来 15 天每批积分的到期时间和分值。3 天内到期的批次标为紧急，已过期积分不计入合计。
- 控制台和通知共用到期时间、分组和合计逻辑，兼容秒与毫秒时间戳。
- 修复单账号响应为空时误判全部签到成功、跨午夜误标次日已完成、导入和改名写入失败时仍提示成功的问题。
- 上传脚本与控制台共用只更新代码的实现，上传时保留既有绑定。首次部署请使用 Wrangler 或一键部署。
- 同步更新在线演示和截图，使用模拟账号与积分。

### v3.2.1

- 分开判断聊天检测和签到结果，聊天接口单次返回 401 或 403 不再直接判定令牌失效。当天已经签到并记录积分的账号默认跳过，避免重复请求覆盖成功状态。
- 调整桌面表格和手机卡片布局，缩短异常提示。GitHub 更新提示只在发现更高版本时出现。
- 开放定时设置、操作日志、批量操作、账号分组、数据报表、临期首选、Webhook 通知和通知代理。升级时请同步[定时触发器](#定时任务cron)。

### v3.1.0

- **全新苹果风 UI。** 整套界面按 Apple 官网视觉语言重写：SF 系统字体栈（-apple-system / PingFang SC）、`#f5f5f7` 浅灰底 + `#0071e3` 主蓝、大圆角卡片（18px）、柔和双层阴影、毛玻璃顶栏（backdrop-filter）；明暗双主题一键切换并自动跟随系统偏好，深色模式用纯黑 + `#0a84ff` 的 iOS 配色。
- **重做信息层级。** 顶部 hero 大标题「一切，自动。」+ 实时徽章（今日已签 x/y、今日获得 +N）；各账号剩余积分合并为两张大数字卡；即将到期积分包聚合成独立预警条（红色紧急 / 黄色预警）；账号表格行内改为胶囊状态签（已签 / 待签 / 签到失败 / 限流 / 封禁），封禁与限流行的敏感字段自动模糊并盖斜置印章。
- **交互细节。** 按钮按下有 0.96 缩放回弹，分段控件（Trae / WorkBuddy）改为 iOS 风滑块，通知与弹窗带背景模糊遮罩，移动端断点全部重排。
- **同步更新在线演示页**（GitHub Pages）为新 UI，演示层逻辑不变：数据仍只存浏览器 localStorage，随便输个密码即可体验。
- 版本号 / `BUILD` 常量均为 `3.1.0`。

### v3.0.10

- **修复：余额主行的「剩余 N 天」终于等于真实可用时间。** v3.0.9 的变更日志写的是「主行给全部积分彻底归零的时间」，但代码里 `liveExpText()` 仍然拿最早一批的 `expireAt` 去算，`lastExpireAt` 算出来又被丢掉。结果一个 1159.39 分的账号（其中 9.39 分 17.5 天后到期、1150 分 30 天后才到期）主行显示「17 天」，和实际能用到 30 天对不上。现在主行一律取 `lastExpireAt`（一年内最晚一批还有余额的包），算出来就是 30 天；没时间戳的老快照走 `lastDays` 兜底，也不会再退回最早一批。
- **修复：兜底路径把「最早一批」当成了全部积分到期。** `balExpText()` 在没有绝对时间戳时会退回服务端的 `days`（最早一批），现在改为优先用 `lastDays`，并且不再拼「17 天→30 天」这种把主行撑破的区间——行内只留一个数，`最早 / 最晚` 两个时刻放展开区与悬浮提示里。
- **修复：在线演示页（GitHub Pages）口径同步，并自己往下走。** 演示页的 `balance()` 之前没有 `lastDays / lastExpireAt`，主行永远显示最早一批；现在按每包最晚到期时间补出 `lastDays`，并且加了 15 秒定时器按绝对时间戳重算文案——页面挂着不动时天数会继续减少，不再停在打开那一刻。
- 新增 `tools/test-expiry-text.mjs`：直接从 `worker.js` 里抠出真实函数做断言（真实账号、单批、紧急/预警档、全过期、长期、老快照、秒级时间戳等 11 项），防止这条口径再被改回去。
- 版本号 / `BUILD` 常量均为 `3.0.10`。

### v3.0.9

- **修复：剩余积分时间不再是「最早一批到期」而是真实可用时间。** 积分是分批到期的（例如某账号共 1159.9 分，其中只有 9.88 分在 18 天后到期，剩下 1150 分要 30 天后才到期）。以前主行直接写最早那批的倒计时，看上去像「18 天后积分全没了」。现在主行给的是**全部积分彻底归零的时间**，展开区同时列出「最早 2027-01-01 19:24 · 最晚 2027-01-14 08:10」，两个时刻都摆出来，谁也不骗。
- **修复：剩余时间区间挤成一行溢出、撑出横向滚动条。** 区间文案改为紧凑格式（`18 天→30 天`，不足一天的那一头才带小时），时间列宽改成可收缩（`minmax()`），移动端断点同步收窄，长文案走省略号，`title` 里仍是完整信息。
- **修复：即将到期提示条同样改用天数表述**，和主列表口径一致，不再一处「18 天 7 小时」一处「18 天」。
- 版本号 / `BUILD` 常量均为 `3.0.9`。

### v3.0.1

- **新增：WorkBuddy 令牌登录。** WorkBuddy 面板右侧新增「令牌登录 · WorkBuddy」卡片，粘贴 `access_token` / `refresh_token` 的 JSON 即可导入账号，支持单对象、对象数组、Chrome 扩展导出的整段 `auth_raw`，一次可导入多个账号；自动按 uid 查重，重复的只更新不新增。新接口 `POST /wb/api/login/token`。
- **变更：收益趋势改为「剩余积分趋势」，每个账号一张卡。** 每个账号单独一张卡片，曲线画该账号自己剩余积分的逐日变化，大数字是该账号的实时余额。历史快照从 `2026-12-03` 起才按账号记录，老账号前几天没有按账号的数据——这种情况不造假：先用该平台合计的真实走势顶上，字幕标注「平台合计走势 · 账号明细从今天起记录」；等逐日快照攒到 2 个点，自动切换成账号自己的曲线。数据仍写 KV `hist:log:{trae|wb}`，滚动保留 120 天，前端读最近 7 天。
- **修复：WorkBuddy 积分虚高。** 剩余积分改用 `get-user-resource-summary` 返回的 `CycleRemainCapacity`（实时剩余），不再用初始容量；国内版 / 国际版两个入口的账号统一展示。
- **变更：过期提醒阈值 7 天 → 15 天。** 剩余不足 15 天标记黄色，不足 3 天标红为紧急。
- **修复：页面所有按钮点了没反应。** `PAGE` 模板字符串里的 `'\n'` 被解析成真换行，导致浏览器端脚本语法错误、整段不执行，登录按钮也失灵。改用 `'\\n'`，并新增 `tools/check-page.mjs` 在部署前把 `PAGE` 真正渲染出来校验页面脚本，避免同类问题再上线。
- 版本号 / `BUILD` 常量均为 `3.0.1`。

---

## 附：仓库

- GitHub 仓库：https://github.com/king78big/workbuddy-checkin-live
- **在线演示（GitHub Pages，纯前端模拟）：https://king78big.github.io/workbuddy-checkin-live/**
- 当前版本：[v3.3.2（main）](https://github.com/king78big/workbuddy-checkin-live/tree/main)
- 历史版本：[v3.1.0](https://github.com/king78big/workbuddy-checkin-live/releases/tag/v3.1.0)
- 历史版本：v2.0.0（https://github.com/king78big/workbuddy-checkin-live/releases/tag/v2.0.0）
