/* ---------------- 剩余积分趋势 ---------------- */

var TREND_LABEL = { trae: "Trae", wb: "WorkBuddy" };
var ACC_COLORS = [
  "#2fd07e",
  "#5b9cff",
  "#f5a623",
  "#e05c8a",
  "#9a6bff",
  "#21c0d0",
  "#ff7a59",
  "#4ecdc4",
];
var trendTimer = null;

function trendSparkBal(vals) {
  // 点的横坐标按它在历史里的真实位置算，而不是“画的第几个点”。
  // 否则新增账号（前几天没数据）曲线会从最左边画起，
  // 和横轴日期对不上，几张卡也无法横向比较。
  var pts = [],
    carry = null,
    n = vals.length;
  for (var i = 0; i < n; i++) {
    var v = vals[i];
    v = v === null || v === undefined ? null : Number(v);
    if (v !== null && isFinite(v)) {
      carry = v;
    } else if (carry !== null) {
      v = carry;
    } else {
      continue;
    } // 还没有任何数据：这个日期就留空，但不压缩前面的位置
    pts.push({ i: i, v: v });
  }
  if (!pts.length) return "";
  var W = 260,
    H = 50,
    PAD = 4;
  // 横坐标铺满该账号自己的数据区间（pts[0] 到 pts[末] ），
  // 而不是用全历史长度。否则新账号（11 天里只有 2 天数据）
  // 会被压在最右边 10% 的宽度里，看起来就是一条细线，起不到任何作用。
  // 横轴标签同步改成该账号自己的起止日期，不作假。
  var i0 = pts[0].i,
    i1 = pts[pts.length - 1].i,
    span = i1 - i0;
  function xAt(i) {
    return span <= 0 ? W / 2 : ((i - i0) / span) * W;
  }
  // 图形用 preserveAspectRatio="none" 横向拉满，所以 <circle> 会被拉成椭圆。
  // 改用零长度线段 + round 端帽，并加 vector-effect="non-scaling-stroke"，
  // 径向尺寸按屏幕像素计算，因此始终是正圆。
  function dot(cx, cy, r) {
    return (
      '<line x1="' +
      cx +
      '" y1="' +
      cy +
      '" x2="' +
      (Number(cx) + 0.01).toFixed(2) +
      '" y2="' +
      cy +
      '"' +
      ' stroke="currentColor" stroke-width="' +
      r * 2 +
      '" stroke-linecap="round" vector-effect="non-scaling-stroke"></line>'
    );
  }
  // 单点：仅画一个起始点，提示从今天开始记录
  if (pts.length === 1) {
    var cx = xAt(pts[0].i).toFixed(1),
      cy = (H / 2).toFixed(1);
    return (
      '<svg class="spark" viewBox="0 0 ' +
      W +
      " " +
      H +
      '" preserveAspectRatio="none" aria-hidden="true">' +
      '<line x1="' +
      PAD +
      '" y1="' +
      (H / 2).toFixed(1) +
      '" x2="' +
      (W - PAD) +
      '" y2="' +
      (H / 2).toFixed(1) +
      '" stroke="currentColor" stroke-opacity="0.14" stroke-width="1" stroke-dasharray="3 4"></line>' +
      dot(cx, cy, 3.2) +
      "</svg>"
    );
  }
  var max = -Infinity,
    min = Infinity;
  pts.forEach(function (p) {
    if (p.v > max) max = p.v;
    if (p.v < min) min = p.v;
  });
  if (max === min) {
    max += 1;
    min = Math.max(0, min - 1);
  }
  var xy = pts.map(function (p) {
    var x = xAt(p.i);
    var ratio = (p.v - min) / (max - min);
    var y = H - PAD - ratio * (H - PAD * 2);
    return [x.toFixed(1), y.toFixed(1)];
  });
  var line = xy
    .map(function (p) {
      return p[0] + "," + p[1];
    })
    .join(" ");
  var area =
    "M" +
    xy[0][0] +
    "," +
    (H - PAD) +
    " L" +
    line +
    " L" +
    xy[xy.length - 1][0] +
    "," +
    (H - PAD) +
    " Z";
  var last = xy[xy.length - 1];
  return (
    '<svg class="spark" viewBox="0 0 ' +
    W +
    " " +
    H +
    '" preserveAspectRatio="none" aria-hidden="true">' +
    '<path d="' +
    area +
    '" fill="currentColor" fill-opacity="0.10" stroke="none"></path>' +
    '<polyline points="' +
    line +
    '" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"' +
    ' stroke-linecap="round" vector-effect="non-scaling-stroke"></polyline>' +
    dot(last[0], last[1], 2.6) +
    "</svg>"
  );
}

function renderTrend(d) {
  var grid = $("#trendGrid");
  if (!grid) return;
  // 记住最近一次趋势数据：余额每 60 秒刷新时要用它重画一次大数字，
  // 否则「各账号剩余积分」已经变了，趋势卡还挂在旧值上。
  state.trendLast = d || null;
  var series = (d && d.series) || {};
  var today = (d && d.today) || "";
  // 每个账号一张卡：曲线画该账号自己的剩余积分。
  // 账号列表以实时列表为准（刚添加的账号历史里还没有）；
  // 历史 accs 从 2026-12-03 起才写入，所以老账号前几天还是空的。
  // 这种情况不造假数据：有几个点画几个点，字幕如实说明。
  var html = "";
  var ci = 0;
  var maxDays = 0;
  var dataAcc = state.data || {};
  ["trae", "wb"].forEach(function (k) {
    var log = series[k] || [];
    if (log.length > maxDays) maxDays = log.length;
    var accs = (dataAcc[k] && dataAcc[k].accounts) || [];
    // 只有"列表还没加载"才回退历史。列表已加载但为空 = 账号全删光了，
    // 这时回退历史会把已删账号复活成趋势卡，必须什么都不画。
    var loaded = !!(dataAcc[k] && Array.isArray(dataAcc[k].accounts));
    if (!loaded) {
      // 实时列表还没回来时，退回用历史里出现过的账号，免得卡片空一片
      var seenIds = {};
      for (var i2 = 0; i2 < log.length; i2++) {
        var l2 = log[i2] && log[i2].accs && log[i2].accs.length ? log[i2].accs : [];
        for (var j2 = 0; j2 < l2.length; j2++) {
          var it2 = l2[j2];
          if (!it2 || typeof it2 !== "object") continue;
          var id2 = String(it2.id || "");
          if (id2 && !seenIds[id2]) {
            seenIds[id2] = 1;
            accs = accs.concat([{ id: id2, label: it2.label || id2 }]);
          }
        }
      }
    }
    if (!accs.length) return;
    accs.forEach(function (a) {
      var id = String(a.id || "");
      // 大数字必须和上面「各账号剩余积分」用同一个数据源（实时余额行 state.balRows）。
      // 只读 state.data 里的 credits/total 会拿到旧快照：那张表是「上次签到/上次刷新」留下的，
      // 余额区每 60 秒刷新，趋势卡却永远停在登录那一刻，于是同一屏出现两个不一样的数字。
      var liveRow = state.balRows && state.balRows[k] ? state.balRows[k][id] : null;
      var cur =
        liveRow && typeof liveRow.remain === "number"
          ? liveRow.remain
          : k === "trae"
            ? a.credits
            : a.total;
      if (cur === void 0) cur = null;
      // 按账号 id 从每天的 accs 里取自己的余额
      var own = [];
      var hit = 0;
      // 记下今天在 log 里的位置（不假设它在末尾，历史万一乱序也能对得上）
      var todayIdx = -1;
      for (var i = 0; i < log.length; i++) {
        var e = log[i];
        if (e && today && String(e.d || "") === String(today)) todayIdx = i;
        var list = e && e.accs && e.accs.length ? e.accs : [];
        var m = null;
        for (var j = 0; j < list.length; j++) {
          var it = list[j];
          if (it && typeof it === "object" && String(it.id || "") === id) {
            m = it;
            break;
          }
        }
        if (m && typeof m.bal === "number") {
          own.push(m.bal);
          hit++;
        } else own.push(null);
      }
      // 今天的快照已经在里面了，就用实时余额替换那一点（更新），
      // 不能再 push 一个 —— 否则同一天会出现两个点，画出来的“起伏”是假的。
      if (cur !== null) {
        if (todayIdx >= 0 && todayIdx < own.length) {
          own[todayIdx] = cur;
        } else {
          own.push(cur);
        }
      }
      // 按账号的历史从 2026-12-03 才开始记录，前几天只有 1 个点。
      // 不拿平台合计凑数（那样每张卡都长一样，看着像重复的假图），
      // 有几个点画几个点，字幕如实说明。
      var vals = own;
      var sub;
      if (hit >= 2) {
        // 字幕里的天数用该账号自己的真实点数，不能拿全历史长度（新账号只有 2 天却写“近 7 天”就是假的）
        // 但也不能一律写“真实起伏”：余额没变化时曲线是平的，
        // 说“起伏”就是把平线说成波动，看图的人会以为数据出了问题。
        var changed = false;
        for (var i4 = 1; i4 < own.length; i4++) {
          var pv = own[i4],
            qv = own[i4 - 1];
          if (pv === null || pv === void 0 || qv === null || qv === void 0) continue;
          if (Math.abs(Number(pv) - Number(qv)) >= 0.05) {
            changed = true;
            break;
          }
        }
        sub = changed ? "近 " + hit + " 天余额变化" : "近 " + hit + " 天 · 余额未变";
      } else if (hit === 1) {
        sub = "从今天起记录 · 每日签到后自动累积";
      } else {
        sub = "数据累积中 · 每日签到后自动记录";
      }
      var lastBal = null;
      for (var q = vals.length - 1; q >= 0; q--) {
        if (vals[q] !== null && vals[q] !== void 0) {
          lastBal = vals[q];
          break;
        }
      }
      // 大数字始终用账号自己的实时余额，不跟着曲线跑
      var big = cur !== null ? cur : lastBal;
      var color = ACC_COLORS[ci++ % ACC_COLORS.length];
      // 横轴标签用该账号自己的起止日期（与曲线铺满的区间一致），
      // 不能用 log[0].d：那是平台最早的一天，该账号先前根本没数据。
      var firstD = "",
        lastD = today ? today.slice(5) : "";
      for (var i3 = 0; i3 < own.length; i3++) {
        if (own[i3] !== null && own[i3] !== void 0) {
          if (!firstD) firstD = log[i3] && log[i3].d ? String(log[i3].d).slice(5) : "";
          lastD = log[i3] && log[i3].d ? String(log[i3].d).slice(5) : lastD;
        }
      }
      html +=
        '<div class="tcell acc" style="color:' +
        color +
        '">' +
        '<div class="th"><span class="tpf">' +
        (TREND_LABEL[k] || k) +
        '</span><span class="tname">' +
        esc(a.label || a.id || "") +
        "</span></div>" +
        '<div class="tv">' +
        (big == null ? "—" : esc(balNum(big))) +
        '<span class="u">剩余积分</span></div>' +
        '<div class="tsub">' +
        sub +
        "</div>" +
        trendSparkBal(vals) +
        '<div class="taxis"><span>' +
        firstD +
        "</span><span>" +
        lastD +
        "</span></div>" +
        "</div>";
    });
  });
  if (!html) html = '<div class="tempty">暂无账号：先在两个平台添加账号</div>';
  grid.innerHTML = html;
  if ($("#trendMeta")) {
    var n =
      maxDays ||
      Math.max.apply(
        null,
        ["trae", "wb"].map(function (k) {
          return (series[k] || []).length;
        })
      );
    var nt = (d && d.notify) || null;
    var tail = "";
    if (nt && nt.ts) {
      var hh = new Date(nt.ts).toTimeString().slice(0, 5);
      tail = " · 通知 " + hh + (nt.skipped ? " 跳过" : nt.ok ? " 已发" : " 失败");
    }
    $("#trendMeta").textContent = "近 " + n + " 天 · " + (today ? today.slice(5) : "") + tail;
  }
}
