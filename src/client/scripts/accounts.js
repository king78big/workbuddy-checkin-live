const API_URL = {
  list: { trae: "/trae/api/list", wb: "/wb/api/list" },
  run: { trae: "/trae/api/run", wb: "/wb/api/run" },
  rename: { trae: "/trae/api/rename", wb: "/wb/api/rename" },
  remove: { trae: "/trae/api/accounts/remove", wb: "/wb/api/remove" },
  bancheck: { trae: "/trae/api/bancheck", wb: "/api/bancheck" },
  name: { trae: "Trae", wb: "WorkBuddy" },
};

function accountIdentity(platform, account) {
  const { id, label, region } = account;
  const service = platform === "trae" ? "Trae" : region === "intl" ? "WB 国际" : "WB 国内";
  const group = state.tools?.groups?.[platform + ":" + id];
  const preferred = state.tools?.preferred?.[platform] === id;
  const name = esc(label || "未命名");
  return `
    <button type="button" class="lab-wrap" data-rename="${platform}|${esc(id)}" data-name="${esc(label)}"
      title="修改备注 · ${name}" aria-label="修改备注 ${name}">
      <span class="lab">${name}</span>
      <svg class="pen" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 20h3.6L19 8.6a2.2 2.2 0 0 0-3.1-3.1L4.5 16.9V20z"/>
      </svg>
    </button>
    <div class="account-meta">
      <span>${service}</span>
      ${preferred ? '<span class="preferred">首选</span>' : ""}
      ${group ? `<span class="group" title="${esc(group)}">${esc(group)}</span>` : ""}
    </div>`;
}

function accountBalanceCell(platform, account) {
  const row = state.balRows?.[platform]?.[account.id];
  const current = !row?.err && !row?.needsLogin && Number.isFinite(row?.remain);
  const value = current ? row.remain : platform === "trae" ? account.credits : account.total;
  const known = Number.isFinite(value);
  const amount = known ? balNum(value) : "—";
  const hint = !current && known ? "上次记录" : "";
  const title = [hint, account.region === "intl" && account.plan, "查看积分包与趋势"].filter(Boolean).join(" · ");
  return `<button type="button" class="balance-link" data-account-detail="${platform}|${esc(account.id)}"
    title="${esc(title)}" aria-label="${esc(account.label)} ${hint} ${amount}，查看积分包与趋势">
    <span>${amount}</span></button>${hint ? '<small class="previous">上次记录</small>' : ""}`;
}

function accountRow(platform, account) {
  const wb = platform === "wb";
  const reauth = wb && needsWbLogin(account);
  const { label, tone, hint } = accountStatus(platform, account, reauth);
  const status = label ? `<span class="tag t-${tone}">${esc(label)}</span>` : "";
  const login = reauth
    ? `<button type="button" class="reauth-link" data-wb-reauth="${esc(account.id)}"
        aria-label="重新登录 ${esc(account.label)}" title="使用官方登录页更新原账号">重新登录</button>`
    : "";
  const streak = wb && account.streak != null ? esc(account.streak) + "天" : "—";
  const gain = account.signedToday && Number.isFinite(account.lastCredit)
    ? "+" + balNum(account.lastCredit)
    : "—";
  const time = account.lastRun ? String(account.lastRun).replace("T", " ").slice(5, 16) : "—";
  return `<tr>
    <td class="labcell">${accountIdentity(platform, account)}</td>
    <td class="st"><div class="status-actions">${status}${login}</div>
      ${hint ? `<small class="account-hint" title="${esc(hint)}">${esc(hint)}</small>` : ""}
    </td>
    <td class="streak" data-label="连签">${streak}</td>
    <td class="gain${gain === "—" ? "" : " earned"}" data-label="今日">${gain}</td>
    <td class="balance" data-label="余额">${accountBalanceCell(platform, account)}</td>
    <td class="time" title="上次运行 · 北京时间">${esc(time)}</td>
    <td class="ops"><button type="button" data-del="${platform}|${esc(account.id)}"
      aria-label="删除 ${esc(account.label)}">删除</button></td>
  </tr>`;
}

function renderAccounts() {
  const list = $("#accountList");
  // 编辑结束时会重新渲染全表。后台余额或其他平台先返回时，保留正在输入的备注。
  if (list.querySelector(".lab-edit")) return;
  const platforms = state.tab === "trae" || state.tab === "wb" ? [state.tab] : ["trae", "wb"];
  const rows = platforms.flatMap((platform) => {
    const data = state.data[platform];
    return data ? orderedAccounts(platform, data).map((account) => accountRow(platform, account)) : [];
  });
  if (!rows.length) {
    const message = platforms.some((p) => !state.data[p])
      ? "加载中…"
      : platforms.some((p) => state.data[p].failed)
        ? "账号加载失败，请刷新重试"
        : "暂无账号";
    list.innerHTML = `<div class="empty">${message}</div>`;
    return;
  }

  const markup = `<table aria-label="账号签到明细">
    <thead><tr>
      <th scope="col">账号</th><th scope="col">状态</th><th scope="col">连签</th>
      <th scope="col">今日获得</th><th scope="col">剩余积分</th>
      <th scope="col">上次运行</th><th scope="col">操作</th>
    </tr></thead>
    <tbody>${rows.join("")}</tbody>
  </table>`;
  if (list._accountMarkup === markup && list.querySelector("table")) return;
  const active = document.activeElement;
  const key = list.contains(active) && ["rename", "del", "accountDetail", "wbReauth"].find((k) => active.dataset[k]);
  list.innerHTML = markup;
  list._accountMarkup = markup;
  if (key) {
    Array.from(list.querySelectorAll("button"))
      .find((button) => button.dataset[key] === active.dataset[key])
      ?.focus({ preventScroll: true });
  }
}

function startRename(button) {
  const [platform, id] = button.dataset.rename.split("|");
  const old = button.dataset.name;
  const input = document.createElement("input");
  input.className = "lab-edit";
  input.maxLength = 40;
  input.value = old;
  input.title = "回车保存，Esc 取消";
  input.setAttribute("aria-label", "修改备注");
  button.replaceWith(input);
  input.focus();
  input.select();

  let done = false;
  async function finish(save) {
    if (done) return;
    done = true;
    const label = input.value.trim();
    if (save && label && label !== old) {
      input.disabled = true;
      let failure;
      try {
        await api(API_URL.rename[platform], { method: "POST", body: JSON.stringify({ id, label }) });
      } catch (e) {
        failure = e;
      }
      // 主记录写入与索引更新可能只完成前一步，按服务器实际记录还原界面。
      if (!input.isConnected || !state.tok) return;
      await loadList(platform);
      renderExpiry(state.balLast);
      if (failure && input.isConnected) showErr(platform, failure);
    }
    if (!input.isConnected) return;
    input.replaceWith(button);
    renderAccounts();
  }
  input.addEventListener("keydown", (event) => {
    if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
    event.preventDefault();
    finish(event.key === "Enter");
  });
  input.addEventListener("blur", () => finish(true));
}

async function deleteAccount(button) {
  const [platform, id] = button.dataset.del.split("|");
  if (!confirm("删除这个账号？")) return;
  button.disabled = true;
  try {
    await api(API_URL.remove[platform], { method: "POST", body: JSON.stringify({ id }) });
    await load(platform, true);
  } catch (e) {
    showErr(platform, e);
  } finally {
    button.disabled = false;
  }
}

$("#accountList").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || button.disabled) return;
  if (button.dataset.rename) startRename(button);
  if (button.dataset.del) deleteAccount(button);
});

function setAccounts(platform, data) {
  state.data[platform] = data;
  renderStat();
  renderAccounts();
}

function renderStat() {
  // 两个平台的响应可能跨过午夜并乱序到达。按较新的服务端日期核对整张账本。
  const dates = Object.values(state.data).map((data) => data?.today).filter(Boolean);
  state.today = dates.sort().pop() || bjToday();
  const all = [];
  let signed = 0;
  for (const [platform, selector] of [["trae", "#cntTrae"], ["wb", "#cntWb"]]) {
    const data = state.data[platform];
    const rows = data?.accounts || [];
    for (const row of rows) {
      if (row.lastOkDate) row.signedToday = row.lastOkDate === state.today;
      else if (data.today && data.today !== state.today) row.signedToday = false;
      if (row.lastRun) row.ranToday = String(row.lastRun).slice(0, 10) === state.today;
      else if (data.today && data.today !== state.today) row.ranToday = false;
    }
    const count = rows.filter((row) => row.signedToday).length;
    $(selector).textContent = data && !data.failed ? count + "/" + rows.length : "—";
    signed += count;
    all.push(...rows);
  }
  const total = $("#statAll");
  const loaded = Object.values(state.data).every((d) => d && !d.failed);
  total.textContent = loaded ? signed + " / " + all.length : "—";
  total.parentElement.style.setProperty("--completion", (all.length ? signed / all.length * 100 : 0) + "%");

  const banned = all.filter((a) => a.banState === "banned").length;
  if ($("#statBan")) $("#statBan").hidden = !banned;
  if ($("#banCnt")) $("#banCnt").textContent = banned;
  const credits = all.filter((a) => a.signedToday && Number.isFinite(a.lastCredit));
  const gain = credits.reduce((sum, a) => sum + a.lastCredit, 0);
  $("#statGain").textContent = loaded && credits.length ? "+" + balNum(gain) : "—";
}

const accountRequests = { trae: 0, wb: 0 };
async function loadList(platform) {
  const data = state.data;
  const seq = ++accountRequests[platform];
  try {
    const result = await api(API_URL.list[platform]);
    if (data !== state.data || accountRequests[platform] !== seq) return;
    if (!Array.isArray(result.accounts)) throw Error("未取得账号列表");
    showErr(platform, "");
    setAccounts(platform, result);
  } catch (e) {
    if (data !== state.data || accountRequests[platform] !== seq) return;
    showErr(platform, e);
    if (!data[platform]) data[platform] = { accounts: [], failed: true };
    renderStat();
    renderAccounts();
  }
}

// 先确定当前账号，再合并查询一次余额，避免各平台的回包重复触发请求。
async function load(platform, force = false) {
  const session = state.data;
  if (platform) await loadList(platform);
  else await Promise.all([loadList("trae"), loadList("wb")]);
  if (session === state.data && state.tok) await loadBal(force);
}

function loadAll(force = false) {
  return load(null, force);
}
