var HIST_LOG_PREFIX = "hist:log:";
var HIST_KEEP_DAYS = 120;
function numOr(v) {
  // 空白串不能当 0：Number(" ") === 0，会把未知余额静默当成零
  if (v === null || v === void 0) return null;
  if (typeof v === "string" && !v.trim()) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function creditValue(value) {
  const number = numOr(value);
  return number == null ? null : round2(number);
}

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

// 控制台余额在边缘节点缓存 5 分钟。
const BAL_CACHE_TTL_MS = 3e5;
function bjDateKey(ts = Date.now()) {
  return new Date(ts + 8 * 36e5).toISOString().slice(0, 10);
}

export { BAL_CACHE_TTL_MS, HIST_KEEP_DAYS, HIST_LOG_PREFIX, bjDateKey, creditValue, numOr, round2 };
