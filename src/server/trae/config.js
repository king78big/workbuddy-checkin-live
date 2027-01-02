const API = "https://api.trae.cn";
const EP = {
  claim: "/trae/api/v2/ug/checkin_credits/claim",
  status: "/trae/api/v2/ug/checkin_credits/status",
  entitle: "/trae/api/v2/pay/user_current_entitlement_list",
  exchange: "/trae/api/v3/oauth/ExchangeToken",
  exchangeLegacy: "https://api.trae.com.cn/cloudide/api/v3/trae/oauth/ExchangeToken",
};
const CLIENT_ID_IDE = "ono9krqynydwx5";
const CLIENT_ID_OLD = "en1oxy7wnw8j9n";
const IDE_VERSION = "1.107.1";
const UA = "Trae/" + IDE_VERSION;
const AUTHORIZE_BASE = "https://www.trae.cn";
const OAUTH_APP_ID = "6eefa01c-1036-4c7e-9ca5-d891f63bfcd8";
const OAUTH_APP_VERSION = "3.3.100";
const OAUTH_PLUGIN_VERSION = "2.3.83560";
const CALLBACK_LOCAL = "http://127.0.0.1:17388/authorize";
const TRAE_LINE = { authFrom: "trae", clientId: "ono9krqynydwx5", platform: "IDE_PC", label: "Trae" };
const LOGIN_TTL = 900;
const LOGIN_LATEST = "login:latest";
const REQ_BODY = '{"req_source": 1}';
const CODE_OK = 0;
const CODE_ALREADY = 9095;
const CODE_RATE = 9074;
const AUTH_FAIL_CODES = [1001, 1002, 401, 403];
// ---- 封禁 / 限流探测 ----
// 探活必须打真实的 chat 网关：https://trae-api-cn.mchost.guru
// 旧注释说「Trae 没有可用 chat 端点（v1/v2/v3 全 404）」是错的——那是域名错，
// api.trae.cn 上任何 chat 路径都会落到 Cloudflare 404 页，而真正的网关是 mchost.guru。
// chat 的错误一律 HTTP 200 + text/event-stream，判定只能读 SSE 帧里的 code。
const CHAT_API = "https://trae-api-cn.mchost.guru";
const CHAT_PATH = "/api/agent/v3/llm_utils_chat";
// 探活模型必须是 roster 里真实存在、且该账号套餐能用的：实测 glm-5.2 在
// solo_work_lite / solo_work_remote 两个 function 上都能出字（2026-12-13 复测）。
const PROBE_MODEL = "glm-5.2";
// 手动检测覆盖各聊天通道，任一通道限流都要提示。
const PROBE_FUNCTIONS = ["solo_work_remote", "solo_work_lite", "solo_agent", "chat_v3"];
// 每个 function 用哪个模型探：必须是该 function roster 里真实存在的，
// 否则会拿到 4001「param is invalid」，把探测变成噪音。
// 取自 2026-12-13 的 batch_get_detail_param 实测名单。
const PROBE_TARGETS = [
  { fn: "solo_work_remote", model: "deepseek-v4.1-flash" },
  { fn: "solo_work_remote", model: "glm-5.3" },
  { fn: "solo_work_lite", model: "glm-5.2" },
  { fn: "solo_agent", model: "glm-5.2" },
  { fn: "chat_v3", model: "glm-5.2" },
];
// SSE 帧 code 语义（对齐 dsh-connect-trae 的 CODE_VERDICTS / TRAE_ERROR_HINTS）：
//   1005 → 套餐不覆盖该模型（gated，与账号状态无关）
//   2001 → 上游 function 配置缺失（瞬时，等它自己恢复；不是账号问题）
//   3004 → 共享队列限流（与 4011 同一条件，但来自 queue 而不是 SOLO 路由）
//   4001 → 该 function 的 roster 里没有这个 config_name（模型名错，重试无意义）
//   4008 → 账号配额耗尽
//   4011 → Trae 限流（issue #33 定性：上游原文就是 exceeded the rate limit）
//   4017 → 风控临时限制
//   4023 → 模型名不存在
// 3004 必须登记：它出现在 request_wait_in_queue / progress_notice 之后的 error 事件里，
// 只取「第一个 code」或只认 4011 都会漏掉它 —— 这正是「明明被限流却不显示」的一半原因。
const CHAT_RATE_CODES = [4011, 3004];
const CHAT_GATED_CODES = [1005];
const CHAT_UNSUPPORTED_CODES = [4001, 4023];
const CHAT_EXHAUST_CODES = [4008];
const CHAT_TRANSIENT_CODES = [2001];
const CHAT_RISK_CODES = [4017];
const CHAT_VERSION_CODE = "20260716";
const BAN_MARKERS = [
  "账号存在异常行为",
  "异常行为",
  "已被限制",
  "限制使用",
  "封禁",
  "风控",
  "restricted due to unusual activity",
  "unusual activity",
  "account has been restricted",
  "temporarily restricted",
  "permanently banned",
];
const EXHAUST_CODES = [14018];
const COOLDOWN_MIN = 55;
const PEAK_COOLDOWN_MIN = 12;
export {
  API,
  AUTHORIZE_BASE,
  AUTH_FAIL_CODES,
  BAN_MARKERS,
  CALLBACK_LOCAL,
  CHAT_API,
  CHAT_EXHAUST_CODES,
  CHAT_GATED_CODES,
  CHAT_PATH,
  CHAT_RATE_CODES,
  CHAT_RISK_CODES,
  CHAT_TRANSIENT_CODES,
  CHAT_UNSUPPORTED_CODES,
  CHAT_VERSION_CODE,
  CLIENT_ID_IDE,
  CLIENT_ID_OLD,
  CODE_ALREADY,
  CODE_OK,
  CODE_RATE,
  COOLDOWN_MIN,
  EP,
  EXHAUST_CODES,
  IDE_VERSION,
  LOGIN_LATEST,
  LOGIN_TTL,
  OAUTH_APP_ID,
  OAUTH_APP_VERSION,
  OAUTH_PLUGIN_VERSION,
  PEAK_COOLDOWN_MIN,
  PROBE_FUNCTIONS,
  PROBE_MODEL,
  PROBE_TARGETS,
  REQ_BODY,
  TRAE_LINE,
  UA,
};
