var BAL_NAME = { trae: "Trae", wb: "WorkBuddy" };

const { expMs } = Expiry;

// 倒计时向下取整到分钟，仅显示两个最大的时间单位。
function shortDays(ms) {
  if (!Number.isFinite(ms)) return "";
  if (ms <= 0) return "已过期";
  const total = Math.floor(ms / 60000);
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const minutes = total % 60;
  if (days) return days + "天" + (hours ? hours + "时" : "");
  if (hours) return hours + "时" + (minutes ? minutes + "分" : "");
  return minutes ? minutes + "分钟" : "不足 1 分钟";
}

function balNum(value) {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : "";
}

// 只有旧快照可能没有各积分包的明细。此时优先显示最后一批的到期时间。
function expiryText(ms) {
  if (!Number.isFinite(ms)) return ["—", ""];
  if (ms > 365 * 864e5) return ["长期", ""];
  const days = ms / 864e5;
  return [shortDays(ms), days <= 3 ? " bad" : days <= Expiry.EXPIRY_DAYS ? " warn" : ""];
}
function liveExpText(row) {
  const until = expMs(row?.lastExpireAt) || expMs(row?.expireAt);
  return until ? expiryText(until - Date.now()) : null;
}
function balExpText(row, sampled = Date.now()) {
  const live = liveExpText(row);
  if (live) return live;
  const days = Number.isFinite(row?.lastDays) ? row.lastDays : row?.days;
  return Number.isFinite(days) ? expiryText(sampled + days * 864e5 - Date.now()) : ["—", ""];
}

// 后端以北京时间分天，显示时间保持同一时区。
function bjDateTime(ms) {
  const date = new Date(Number(ms) + 8 * 36e5);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 16).replace("T", " ") : "";
}
function bjTime(ms) {
  return bjDateTime(ms).slice(-5);
}
function fmtMdLocal(timestamp) {
  const ms = expMs(timestamp);
  if (!ms) return "";
  const date = new Date(ms + 8 * 36e5);
  return date.getUTCMonth() + 1 + "月" + date.getUTCDate() + "日";
}
