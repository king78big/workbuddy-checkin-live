# Trae + WorkBuddy 每日签到

**v3.4.0** · 由 Cloudflare Workers 定时签到。电脑关机后照常运行，打开控制台就能查看当天进度、各账号余额和下一批到期的积分。

[在线演示](https://king78big.github.io/workbuddy-checkin-live/) · [安装与升级](INSTALL.md) · [接口速查](INSTALL.md#接口速查) · [开发指南](CONTRIBUTING.md)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/king78big/workbuddy-checkin-live)

> 本项目使用非官方接口，自动签到可能触发限流或封号。部署前请先阅读[免责协议](#免责协议)。

![签到进度、剩余积分和统一账号列表](docs/screenshots/02-dashboard.png)

## 第一次使用

1. 先点[进入演示](https://king78big.github.io/workbuddy-checkin-live/)，用模拟账号试一下。演示数据只保存在当前浏览器，可随时重置。
2. 用上方按钮部署到自己的 Cloudflare 账号，按[安装说明](INSTALL.md#首次部署)设置登录密码、加密密钥和绑定。仓库已提供单文件 `worker.js`，可直接部署。
3. 登录控制台，点「添加账号」选择 Trae 或 WorkBuddy。完成官方登录后，点「全部签到」查看结果。
4. 默认每天北京时间 **08:10** 签到。在「管理」里可以修改时间、设置失败后补签和测试通知。

## v3.4.0 的控制台

| 想看什么 | 在哪里看 |
| --- | --- |
| 今天哪些账号还没签 | 顶部看进度，在统一列表里切换「全部 / Trae / WorkBuddy」。顶部签到按钮跟随筛选，选中某个平台就只签该平台 |
| 哪批积分先到期 | 展开「即将到期」，按账号和包名查看未来 15 天的批次。3 天内到期的批次会重点提醒，过期积分不计入合计 |
| 某个账号的余额变化 | 点账号行的剩余积分，查看该账号的趋势和积分包明细。查询不完整时，首页只合计已知余额 |
| WorkBuddy 提示需要登录 | 在原账号点「重新登录」。同区、同一官方账号可保留备注和签到历史，扫错账号不会覆盖原记录 |
| 导入、导出和设置 | 在「添加账号」里登录或导入。在「管理」里检测账号、导出数据、配置通知、设置定时和查看日志 |

![按账号和积分包分组的到期时间线](docs/screenshots/06-expiry.png)

<details>
<summary>查看登录、平台筛选和通知设置截图</summary>

| 登录 | 通知设置 |
| --- | --- |
| ![登录页](docs/screenshots/01-login.png) | ![通知设置](docs/screenshots/05-notify.png) |

| Trae | WorkBuddy |
| --- | --- |
| ![Trae 账号](docs/screenshots/03-accounts-trae.png) | ![WorkBuddy 账号](docs/screenshots/04-accounts-wb.png) |

</details>

截图中的账号和积分均为演示数据。旧版修复见 [v3.2.1 更新记录](CHANGELOG-3.2.1.md)。

## 项目来源

本项目在 [ggzhzc/workbuddy-trae-checkin](https://github.com/ggzhzc/workbuddy-trae-checkin) 的部署产物上继续开发。部分限流和封禁状态判断代码来自 [dsh-connect-workbuddy](https://github.com/dingminhua/dsh-connect-workbuddy) 和 [dsh-connect-trae](https://github.com/dingminhua/dsh-connect-trae)。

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
