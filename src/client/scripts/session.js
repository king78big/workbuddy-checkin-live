function api(path, opts) {
  opts = opts || {};
  const session = state.tok;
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
        if (opts.signal?.aborted || state.tok !== session) throw new Error("登录状态已变化");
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
  if (trendTimer) clearTimeout(trendTimer);
  state.balLast = state.trendLast = state.balRows = null;
  state.balOpen = {};
  state.dueCollapsed = state.dueExpanded = false;
  renderExpiry(null);
  checkinFeedback("");
  for (const selector of ["#balTop", "#balList", "#trendGrid"]) $(selector).replaceChildren();
  $("#statGainChip").hidden = $("#statBan").hidden = true;
  $("#tool-sheet")?.close();
  $("#exModal").hidden = $("#nvModal").hidden = true;
  exRows = [];
  $("#pwd").value = "";
  $("#list-trae").innerHTML = '<div class="empty">加载中…</div>';
  $("#list-wb").innerHTML = '<div class="empty">加载中…</div>';
  $("#statAll").textContent = "—";
  showErr("trae", "");
  showErr("wb", "");
  setLoginErr(msg || "");
  $("#mainView").hidden = true;
  $("#loginView").hidden = false;
}
