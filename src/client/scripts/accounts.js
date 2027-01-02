/* ---------------- 列表渲染 ---------------- */

function lastRunOf(list) {
  var times = list
    .map(function (a) {
      return a.lastRun;
    })
    .filter(Boolean)
    .sort();
  return times.length
    ? times[times.length - 1].replace("T", " ").slice(0, 16)
    : list.length
      ? "暂无记录"
      : "暂无账号";
}

function accountBalanceCell(platform, account) {
  const row = state.balRows?.[platform]?.[account.id];
  const current = !row?.err && !row?.needsLogin && Number.isFinite(row?.remain);
  const value = current ? row.remain : platform === "trae" ? account.credits : account.total;
  if (!Number.isFinite(value)) return "—";
  const note = !current ? "上次记录" : account.region === "intl" ? account.plan : "";
  return esc(balNum(value)) + (note ? '<div class="hint">' + esc(note) + "</div>" : "");
}

function renderTrae(d) {
  var box = $("#list-trae"),
    now = Date.now();
  state.data.trae = d;
  $("#lastRun-trae").textContent = lastRunOf(d.accounts);
  $("#cntTrae").textContent =
    d.accounts.filter(function (a) {
      return a.signedToday;
    }).length +
    "/" +
    d.accounts.length;
  if (!d.accounts.length) {
    box.innerHTML = '<div class="empty">还没有账号，请扫码或导入账号</div>';
    return;
  }
  box.innerHTML =
    "<table><thead><tr><th>备注</th><th>状态</th><th>本次</th><th>余额</th><th>上次运行</th><th></th></tr></thead><tbody>" +
    orderedAccounts("trae", d)
      .map(function (a) {
        var m = msgTrae(a);
        var gain = a.signedToday && a.lastCredit != null ? "+" + a.lastCredit : "—";
        var isBanT = a.banState === "banned";
        var isRateT = banRateActive(a);
        var bhT = banHintTrae(a);
        var stampT = isBanT
          ? '<span class="banstamp">已封禁</span>'
          : isRateT
            ? '<span class="banstamp warn">已限流</span>'
            : "";
        return (
          "<tr" +
          (isBanT ? ' class="ban"' : isRateT ? ' class="rate"' : "") +
          ">" +
          '<td class="labcell" data-label="备注">' +
          labCellHtml("trae", a.id, a.label) +
          stampT +
          "</td>" +
          '<td class="st" data-label="状态">' +
          tagTrae(a, now) +
          (bhT || (m ? '<div class="hint" style="margin:2px 0 0">' + esc(m) + "</div>" : "")) +
          "</td>" +
          '<td class="num" data-label="本次">' +
          gain +
          "</td>" +
          '<td class="num" data-label="余额">' +
          accountBalanceCell("trae", a) +
          "</td>" +
          '<td class="time" data-label="上次运行">' +
          (a.lastRun ? esc(a.lastRun.replace("T", " ").slice(5, 16)) : "—") +
          "</td>" +
          '<td class="ops" data-label="操作"><button data-del="trae|' +
          esc(a.id) +
          '">删除</button></td>' +
          "</tr>"
        );
      })
      .join("") +
    "</tbody></table>" +
    '<div class="thint">点账号名或右边的铅笔，可以改备注</div>';
  bindDel();
}

function renderWb(d) {
  var box = $("#list-wb");
  var today = bjToday();
  // WorkBuddy 的列表接口只返回 lastOkDate / lastRun，这里按当天现算今日状态
  d.accounts.forEach(function (a) {
    a.signedToday = a.lastOkDate === today;
    a.ranToday = !!a.lastRun && a.lastRun.slice(0, 10) === today;
  });
  state.data.wb = d;
  $("#lastRun-wb").textContent = lastRunOf(d.accounts);
  $("#cntWb").textContent =
    d.accounts.filter(function (a) {
      return a.signedToday;
    }).length +
    "/" +
    d.accounts.length;
  /* 已封禁计数改由 renderStat 统一统计（含 Trae） */

  if (!d.accounts.length) {
    box.innerHTML = '<div class="empty">还没有账号，请扫码或导入账号</div>';
    return;
  }
  box.innerHTML =
    "<table><thead><tr><th>账号</th><th>状态</th><th>连签</th><th>本次</th><th>余额</th><th>上次运行</th><th></th></tr></thead><tbody>" +
    orderedAccounts("wb", d)
      .map(function (a) {
        const reauth = needsWbLogin(a);
        const m = reauth ? "" : msgWb(a);
        const loginAction = reauth
          ? '<button type="button" class="reauth-link" data-wb-reauth="' +
            esc(a.id) +
            '" aria-label="重新登录 ' +
            esc(a.label) +
            '" title="通过官方登录页更新原账号，保留记录">重新登录</button>'
          : "";
        var intl = a.region === "intl";
        var rgn = intl
          ? '<span class="rgn" title="国际版 www.workbuddy.ai">国际版</span>'
          : '<span class="rgn" title="国内版 copilot.tencent.com">国内版</span>';
        // 国际版没有连签活动，列意义改为「已保号天数 / 余额」；连签天数取 growth streak days，国内取签到 streak_days
        var c3 = a.streak == null ? "—" : a.streak + " 天";
        // 本次获得仅用当日已确认的积分，两个区域都以接口实际返回值为准。
        // 必须锁在「今天确实签过」：否则跨天后 lastCredit 还是昨天的值，
        // 会把昨天的 +100 伪造成今天的增量。
        var cGain = !a.signedToday ? "—" : a.lastCredit == null ? "—" : "+" + fmt(a.lastCredit);
        var isBan = a.banState === "banned";
        var isRate = banRateActive(a);
        var bh = banHintWb(a);
        var stampW = isBan
          ? '<span class="banstamp">已封禁</span>'
          : isRate
            ? '<span class="banstamp warn">' + "已限流" + "</span>"
            : "";
        return (
          "<tr" +
          (isBan ? ' class="ban"' : isRate ? ' class="rate"' : "") +
          ">" +
          '<td class="labcell" data-label="备注">' +
          labCellHtml("wb", a.id, a.label, rgn) +
          stampW +
          "</td>" +
          '<td class="st" data-label="状态">' +
          (reauth && !a.signedToday && !bh ? "" : tagWb(a)) +
          loginAction +
          (bh || (m ? '<div class="hint" style="margin:2px 0 0">' + esc(m) + "</div>" : "")) +
          "</td>" +
          '<td class="num" data-label="连签">' +
          c3 +
          "</td>" +
          '<td class="num gain" data-label="本次">' +
          cGain +
          "</td>" +
          '<td class="num" data-label="余额">' +
          accountBalanceCell("wb", a) +
          "</td>" +
          '<td class="time" data-label="上次运行">' +
          (a.lastRun ? esc(a.lastRun.replace("T", " ").slice(5, 16)) : "—") +
          "</td>" +
          '<td class="ops" data-label="操作"><button data-del="wb|' +
          esc(a.id) +
          '">删除</button></td>' +
          "</tr>"
        );
      })
      .join("") +
    "</tbody></table>" +
    '<div class="thint">点击账号名可改备注。重新登录会核对官方身份并保留原账号记录。</div>';
  bindDel();
}

function labCellHtml(p, id, label, extra) {
  var name = state.tools?.groups?.[p + ":" + id] || "";
  var note = [state.tools?.preferred?.[p] === id ? "首选" : "", name].filter(Boolean).join(" · ");
  var k = 'data-rename="' + p + "|" + esc(id) + '" data-name="' + esc(label) + '"';
  return (
    '<span class="lab-wrap">' +
    '<span class="lab" ' +
    k +
    ' title="点击修改备注">' +
    esc(label) +
    "</span>" +
    (extra || "") +
    '<button class="pen" type="button" ' +
    k +
    ' title="修改备注" aria-label="修改备注">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h3.6L19 8.6a2.2 2.2 0 0 0-3.1-3.1L4.5 16.9V20z"/></svg>' +
    "</button></span>" +
    (note ? '<span class="account-note">' + esc(note) + "</span>" : "")
  );
}

/* 就地改名：把单元格换成输入框，回车/失焦保存，Esc 放弃 */
function startRename(el) {
  var td = el.closest("td");
  if (!td || td.querySelector(".lab-edit")) return;
  var parts = el.dataset.rename.split("|");
  var p = parts[0],
    id = parts[1],
    old = el.dataset.name || "";
  var chip = td.querySelector(".rgn"); // 取消编辑时要把版本小标还原回去
  var extra = chip ? chip.outerHTML : "";
  td.innerHTML =
    '<input class="lab-edit" maxlength="40" aria-label="备注" ' +
    'title="回车保存，Esc 取消" value="' +
    esc(old) +
    '">';
  var input = td.querySelector(".lab-edit");
  input.focus();
  input.select();

  var done = false;
  function restore() {
    td.innerHTML = labCellHtml(p, id, old, extra);
    bindDel();
  }
  function finish(save) {
    if (done) return;
    done = true;
    var v = input.value.trim();
    if (!save || !v || v === old) {
      restore();
      return;
    }
    input.disabled = true;
    var url = API_URL.rename[p];
    api(url, { method: "POST", body: JSON.stringify({ id: id, label: v }) })
      .then(function () {
        return load(p);
      })
      .catch(function (e) {
        showErr(p, e);
        restore();
      });
  }
  input.addEventListener("keydown", function (ev) {
    if (ev.key === "Enter") {
      ev.preventDefault();
      finish(true);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      finish(false);
    }
  });
  input.addEventListener("blur", function () {
    finish(true);
  });
}

function bindDel() {
  document.querySelectorAll("[data-del]").forEach(function (b) {
    b.onclick = function () {
      var parts = b.dataset.del.split("|");
      var p = parts[0],
        id = parts[1];
      if (!confirm("删除这个账号？")) return;
      var url = API_URL.remove[p];
      api(url, { method: "POST", body: JSON.stringify({ id: id }) })
        .then(function () {
          // 删完必须连带余额与趋势一起刷新，否则「即将过期」和趋势卡片会留着已删账号
          loadBal(true);
          loadTrend();
          return load(p);
        })
        .catch(function (e) {
          showErr(p, e);
        });
    };
  });

  document.querySelectorAll("[data-rename]").forEach(function (el) {
    el.onclick = function (ev) {
      ev.stopPropagation();
      startRename(el);
    };
  });
}

function renderStat() {
  var loaded = ["trae", "wb"].filter(function (k) {
    return state.data[k];
  });
  if (!loaded.length) {
    $("#statAll").textContent = "—";
    scheduleTrend();
    return;
  }
  const all = loaded.flatMap((key) => state.data[key].accounts || []);
  var signed = all.filter(function (a) {
    return a.signedToday === true || (state.today && a.lastOkDate === state.today);
  }).length;
  $("#statAll").textContent = signed + " / " + all.length;
  // 顶部「已封禁」要把两个平台一起算：renderWb 不再独占这个计数
  var banCntAll = all.filter(function (a) {
    return a.banState === "banned";
  }).length;
  var banBoxAll = $("#statBan");
  if (banBoxAll) {
    banBoxAll.hidden = banCntAll === 0;
    var bcEl = $("#banCnt");
    if (bcEl) bcEl.textContent = banCntAll;
  }
  // 今日获得：只累加「今天确实签到」的账号，lastCredit 是上次签到快照，
  // 不锁日期会把昨天的增量反复滚进今天。
  var gain = 0,
    hasGain = false;
  all.forEach(function (a) {
    var st = a.signedToday === true || (state.today && a.lastOkDate === state.today);
    if (!st) return;
    if (typeof a.lastCredit !== "number") return;
    gain += a.lastCredit;
    hasGain = true;
  });
  var chipG = $("#statGainChip");
  if (chipG) {
    chipG.hidden = !hasGain;
    var el = $("#statGain");
    if (el) el.textContent = "+" + Math.round(gain * 100) / 100;
  }
  scheduleTrend();
}

/* ---------------- 加载与签到 ---------------- */

var API_URL = {
  list: { trae: "/trae/api/list", wb: "/wb/api/list" },
  run: { trae: "/trae/api/run", wb: "/wb/api/run" },
  rename: { trae: "/trae/api/rename", wb: "/wb/api/rename" },
  remove: { trae: "/trae/api/accounts/remove", wb: "/wb/api/remove" },
  bancheck: { trae: "/trae/api/bancheck", wb: "/api/bancheck" },
  name: { trae: "Trae", wb: "WorkBuddy" },
};

function load(p) {
  return api(API_URL.list[p])
    .then(function (d) {
      if (d && d.today) state.today = d.today;
      if (p === "trae") renderTrae(d);
      else if (p === "wb") renderWb(d);
      renderStat();
    })
    .catch(function (e) {
      showErr(p, e);
      renderStat();
    });
}

function loadAll() {
  return Promise.all([load("trae"), load("wb")]);
}
