# 安装文档

从零把这套签到跑到自己的 Cloudflare 账号上。

装完之后：**Trae 和 WorkBuddy 两个平台**自动签到、签到完给你发消息、页面上能看到每个账号剩多少积分、什么时候到期。

> **使用前先读 [README 顶部的免责协议](README.md#免责协议)。**
>
> 如果不会安装：下载一个 WorkBuddy，用 DeepSeek 最新模型，把本仓库链接丢给它，让它按本文档帮你装。

---

## 前置准备

- 一个 Cloudflare 账号（免费版够用，Workers 免费额度每天 10 万次请求）
- 你想托管的那几个平台的登录方式（Trae 用抖音、WorkBuddy 用微信）
- 一个密码管理器：`MASTER_KEY` 与 `ADMIN_TOKEN` 丢了都只能重置，没有找回途径
- 一键部署需要浏览器登录 Cloudflare；方式一需要能装 `wrangler`；方式二需要 Node.js

---

## 一键部署（首选）

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/king78big/workbuddy-checkin-live)

点按钮 → 登录 Cloudflare → 填 `ADMIN_TOKEN`（页面登录密码）、`MASTER_KEY`（加密密钥，下方有生成方法）、`GH_PAT`（双通道，可选）→ 部署完成。KV 命名空间会**自动创建并绑定**，不用手动建。

---

## 方式一：`wrangler deploy --no-bundle`（手动）

`wrangler.toml` 已声明好唯一的 `KV` 绑定（id 留空，部署时自动创建）与 `[vars]`、Cron，改好自己的 Worker 名字后部署：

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

---

## 方式二：`wb_deploy.mjs`（备选，纯 fetch，不需要 wrangler）

脚本是纯 fetch，读取环境变量后调用 Cloudflare API 上传 `worker.js`（附带绑定与 plain text 变量）。

需要以下环境变量（`CLOUDFLARE_ACCOUNT_ID` 为必填，三个 KV id 缺一不可，否则脚本直接报错退出）：

| 环境变量 | 必需 | 说明 |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | ✅ | Cloudflare API 令牌 |
| `CLOUDFLARE_ACCOUNT_ID` | ✅ | 账户 ID，在 Cloudflare 控制台右侧栏可复制 |
| `CLOUDFLARE_KV_NAMESPACE_ID` | ✅ | KV 命名空间 `KV` 的 id |
| `CLOUDFLARE_TRAE_KV_NAMESPACE_ID` | ✅ | `TRAE_KV` 的 id |
| `CLOUDFLARE_WB_KV_NAMESPACE_ID` | ✅ | `WB_KV` 的 id |

> `wb_deploy.mjs` 部署时仍声明 `KV` / `TRAE_KV` / `WB_KV` 三个 KV 绑定（历史遗留），所以需要三个命名空间 id；代码运行时实际只读 `env.KV`。

```bash
export CLOUDFLARE_API_TOKEN='<你的令牌>'
export CLOUDFLARE_ACCOUNT_ID='<你的账户 id>'
export CLOUDFLARE_KV_NAMESPACE_ID='<KV id>'
export CLOUDFLARE_TRAE_KV_NAMESPACE_ID='<TRAE_KV id>'
export CLOUDFLARE_WB_KV_NAMESPACE_ID='<WB_KV id>'
node wb_deploy.mjs
```

Windows PowerShell 等价写法：

```powershell
$env:CLOUDFLARE_API_TOKEN='<你的令牌>'
$env:CLOUDFLARE_ACCOUNT_ID='<你的账户 id>'
$env:CLOUDFLARE_KV_NAMESPACE_ID='<KV id>'
$env:CLOUDFLARE_TRAE_KV_NAMESPACE_ID='<TRAE_KV id>'
$env:CLOUDFLARE_WB_KV_NAMESPACE_ID='<WB_KV id>'
node wb_deploy.mjs
```

> `wb_deploy.mjs` 当前不检查 PUT 响应状态，成功与否需自己看响应体里的 `success` 字段，或随后访问页面确认。

脚本只上传脚本本身（不负责建 KV 命名空间、不负责配 Secret），所以 KV 命名空间要先用 wrangler 建好，Secret（`ADMIN_TOKEN`、`MASTER_KEY`、`GH_PAT`）要在控制台或 wrangler 配好：

```bash
npm i -g wrangler
wrangler login
wrangler kv namespace create KV
wrangler kv namespace create TRAE_KV
wrangler kv namespace create WB_KV
wrangler secret put ADMIN_TOKEN
wrangler secret put MASTER_KEY
wrangler secret put GH_PAT
```

> 三个 KV 建好后的 id 分别填进 `CLOUDFLARE_KV_NAMESPACE_ID`、`CLOUDFLARE_TRAE_KV_NAMESPACE_ID`、`CLOUDFLARE_WB_KV_NAMESPACE_ID`。虽然代码运行时只读 `env.KV`，但 `wb_deploy.mjs` 部署时仍声明这三个绑定，缺一即报错退出。

---

## 生成密钥

生成 `MASTER_KEY`（浏览器按 F12 → Console → 粘贴执行）：

```js
btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
```

输出一定是 **44 个字符、以 `=` 结尾**。把它存进密码管理器。

- `MASTER_KEY`：加密所有账号令牌的钥匙，**丢失 = 全部重新扫码，泄露 = 别人解得开你的令牌**。
- `ADMIN_TOKEN`：控制台登录密码 + 管理接口鉴权，自行设置，建议 16 位以上，别和别的服务共用。

---

## 登录并添加账号

打开你的 Worker 域名（`https://<名字>.<子域>.workers.dev`），输入 `ADMIN_TOKEN` 登录。

### Trae（抖音扫码）

点「添加账号」→ 抖音扫码确认 → 浏览器会跳到一个打不开的 `127.0.0.1` 页面（正常）→ 复制地址栏**整段链接** → 回控制台粘到右侧输入框（粘贴即生效）。

> 粘的是扫码之后那个 `127.0.0.1:xxxx/...` 的地址，不是前面授权页的地址。

### WorkBuddy（微信扫码）

点「添加账号」→ 新窗口打开官方登录页 → 微信扫码确认 → 账号自动出现，窗口自动关闭。二维码约 5–6 分钟有效。

> 官方登录页禁止被内嵌，所以开的是新窗口。

---

## 配置通知（可选但强烈建议）

控制台右上角「通知」按钮，两种通道可同时开：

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

# 3. 手动跑一次签到并写快照
curl -X POST -H "X-Admin-Token: <密码>" https://<域名>/api/snapshot

# 4. 看历史
curl -H "X-Admin-Token: <密码>" "https://<域名>/api/history?days=7"
```

第 2 步返回里每个平台的 `total` 应该和页面顶部的合计一致。第 4 步的 `notify` 里能看到上次通知的时间和 `ok`。

**最后一步验证定时真的会发**：等一次 Cron 到点，看手机有没有响，或查 `/api/history` 里 `notify.ts` 的时间戳变没变。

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

改完 `worker.js` 后重新部署即可（两种方式任选）：

```bash
wrangler deploy --no-bundle
# 或
node wb_deploy.mjs   # 记得先设好环境变量
```

> `worker.js` 是打包产物，「升级」就是直接替换这个文件后重新部署，不需要任何构建或补丁步骤。

---

## 装错了怎么查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 打开页面提示「未绑定 KV」 | 没加 `KV` binding，或变量名拼错 | Settings → Variables and Secrets 检查，变量名必须正好是 `KV` |
| 账号全部「令牌失效」 | `MASTER_KEY` 被改过 | 删掉账号重新扫码；确认 `MASTER_KEY` 没被换 |
| 定时跑完没收到通知 | 通知没配 / QQ 配额用完 / 平台接口挂了 | 页面上看「通知 HH:MM 失败」，有就是发出去了被拒收 |
| 余额显示 `—` | 该平台接口这次失败了 | 点右上角时间强制刷新；还不行看 `/<平台>/api/probe` 的原始返回 |
| 页面能开但签到全失败 | 平台改了接口 | 用 `/trae/api/probe`、`/wb/api/probe` 看上游返回什么 |
| 部署后报 `SyntaxError` | 粘的代码被截断，或被构建工具二次处理 | 重新完整粘贴；别用 `wrangler deploy` 不带 `--no-bundle` |
| `wb_deploy.mjs` 直接退出 | 缺必需环境变量 | 对照上面的环境变量表补齐，尤其是三个 `*_NAMESPACE_ID` |

---

## 安全提醒

- `ADMIN_TOKEN` 是唯一入口密码，**别用弱密码**，别和别的服务共用
- `MASTER_KEY` 丢失 = 全部重新扫码；泄露 = 别人解得出你的账号令牌，同样严重
- 账号令牌在 Worker 内存里必然有一刻是明文——用不用取决于你信不信自己这套部署
- 非官方工具，平台接口随时可能变；签到行为可能违反服务条款，**账号风险自负**
- 多账号、批量跑更容易触发风控，建议只给自己的账号用
