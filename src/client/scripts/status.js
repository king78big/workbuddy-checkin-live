// 没有上游解限时间时，保留限流结论，直到下一次检测返回新状态。
function banRateActive(account) {
  if (account?.banState !== "rate") return false;
  const reset = Number(account.banResetAt);
  return !reset || reset > Date.now();
}

function needsWbLogin(account) {
  if (!account || account.banState === "banned") return false;
  const live = state.balRows?.wb?.[account.id];
  if (live?.needsLogin) return true;
  if (!live?.err && Number.isFinite(live?.remain)) return false;
  return account.banState === "token_dead" || (!account.signedToday && account.lastState === "token_dead");
}

function rateHint(account) {
  const reset = Number(account.banResetAt);
  if (Number.isFinite(reset) && reset > 0) return "至 " + bjDateTime(reset).slice(5);
  const checked = Number(account.banCheckedAt);
  return checked > 0 ? "解限时间未知，" + bjDateTime(checked).slice(5) + " 检测" : "解限时间未知";
}

// 使用限制优先展示。签到是否到账由今日积分栏与统计独立表示。
function accountStatus(platform, a, reauth) {
  if (a.banState === "banned") return { tone: "bad", label: "已封禁", hint: "账号已被限制使用" };
  if (banRateActive(a)) return { tone: "warn", label: "限流", hint: rateHint(a) };
  if (a.banState === "exhausted") return { tone: "bad", label: "额度耗尽", hint: "补充额度后可用" };
  if (a.banState === "restricted") return { tone: "bad", label: "受限", hint: "上游拒绝该账号请求" };
  if (platform === "trae" && a.banState === "token_dead")
    return { tone: "bad", label: "令牌失效", hint: "请重新扫码" };
  if (a.signedToday && a.saved === false)
    return { tone: "warn", label: "已签", hint: "签到记录未保存" };
  if (a.signedToday) return { tone: "ok", label: "已签" };
  if (platform === "trae") {
    if (a.cooldownUntil > Date.now())
      return { tone: "warn", label: "限流", hint: "至 " + bjDateTime(a.cooldownUntil).slice(5) };
    if (a.lastState === "token_dead")
      return { tone: "bad", label: "令牌失效", hint: a.lastMsg || "请重新扫码" };
  } else if (reauth) {
    return { label: "" }; // 单独显示可点击的重新登录操作。
  }
  if (a.ranToday && a.lastState === "pending")
    return { tone: "warn", label: "待确认", hint: a.lastMsg };
  if (a.ranToday && a.lastState === "error") {
    if (platform === "wb" && /401/.test(a.lastMsg || ""))
      return { tone: "warn", label: "验证失败", hint: a.lastMsg };
    return { tone: "bad", label: "签到失败", hint: a.lastMsg };
  }
  if (platform === "trae" && !a.hasKeys) return { tone: "warn", label: "缺设备密钥" };
  if (!a.banState || a.banState === "unknown") return { tone: "idle", label: "未检测" };
  return { tone: "idle", label: "今日未签" };
}
