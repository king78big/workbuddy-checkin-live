/* ---------------- 导出账号 ---------------- */
var exRows = []; // [{pf, id, label, sub}]

function exOpen() {
  exBind();
  $("#exModal").showModal();
  exMsg("");
  exReload();
}

function exClose() {
  $("#exModal").close();
}

function exMsg(t, isErr) {
  var el = $("#exMsg");
  if (!el) return;
  el.textContent = t || "";
  el.style.color = isErr ? "var(--red)" : "var(--tx2)";
}

function exReload() {
  const session = state.data;
  $("#exList").innerHTML = '<div class="ex-empty">加载中…</div>';
  // 只拉列表（/api/list 很轻），真正导出时才去解密，避免一开弹窗就把全部令牌拉出来
  Promise.all([
    api("/trae/api/list").catch(function () {
      return null;
    }),
    api("/wb/api/list").catch(function () {
      return null;
    }),
  ])
    .then(function (res) {
      if (session !== state.data || !$("#exModal").open) return;
      var rows = [];
      var t = res[0],
        w = res[1];
      if (t && t.accounts)
        t.accounts.forEach(function (a) {
          rows.push({
            pf: "trae",
            id: String(a.id),
            label: a.label || a.id,
            sub: a.signedToday ? "今日已签" : "",
          });
        });
      if (w && w.accounts)
        w.accounts.forEach(function (a) {
          var sub = "";
          if (a.banState === "banned") sub = "已封禁";
          else if (banRateActive(a)) sub = "限流";
          else if (a.banState === "exhausted") sub = "额度耗尽";
          else if (a.signedToday) sub = "今日已签";
          rows.push({ pf: "wb", id: String(a.id), label: a.label || a.id, sub: sub });
        });
      exRows = rows;
      exRender();
    })
    .catch(function (e) {
      $("#exList").innerHTML =
        '<div class="ex-empty">加载失败：' + esc(String(e.message || e)) + "</div>";
    });
}

function exRender() {
  var box = $("#exList");
  if (!exRows.length) {
    box.innerHTML = '<div class="ex-empty">还没有任何账号</div>';
    exCnt();
    return;
  }
  var html = "";
  exRows.forEach(function (r, i) {
    html +=
      '<label class="ex-row">' +
      '<input type="checkbox" data-ex="' +
      i +
      '" checked>' +
      '<span class="ex-pf">' +
      esc(r.pf) +
      "</span>" +
      '<span class="ex-lab">' +
      esc(r.label) +
      "</span>" +
      (r.sub ? '<span class="ex-sub">' + esc(r.sub) + "</span>" : "") +
      "</label>";
  });
  box.innerHTML = html;
  box.querySelectorAll("input[data-ex]").forEach(function (el) {
    el.onchange = exCnt;
  });
  exCnt();
}

function exCnt() {
  var n = exPick().length;
  $("#exCnt").textContent = "已选 " + n + " 个";
  return n;
}

function exPick() {
  var out = [];
  document.querySelectorAll("#exList input[data-ex]").forEach(function (el) {
    if (el.checked) {
      var r = exRows[Number(el.dataset.ex)];
      if (r) out.push(r);
    }
  });
  return out;
}

function exSetAll(on) {
  document.querySelectorAll("#exList input[data-ex]").forEach(function (el) {
    el.checked = on;
  });
  exCnt();
}

// 弹窗 DOM 在 <script> 之后，脚本执行到这里时元素还不存在，
// 直接赋值 onclick 会抛 TypeError 把后续绑定全打断，所以改成惰性安全绑定。
function exBind() {
  var b;
  b = $("#exClose");
  if (b) b.onclick = exClose;
  b = $("#exCancel");
  if (b) b.onclick = exClose;
  b = $("#exAll");
  if (b)
    b.onclick = function () {
      exSetAll(true);
    };
  b = $("#exNone");
  if (b)
    b.onclick = function () {
      exSetAll(false);
    };
  b = $("#exInv");
  if (b)
    b.onclick = function () {
      document.querySelectorAll("#exList input[data-ex]").forEach(function (el) {
        el.checked = !el.checked;
      });
      exCnt();
    };
  b = $("#exGo");
  if (b)
    b.onclick = function () {
      exRun(this);
    };
}

function exRun(btn) {
  var picked = exPick();
  if (!picked.length) {
    exMsg("请至少勾选一个账号", true);
    return;
  }
  var mode = (document.querySelector('input[name="exMode"]:checked') || {}).value || "single";
  var old = btn.textContent;
  btn.disabled = true;
  btn.textContent = "导出中…";
  exMsg("正在解密账号信息…");

  // 按平台分组：导出接口每平台一次调用，避免撞上 subrequest 上限
  var byPf = { trae: [], wb: [] };
  picked.forEach(function (r) {
    if (byPf[r.pf]) byPf[r.pf].push(r);
  });
  var tasks = Object.keys(byPf)
    .filter(function (k) {
      return byPf[k].length;
    })
    .map(function (k) {
      return api("/" + k + "/api/export", { method: "POST" })
        .then(function (d) {
          return { pf: k, accounts: (d && d.accounts) || [], meta: (d && d.meta) || [] };
        })
        .catch(function (e) {
          return { pf: k, accounts: [], meta: [], error: String(e.message || e) };
        });
    });

  Promise.all(tasks)
    .then(function (groups) {
      var errs = [];
      var byId = {};
      var warns = {};
      groups.forEach(function (g) {
        if (g.error) errs.push(g.pf + "：" + g.error);
        // 两个平台的 transfer 记录本身不带 id，靠后端 meta[] 按下标对回去
        g.accounts.forEach(function (a, i) {
          var mm = g.meta[i] || {};
          var mid = mm.id || a.id;
          if (mid) byId[g.pf + "|" + String(mid)] = a;
          if (mm.error) warns[g.pf + "|" + String(mid)] = String(mm.error);
        });
      });

      // 按勾选顺序取回，保持用户看到的顺序
      var sel = [];
      picked.forEach(function (r) {
        var a = byId[r.pf + "|" + r.id];
        if (a) sel.push({ pf: r.pf, acc: a });
      });
      if (!sel.length) {
        exMsg(errs.length ? "导出失败：" + errs.join("；") : "没有取到任何账号", true);
        return;
      }
      picked.forEach(function (r) {
        var w = warns[r.pf + "|" + r.id];
        if (w) errs.push(w);
      });

      var stamp = new Date(Date.now() + 8 * 36e5).toISOString().replace(/[-:]/g, "").slice(0, 13);
      var wbSel = sel.filter(function (x) {
        return x.pf === "wb";
      });
      var traeSel = sel.filter(function (x) {
        return x.pf === "trae";
      });
      // 两个平台后端都已经按各自插件的 transfer 契约输出裸记录数组
      // （access_token / refresh_token / uid / nickname / domain / expiresAt(ms) /
      // refreshExpiresAt / auth_raw），文件本身就是插件能直接吃的格式。
      var wbRecords = wbSel.map(function (x) {
        return x.acc;
      });
      var traeRecords = traeSel.map(function (x) {
        return x.acc;
      });

      function wbFileText(records) {
        // 插件 parseTransferFile 接受裸数组；单条也用数组，保证一份格式
        return JSON.stringify(records, null, 2);
      }
      function traeFileText(records) {
        // Trae 插件 parseTransferFile 接受裸数组；单条也用数组，保证一份格式
        return JSON.stringify(records, null, 2);
      }

      if (mode === "single") {
        var files = [];
        if (wbRecords.length === 1) {
          // 只选一个 WorkBuddy 账号：直接下插件格式的数组文件
          exDownload(
            "workbuddy-account-" +
              safeName(wbRecords[0].nickname || wbRecords[0].uid || "account") +
              "-" +
              stamp +
              ".json",
            wbFileText(wbRecords)
          );
          exMsg(
            "已导出 1 个账号（WorkBuddy 插件格式）" +
              (errs.length ? "；部分失败：" + errs.join("；") : "")
          );
        } else {
          wbRecords.forEach(function (r) {
            files.push({
              name:
                "workbuddy-account-" +
                safeName(r.nickname || r.uid || "account") +
                "-" +
                stamp +
                ".json",
              text: wbFileText([r]),
            });
          });
        }
        traeRecords.forEach(function (r) {
          files.push({
            name: "trae-account-" + safeName(r.nickname || r.uid || "account") + "-" + stamp + ".json",
            text: traeFileText([r]),
          });
        });
        if (files.length) {
          if (files.length === 1) {
            exDownload(files[0].name, files[0].text);
            var oneTrae = traeRecords.length === 1 && !wbRecords.length;
            exMsg(
              (oneTrae ? "已导出 1 个账号（Trae 插件格式）" : "已导出 1 个文件") +
                (errs.length ? "；部分失败：" + errs.join("；") : "")
            );
          } else {
            // 多个文件浏览器只放行一个，打成 zip，解压后仍是每个账号一个 json
            exDownloadBlob("accounts-single-" + stamp + ".zip", exZip(files));
            exMsg(
              "已打包 " +
                files.length +
                " 个账号（解压后每个账号一个 json）" +
                (errs.length ? "；部分失败：" + errs.join("；") : "")
            );
          }
        }
      } else {
        // 多账号一个文件：WorkBuddy 侧就是插件格式的裸数组，可直接在插件里导入。
        if (wbRecords.length && !traeRecords.length) {
          exDownload("workbuddy-accounts-" + stamp + ".json", wbFileText(wbRecords));
          exMsg(
            "已导出 " +
              wbRecords.length +
              " 个账号（WorkBuddy 插件格式，可直接导入）" +
              (errs.length ? "；部分失败：" + errs.join("；") : "")
          );
        } else if (traeRecords.length && !wbRecords.length) {
          exDownload("trae-accounts-" + stamp + ".json", traeFileText(traeRecords));
          exMsg(
            "已导出 " +
              traeRecords.length +
              " 个账号（Trae 插件格式，可直接导入）" +
              (errs.length ? "；部分失败：" + errs.join("；") : "")
          );
        } else if (wbRecords.length && traeRecords.length) {
          // 两个平台格式不同，合并会互相污染，改成一个 zip 里两份文件
          exDownloadBlob(
            "accounts-" + stamp + ".zip",
            exZip([
              { name: "workbuddy-accounts-" + stamp + ".json", text: wbFileText(wbRecords) },
              { name: "trae-accounts-" + stamp + ".json", text: traeFileText(traeRecords) },
            ])
          );
          exMsg(
            "已导出 WorkBuddy " +
              wbRecords.length +
              " 个 + Trae " +
              traeRecords.length +
              " 个（zip 内按平台分文件）" +
              (errs.length ? "；部分失败：" + errs.join("；") : "")
          );
        }
      }
    })
    .catch(function (e) {
      exMsg("导出失败：" + String(e.message || e), true);
    })
    .then(function () {
      btn.disabled = false;
      btn.textContent = old;
    });
}

function safeName(s) {
  return (
    String(s)
      .replace(/[\/:*?"<>|s]+/g, "_")
      .slice(0, 40) || "account"
  );
}

function exDownload(name, text) {
  exDownloadBlob(name, new Blob([text], { type: "application/json;charset=utf-8" }));
}

function exDownloadBlob(name, blob) {
  var url = URL.createObjectURL(blob);
  var a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1500);
}

/* 极简 ZIP（store 模式，不压缩）：只用浏览器自带的 TextEncoder，不引外部库 */
function exZip(files) {
  var enc = new TextEncoder();
  var crcTable = (function () {
    var t = new Uint32Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[i] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function u16(n) {
    return [n & 255, (n >>> 8) & 255];
  }
  function u32(n) {
    return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  }

  var d = new Date();
  var dosTime = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff;
  var dosDate = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;

  var chunks = [];
  var central = [];
  var offset = 0;

  files.forEach(function (f) {
    var nameBytes = enc.encode(f.name);
    var dataBytes = enc.encode(f.text);
    var crc = crc32(dataBytes);

    var local = [];
    local = local.concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate));
    local = local.concat(
      u32(crc),
      u32(dataBytes.length),
      u32(dataBytes.length),
      u16(nameBytes.length),
      u16(0)
    );
    var localHead = new Uint8Array(local);
    chunks.push(localHead, nameBytes, dataBytes);

    var cen = [];
    cen = cen.concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate));
    cen = cen.concat(
      u32(crc),
      u32(dataBytes.length),
      u32(dataBytes.length),
      u16(nameBytes.length),
      u16(0),
      u16(0)
    );
    cen = cen.concat(u16(0), u16(0), u32(0), u32(offset));
    central.push(new Uint8Array(cen), nameBytes);

    offset += localHead.length + nameBytes.length + dataBytes.length;
  });

  var cenSize = 0;
  central.forEach(function (c) {
    cenSize += c.length;
  });

  var end = [];
  end = end.concat(
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(files.length),
    u16(files.length),
    u32(cenSize),
    u32(offset),
    u16(0)
  );

  return new Blob(chunks.concat(central, [new Uint8Array(end)]), { type: "application/zip" });
}

$("#logout").onclick = function () {
  if (confirm("退出登录？")) logout("");
};
