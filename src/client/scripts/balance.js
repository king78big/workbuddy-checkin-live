function aliveIds(k) {
  var d = state.data && state.data[k];
  if (!d || !Array.isArray(d.accounts)) return null;
  var m = {};
  d.accounts.forEach(function (a) {
    if (a && a.id) m[String(a.id)] = 1;
  });
  return m;
}

function balToggle(el) {
  var det = el && el.nextElementSibling;
  if (det && det.className === "bal-det") {
    det.hidden = !det.hidden;
    // 记下展开状态：定时重算剩余时间会重建 innerHTML，不能把用户展开的明细收起来
    var k = (el && el.dataset && el.dataset.k) || "";
    if (k) {
      state.balOpen = state.balOpen || {};
      if (det.hidden) delete state.balOpen[k];
      else state.balOpen[k] = 1;
    }
  }
}

function renderBal(d) {
  var top = $("#balTop"),
    list = $("#balList");
  if (!top || !list) return;
  var pf = (d && d.platforms) || {};
  // 记录实时余额供趋势卡使用（按 平台 + 账号 id 索引）
  var balRows = { trae: {}, wb: {} };
  ["trae", "wb"].forEach(function (k) {
    ((pf[k] && pf[k].rows) || []).forEach(function (r) {
      if (r && r.id) balRows[k][String(r.id)] = r;
    });
  });
  state.balRows = balRows;
  state.balTotal = {
    trae: pf.trae && typeof pf.trae.total === "number" ? pf.trae.total : null,
    wb: pf.wb && typeof pf.wb.total === "number" ? pf.wb.total : null,
  };
  var topHtml = "",
    rows = [];
  ["trae", "wb"].forEach(function (k) {
    var p = pf[k] || {};
    var tot = p.rows && p.rows.length && typeof p.total === "number" ? p.total : null;
    var sub = p.error ? "接口报错" : "合计剩余";

    var alive = aliveIds(k);
    var kept = (p.rows || []).filter(function (r) {
      return !(alive && r && r.id && !alive[String(r.id)]);
    });
    // 过滤掉已删账号后，合计要跟着重算，否则大数字会虚高
    if (kept.length !== (p.rows || []).length) {
      var sum = 0,
        hasNum = false;
      kept.forEach(function (r) {
        if (r && typeof r.remain === "number") {
          sum += r.remain;
          hasNum = true;
        }
      });
      tot = hasNum ? Math.round(sum * 100) / 100 : null;
    }
    topHtml +=
      '<div class="bal-chip"><div class="bk">' +
      BAL_NAME[k] +
      "</div>" +
      '<div class="bv">' +
      (tot === null ? "—" : esc(balNum(tot))) +
      "</div>" +
      '<div class="bs">' +
      sub +
      "</div></div>";
    kept.forEach(function (r) {
      rows.push({ pf: k, r: r });
    });
  });
  top.innerHTML = topHtml;
  // 时间戳先写，不能跟着下面的提前 return 一起被跳过
  if ($("#balMeta")) $("#balMeta").textContent = d && d.at ? "更新 " + bjTime(d.at) : "—";
  if (!rows.length) {
    list.innerHTML = '<div class="tempty">没有账号</div>';
    return;
  }
  var html = "";
  rows.forEach(function (x) {
    var r = x.r || {};
    const current = state.data[x.pf]?.accounts?.find(a => String(a.id) === String(r.id));
    if (current?.label) r = { ...r, label: current.label };
    var isRemain = typeof r.remain === "number" && r.remain !== null;
    var val = isRemain ? r.remain : typeof r.total === "number" ? r.total : null;
    var ex = balExpText(r);
    // 行内就要能看出「有一部分是长期的」，否则剩 31 天一抹真的就像全部积分 31 天后作废。
    if (r.err) ex = ["查询失败", " warn"];
    else if (r.longTerm > 0) {
      ex = [ex[0] + " · 长期 " + balNum(r.longTerm), ex[1]];
    }
    var expTip =
      (r.note ? r.note + " · " : "") +
      (balDate(r) ? "最早一批 " + balDate(r) + " 到期" : "无到期信息") +
      (balLastDate(r) && balLastDate(r) !== balDate(r) ? "；一年内最晚 " + balLastDate(r) : "") +
      (r.longTerm > 0 ? "；长期不到期 " + balNum(r.longTerm) : "");
    // 展开区先给一行摘要：行内只显示天数，精确时间和日期放这里
    var detSum = "";
    if (balDate(r)) {
      var sumTxt = "最早 " + balDate(r);
      if (balLastDate(r) && balLastDate(r) !== balDate(r)) sumTxt += " · 最晚 " + balLastDate(r);
      detSum = '<div class="bal-sum">' + esc(sumTxt) + "</div>";
    }
    var packHtml = "";
    (r.packs || []).forEach(function (p) {
      if (!p || typeof p !== "object") return;
      var pd = leftOf(p.exp) || (typeof p.days === "number" && isFinite(p.days) ? fmtLeft(p.days) : "");
      packHtml +=
        '<div class="bal-pack"><span>' +
        esc(p.name || "积分包") +
        "</span><b>" +
        esc(balNum(p.left)) +
        "</b><span>" +
        pd +
        "</span></div>";
    });
    var openKey = x.pf + "|" + (r.id || r.label || "");
    var isOpen = !!(state.balOpen && state.balOpen[openKey]);
    var detBody = detSum + packHtml;
    var det = detBody
      ? '<div class="bal-det"' + (isOpen ? "" : " hidden") + ">" + detBody + "</div>"
      : "";
    html +=
      '<div class="bal-item">' +
      '<div class="bal-row" data-k="' +
      esc(x.pf + "|" + (r.id || r.label || "")) +
      '" onclick="balToggle(this)">' +
      '<span class="bal-pf">' +
      BAL_NAME[x.pf] +
      "</span>" +
      '<span class="bal-nm" title="' +
      esc(r.label || "") +
      '">' +
      esc(r.label || "") +
      "</span>" +
      '<span class="bal-rt">' +
      (val === null ? "—" : esc(balNum(val))) +
      (val === null ? "" : "<small>剩余</small>") +
      "</span>" +
      '<span class="bal-ex' +
      ex[1] +
      '" title="' +
      esc(expTip) +
      '">' +
      esc(ex[0]) +
      "</span>" +
      "</div>" +
      det +
      "</div>";
  });
  list.innerHTML = html;
}

/* 剩余时间必须自己往下走：页面挂着不动时，「剩余 14 天 3 小时」不能停在打开那一刻。
 * 这里只按绝对到期时间戳重算文案，不发网络请求，也不改余额数字。 */
setInterval(function () {
  if (!state.tok || !state.balLast) return;
  renderBal(state.balLast);
  renderExpiry(state.balLast);
}, 15000);

/* 光让文案自己走还不够：余额本身也会变（签到到账、自己用了积分）。
 * 每分钟静默拉一次，服务端 5 分钟缓存兜住上游压力。
 * 只在页面可见时拉——后台标签页没必要打接口。 */
setInterval(function () {
  if (!state.tok) return;
  if (document.visibilityState && document.visibilityState !== "visible") return;
  loadBal();
}, 60000);

/* 从后台切回来立刻对齐一次，别让用户看到回来那一刻的旧数字 */
document.addEventListener("visibilitychange", function () {
  if (document.visibilityState === "visible" && state.tok) loadBal();
});

function loadBal(force) {
  if (!state.tok) return Promise.resolve();
  const seq = state.balanceSeq = (state.balanceSeq || 0) + 1;
  if (force) $("#balMeta").textContent = "更新中…";
  return api("/api/balance" + (force ? "?force=1" : ""))
    .then(function (d) {
      if (seq !== state.balanceSeq) return;
      state.balLast = d;
      renderBal(d);
      renderExpiry(d);
      if (d.preferred && state.tools?.priority?.enabled)
        applyTools(Object.assign({}, state.tools, { preferred: d.preferred }));
      // 实时余额到手后用同一份趋势数据重画一次：曲线点不变，大数字跟上刚刷到的余额。
      if (state.trendLast) renderTrend(state.trendLast);
    })
    .catch(function () {
      if (state.tok && seq === state.balanceSeq) $("#balMeta").textContent = "刷新失败 · 重试";
    });
}

function loadTrend() {
  if (!state.tok) return;
  return api("/api/history?days=7")
    .then(function (d) {
      renderTrend(d);
    })
    .catch(function () {});
}

// 先拉实时余额再画趋势，确保大数字用实时值
function scheduleTrend() {
  if (trendTimer) clearTimeout(trendTimer);
  trendTimer = setTimeout(function () {
    trendTimer = null;
    loadBal().then(function () {
      return loadTrend();
    });
  }, 350);
}
