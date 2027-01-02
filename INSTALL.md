# 安装文档

从零把这套签到跑到自己的 Cloudflare 账号上。

装完之后：**Trae 和 WorkBuddy 两个平台**自动签到、签到完给你发消息、页面上能看到每个账号剩多少积分、什么时候到期。

> **使用前先读 [README 的免责协议](README.md#免责协议)。**
>
> 如果不会安装：下载一个 WorkBuddy，用 DeepSeek 最新模型，把本仓库链接丢给它，让它按本文档帮你装。

---

## 前置准备

- 一个 Cloudflare 账号（免费版够用，Workers 免费额度每天 10 万次请求）
- 你想托管的那几个平台的登录方式（Trae 用抖音、WorkBuddy 国内版用微信、国际版用官网账号，也可以用令牌登录）
- 一个密码管理器：`MASTER_KEY` 与 `ADMIN_TOKEN` 丢了都只能重置，没有找回途径
- 一键部署需要浏览器登录 Cloudflare；方式一需要能装 `wrangler`；方式二需要 Node.js

---

## 一键部署（首选）

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/king78big/workbuddy-checkin-live)

点按钮部署 `main`（当前 v3.3.2）→ 登录 Cloudflare → 填 `ADMIN_TOKEN`（页面登录密码）、`MASTER_KEY`（加密密钥，下方有生成方法）。部署后配置 `CRON_SECRET` 用于历史快照和外部调用。只在启用 GitHub 双通道时配置 `GH_PAT`。

首次使用前检查 `KV` 绑定。将 `SELF` 服务绑定指向自己的 Worker，`SELF_ORIGIN` 可以留空。未配置 `SELF` 时，备用地址只能填写自己部署的 Worker HTTPS 地址。

---

## 方式一：`wrangler deploy --no-bundle`（手动）

`wrangler.toml` 已声明唯一的 `KV` 绑定（id 留空，部署时自动创建）与 `[vars]`、Cron。把 `name` 和 `SELF` 绑定的 `service` 改为同一个 Worker 名，设置好 `SELF` 后可将 `SELF_ORIGIN` 留空。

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

---

## 方式二 · 用 `wb_deploy.mjs` 升级已有 Worker

此命令只替换代码，保留现有 KV、Secret、服务绑定和定时触发器。首次部署或需要更改配置时请使用方式一。升级前核对自己的 Worker 名称，确认已在运行本项目。

| 环境变量 | 要求 | 用途 |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | 必填 | 读取和更新 Worker 代码。通过本地环境安全注入，无需写入源码 |
| `CLOUDFLARE_ACCOUNT_ID` | 必填 | Cloudflare 账户 ID |
| `CF_SCRIPT_NAME` | 可选 | 目标 Worker 名，默认 `workbuddy-checkin` |

在项目根目录先运行 `node wb_deploy.mjs --check`，离线检查包版本和目标名称。确认无误后运行 `node wb_deploy.mjs`。如果线上代码已经一致，脚本会跳过上传。上传后会重新读取线上代码并核对内容。失败时返回非零退出码。

---

## 生成密钥

生成 `MASTER_KEY`（浏览器按 F12 → Console → 粘贴执行）：

```js
btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
```

输出一定是 **44 个字符、以 `=` 结尾**。把它存进密码管理器。

- `MASTER_KEY`：加密所有账号令牌的钥匙，**丢失 = 全部重新扫码，泄露 = 别人解得开你的令牌**。
- `ADMIN_TOKEN`：控制台登录密码 + 管理接口鉴权，自行设置，建议 16 位以上，别和别的服务共用。
- `CRON_SECRET`：给 `/cron` 和 `/api/snapshot` 单独设置的随机密钥。未配置时这两个接口会返回 500，内置定时签到仍可运行，并直接写入历史快照。

---

## 登录并添加账号

打开你的 Worker 域名（`https://<名字>.<子域>.workers.dev`），输入 `ADMIN_TOKEN` 登录。

### Trae（抖音扫码）

点「添加账号」→ 抖音扫码确认 → 浏览器会跳到一个打不开的 `127.0.0.1` 页面（正常）→ 复制地址栏**整段链接** → 回控制台粘到「扫码登录 · Trae」的输入框（粘贴即生效）。

> 粘的是扫码之后那个 `127.0.0.1:xxxx/...` 的地址，不是前面授权页的地址。

### WorkBuddy（国内版和国际版）

国内版点「添加账号（国内版）」，在官方登录页用微信扫码确认。国际版点「添加账号（国际版）」，使用 WorkBuddy 国际站账号登录。登录完成后，账号会自动保存。

> 官方登录页禁止被内嵌，所以开的是新窗口。

### 已有账号需要重新登录

点余额行或 WorkBuddy 账号行的「重新登录」，通过官方页面登录原账号。系统会核对区域和官方账号 ID，并保留备注、分组与已有签到记录。身份不符时原记录不变。完成登录后检查当日状态，若尚未签到可点「全部签到」。

部分账号余额不可用时，首页会显示其余账号的小计和缺失数量。账号行的「上次记录」仅供参考。后台查询遇到明确的续期拒绝会暂停 30 分钟，期间仍按设定时间执行签到。

### WorkBuddy（不想扫码时用令牌登录）

扫码要动手机、二维码还有 5–6 分钟时限；批量导入或手机不在手边时，改用 WorkBuddy 面板的「**令牌登录 · WorkBuddy**」卡片。

1. 先在官网登录（国内版 `copilot.tencent.com`，国际版 `www.workbuddy.ai`），拿到 `access_token` / `refresh_token`。
2. 把 token 的 JSON 整段粘进卡片里的文本框。
3. 点「导入账号」，等状态提示逐个报结果（`✅ 新增` / `✅ 已更新` / `❌ 原因`）。

支持的粘法：

- 单个对象：`{"access_token":"...","refresh_token":"..."}`
- 对象数组：`[{...},{...}]`，一次导入多个账号
- Chrome 扩展导出的整段 `auth_raw` 原样 JSON（含 `auth.auth` / `account` 嵌套）
- 不是合法 JSON 也行，会按换行 / 逗号 / 分号切开逐段尝试
- 只有 `access_token`、没有 `refresh_token` 也能录入

导入成功后会自动清掉余额缓存并刷新列表和趋势图，不用手动刷新页面。

> 有 `refresh_token` 的账号是 refresh 模式，Worker 会尝试自动续期。只有 `access_token` 的是 token 模式，过期后要重新登录。

---

## 设置自动签到

在 Cloudflare 的 Worker → Settings → Triggers → Cron Triggers 确认触发器为 `*/5 * * * *`。Worker 每 5 分钟核对一次时间，在控制台底部「管理工具 → 定时设置」中指定实际签到时间。

默认开始和结束时间都是北京时间 08:10，每天只签一次。若希望失败后自动补签，可把结束时间改为当天 09:00，届时只重试未完成的账号。起止时间以 5 分钟为单位，不能跨天。外部调用 `/cron` 不受面板时间限制。

---

## 配置通知（可选但强烈建议）

点控制台顶部「通知」可配置 Telegram 和 QQ，两种通道可同时开启。需要把签到统计摘要发往自己的服务，可在「管理工具」单独配置并测试「Webhook 通知」或「通知代理」。

**Telegram**
1. 找 [@BotFather](https://t.me/BotFather) 发 `/newbot`，拿到 Bot Token
2. 给你的 bot 发一条消息，然后访问 `https://api.telegram.org/bot<TOKEN>/getUpdates`，取 `chat.id`

**QQ 机器人**
需要 AppID、Secret、openid（C2C 私聊）。

填完点「测试」，收到就说明通了。配置用 `MASTER_KEY` 加密后存在 KV 的 `notify:config`，不落明文。

> QQ 官方机器人有主动消息配额，配额用完那条推不出去。看重「每天必达」就让 Telegram 当主通道。

---

## 验证装好了

把 `<域名>` 和 `<密码>` 换掉：

```bash
# 1. 服务活着吗
curl -H "X-Admin-Token: <密码>" https://<域名>/api/ping

# 2. 余额能不能拿到（第一次会慢 1-3 秒，要真去两个平台查）
curl -H "X-Admin-Token: <密码>" "https://<域名>/api/balance?force=1"

# 3. 手动触发全部签到，后台写入快照
curl -X POST -H "X-Admin-Token: <密码>" https://<域名>/api/run-all

# 4. 看历史
curl -H "X-Admin-Token: <密码>" "https://<域名>/api/history?days=7"
```

第 2 步返回里每个平台的 `total` 应该和页面顶部的合计一致。第 4 步的 `notify` 里能看到上次通知的时间和 `ok`。

**验证定时签到**时，等下一个尚未完成签到的日期到达开始时间，查看「管理工具 → 操作日志」。已开启通知时，还可检查 `/api/history` 中的 `notify.ts` 和 `notify.ok`。当天已全部完成后，不会重复发送签到通知。

如果走的是令牌登录，也可以直接用接口确认粘的 token 能不能用：

```bash
curl -X POST -H "X-Admin-Token: <密码>" -H "Content-Type: application/json" \
  -d '{"text":"{\"access_token\":\"...\",\"refresh_token\":\"...\"}"}' \
  https://<域名>/wb/api/login/token
```

返回 `{ok, imported, total, results}`，`results` 里每个账号都带 `ok` / `msg` / `label` / `region` / `dup`。

---

## 升级与回滚

### 回滚

Worker 支持版本回滚，不需要另存旧文件：

```bash
wrangler versions list     # 找到要回退的版本 ID
wrangler rollback <version-id>
```

也可在 Cloudflare 控制台 Worker → Deployments → 选历史版本 → Rollback。

### 升级

从 `main` 获取新版 `worker.js`，保留原有的 `KV` 绑定、`MASTER_KEY` 和自己的部署配置。建议用 Wrangler 重新部署。

```bash
wrangler deploy --no-bundle
```

> 仓库中的 `worker.js` 可以直接部署。若自行修改了 `src/`，请在部署前依次运行 `npm ci` 安装依赖、`npm run build` 生成 `worker.js` 和 `docs/index.html`、`npm test` 检查构建一致性。详见[开发指南](CONTRIBUTING.md)。

升级至 **v3.3.2** 时还要检查[定时触发器](#设置自动签到)，将旧表达式替换成 `*/5 * * * *`。如果只更新了 Worker 代码，请在 Cloudflare 控制台同步修改触发器。

刷新控制台，在页脚确认版本号。若有临期积分，展开「即将到期」可按账号和包名查看未来 15 天的到期时间线，3 天内到期的批次会标为紧急。时间按北京时间显示，已过期积分不计入合计。

---

## 装错了怎么查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 打开页面提示「未绑定 KV」 | 没加 `KV` binding，或变量名拼错 | Settings → Variables and Secrets 检查，变量名必须正好是 `KV` |
| 账号提示令牌失效或需要重新登录 | 登录过期、续期被拒，或升级后绑定发生变化 | 若多个账号同时异常，先核对原 `KV` 和 `MASTER_KEY`。聊天检测单次 401 / 403 不足以判定签到失效，确认需要登录时再通过官网重新授权 |
| 令牌登录提示「没解析出账号」 | 粘的内容里没有 `access_token`，或字段名不对 | 确认 JSON 里有 `access_token`，字段名不要改；实在不行按换行一行一个粘 |
| 令牌登录报「access_token 已过期且 refresh_token 不可用」 | 只粘了过期的 `access_token` | 重新登录官网取新的，或改用扫码 |
| 定时跑完没收到通知 | 当天已全部签到 / 通知未配置 / 渠道发送失败 | 核对「定时设置」「操作日志」，在对应渠道发一条测试通知 |
| 能签到但报表缺数据 | 后台快照未写入 | 检查 `CRON_SECRET`、`SELF` 服务绑定和 `SELF_ORIGIN`，报表只汇总已有快照 |
| 余额显示 `—` | 该平台接口这次失败了 | 点右上角时间强制刷新；还不行看 `/<平台>/api/probe` 的原始返回 |
| 页面能开但签到全失败 | 平台改了接口 | 用 `/trae/api/probe`、`/wb/api/probe` 看上游返回什么 |
| 部署后报 `SyntaxError` | 粘的代码被截断，或被构建工具二次处理 | 重新完整粘贴；别用 `wrangler deploy` 不带 `--no-bundle` |
| `wb_deploy.mjs` 直接退出 | 环境变量缺失或目标不是本项目 | 检查账户 ID、访问权限和 Worker 名。首次部署请用方式一 |

---

## 安全提醒

- `ADMIN_TOKEN` 是唯一入口密码，**别用弱密码**，别和别的服务共用
- `MASTER_KEY` 丢失 = 全部重新扫码；泄露 = 别人解得出你的账号令牌，同样严重
- 账号令牌在 Worker 内存里必然有一刻是明文——用不用取决于你信不信自己这套部署
- 非官方工具，平台接口随时可能变；签到行为可能违反服务条款，**账号风险自负**
- 多账号、批量跑更容易触发风控，建议只给自己的账号用
