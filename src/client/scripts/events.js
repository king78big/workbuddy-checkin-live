$("#runAll").onclick = runAll;

document.querySelectorAll("[data-run]").forEach(function (b) {
  b.onclick = function () {
    runOne(b.dataset.run);
  };
});
document.querySelectorAll("[data-refresh]").forEach(function (b) {
  b.onclick = function () {
    load(b.dataset.refresh);
  };
});
function banCheck(p) {
  var btn = document.querySelector('[data-bancheck="' + p + '"]');
  var err = $("#err-" + p);
  if (err) err.textContent = "";
  if (btn) {
    btn.dataset.txt = btn.textContent;
    btn.disabled = true;
    btn.textContent = "检测中…";
  }
  function done() {
    if (btn) {
      btn.disabled = false;
      btn.textContent = btn.dataset.txt || "检测封禁";
    }
  }
  api((API_URL.bancheck && API_URL.bancheck[p]) || "/api/bancheck", { method: "POST" })
    .then(function () {
      done();
      return loadAll();
    })
    .catch(function (e) {
      done();
      if (err) err.textContent = e.message;
    });
}
document.querySelectorAll("[data-bancheck]").forEach(function (b) {
  b.onclick = function () {
    banCheck(b.dataset.bancheck);
  };
});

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
