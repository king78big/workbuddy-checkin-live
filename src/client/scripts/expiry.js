const { DAY_MS, EXPIRY_DAYS, collectDue } = Expiry;
const EXPIRY_URGENT_DAYS = 3;

function duePoints(cents) {
  return (cents / 100).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

function dueStep(entry) {
  const { until, remaining, estimated, amount } = entry;
  const days = remaining / DAY_MS;
  const tone = days <= EXPIRY_URGENT_DAYS ? " is-urgent" : days <= 7 ? " is-near" : "";
  const time = estimated ? "" : "<time>" + bjTime(until) + "</time>";
  const date = (estimated ? "约 " : "") + fmtMdLocal(until);
  const left = remaining < 60000 ? "不足 1 分钟" : "剩 " + shortDays(remaining);
  return `<li class="due-step${tone}">
    <span class="due-date">${date}${time}</span>
    <span class="due-rail" aria-hidden="true"></span>
    <span class="due-value">${duePoints(amount)}<small>分</small></span>
    <span class="due-left">${left}</span>
  </li>`;
}

function dueGroup(group, expanded) {
  const entries = expanded ? group.entries : group.entries.slice(0, 6);
  const single = entries.length === 1;
  const steps = Math.ceil(entries.length / Math.ceil(entries.length / 6));
  return `<div class="due-group${single ? " is-single" : ""}">
    <div class="due-owner">
      <b>${esc(group.label)}</b>
      <span class="due-source"><span class="due-platform">${esc(BAL_NAME[group.platform])}</span>${esc(group.name)}</span>
    </div>
    <ol class="due-track" style="--steps:${steps}" aria-label="到期时间（北京时间）">
      ${entries.map(dueStep).join("")}
    </ol>
  </div>`;
}

function expiryMarkup(summary, collapsed, expanded) {
  const { groups, cents, count, owners } = summary;
  if (!count) return "";
  const visible = expanded ? groups : groups.slice(0, 3);
  const extra = groups.length > 3 || groups.some((g) => g.entries.length > 6);
  const details = visible.map((g) => dueGroup(g, expanded)).join("");
  const more = extra
    ? `<button type="button" class="due-more" aria-expanded="${!!expanded}">${expanded ? "收起明细" : "查看全部 " + count + " 个积分包"}</button>`
    : "";
  const meta =
    "未来 " +
    EXPIRY_DAYS +
    " 天 · " +
    count +
    " 个包" +
    (owners > 1 ? " · " + owners + " 个账号" : "");
  return `<button class="due-head" type="button" aria-expanded="${!collapsed}" aria-controls="dueBody">
    <span class="due-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg></span>
    <span class="due-heading"><span class="due-title">即将到期</span><span class="due-meta">${meta}</span></span>
    <span class="due-qty">${duePoints(cents)}<small>积分</small></span>
    <svg class="due-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6l5 5 5-5"/></svg>
  </button>
  <div id="dueBody" class="due-body"${collapsed ? " hidden" : ""}>${details}${more}</div>`;
}

function renderExpiry(snapshot) {
  const box = $("#expSummary");
  if (!box) return;
  const summary = collectDue(snapshot, state.data, Date.now());
  const markup = expiryMarkup(summary, state.dueCollapsed, state.dueExpanded);
  if (box._lastMarkup !== markup) {
    const focused = box.contains(document.activeElement) ? document.activeElement.className : "";
    box.innerHTML = markup;
    box._lastMarkup = markup;
    if (focused) {
      const button =
        (focused === "due-more" && box.querySelector(".due-more")) || box.querySelector(".due-head");
      button?.focus({ preventScroll: true });
    }
  }
  box.onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.classList.contains("due-head")) state.dueCollapsed = !state.dueCollapsed;
    else if (button.classList.contains("due-more")) state.dueExpanded = !state.dueExpanded;
    renderExpiry(snapshot);
  };
}
