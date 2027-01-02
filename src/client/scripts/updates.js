/* ---------------- GitHub 更新巡查 / 一键更新 ---------------- */

var UPD_HIDE_KEY = "upd:hide";

// 拉一次远端状态。失败静默：横幅是附加信息，不能因为它让控制台报错。
function checkUpdate(silent) {
  return api("/api/update/check")
    .then(function (d) {
      renderUpdate(d);
      return d;
    })
    .catch(function (e) {
      if (!silent) console.warn("update check failed", e);
      return null;
    });
}

function renderUpdate(d) {
  var bar = $("#updBar");
  if (!bar) return;
  state.upd = d || null;
  if (!d || !d.hasUpdate) {
    bar.hidden = true;
    document.body.classList.remove("has-upd");
    return;
  }
  // 用户点过「本次先不看」就按 blob 记一次，代码再变会重新提示
  var hiddenKey = localStorage.getItem(UPD_HIDE_KEY) || "";
  if (hiddenKey && hiddenKey === String(d.remoteBlob || "")) {
    bar.hidden = true;
    document.body.classList.remove("has-upd");
    return;
  }
  var meta = [];
  if (d.remoteDate) {
    var t = new Date(d.remoteDate);
    if (!isNaN(t.getTime())) {
      var p2 = function (n) {
        return (n < 10 ? "0" : "") + n;
      };
      meta.push(
        t.getFullYear() +
          "-" +
          p2(t.getMonth() + 1) +
          "-" +
          p2(t.getDate()) +
          " " +
          p2(t.getHours()) +
          ":" +
          p2(t.getMinutes())
      );
    }
  }
  if (d.remoteMsg) meta.push(d.remoteMsg);
  $("#updMeta").textContent = meta.join(" · ");
  if (d.remoteUrl) $("#updLink").href = d.remoteUrl;
  bar.hidden = false;
  document.body.classList.add("has-upd");
}

function bindUpdateUI() {
  var pull = $("#updPull"),
    close = $("#updClose");
  if (close)
    close.addEventListener("click", function () {
      var d = state.upd || {};
      localStorage.setItem(UPD_HIDE_KEY, String(d.remoteBlob || "1"));
      renderUpdate(null);
    });
  if (!pull) return;
  pull.addEventListener("click", function () {
    var old = pull.textContent;
    pull.disabled = true;
    pull.textContent = "更新中…";
    api("/api/update/pull", { method: "POST", body: "{}" })
      .then(function (d) {
        if (!d || !d.ok) throw new Error((d && d.error) || "更新失败");
        pull.textContent = "已更新，刷新中…";
        setTimeout(function () {
          location.reload();
        }, 900);
      })
      .catch(function (e) {
        pull.disabled = false;
        pull.textContent = old;
        alert(
          "一键更新失败：" +
            ((e && e.message) || e) +
            "\n可以到 GitHub 仓库手动拉取最新 worker.js 后重新部署。"
        );
      });
  });
}
