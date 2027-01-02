function tagTrae(a, now) {
  // 封禁 / 限流 / 耗尽必须排在「已签」之前：签到成功不代表账号还能用
  if (a.banState === "banned") return '<span class="tag t-bad">已封禁</span>';
  if (banRateActive(a)) return '<span class="tag t-warn">限流</span>';
  if (a.banState === "exhausted") return '<span class="tag t-bad">额度耗尽</span>';
  if (a.banState === "restricted") return '<span class="tag t-bad">受限</span>';
  if (a.banState === "token_dead") return '<span class="tag t-bad">令牌失效</span>';
  if (a.signedToday) return '<span class="tag t-ok">已签</span>';
  if (a.cooldownUntil && a.cooldownUntil > now) {
    return (
      '<span class="tag t-warn">限流 ' + Math.ceil((a.cooldownUntil - now) / 60000) + " 分钟</span>"
    );
  }
  if (a.lastState === "token_dead") return '<span class="tag t-bad">令牌失效</span>';
  if (a.lastState === "pending" && a.ranToday) return '<span class="tag t-warn">待确认</span>';
  if (a.lastState === "error" && a.ranToday) return '<span class="tag t-bad">签到失败</span>';
  // 上游已签成功、但本地记录没写进去（KV 写入额度耗尽）。
  // 这不是签到失败，必须区分，否则用户会反复去点签到。
  if (a.saved === false && a.signedToday) return '<span class="tag t-warn">已签（未存）</span>';
  // unknown / 无 banState：探活没给出确定结论，如实显示「未检测」，
  // 绝不能落到「已签」——那会把限流、风控、探测失败全吞掉，用户看到的是一排绿。
  if (!a.hasKeys) return '<span class="tag t-warn">缺设备密钥</span>';
  if (!a.banState || a.banState === "unknown") return '<span class="tag t-idle">未检测</span>';
  return '<span class="tag t-idle">今日未签</span>';
}
function banAgoText(ms) {
  if (!ms) return "";
  var diff = Date.now() - Number(ms);
  if (!(diff >= 0)) return "";
  var mn = Math.floor(diff / 60000);
  if (mn < 1) return "刚检测";
  if (mn < 60) return mn + " 分钟前检测";
  var h = Math.floor(mn / 60);
  if (h < 24) return h + " 小时前检测";
  return Math.floor(h / 24) + " 天前检测";
}
function banHintTrae(a) {
  if (banRateActive(a)) {
    if (!a.banResetAt) {
      /* 上游没给时间（Trae 4011 的常态）：不能自己编一个倒计时，
         但也不能只说「等待解除」——那句话从来不变，用户分不清它是真限流还是页面卡住了。
         所以把「上游未给时间」和「上次探测时间」一起写出来，它们都是可核实的事实。 */
      var since = banAgoText(a.banCheckedAt);
      return (
        '<div class="washint">已限流（上游未给出解除时间）' + (since ? "· " + since : "") + "</div>"
      );
    }
    return (
      '<div class="washint">限流至 ' +
      banTimeText(a.banResetAt) +
      "（约 " +
      banLeftText(a.banResetAt) +
      "后解限）</div>"
    );
  }
  if (a.banState === "banned")
    return '<div class="washint">账号存在异常行为，已被限制使用（上游风控）</div>';
  if (a.banState === "exhausted") return '<div class="washint">积分已耗尽，补额后才能用</div>';
  if (a.banState === "restricted") return '<div class="washint">上游拒绝该账号请求</div>';
  if (a.banState === "token_dead") return '<div class="washint">令牌失效，需重新扫码</div>';
  if (a.signedToday) return "";
  if (a.banState === "unknown" && a.banMsg && !a.ranToday) return '<div class="hint">检测未确认</div>';
  return "";
}

function msgTrae(a) {
  if (a.signedToday) return "";
  if (a.lastState === "token_dead") return a.lastMsg || "";
  if (a.lastState === "pending" && a.ranToday) return a.lastMsg || "";
  if (a.lastState === "error" && a.ranToday) return a.lastMsg || "";
  if (a.saved === false && a.signedToday) return "上游已签到，但本地记录未保存（KV 写入额度耗尽）";
  return "";
}

/* 限流带到期时间：到点就该当它不存在，否则解限后红章、模糊、限流标签全都留着 */
function banRateActive(a) {
  if (!a || a.banState !== "rate") return false;
  var t = Number(a.banResetAt || 0);
  /* 只有上游给出的 resetAt 到点才算解除。
     上游没给时间（Trae 4011 的常态）就一直挂着限流，
     直到下一次 bancheck 真探通为止。不能用本地 6 小时
     计时器把红章抹掉——那正是「被限流但页面不显示」的成因。 */
  if (!t) return true;
  return t > Date.now();
}

function needsWbLogin(a) {
  if (!a || a.banState === "banned") return false;
  const live = state.balRows?.wb?.[a.id];
  if (live?.needsLogin) return true;
  if (live && !live.err && typeof live.remain === "number") return false;
  return a.banState === "token_dead" || (!a.signedToday && a.lastState === "token_dead");
}

function tagWb(a) {
  var ok = "已签";
  var idle = "今日未签";
  var bad = "签到失败";
  // 封禁必须排在最前面：被封禁的账号签到照样成功，但根本用不了
  if (a.banState === "banned") return '<span class="tag t-bad">已封禁</span>';
  // 限流/额度耗尽也必须在「已签」之前判掉：签到成功不代表还能用
  if (banRateActive(a)) return '<span class="tag t-warn">限流</span>';
  if (a.banState === "exhausted") return '<span class="tag t-bad">额度耗尽</span>';
  if (a.banState === "restricted") return '<span class="tag t-bad">受限</span>';
  if (a.signedToday) return '<span class="tag t-ok">' + ok + "</span>";
  if (needsWbLogin(a)) return '<span class="tag t-warn">待登录</span>';
  if (a.lastState === "error" && a.ranToday && /401/.test(a.lastMsg || ""))
    return '<span class="tag t-warn">验证失败</span>';
  if (a.lastState === "error" && a.ranToday) return '<span class="tag t-bad">' + bad + "</span>";
  // 同 tagTrae：unknown 不能被「今日未签」吞掉，否则探测失败看起来一切正常
  if (!a.banState || a.banState === "unknown") return '<span class="tag t-idle">未检测</span>';
  return '<span class="tag t-idle">' + idle + "</span>";
}
/* 限流/耗尽的红字提示：直接说清楚什么时候解限 */
function banTimeText(ms) {
  var d = new Date(ms + 8 * 3600 * 1000).toISOString().slice(5, 16); // MM-DDTHH:MM
  return d.slice(0, 5) + " " + d.slice(6, 11);
}
function banStampText(ms) {
  var d = new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 16); // YYYY-MM-DDTHH:MM
  var now = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  var hm = d.slice(11, 16);
  return d.slice(0, 10) === now ? hm : d.slice(5, 10) + " " + hm;
}
function banLeftText(ms) {
  var diff = ms - Date.now();
  if (diff <= 0) return "随时可用";
  var h = Math.floor(diff / 3600000),
    mn = Math.floor((diff % 3600000) / 60000);
  if (h > 0) return h + " 小时 " + mn + " 分";
  return mn + " 分钟";
}
function banHintWb(a) {
  if (banRateActive(a)) {
    if (!a.banResetAt) {
      /* 上游没给时间（Trae 4011 的常态）：不能自己编一个倒计时，
         但也不能只说「等待解除」——那句话从来不变，用户分不清它是真限流还是页面卡住了。
         所以把「上游未给时间」和「上次探测时间」一起写出来，它们都是可核实的事实。 */
      var since = banAgoText(a.banCheckedAt);
      return (
        '<div class="washint">已限流（上游未给出解除时间）' + (since ? "· " + since : "") + "</div>"
      );
    }
    return (
      '<div class="washint">限流至 ' +
      banTimeText(a.banResetAt) +
      "（约 " +
      banLeftText(a.banResetAt) +
      "后解限）</div>"
    );
  }
  if (a.banState === "exhausted") return '<div class="washint">积分已耗尽，补额后才能用</div>';
  if (a.banState === "restricted") return '<div class="washint">上游拒绝该账号请求</div>';
  return "";
}

function msgWb(a) {
  if (a.banState === "banned") return "账号存在异常行为，已被限制使用（上游风控）";
  if (a.signedToday) return "";
  if (a.lastState === "token_dead") return "";
  if (a.lastState === "error" && a.ranToday) return a.lastMsg || "";
  return "";
}
