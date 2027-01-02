// 同一页面只运行一个签到批次。平台按钮和全部签到共享忙碌状态及结果汇总。
function runOne(platform) {
  return submitCheckin(platform);
}

function runAll() {
  return submitCheckin();
}

function checkinFeedback(text, warning = false) {
  const node = $("#checkinFeedback");
  node.hidden = !text;
  node.textContent = text;
  node.classList.toggle("warning", warning);
}

async function submitCheckin(platform) {
  if (state.checking || !state.tok) return;
  const active = platform ? $('[data-run="' + platform + '"]') : $("#runAll");
  const buttons = [...document.querySelectorAll("#runAll, [data-run]")];
  const title = active.textContent;
  const targets = platform ? [platform] : ["trae", "wb"];
  const session = state.tok;
  state.checking = true;
  for (const button of buttons) button.disabled = true;
  active.textContent = "签到中…";
  for (const key of targets) showErr(key, "");
  checkinFeedback("");
  try {
    const path = platform ? API_URL.run[platform] : "/api/run-all";
    const report = await api(path, { method: "POST", body: "{}" });
    if (session !== state.tok) return;
    let signed = 0;
    let completed = 0;
    const problems = [];
    for (const key of targets) {
      const result = platform ? report : report[key];
      const issues = [];
      if (!report.skipped && (!result || result.error)) {
        issues.push(result?.error || "没有收到签到结果");
      }
      for (const row of result?.results || []) {
        if (row.state === "checked" && row.saved !== false) signed++;
        else if (["already", "skipped"].includes(row.state) && row.saved !== false) completed++;
        else issues.push((row.label || "账号") + " · " + (row.msg || "签到结果待确认"));
      }
      if (issues.length) {
        showErr(key, issues.join("\n"));
        problems.push(API_URL.name[key] + " " + issues.length + " 项待处理");
      }
    }
    const summary = [];
    if (signed) summary.push("新签 " + signed + " 个账号");
    if (completed) summary.push("今日已签 " + completed + " 个账号");
    if (report.skipped) summary.push("今日已全部签到");
    if (report.notifyError?.length) problems.push("通知发送失败");
    const message = [...summary, ...problems].join(" · ");
    checkinFeedback(message || "当前没有可签到的账号", problems.length > 0);
    if (platform) await load(platform);
    else await loadAll();
  } catch (error) {
    if (session === state.tok) checkinFeedback(error.message || "签到未完成，请稍后重试", true);
  } finally {
    state.checking = false;
    active.textContent = title;
    for (const button of buttons) button.disabled = false;
  }
}
