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

function renderBal(snapshot) {
  const chips = [];
  state.balRows = {};
  state.balTotal = {};
  for (const platform of ["trae", "wb"]) {
    const data = snapshot?.platforms?.[platform] || {};
    const rows = currentBalanceRows(platform, data);
    state.balRows[platform] = Object.fromEntries(rows.map((row) => [row.id, row]));
    const known = rows.filter((row) => row.remain !== null);
    const missing = rows.length - known.length;
    const subtotal = known.length ? known.reduce((sum, row) => sum + row.remain, 0) : null;
    // 部分余额仅作小计，不写成平台总额。
    state.balTotal[platform] = missing ? null : subtotal;
    let coverage = data.error || state.data?.[platform]?.failed ? "查询失败" : "暂无账号";
    if (known.length) coverage = missing
      ? known.length + " 户小计 · 缺 " + missing + " 户"
      : known.length + " 户合计";
    else if (missing) coverage = missing + " 户均缺数据";
    const label = BAL_NAME[platform] + (known.length && missing ? " 小计" : " 余额");
    const status = missing && known.length ? "缺 " + missing + " 户" : !known.length ? coverage : "";
    chips.push(
      '<div class="bal-chip"><div class="bk" title="' + esc(coverage) + '">' + esc(label) +
      (status ? ' <span class="bs">' + esc(status) + "</span>" : "") + "</div>" +
      '<div class="bv">' + (subtotal === null ? "—" : esc(balNum(subtotal))) + "</div></div>"
    );
  }
  const top = $("#balTop");
  if (top) top.innerHTML = chips.join("");
  const meta = $("#balMeta");
  if (meta && state.forcedBalance?.session !== state.data) {
    meta.textContent = snapshot?.failed ? "重试" : snapshot?.at ? bjTime(snapshot.at) : "—";
  }
  renderBalanceDetail();
}

function creditBatches(row) {
  if (!(row?.remain > 0)) return "";
  const now = Date.now();
  const sampled = expMs(state.balLast?.at);
  const batches = [];
  for (const pack of Array.isArray(row.packs) ? row.packs : []) {
    if (!Number.isFinite(pack?.left) || pack.left <= 0) continue;
    const absolute = expMs(pack.exp);
    const until = absolute || (sampled && Number.isFinite(pack.days) ? sampled + pack.days * 864e5 : 0);
    if (until && until <= now) continue;
    const date = until ? (absolute ? "" : "约 ") + bjDateTime(until) : "未标注";
    const count = Number.isSafeInteger(pack.n) && pack.n > 1 ? " × " + pack.n : "";
    batches.push({
      until: until || Infinity,
      html: '<li><span class="credit-pack">' + esc(pack.name || "积分包") + count + "</span>" +
        '<span class="credit-date">' + esc(date) + "</span><b>" +
        (pack.left < 0.01 ? "&lt;0.01" : esc(balNum(pack.left))) + "</b></li>",
    });
  }
  if (!batches.length) {
    const [text, tone] = balExpText(row, sampled || now);
    if (text === "—") return '<p class="credit-empty">暂无分批明细</p>';
    const label = row.lastExpireAt || Number.isFinite(row.lastDays) ? "最晚一批" : "最近一批";
    const remaining = text === "长期" || text === "已过期" ? text : "剩 " + text;
    return '<p class="credit-empty' + tone + '">' + label + " · " + esc(remaining) + "</p>";
  }
  batches.sort((a, b) => a.until - b.until);
  return '<section class="credit-batches" aria-label="积分包有效期">' +
    '<div class="credit-head"><span>积分包</span><span>到期时间（北京时间）</span><span>剩余</span></div>' +
    "<ul>" + batches.map((item) => item.html).join("") + "</ul></section>";
}

function renderBalanceDetail(target) {
  const dialog = $("#balanceDialog");
  if (!dialog || (!target && !dialog.open)) return;
  const selected = target || dialog._balanceTarget;
  if (!selected) return;
  const { platform, id } = selected;
  const account = state.data?.[platform]?.accounts?.find((a) => String(a.id) === id);
  if (!account || !state.tok) {
    if (dialog.open) dialog.close();
    return;
  }
  const row = state.balRows?.[platform]?.[id];
  const known = Number.isFinite(row?.remain) && !row.err && !row.needsLogin;
  const current = known ? row.remain : null;
  const status = row?.needsLogin ? "需重新登录" : row?.err ? "查询失败" : "暂无数据";
  const note = known ? (state.balLast?.at ? bjTime(state.balLast.at) + " 更新" : "") : status;
  const value = known ? (current > 0 && current < 0.01 ? "&lt;0.01" : esc(balNum(current))) : "—";
  const title = $("#balanceTitle");
  title.textContent = BAL_NAME[platform] + " · " + (account.label || id);
  const detail = $("#balanceDetail");
  const markup = '<div class="credit-summary"><div class="credit-current"><span>可用积分</span>' +
    "<strong>" + value + "</strong><small>" + esc(note) + "</small></div>" +
    accountTrend(platform, id, current) + "</div>" + (known ? creditBatches(row) : "");
  if (detail._content !== markup || !detail.firstElementChild) {
    detail.innerHTML = markup;
    detail._content = markup;
  }
  if (target) {
    dialog._balanceTarget = selected;
    detail.scrollTop = 0;
    if (!dialog.open) {
      dialog.addEventListener("close", () => {
        if (dialog.open) return;
        dialog._balanceTarget = null;
        detail._content = "";
        detail.replaceChildren();
        title.textContent = "积分明细";
      }, { once: true });
      dialog.showModal();
    }
  }
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-account-detail]");
  if (!button || !state.tok) return;
  const match = /^(trae|wb)\|(.+)$/.exec(button.dataset.accountDetail);
  if (!match) return;
  renderBalanceDetail({ platform: match[1], id: match[2] });
  if ($("#balanceDialog")?.open) loadTrend();
});

// 只更新倒计时，平台汇总和账号行等余额变化后再更新。
setInterval(function () {
  if (!state.tok || !state.balLast || document.hidden) return;
  renderBalanceDetail();
  renderExpiry(state.balLast);
}, 15000);

// 可见时每分钟同步一次，服务端有五分钟余额缓存。
setInterval(function () {
  if (!state.tok) return;
  if (document.visibilityState && document.visibilityState !== "visible") return;
  loadBal();
}, 60000);

/* 从后台切回来立刻对齐一次，别让用户看到回来那一刻的旧数字 */
document.addEventListener("visibilitychange", function () {
  if (document.visibilityState === "visible" && state.tok) loadBal();
});

// 两个平台共用一张账号表。刷新期间如有改名操作，等输入框移除再统一更新。
function refreshBalanceTable() {
  const table = $("#accountList");
  if (!table || !state.tok) return;
  if (table.querySelector(".lab-edit")) {
    if (table._balanceObserver) return;
    table._balanceObserver = new MutationObserver(() => {
      if (table.querySelector(".lab-edit")) return;
      table._balanceObserver.disconnect();
      table._balanceObserver = null;
      refreshBalanceTable();
    });
    table._balanceObserver.observe(table, { childList: true, subtree: true });
    return;
  }
  renderAccounts();
}

function updateBalanceSnapshot(snapshot) {
  const previous = state.balRows;
  state.balLast = snapshot;
  renderBal(snapshot);
  renderExpiry(snapshot);
  const prior = state.tools?.preferred || {};
  const preferred = snapshot.preferred && state.tools?.priority?.enabled ? snapshot.preferred : prior;
  if (preferred !== prior) state.tools = { ...state.tools, preferred };
  const changed = ["trae", "wb"].some((platform) => {
    const before = previous?.[platform] || {};
    const rows = state.balRows[platform];
    if (preferred[platform] !== prior[platform] || Object.keys(rows).length !== Object.keys(before).length) {
      return true;
    }
    return Object.values(rows).some((row) => {
      const old = before[row.id];
      return !old || old.remain !== row.remain || !!old.err !== !!row.err ||
        !!old.needsLogin !== !!row.needsLogin;
    });
  });
  if (changed) refreshBalanceTable();
}

async function loadBal(force) {
  if (!state.tok) return;
  const session = state.data;
  // 手动刷新和重新登录可能同时触发列表的延时更新，不能让旧缓存覆盖正在查询的新余额。
  if (!force && state.forcedBalance?.session === session) {
    await state.forcedBalance.request;
    return;
  }
  const seq = (state.balanceSeq = (state.balanceSeq || 0) + 1);
  if (force) {
    $("#balMeta").textContent = "更新中…";
    state.trendFetchedAt = 0;
  }
  const request = api("/api/balance" + (force ? "?force=1" : "")).catch(() => null);
  if (force) state.forcedBalance = { session, request };
  const snapshot = await request;
  if (state.forcedBalance?.request === request) state.forcedBalance = null;
  if (!state.tok || session !== state.data || seq !== state.balanceSeq) return;
  updateBalanceSnapshot(
    snapshot?.platforms
      ? snapshot
      : { failed: true, platforms: { trae: { error: true }, wb: { error: true } } }
  );
}
