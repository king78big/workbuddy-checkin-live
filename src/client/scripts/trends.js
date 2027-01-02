/* ---------------- 剩余积分趋势 ---------------- */

var TREND_LABEL = { trae: "Trae", wb: "WorkBuddy" };
var ACC_COLORS = [
  "#2fd07e",
  "#5b9cff",
  "#f5a623",
  "#e05c8a",
  "#9a6bff",
  "#21c0d0",
  "#ff7a59",
  "#4ecdc4",
];
var trendTimer = null;

function trendSparkBal(values, dates = []) {
  // 空值和未采集的日期都要断开，不能把上一次余额向后填充。
  const points = [];
  values.forEach((value, index) => {
    if (!Number.isFinite(value)) return;
    const time = Date.parse(dates[index] + "T00:00:00Z");
    points.push({ value, day: Number.isFinite(time) ? time / 864e5 : index });
  });
  if (!points.length) return "";
  const width = 260,
    height = 50,
    pad = 4;
  const min = Math.min(...points.map((p) => p.value));
  const max = Math.max(...points.map((p) => p.value));
  const start = points[0].day;
  const span = points.at(-1).day - start;
  const runs = [];
  points.forEach(({ value, day }, i) => {
    const x = span ? ((day - start) / span) * width : width / 2;
    const ratio = max === min ? 0.5 : (value - min) / (max - min);
    const y = height - pad - ratio * (height - pad * 2);
    if (!i || day - points[i - 1].day > 1) runs.push([]);
    runs.at(-1).push([x.toFixed(1), y.toFixed(1)]);
  });
  const paths = runs.map((run) => {
    const [x, y] = run.at(-1);
    const dot =
      '<line x1="' +
      x +
      '" y1="' +
      y +
      '" x2="' +
      (+x + 0.01).toFixed(2) +
      '" y2="' +
      y +
      '" stroke="currentColor" stroke-width="5.2" stroke-linecap="round" ' +
      'vector-effect="non-scaling-stroke"></line>';
    if (run.length === 1) return dot;
    const line = run.map((point) => point.join(",")).join(" ");
    const area =
      "M" + run[0][0] + "," + (height - pad) + " L" + line + " L" + x + "," + (height - pad) + " Z";
    return (
      '<path d="' +
      area +
      '" fill="currentColor" fill-opacity="0.10" stroke="none"></path>' +
      '<polyline points="' +
      line +
      '" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"></polyline>' +
      dot
    );
  });
  return (
    '<svg class="spark" viewBox="0 0 260 50" preserveAspectRatio="none" aria-hidden="true">' +
    paths.join("") +
    "</svg>"
  );
}

function trendCard(platform, account, log, today, color) {
  const id = String(account.id);
  const live = state.balRows?.[platform]?.[id];
  // 大数字只表示本次余额，旧签到记录和历史点都不能用来补空。
  const current = !live?.err && !live?.needsLogin && Number.isFinite(live?.remain) ? live.remain : null;
  const points = new Map();
  for (const entry of log) {
    if (!entry || !Array.isArray(entry.accs)) continue;
    const row = entry.accs.find((item) => item && String(item.id) === id);
    if (Number.isFinite(row?.bal)) points.set(entry.d, row.bal);
  }
  if (current !== null) points.set(today, current);
  const dates = [...points.keys()].filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)).sort();
  const values = dates.map((day) => points.get(day));
  const first = dates[0]?.slice(5) || "";
  const last = dates.at(-1)?.slice(5) || "";
  const unit =
    current !== null
      ? "剩余积分"
      : live?.needsLogin
        ? "需重新登录"
        : live?.err
          ? "查询失败"
          : "余额暂缺";
  let detail = "暂无余额记录";
  if (current === null && dates.length) {
    detail = "历史记录至 " + last;
  } else if (dates.length === 1) {
    detail = "已记录 1 天";
  } else if (dates.length > 1) {
    const changed = values.some((value) => balNum(value) !== balNum(values[0]));
    detail = dates.length + " 天记录 · " + (changed ? "余额变化" : "余额未变");
  }
  return (
    '<div class="tcell acc" style="color:' +
    color +
    '">' +
    '<div class="th"><span class="tpf">' +
    TREND_LABEL[platform] +
    '</span><span class="tname">' +
    esc(account.label || id) +
    "</span></div>" +
    '<div class="tv">' +
    (current === null ? "—" : esc(balNum(current))) +
    '<span class="u">' +
    unit +
    "</span></div>" +
    '<div class="tsub">' +
    esc(detail) +
    "</div>" +
    trendSparkBal(values, dates) +
    '<div class="taxis"><span>' +
    first +
    "</span><span>" +
    last +
    "</span></div></div>"
  );
}

function renderTrend(data) {
  const grid = $("#trendGrid");
  if (!grid) return;
  state.trendLast = data || null;
  const today = data?.today || bjToday();
  const cards = [];
  const days = new Set();
  for (const platform of ["trae", "wb"]) {
    const log = Array.isArray(data?.series?.[platform]) ? data.series[platform] : [];
    const accounts = state.data?.[platform]?.accounts;
    const known = new Map();
    for (const entry of log) {
      if (entry?.d) days.add(entry.d);
      if (Array.isArray(accounts) || !Array.isArray(entry?.accs)) continue;
      for (const row of entry.accs) if (row?.id != null) known.set(String(row.id), row);
    }
    // 已加载的空列表意味着账号已删，不从历史记录复活旧账号。
    for (const account of Array.isArray(accounts) ? accounts : known.values()) {
      const color = ACC_COLORS[cards.length % ACC_COLORS.length];
      cards.push(trendCard(platform, account, log, today, color));
    }
  }
  grid.innerHTML = cards.join("") || '<div class="tempty">暂无账号，请先添加账号</div>';
  const meta = $("#trendMeta");
  if (meta) {
    const notify = data?.notify;
    const status = notify?.skipped ? " 跳过" : notify?.ok ? " 已发" : " 失败";
    const tail = notify?.ts ? " · 通知 " + bjTime(notify.ts) + status : "";
    meta.textContent = (days.size ? days.size + " 天记录" : "暂无历史") + " · " + today.slice(5) + tail;
  }
}
