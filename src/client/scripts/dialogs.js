/* 通知弹窗的绑定放这里：它必须等上面的弹窗 DOM 解析完 */
(function () {
  var helperOs = (function () {
    var p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    return /mac|linux/i.test(p) ? "mac" : "win";
  })();

  window.renderHelperCmds = function () {
    var el = document.getElementById("qqHelperCmd");
    var run = document.getElementById("qqHelperRun");
    if (el)
      el.textContent =
        (helperOs === "mac" ? "curl" : "curl.exe") + " -O " + location.origin + "/qq/openid-helper.mjs";
    if (run) run.textContent = "node openid-helper.mjs AppID AppSecret";
    var box = document.getElementById("qqHelperOs");
    if (box)
      box.querySelectorAll("button").forEach(function (b) {
        b.classList.toggle("on", b.dataset.os === helperOs);
      });
    var note = document.getElementById("qqHelperNote");
    if (note) {
      note.innerHTML =
        helperOs === "mac"
          ? "两条<b>依次执行</b>即可（macOS / Linux 上也可以直接用 <code>&amp;&amp;</code> 连起来）。第二条里的 AppID / AppSecret 换成上面填的值，跑起来后 60 秒内给机器人发条私聊。"
          : "两条<b>分开执行</b>（PowerShell 5 不认 <code>&amp;&amp;</code>）。第二条里的 AppID / AppSecret 换成上面填的值，跑起来后 60 秒内给机器人发条私聊。";
    }
  };

  var osBox = document.getElementById("qqHelperOs");
  if (osBox)
    osBox.querySelectorAll("button").forEach(function (b) {
      b.onclick = function () {
        helperOs = b.dataset.os;
        window.renderHelperCmds();
      };
    });

  var open = document.getElementById("notifyOpen");
  if (open) open.onclick = nvOpen;

  var close = document.getElementById("nvClose");
  if (close)
    close.onclick = function () {
      document.getElementById("nvModal").hidden = true;
    };

  var mask = document.getElementById("nvModal");
  if (mask)
    mask.addEventListener("click", function (ev) {
      if (ev.target === this) this.hidden = true;
    });

  document.querySelectorAll(".nv-copy[data-copy]").forEach(function (b) {
    b.onclick = function () {
      var el = document.getElementById(b.dataset.copy);
      if (!el) return;
      var txt = el.value || el.textContent || "";
      var done = function () {
        b.textContent = "已复制";
        setTimeout(function () {
          b.textContent = "复制";
        }, 1400);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(done, function () {
          b.textContent = "复制失败";
        });
      } else {
        if (el.select) el.select();
        try {
          document.execCommand("copy");
          done();
        } catch (e) {
          b.textContent = "复制失败";
        }
      }
    };
  });

  var saveBtn = document.getElementById("nvSave");
  if (saveBtn)
    saveBtn.onclick = function () {
      saveBtn.disabled = true;
      document.getElementById("nvMsg").textContent = "保存中…";
      nvSave()
        .then(function (d) {
          document.getElementById("nvMsg").textContent =
            d.channels && d.channels.length
              ? "已保存，启用：" + d.channels.join(" / ")
              : "已保存，但还没有填完整启用的渠道";
        })
        .catch(function (e) {
          document.getElementById("nvMsg").textContent = "保存失败：" + String(e.message || e);
        })
        .then(function () {
          saveBtn.disabled = false;
        });
    };

  var testBtn = document.getElementById("nvTest");
  if (testBtn)
    testBtn.onclick = function () {
      testBtn.disabled = true;
      document.getElementById("nvMsg").textContent = "发送中…";
      nvSave()
        .then(function () {
          return api("/api/notify/test", { method: "POST", body: "{}" });
        })
        .then(function (d) {
          document.getElementById("nvMsg").textContent =
            d.errors && d.errors.length
              ? "部分失败：" + d.errors.join("；")
              : "已发送到 " + (d.channels || []).join(" / ");
        })
        .catch(function (e) {
          document.getElementById("nvMsg").textContent = "发送失败：" + String(e.message || e);
        })
        .then(function () {
          testBtn.disabled = false;
        });
    };
})();
