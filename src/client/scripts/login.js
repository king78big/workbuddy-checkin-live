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

var wbState = "",
  wbTimer = null;
function stopWbQr() {
  if (wbTimer) {
    clearInterval(wbTimer);
    wbTimer = null;
  }
}

function bindWbAdd(sel, region, regionName, winName) {
  var btn = $(sel);
  if (!btn) return;
  btn.onclick = function () {
    stopWbQr();
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = "获取中…";
    showErr("wb", "");

    /* 先同步开一个空窗口：官方登录页禁止被内嵌，只能整页打开；
       又因为后面要等接口返回，异步里再开窗会被弹窗拦截 */
    var win = window.open("about:blank", winName, "width=640,height=880");

    api("/wb/api/login/start", { method: "POST", body: JSON.stringify({ region: region }) })
      .then(function (d) {
        wbState = d.state;
        var opened = false;
        if (win && !win.closed) {
          try {
            win.location.href = d.authUrl;
            opened = true;
          } catch (e) {
            opened = false;
          }
        }
        if (opened) {
          $("#wbQrStatus").textContent =
            "已在新窗口打开" + regionName + "登录页，完成登录后本页会自动保存账号。";
        } else {
          $("#wbQrStatus").innerHTML =
            "新窗口被拦截了：" +
            '<a href="' +
            esc(d.authUrl) +
            '" target="_blank" rel="noopener">点这里打开' +
            regionName +
            "登录页</a>";
        }
        btn.textContent = old;
        btn.disabled = false;

        var n = 0;
        wbTimer = setInterval(function () {
          if (n++ > 150) {
            stopWbQr();
            $("#wbQrStatus").textContent = "登录会话已过期，请重新点「" + old + "」";
            return;
          }
          api("/wb/api/login/poll?state=" + encodeURIComponent(wbState))
            .then(function (r) {
              if (r.status === "ok") {
                stopWbQr();
                if (win && !win.closed) {
                  try {
                    win.close();
                  } catch (e) {}
                }
                $("#wbQrStatus").textContent = regionName + "登录成功，已保存为「" + r.label + "」";
                load("wb");
              }
            })
            .catch(function (e) {
              stopWbQr();
              $("#wbQrStatus").textContent = String(e.message || e);
            });
        }, 2500);
      })
      .catch(function (e) {
        if (win && !win.closed) {
          try {
            win.close();
          } catch (err) {}
        }
        showErr("wb", e);
        btn.textContent = old;
        btn.disabled = false;
      });
  };
}

bindWbAdd("#wbQr", "cn", "国内版", "wb-login-cn");
bindWbAdd("#wbQrIntl", "intl", "国际版", "wb-login-intl");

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
        if (r.ok) lines.push("✅ " + nm + (r.dup ? "（已更新）" : "（新增）"));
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
