// 余额趋势仅在选中账号的详情里展示。横轴固定为 7 个自然日，空缺不连线。

function trendSparkBal(values, dates = []) {
  const samples = values.filter(Number.isFinite);
  if (!samples.length) return "";
  const min = Math.min(...samples);
  const max = Math.max(...samples);
  const runs = [];
  const dots = [];
  let previous;
  values.forEach((value, index) => {
    if (!Number.isFinite(value)) return;
    const t = Date.parse(dates[index] + "T00:00:00Z");
    const day = Number.isFinite(t) ? t / 864e5 : index;
    const x = (values.length > 1 ? 5 + (250 * index) / (values.length - 1) : 130).toFixed(1);
    const y = (max === min ? 28 : 50 - (44 * (value - min)) / (max - min)).toFixed(1);
    if (previous !== day - 1) runs.push([]);
    previous = day;
    runs.at(-1).push([x, y]);
    const title = esc((dates[index] || "") + " · " + balNum(value) + " 积分");
    dots.push('<line x1="' + x + '" x2="' + (+x + 0.01).toFixed(2) + '" y1="' + y +
      '" y2="' + y + '" stroke="currentColor" stroke-linecap="round" stroke-width="5" ' +
      'vector-effect="non-scaling-stroke"><title>' + title + "</title></line>");
  });
  const lines = runs.filter((run) => run.length > 1).map((run) => {
    const line = run.map((xy) => xy.join(",")).join(" ");
    const area = "M" + run[0][0] + ",55 L" + line + " L" + run.at(-1)[0] + ",55 Z";
    return '<path d="' + area + '" fill="currentColor" fill-opacity=".09"></path>' +
      '<polyline points="' + line + '" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linejoin="round" vector-effect="non-scaling-stroke"></polyline>';
  });
  return '<svg viewBox="0 0 260 56" preserveAspectRatio="none" aria-hidden="true">' +
    '<path d="M5 55H255" stroke="currentColor" stroke-opacity=".2" stroke-dasharray="3 4"></path>' +
    lines.join("") + dots.join("") + "</svg>";
}

function accountTrend(platform, id, current) {
  const log = state.trendLast?.series?.[platform];
  const amounts = new Map();
  for (const entry of Array.isArray(log) ? log : []) {
    if (!Array.isArray(entry?.accs)) continue;
    const row = entry.accs.find((item) => item && String(item.id) === id);
    if (Number.isFinite(row?.bal)) amounts.set(entry.d, row.bal);
  }
  // 余额缓存可能跨越北京时间午夜，只将数值写入实际采样的那一天。
  if (Number.isFinite(current)) {
    const sampled = expMs(state.balLast?.at) || Date.now();
    amounts.set(new Date(sampled + 8 * 3600e3).toISOString().slice(0, 10), current);
  }
  const end = Date.parse(bjToday() + "T00:00:00Z");
  const dates = Array.from({ length: 7 }, (_, i) =>
    new Date(end - (6 - i) * 864e5).toISOString().slice(0, 10)
  );
  const values = dates.map((date) => amounts.get(date) ?? null);
  const samples = dates.flatMap((day, i) => values[i] === null ? [] : [day + " " + balNum(values[i]) + " 分"]);
  if (!samples.length) return "";
  const caption = samples.length === 7 ? "近 7 天" : samples.length + " 天有记录";
  return '<figure class="credit-trend" aria-label="' + esc("近 7 天余额，" + samples.join("，")) + '">' +
    trendSparkBal(values, dates) +
    "<figcaption><span>" + dates[0].slice(5) + "</span><span>" + caption +
    "</span><span>" + dates[6].slice(5) + "</span></figcaption></figure>";
}

function renderTrend(data) {
  state.trendLast = data || null;
  renderBalanceDetail();
}

// 只有查看明细才拉历史，连续切换账号共用同一次请求。
async function loadTrend() {
  if (!state.tok || !$("#balanceDialog")?.open) return;
  if (state.trendPending) return state.trendPending;
  if (state.trendDay === bjToday() && Date.now() - state.trendFetchedAt < 300000) return;
  const session = state.data;
  const request = api("/api/history?days=7");
  state.trendPending = request;
  try {
    const data = await request;
    if (session !== state.data || !data?.series) return;
    state.trendDay = bjToday();
    state.trendFetchedAt = Date.now();
    renderTrend(data);
  } catch {
    // 历史接口暂不可用时仍可查看当前余额与积分包。
  } finally {
    if (state.trendPending === request) state.trendPending = null;
  }
}
