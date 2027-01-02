// 账号列表决定应有几户。余额快照可能还包含刚删除的账号，也可能缺少新账号。
function currentBalanceRows(platform, data) {
  const index = new Map();
  for (const row of Array.isArray(data.rows) ? data.rows : []) {
    if (row?.id != null) index.set(String(row.id), row);
  }
  const accounts = state.data?.[platform]?.accounts;
  const current = Array.isArray(accounts) ? accounts : [...index.values()];
  return current.map((account) => {
    const id = String(account.id);
    const raw = index.get(id);
    const label = account.label || raw?.label || id;
    const needsLogin = platform === "wb" && raw?.needsLogin === true;
    const err = !!(data.error || raw?.err);
    if (needsLogin || err || !Number.isFinite(raw?.remain)) {
      return { id, label, remain: null, needsLogin, err };
    }
    return { ...raw, id, label };
  });
}

function balToggle(el) {
  const det = el.nextElementSibling;
  if (!det || det.className !== "bal-det") return;
  det.hidden = !det.hidden;
  state.balOpen ||= {};
  if (det.hidden) delete state.balOpen[el.dataset.k];
  else state.balOpen[el.dataset.k] = 1;
}

function balanceRowHtml(platform, row) {
  const key = platform + "|" + row.id;
  const known = row.remain !== null;
  const amount = known ? esc(balNum(row.remain)) + "<small>剩余</small>" : "—";
  let status = "";
  let tone = "";
  let tip = "";
  let detail = "";
  if (row.needsLogin) {
    status =
      '<button type="button" class="reauth-link" data-wb-reauth="' + esc(row.id) + '">重新登录</button>';
    tip = "登录状态失效，重新登录后可刷新余额";
  } else if (!known) {
    status = row.err ? "查询失败" : "暂无数据";
    tone = row.err ? " warn" : "";
    tip = "暂未取得余额，可点击更新时间重试";
  } else {
    const [text, color] = balExpText(row);
    tone = color;
    const longTerm = row.longTerm > 0 ? "长期 " + balNum(row.longTerm) : "";
    status = esc([text, longTerm].filter(Boolean).join(" · "));
    const first = balDate(row);
    const last = balLastDate(row);
    const dates = [first && "最早 " + first, last && last !== first && "一年内最晚 " + last]
      .filter(Boolean)
      .join(" · ");
    tip = [row.note, dates || "无到期信息", longTerm].filter(Boolean).join(" · ");
    if (dates) detail = '<div class="bal-sum">' + esc(dates) + "</div>";
    for (const pack of Array.isArray(row.packs) ? row.packs : []) {
      if (!pack || typeof pack !== "object") continue;
      const left = leftOf(pack.exp) || fmtLeft(pack.days);
      detail +=
        '<div class="bal-pack"><span>' +
        esc(pack.name || "积分包") +
        "</span><b>" +
        esc(balNum(pack.left)) +
        "</b><span>" +
        esc(left) +
        "</span></div>";
    }
  }
  // 失败行没有展开动作，重新登录按钮的点击事件交给 document 委托。
  const toggle = detail ? ' onclick="balToggle(this)"' : "";
  const details = detail
    ? '<div class="bal-det"' + (state.balOpen?.[key] ? "" : " hidden") + ">" + detail + "</div>"
    : "";
  return (
    '<div class="bal-item"><div class="bal-row" data-k="' +
    esc(key) +
    '"' +
    toggle +
    ">" +
    '<span class="bal-pf">' +
    esc(BAL_NAME[platform]) +
    "</span>" +
    '<span class="bal-nm" title="' +
    esc(row.label) +
    '">' +
    esc(row.label) +
    "</span>" +
    '<span class="bal-rt">' +
    amount +
    "</span>" +
    '<span class="bal-ex' +
    tone +
    '" title="' +
    esc(tip) +
    '">' +
    status +
    "</span>" +
    "</div>" +
    details +
    "</div>"
  );
}

function renderBal(snapshot) {
  const top = $("#balTop");
  const list = $("#balList");
  if (!top || !list) return;
  const chips = [];
  const items = [];
  state.balRows = {};
  state.balTotal = {};
  for (const platform of ["trae", "wb"]) {
    const data = snapshot?.platforms?.[platform] || {};
    const rows = currentBalanceRows(platform, data);
    state.balRows[platform] = Object.fromEntries(rows.map((row) => [row.id, row]));
    const known = rows.filter((row) => row.remain !== null);
    const missing = rows.length - known.length;
    const subtotal = known.length ? known.reduce((sum, row) => sum + row.remain, 0) : null;
    // 只将覆盖全部账号的数值作为平台总额，部分数据在卡片上明确标注为小计。
    state.balTotal[platform] = missing ? null : subtotal;
    const coverage = missing
      ? known.length + " 户小计 · 缺 " + missing + " 户"
      : rows.length
        ? rows.length + " 户合计"
        : data.error
          ? "查询失败"
          : "暂无账号";
    chips.push(
      '<div class="bal-chip"><div class="bk">' +
        esc(BAL_NAME[platform]) +
        "</div>" +
        '<div class="bv">' +
        (subtotal === null ? "—" : esc(balNum(subtotal))) +
        "</div>" +
        '<div class="bs">' +
        coverage +
        "</div></div>"
    );
    for (const row of rows) items.push(balanceRowHtml(platform, row));
  }
  top.innerHTML = chips.join("");
  const meta = $("#balMeta");
  if (meta)
    meta.textContent = snapshot?.failed
      ? "刷新失败 · 重试"
      : snapshot?.at
        ? "更新 " + bjTime(snapshot.at)
        : "—";
  const markup = items.join("") || '<div class="tempty">没有账号</div>';
  if (list._lastMarkup !== markup || !list.firstElementChild) {
    const focused = list.contains(document.activeElement) && document.activeElement?.dataset?.wbReauth;
    list.innerHTML = markup;
    list._lastMarkup = markup;
    if (focused) {
      Array.from(list.querySelectorAll("[data-wb-reauth]"))
        .find((button) => button.dataset.wbReauth === focused)
        ?.focus({ preventScroll: true });
    }
  }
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

// 余额刷新可能在备注编辑中途返回，等输入框真正移除再更新表格。
function refreshBalanceTable(platform) {
  const table = $("#list-" + platform);
  if (!table || !state.data?.[platform]) return;
  if (table.querySelector(".lab-edit")) {
    if (table._balanceObserver) return;
    table._balanceObserver = new MutationObserver(() => {
      if (table.querySelector(".lab-edit")) return;
      table._balanceObserver.disconnect();
      table._balanceObserver = null;
      if (state.tok) refreshBalanceTable(platform);
    });
    table._balanceObserver.observe(table, { childList: true, subtree: true });
    return;
  }
  if (platform === "wb") renderWb(state.data.wb);
  else renderTrae(state.data.trae);
}

function updateBalanceSnapshot(snapshot) {
  const previous = state.balRows;
  state.balLast = snapshot;
  renderBal(snapshot);
  renderExpiry(snapshot);
  const prior = state.tools?.preferred || {};
  const preferred = snapshot.preferred && state.tools?.priority?.enabled ? snapshot.preferred : prior;
  if (preferred !== prior) state.tools = { ...state.tools, preferred };
  for (const platform of ["trae", "wb"]) {
    const before = previous?.[platform] || {};
    const rows = state.balRows?.[platform] || {};
    const changed =
      Object.keys(rows).length !== Object.keys(before).length ||
      Object.values(rows).some((row) => {
        const old = before[row.id];
        return (
          !old ||
          old.remain !== row.remain ||
          !!old.err !== !!row.err ||
          !!old.needsLogin !== !!row.needsLogin
        );
      });
    if (changed || preferred[platform] !== prior[platform]) refreshBalanceTable(platform);
  }
  if (state.trendLast) renderTrend(state.trendLast);
}

async function loadBal(force) {
  if (!state.tok) return;
  const seq = (state.balanceSeq = (state.balanceSeq || 0) + 1);
  if (force) $("#balMeta").textContent = "更新中…";
  let snapshot;
  try {
    snapshot = await api("/api/balance" + (force ? "?force=1" : ""));
  } catch {}
  if (!state.tok || seq !== state.balanceSeq) return;
  updateBalanceSnapshot(
    snapshot?.platforms
      ? snapshot
      : {
          failed: true,
          platforms: { trae: { error: true }, wb: { error: true } },
        }
  );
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
