// 平台筛选同时决定唯一签到按钮的范围。
function choosePlatform(platform) {
  state.tab = platform;
  for (const item of document.querySelectorAll("[data-tab]")) {
    item.setAttribute("aria-pressed", String(item.dataset.tab === platform));
  }
  $("#runAll").textContent = platform === "all" ? "全部签到" : API_URL.name[platform] + " 签到";
  renderAccounts();
}

for (const tab of document.querySelectorAll("[data-tab]")) {
  tab.onclick = () => choosePlatform(tab.dataset.tab);
}
$("#runAll").onclick = () => submitCheckin(state.tab === "all" ? undefined : state.tab);
$("#refreshPage").onclick = async function () {
  if (!state.tok || this.disabled) return;
  this.disabled = true;
  try {
    await loadAll(true);
  } finally {
    this.disabled = false;
  }
};

function chooseAdd(platform) {
  if (platform !== "wb" && !wbQrSession?.accountId) stopWbQr();
  for (const tab of document.querySelectorAll("[data-add]")) {
    const selected = tab.dataset.add === platform;
    tab.setAttribute("aria-pressed", String(selected));
    $("#add-" + tab.dataset.add).hidden = !selected;
  }
}
for (const tab of document.querySelectorAll("[data-add]")) {
  tab.onclick = () => chooseAdd(tab.dataset.add);
}
const addHints = new Map();
$("#addOpen").onclick = () => {
  if (!addHints.size) {
    for (const node of document.querySelectorAll("#addDialog [role=status]")) addHints.set(node, node.textContent);
  }
  chooseAdd(state.tab === "all" ? "wb" : state.tab);
  $("#addDialog").showModal();
};
$("#manageOpen").onclick = () => {
  $("#manageFeedback").textContent = "";
  $("#manageDialog").showModal();
};

$("#addDialog").addEventListener("close", () => {
  if (!wbQrSession?.accountId) stopWbQr();
  for (const field of document.querySelectorAll("#addDialog :is(input, textarea)")) {
    if (!field.readOnly) field.value = "";
  }
  for (const panel of document.querySelectorAll("#addDialog details")) panel.open = false;
  for (const error of document.querySelectorAll("#addDialog .err")) error.textContent = "";
  for (const [node, hint] of addHints) {
    node.textContent = hint;
    node.style.color = "";
  }
});
document.addEventListener("click", (event) => {
  const dialog = event.target.closest("dialog.sheet, dialog.nv-card");
  if (!dialog?.open) return;
  if (event.target.closest("[data-dismiss]")) return dialog.close();
  if (event.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right ||
      event.clientY < box.top || event.clientY > box.bottom) dialog.close();
});

for (const button of document.querySelectorAll("[data-bancheck]")) {
  button.onclick = async () => {
    const platform = button.dataset.bancheck;
    const title = button.textContent;
    button.disabled = true;
    button.textContent = "检测中…";
    const output = $("#manageFeedback");
    const name = API_URL.name[platform];
    output.textContent = "";
    try {
      const report = await api(API_URL.bancheck[platform], { method: "POST" });
      await loadList(platform);
      if (!state.tok) return;
      const results = report.results || [];
      const attention = results.filter((row) => row.banState !== "ok" || row.saved === false).length;
      output.textContent = name + " 已检测 " + results.length + " 个账号" +
        (attention ? "，" + attention + " 个需查看状态" : "");
    } catch (error) {
      if (state.tok) output.textContent = name + " · " + error.message;
    } finally {
      button.disabled = false;
      button.textContent = title;
    }
  };
}

// 页面跨日、定时执行后或限流结束时同步列表。编辑备注期间延后刷新。
let dayMark = bjToday();
let lastAccountSync = Date.now();

function refreshCheckinState() {
  if (!state.tok || state.checking || document.hidden || $(".lab-edit")) return;
  const now = Date.now();
  const today = bjToday();
  const changedDay = today !== dayMark;
  const afterRun = [state.tools?.start, state.tools?.end].some(time => {
    if (!time) return false;
    const expected = Date.parse(today + "T" + time + ":00+08:00");
    return [60000, 180000].some(delay => lastAccountSync < expected + delay && expected + delay <= now);
  });
  const rateEnded = Object.values(state.data).some(data =>
    data?.accounts?.some(a => a.banState === "rate" && a.banResetAt > 0 && a.banResetAt <= now)
  );
  if (!changedDay && !afterRun && !rateEnded) return;
  dayMark = today;
  lastAccountSync = now;
  if (changedDay) checkinFeedback("");
  loadAll();
}

setInterval(refreshCheckinState, 60000);
document.addEventListener("visibilitychange", refreshCheckinState);
