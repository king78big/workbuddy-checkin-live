var BAL_NAME = { trae: "Trae", wb: "WorkBuddy" };

const { expMs } = Expiry;

// 剩余毫秒 → 真实可读文案。向下取整到分钟：剩余时间宁少报不多报。
function fmtLeftMs(ms) {
  if (typeof ms !== "number" || !isFinite(ms)) return "";
  if (ms <= 0) return "已过期";
  var totalMin = Math.floor(ms / 60000);
  var d = Math.floor(totalMin / 1440);
  var h = Math.floor((totalMin % 1440) / 60);
  var m = totalMin % 60;
  if (d > 365) return "长期";
  if (d >= 1) return h ? d + " 天 " + h + " 小时" : d + " 天";
  if (h >= 1) return m ? h + " 小时 " + m + " 分" : h + " 小时";
  if (m >= 1) return m + " 分钟";
  return "即将到期";
}

// 某个到期时刻的实时剩余文案；拿不到时间戳返回空串
function leftOf(exp) {
  var t = expMs(exp);
  if (!t) return "";
  return fmtLeftMs(t - Date.now());
}

// 账号行的实时剩余文案；返回 null 表示没有到期时间戳，交给上层兜底
// 毫秒 -> 真实剩余时间（紧凑写法）。行内只放一个数，精确日期放展开区与 title。
function shortDays(ms) {
  // 行内只放一个数，但必须是真实剩余时间：
  // 旧版用 Math.floor(ms / 864e5) 截成整天，30.52 天只显示「30 天」，
  // 十几个小时被丢掉——用户看到的就是一个偏小的假数。
  // 现在下到分钟，并用不带空格的紧凑写法（「30天12时」），
  // 否则「30 天 12 小时」会把 64px 的余额列撑破。
  if (typeof ms !== "number" || !isFinite(ms)) return "";
  if (ms <= 0) return "已过期";
  var totalMin = Math.floor(ms / 60000);
  var d = Math.floor(totalMin / 1440);
  var h = Math.floor((totalMin % 1440) / 60);
  var m = totalMin % 60;
  if (d >= 1) return h ? d + "天" + h + "时" : d + "天";
  if (h >= 1) return m ? h + "时" + m + "分" : h + "时";
  if (m >= 1) return m + "分钟";
  return "即将到期";
}

// 两个到期时刻 -> 紧凑区间文案（左=开始掉分，右=彻底归零）
function compactSpan(earlyMs, lateMs) {
  // 两边都走同一个真实剩余时间格式，避免一边带小时一边不带。
  var eTxt = shortDays(earlyMs);
  var lTxt = shortDays(lateMs);
  if (!lTxt || eTxt === lTxt) return eTxt;
  return eTxt + "→" + lTxt;
}

function liveExpText(r) {
  var t = expMs(r && r.expireAt);
  var lt = expMs(r && r.lastExpireAt);
  // 主行给的是「全部积分彻底归零的时间」= 一年内最晚一批还有余额的包到期时刻。
  // v3.0.9 之前这里错用了最早一批（expireAt），于是一个 30 天后才用完的账号
  // 会被写成「剩 17 天」，看上去像积分马上要全没。lastExpireAt 才是真实可用时间。
  var main = lt || t;
  if (!main) return null;
  var ms = main - Date.now();
  var days = ms / 864e5;
  if (days <= 0) return ["已过期", " bad"];
  if (days > 365) return ["长期", ""];
  var tier = "";
  if (days <= 3) tier = " bad";
  else if (days <= 15) tier = " warn";
  // 行内只放一个数；「最早 X · 最晚 Y」和每包明细都在展开区（balExpText 的调用方渲染）
  return [shortDays(ms), tier];
}

function fmtLeft(days) {
  if (typeof days !== "number" || !isFinite(days)) return "";
  if (days <= 0) return "已过期";
  if (days > 365) return "长期";
  var totalMin = Math.floor(days * 1440);
  var d = Math.floor(totalMin / 1440);
  var h = Math.floor((totalMin % 1440) / 60);
  var m = totalMin % 60;
  if (d >= 1) return h ? d + " 天 " + h + " 小时" : d + " 天";
  if (h >= 1) return m ? h + " 小时 " + m + " 分" : h + " 小时";
  if (m >= 1) return m + " 分钟";
  return "即将到期";
}

function balNum(v) {
  // 非数字不能原样透传：接口一旦返回字符串，
  // 就会把 HTML 注入带进页面（账号名走了 esc，余额没走）。
  if (typeof v !== "number" || !isFinite(v)) return "";
  return Math.round(v * 100) / 100;
}

function balDate(r) {
  if (!r.expireAt) return "";
  if (typeof r.expireAt === "number") {
    // 到期时间要带时分：只给日期时，用户很难判断「今天到期」到底是今天几点，
    // 而真正影响可用性的就是那个时分。
    return bjDateTime(r.expireAt);
  }
  return String(r.expireAt).slice(0, 16);
}

// 主显示的「剩余 N 天」= 一年内最晚一批还有余额的包到期（= 全部积分彻底归零的时间）；
// 最早一批单独存在 expireAt，展开区与悬浮里给出「最早 / 最晚」，否则用户会以为一个月后到期的余额下周就没了。
function balLastDate(r) {
  var v = r && r.lastExpireAt;
  if (!v) return "";
  if (typeof v === "number") {
    return bjDateTime(v);
  }
  return String(v).slice(0, 16);
}

// 一个账号的积分往往分几批到期：主行只写一个「彻底归零」的天数（一眼能看懂），
// 「最早一批什么时候开始掉分」放展开区，两头都不骗人。
// 时间必须是真实剩余（天+小时），不能再取整成整天：
// 原来 Math.ceil 把 14.37 天说成「剩 15 天」，用户按 15 天排计划，第 15 天一早积分就没了。
function balExpText(r) {
  // 有绝对到期时刻就以「现在」为准，服务端的 days 只做兜底
  var live = liveExpText(r);
  if (live) return live;
  var d = typeof r.days === "number" && isFinite(r.days) ? r.days : null;
  var ld = typeof r.lastDays === "number" && isFinite(r.lastDays) ? r.lastDays : null;
  // 兜底也走「彻底归零」口径：有 lastDays 就用 lastDays 当主文案，
  // 否则老数据会把「最早一批」当成全部积分到期，和线上实时值对不上。
  var main = ld !== null ? ld : d;
  if (main !== null && main <= 0) return ["已过期", " bad"];
  if (main !== null && main > 365) return ["长期", ""];
  var tier = "";
  if (main !== null && main <= 3) tier = " bad";
  else if (main !== null && main <= 15) tier = " warn";
  var txt = main !== null ? shortDays(main * 864e5) : "";
  if (txt) return [txt, tier];
  if (r.expireAt) return [String(r.expireAt).slice(5, 10) + " 到期", ""];
  return ["—", ""];
}

// 到期时刻是绝对值，展示必须固定按 UTC+8，不能跟着客户端时区漂。
// 原来用 getHours()/getDate()：浏览器在 UTC 时所有到期时间都会早 8 小时。
function bjParts(ms) {
  var d = new Date(Number(ms) + 8 * 36e5);
  var p2 = function (n) {
    return (n < 10 ? "0" : "") + n;
  };
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    hh: d.getUTCHours(),
    mm: d.getUTCMinutes(),
    p2: p2,
  };
}
function bjDateTime(ms) {
  var t = bjParts(ms);
  return t.y + "-" + t.p2(t.m) + "-" + t.p2(t.d) + " " + t.p2(t.hh) + ":" + t.p2(t.mm);
}
function bjTime(ms) {
  var t = bjParts(ms);
  return t.p2(t.hh) + ":" + t.p2(t.mm);
}

function fmtMdLocal(ts) {
  if (!ts) return "";
  var ms = expMs(ts);
  if (!ms) return "";
  var t = bjParts(ms);
  return t.m + "月" + t.d + "日";
}
