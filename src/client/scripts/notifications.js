/* ---------------- 通知设置 ---------------- */
function nvOpen() {
  const panel = $("#nvModal");
  panel.showModal();
  panel.addEventListener("close", () => {
    for (const input of panel.querySelectorAll("input:not([type=checkbox])")) input.value = "";
  }, { once: true });
  $("#nvMsg").textContent = "";
  api("/api/notify")
    .then(function (c) {
      if (!panel.open) return;
      var tg = c.telegram || {},
        qq = c.qq || {};
      $("#tgOn").checked = tg.enabled !== false;
      $("#tgChat").value = tg.chatId || "";
      $("#tgToken").value = tg.token || "";
      $("#tgToken").placeholder = "123456:ABC-DEF...";

      $("#qqOn").checked = qq.enabled !== false;
      $("#qqAppId").value = qq.appId || "";
      $("#qqOpenid").value = qq.openid || "";
      if (window.renderHelperCmds) window.renderHelperCmds();
      $("#qqSecret").value = qq.secret || "";
      $("#qqSecret").placeholder = "AppSecret";

      if (c.fromEnv) {
        $("#nvMsg").textContent = "当前读的是环境变量，保存后会改存到 KV。";
      }
    })
    .catch(function (e) {
      $("#nvMsg").textContent = String(e.message || e);
    });
}

function nvPayload() {
  var M = "已配置";
  var unmask = function (v) {
    v = String(v || "").trim();
    return v.indexOf(M) === 0 ? "" : v;
  };
  return {
    telegram: {
      enabled: $("#tgOn").checked,
      token: unmask($("#tgToken").value),
      chatId: $("#tgChat").value.trim(),
    },
    qq: {
      enabled: $("#qqOn").checked,
      appId: $("#qqAppId").value.trim(),
      secret: unmask($("#qqSecret").value),
      openid: $("#qqOpenid").value.trim(),
    },
  };
}

function nvSave() {
  return api("/api/notify", { method: "POST", body: JSON.stringify(nvPayload()) });
}
