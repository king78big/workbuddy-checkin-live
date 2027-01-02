// 仅在上游给出的恢复时间已到时解除限流。新的签到成功记录覆盖旧的授权提示。
function checkState(a, state = a.banState || "") {
  if (state === "rate" && Number(a.banResetAt) > 0 && Number(a.banResetAt) <= Date.now()) return "";
  if (state !== "token_dead") return state;
  if (["checked", "already"].includes(a.lastState) && Number(a.lastRun) >= Number(a.banCheckedAt || 0))
    return "";
  return a.banProbe || !a.banCode || [401, 403].includes(Number(a.banCode)) ? "unknown" : state;
}
function conciseMessage(value) {
  const msg = String(value || "");
  if (/^续期不可用，请重新登录/.test(msg)) {
    const code = /code=(\d{1,8})\b/.exec(msg)?.[1];
    return "续期不可用，请重新登录" + (code ? " (code=" + code + ")" : "");
  }
  if (/HTTP 401/i.test(msg)) return "登录验证未通过 (401)";
  if (/HTTP 403/i.test(msg)) return "服务拒绝访问 (403)";
  if (/<(?:!doctype|html|head|body|title)/i.test(msg)) return "服务响应异常，请稍后重试";
  return msg.replace(/[A-Za-z0-9._-]{40,}/g, "…").slice(0, 120);
}
export { checkState, conciseMessage };
