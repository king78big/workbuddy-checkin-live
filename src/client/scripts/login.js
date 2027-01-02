/* ---------------- 标签页 ---------------- */

document.querySelectorAll(".tab").forEach(function (t) {
  t.onclick = function () {
    var p = t.dataset.tab;
    state.tab = p;
    document.querySelectorAll(".tab").forEach(function (x) {
      x.classList.toggle("on", x === t);
    });
    ["trae", "wb"].forEach(function (k) {
      $("#panel-" + k).hidden = p !== k;
    });
  };
});

/* ---------------- Trae 扫码登录 ---------------- */

function startTraeQr() {
  var btn = $("#traeQr");
  var old = btn.textContent;
  btn.disabled = true;
  btn.textContent = "准备中…";
  $("#traeQrErr").textContent = "";
  return api("/trae/api/login/start", { method: "POST", body: "{}" })
    .then(function (d) {
      var w = window.open(d.authUrl, "trae-login", "width=520,height=820");
      if (!w) {
        $("#traeQrStatus").innerHTML =
          '新窗口被拦截了：<a href="' +
          esc(d.authUrl) +
          '" target="_blank" rel="noopener">点这里打开登录页</a>';
      } else {
        $("#traeQrStatus").textContent =
          "已打开登录页：扫码登录，页面跳到一个打不开的 127.0.0.1 地址后，复制地址栏的整段链接粘到下面。";
        /* 登录完成后弹窗就会被关掉，这时把光标送到输入框 */
        var watch = setInterval(function () {
          if (!w || w.closed) {
            clearInterval(watch);
            $("#traeQrUrl").focus();
          }
        }, 1200);
      }
    })
    .catch(function (e) {
      $("#traeQrStatus").textContent = String(e.message || e);
    })
    .then(function () {
      btn.disabled = false;
      btn.textContent = old;
    });
}

/** 把粘贴进来的授权链接交给后端换取令牌并绑定账号 */
function claimTrae() {
  var btn = $("#traeQrClaim");
  var url = $("#traeQrUrl").value.trim();
  if (!url || btn.disabled) return;
  $("#traeQrErr").textContent = "";
  btn.disabled = true;
  btn.textContent = "绑定中…";
  api("/trae/api/login/claim", { method: "POST", body: JSON.stringify({ url: url }) })
    .then(function (d) {
      $("#traeQrStatus").textContent = "登录成功，已保存为「" + d.label + "」";
      $("#traeQrUrl").value = "";
      return load("trae");
    })
    .catch(function (e) {
      $("#traeQrErr").textContent = String(e.message || e);
    })
    .then(function () {
      btn.disabled = false;
      btn.textContent = "绑定账号";
    });
}

$("#traeQr").onclick = startTraeQr;

$("#traeQrClaim").onclick = claimTrae;

/** 导入只有 refreshToken 的账号（DSH 的 .trae-auth.cn.json 等） */
function importTraeToken() {
  var btn = $("#traeTokImport");
  var txt = ($("#traeTokText") || {}).value || "";
  txt = txt.trim();
  if (!txt || btn.disabled) return;
  $("#traeTokErr").textContent = "";
  btn.disabled = true;
  btn.textContent = "导入中…";
  api("/trae/api/import-token", { method: "POST", body: JSON.stringify({ text: txt }) })
    .then(function (d) {
      var rows = (d && d.results) || [];
      var okRows = rows.filter(function (r) {
        return r && r.ok;
      });
      var badRows = rows.filter(function (r) {
        return r && !r.ok;
      });
      if (!okRows.length) {
        $("#traeTokErr").textContent = (badRows[0] && badRows[0].error) || "没导入任何账号";
      } else {
        $("#traeTokStatus").textContent =
          "已导入 " +
          okRows.length +
          " 个账号：" +
          okRows
            .map(function (r) {
              return r.label;
            })
            .join("、");
        if (badRows.length)
          $("#traeTokErr").textContent = badRows.length + " 条未导入：" + (badRows[0].error || "");
        $("#traeTokText").value = "";
        return load("trae");
      }
    })
    .catch(function (e) {
      $("#traeTokErr").textContent = String(e.message || e);
    })
    .then(function () {
      btn.disabled = false;
      btn.textContent = "导入账号";
    });
}

if ($("#traeTokImport")) $("#traeTokImport").onclick = importTraeToken;

/* 粘上就直接绑定，省掉再点一次按钮 */
$("#traeQrUrl").addEventListener("paste", function () {
  setTimeout(function () {
    if ($("#traeQrUrl").value.trim()) claimTrae();
  }, 0);
});

/* 回调页若与本控制台同源，子窗口会直接通知这里 */
window.addEventListener("message", function (e) {
  if (e.origin !== location.origin) return;
  var d = e.data || {};
  if (d.type !== "trae-login") return;
  if (d.ok) {
    $("#traeQrStatus").textContent = "登录成功，已保存为「" + (d.label || "") + "」";
    load("trae");
  } else {
    $("#traeQrStatus").textContent = "登录未完成，请重试";
  }
});

/* ---------------- WorkBuddy 扫码登录（国内版 / 国际版） ---------------- */

const wbQrHint = $("#wbQrStatus").textContent;
let wbQrSession = null;

function stopWbQr() {
  const session = wbQrSession;
  if (!session) return;
  wbQrSession = null;
  clearInterval(session.timer);
  clearTimeout(session.timeout);
  session.controller.abort();
  session.button.disabled = false;
  $("#wbQrStatus").textContent = wbQrHint;
  if (session.accountId) checkinFeedback("");
  try {
    if (session.popup && !session.popup.closed) session.popup.close();
  } catch {}
}

function wbQrNotice(session, message, warning = false, authUrl = "") {
  const status = $("#wbQrStatus");
  status.textContent = message;
  const targets = [status];
  // 余额卡上的重新登录入口也可能在 Trae 标签页中，状态同步到概览。
  if (session.accountId) {
    checkinFeedback(message, warning);
    targets.push($("#checkinFeedback"));
  }
  if (authUrl) {
    for (const target of targets) {
      const link = document.createElement("a");
      link.href = authUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "打开官方登录页";
      target.append(" ", link);
    }
  }
  if (session.accountId && (warning || authUrl)) {
    const visible = targets.some((node) => {
      const rect = node.getBoundingClientRect();
      return rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
    });
    if (!visible) $("#checkinFeedback").scrollIntoView({ block: "nearest" });
  }
}

function finishWbQr(session, message, warning = false) {
  if (session !== wbQrSession) return;
  stopWbQr();
  wbQrNotice(session, message, warning);
}

async function pollWbQr(session) {
  if (session !== wbQrSession) return;
  if (session.popup?.closed) {
    finishWbQr(session, "登录窗口已关闭，可重新发起扫码。", true);
    return;
  }
  if (!session.state || session.polling) return;
  session.polling = true;
  try {
    const result = await api("/wb/api/login/poll?state=" + encodeURIComponent(session.state), {
      signal: session.controller.signal,
    });
    if (session !== wbQrSession || result.status === "pending") return;
    if (result.status !== "ok") throw Error(result.error || "登录未完成，请重新扫码");
    if (session.accountId && (!result.reconnected || result.id !== session.accountId)) {
      throw Error("未确认原账号重新登录成功，请刷新账号列表");
    }
    const label = session.label || result.label;
    const message = session.accountId
      ? "「" + label + "」已重新登录"
      : session.regionName + "登录成功，已保存为「" + label + "」";
    finishWbQr(session, message);
    await Promise.all([load("wb"), loadBal(true), loadTrend()]);
  } catch (e) {
    finishWbQr(session, String(e.message || e), true);
  } finally {
    session.polling = false;
  }
}

async function startWbQr(button, region, account) {
  if (!state.tok || button.disabled) return;
  const accountId = account?.id;
  const current = wbQrSession;
  if (
    current?.popup &&
    !current.popup.closed &&
    current.accountId === accountId &&
    current.region === region
  ) {
    current.popup.focus?.();
    return;
  }
  stopWbQr();
  const session = {
    button,
    region,
    accountId,
    label: account?.label || accountId,
    regionName: region === "intl" ? "国际版" : "国内版",
    controller: new AbortController(),
  };
  wbQrSession = session;
  button.disabled = true;
  showErr("wb", "");
  const target = session.regionName + (accountId ? "「" + session.label + "」" : "");
  wbQrNotice(session, "正在获取" + target + "登录页…");

  // 在点击事件内同步打开窗口，登录页地址稍后从接口取得。
  try {
    session.popup = window.open("about:blank", "_blank", "width=640,height=880");
    if (session.popup) session.popup.opener = null;
  } catch {}
  session.timer = setInterval(() => pollWbQr(session), 2500);
  session.timeout = setTimeout(() => finishWbQr(session, "登录超时，请重新扫码。", true), 375_000);
  try {
    const data = await api("/wb/api/login/start", {
      method: "POST",
      body: JSON.stringify(accountId ? { region, accountId } : { region }),
      signal: session.controller.signal,
    });
    if (session !== wbQrSession) return;
    if (!data.state || !/^https:\/\//i.test(data.authUrl)) throw Error("未取得官方登录页，请重试");
    session.state = data.state;
    button.disabled = false;
    if (session.popup?.closed) return finishWbQr(session, "登录窗口已关闭，可重新发起扫码。", true);
    if (session.popup) {
      session.popup.location.href = data.authUrl;
      wbQrNotice(session, "请在新窗口完成" + target + "登录。");
    } else {
      wbQrNotice(session, "弹窗被拦截，请登录" + target + "。", true, data.authUrl);
    }
  } catch (e) {
    finishWbQr(session, String(e.message || e), true);
  }
}

$("#wbQr").onclick = (event) => startWbQr(event.currentTarget, "cn");
$("#wbQrIntl").onclick = (event) => startWbQr(event.currentTarget, "intl");
document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-wb-reauth]");
  if (!button || !state.tok) return;
  event.preventDefault();
  const account = state.data.wb?.accounts?.find((item) => item.id === button.dataset.wbReauth);
  if (!account?.id) {
    checkinFeedback("未找到原账号，请刷新 WorkBuddy 列表后重试。", true);
    return;
  }
  startWbQr(button, account.region === "intl" ? "intl" : "cn", account);
});
window.addEventListener("pagehide", stopWbQr);

/* ---------------- WorkBuddy 令牌登录（粘贴 token） ---------------- */
function wbTokStatus(msg, isErr) {
  var el = $("#wbTokStatus");
  el.textContent = msg || "";
  el.style.color = isErr ? "var(--bad)" : "";
}
$("#wbTokSave").onclick = function () {
  var txt = $("#wbTokText").value.trim();
  if (!txt) {
    wbTokStatus("内容为空，先把 token JSON 粘进去", true);
    return;
  }
  var btn = this;
  var old = btn.textContent;
  btn.disabled = true;
  btn.textContent = "导入中…";
  wbTokStatus("正在验证令牌…");
  api("/wb/api/login/token", { method: "POST", body: JSON.stringify({ text: txt }) })
    .then(function (d) {
      var lines = [];
      (d.results || []).forEach(function (r) {
        var nm = r.label || r.nickname || (r.uid ? r.uid.slice(0, 8) : "未命名");
        if (r.ok)
          lines.push("✅ " + nm + (r.dup ? "（已更新）" : "（新增）") + (r.msg ? " · " + r.msg : ""));
        else lines.push("❌ " + nm + "：" + (r.msg || "不可用"));
      });
      var head =
        "导入 " + (d.imported || 0) + " 个，失败 " + ((d.total || 0) - (d.imported || 0)) + " 个";
      wbTokStatus(head + "\n" + lines.join("\n"), !d.imported);
      if (d.imported) {
        $("#wbTokText").value = "";
        load("wb");
        scheduleTrend();
      }
    })
    .catch(function (e) {
      wbTokStatus(String(e.message || e), true);
    })
    .then(function () {
      btn.disabled = false;
      btn.textContent = old;
    });
};

$("#loginbtn").onclick = function () {
  login($("#pwd").value);
};
$("#pwd").onkeydown = function (e) {
  if (e.key === "Enter") login($("#pwd").value);
};
$("#exportBtn").onclick = function () {
  exOpen();
};
