function api(path, opts) {
  opts = opts || {};
  const session = state.data;
  return fetch(path, {
    method: opts.method || "GET",
    body: opts.body,
    signal: opts.signal,
    headers: { "Content-Type": "application/json", "X-Admin-Token": state.tok },
  }).then(function (res) {
    return res
      .json()
      .catch(function () {
        return { error: "响应无法解析" };
      })
      .then(function (data) {
        if (opts.signal?.aborted || state.data !== session) throw new Error("登录状态已变化");
        if (res.status === 401) {
          var msg = data.error || "登录已失效，请重新登录";
          logout(msg);
          throw new Error(msg);
        }
        if (!res.ok) throw new Error(data.error || "HTTP " + res.status);
        return data;
      });
  });
}

function setLoginErr(m) {
  $("#loginErr").textContent = m ? String(m) : "";
}
function showErr(p, e) {
  $("#err-" + p).textContent = e ? String(e.message || e) : "";
}

/* ---------------- 登录 / 登出 ---------------- */

function login(password) {
  var v = String(password == null ? "" : password).trim();
  if (!v) {
    setLoginErr("请输入登录密码");
    return;
  }
  var btn = $("#loginbtn");
  btn.disabled = true;
  btn.textContent = "登录中…";
  return fetch("/api/ping", { headers: { "X-Admin-Token": v } })
    .then(function (res) {
      return res
        .json()
        .catch(function () {
          return { error: "响应无法解析" };
        })
        .then(function (d) {
          if (!res.ok) throw new Error(d.error || "HTTP " + res.status);
          state.tok = v;
          try { localStorage.setItem(PWD_KEY, v); } catch {}
          $("#pwd").value = "";
          setLoginErr("");
          $("#loginView").hidden = true;
          $("#mainView").hidden = false;
          loadAll();
          api("/api/tools")
            .then(function (d) {
              if (state.tok === v && d.start) applyTools(d);
            })
            .catch(function () {});
          checkUpdate(true);
        });
    })
    .catch(function (e) {
      setLoginErr(e.message || e);
    })
    .then(function () {
      btn.disabled = false;
      btn.textContent = "登录";
    });
}

function logout(msg) {
  state.tools = null;
  $("#scheduleNote").textContent = "Trae · WorkBuddy";
  stopWbQr();
  $("#wbQrStatus").textContent = wbQrHint;
  state.tok = "";
  state.data = { trae: null, wb: null };
  try { localStorage.removeItem(PWD_KEY); } catch {}
  state.balLast = state.trendLast = state.balRows = null;
  state.balTotal = state.today = state.forcedBalance = null;
  state.trendPending = state.trendDay = null;
  state.trendFetchedAt = 0;
  state.dueCollapsed = state.dueExpanded = false;
  renderExpiry(null);
  checkinFeedback("");
  document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
  for (const selector of ["#balTop", "#accountList", "#balanceDetail", "#exList"]) $(selector).replaceChildren();
  $("#accountList")._accountMarkup = "";
  $("#balanceTitle").textContent = "积分明细";
  $("#manageFeedback").textContent = "";
  $("#balMeta").textContent = "刷新";
  for (const field of document.querySelectorAll("#nvModal input, #pwd")) {
    if (field.type === "checkbox") field.checked = false;
    else field.value = "";
  }
  exRows = [];
  renderUpdate(null);
  choosePlatform("all");
  renderStat();
  showErr("trae", "");
  showErr("wb", "");
  setLoginErr(msg || "");
  $("#mainView").hidden = true;
  $("#loginView").hidden = false;
}
