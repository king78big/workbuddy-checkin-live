(() => {
  const root = document.getElementById("toolbox");
  if (!root) return;
  const tools = {
    schedule: [
      "定时设置",
      "签到时间与失败重试",
      "blue",
      "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2",
    ],
    logs: ["操作日志", "查看签到与配置变更", "purple", "M4 4v5h5M4 9a8.6 8.6 0 1 1 0 7M12 8v4l3 2"],
    batch: [
      "批量操作",
      "补签、改名或删除",
      "green-ink",
      "M3 6l2 2 4-5M12 6h9M3 14l2 2 4-5M12 14h9M12 20h9",
    ],
    group: [
      "账号分组",
      "按用途整理账号",
      "orange-ink",
      "M3 18V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2M3 10h18",
    ],
    report: ["数据报表", "近 7 天与 30 天积分", "blue", "M4 20h16M6 16v-5M12 16V4M18 16V8"],
    priority: ["临期首选", "优先显示临期账号", "green-ink", "M4 8h16l-4-4M20 16H4l4 4"],
    hook: [
      "Webhook 通知",
      "推送签到结果",
      "orange-ink",
      "M5 16h14l-1.5-3V9a5.5 5.5 0 0 0-11 0v4L5 16ZM10 20q2 2 4 0",
    ],
    relay: [
      "通知代理",
      "配置中继与签名",
      "purple",
      "M3 6h6v6H3ZM15 12h6v6h-6ZM9 9h7a2 2 0 0 1 2 2v1M15 15H8a2 2 0 0 1-2-2v-1",
    ],
  };
  const icon = (tone, path) =>
    `<span class="tool-symbol" style="--accent:var(--${tone})"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg></span>`;
  root.innerHTML =
    '<div class="card-head"><h2>管理工具</h2></div><div class="tool-grid">' +
    Object.entries(tools)
      .map(
        ([key, [title, note, tone, path]]) =>
          `<button type="button" class="tool-tile" data-tool="${key}" aria-haspopup="dialog">${icon(tone, path)}<span><b>${title}</b><small>${note}</small></span></button>`
      )
      .join("") +
    "</div>";
  const sheet = document.createElement("dialog");
  sheet.id = "tool-sheet";
  sheet.setAttribute("aria-labelledby", "tool-title");
  sheet.innerHTML =
    '<div class="tool-head"><h3 id="tool-title"></h3><button class="tool-close" aria-label="关闭" type="button">×</button></div>' +
    '<div class="tool-body"></div><div class="tool-foot"><div class="tool-feedback" role="status" aria-live="polite"></div></div>';
  document.body.appendChild(sheet);
  const q = (sel) => sheet.querySelector(sel);
  const body = q(".tool-body"),
    foot = q(".tool-foot"),
    feedback = q(".tool-feedback");
  const post = (data) => api("/api/tools", { method: "POST", body: JSON.stringify(data) });
  const number = (n) => Number(n || 0).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
  let revision = 0,
    busy = false;
  function tell(text = "", status = "") {
    feedback.dataset.status = status;
    feedback.textContent = text;
  }
  function reset() {
    foot.replaceChildren(feedback);
    body.replaceChildren();
    body.scrollTop = 0;
    tell();
  }
  function setBusy(value) {
    busy = value;
    sheet.setAttribute("aria-busy", String(value));
    body.inert = value;
    foot.inert = value;
    q(".tool-close").disabled = value;
  }
  function action(text, fn, style = "btn-pri") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn " + style;
    btn.textContent = text;
    btn.onclick = async () => {
      if (busy) return;
      tell();
      setBusy(true);
      try {
        await fn();
      } catch (err) {
        tell(err.message || "操作失败，请重试", "error");
      } finally {
        setBusy(false);
      }
    };
    foot.appendChild(btn);
    return btn;
  }
  function close() {
    if (!busy) sheet.close();
  }
  q(".tool-close").onclick = close;
  sheet.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  sheet.onclose = () => {
    revision++;
    reset();
  };
  new MutationObserver(() => {
    if ($("#mainView").hidden && sheet.open) sheet.close();
  }).observe($("#mainView"), { attributes: true, attributeFilter: ["hidden"] });
  function accounts(d) {
    return ["trae", "wb"].flatMap((p) =>
      (state.data[p]?.accounts || []).map((a) => {
        const key = p + ":" + a.id;
        const service =
          p === "trae" ? "Trae" : "WorkBuddy " + (a.region === "intl" ? "国际版" : "国内版");
        return {
          key,
          service,
          name: a.label || "未命名",
          signed: a.lastOkDate === bjToday() || (!a.lastOkDate && a.signedToday),
          group: d.groups?.[key] || "",
        };
      })
    );
  }
  const option = (value, text) => `<option value="${esc(value)}">${esc(text)}</option>`;
  const toggle = (label, enabled, blocked = false) =>
    `<div class="tool-line"><label><input id="tool-enable" type="checkbox" ${enabled ? "checked" : ""} ${blocked ? "disabled" : ""}>${label}</label></div>`;
  function settings(key, d) {
    reset();
    const enabled = () => q("#tool-enable").checked;
    async function save(fields) {
      tell("正在保存…");
      const updated = await post({ action: key, ...fields });
      applyTools(updated);
      settings(key, updated);
      tell("设置已保存", "ok");
    }
    if (key === "schedule") {
      body.innerHTML = `<p>按北京时间每天执行一次。若有账号未完成，结束时再补签一次。</p>
        <div class="tool-line"><label class="tool-field">开始时间<input type="time" id="tool-start" step="300" value="${esc(d.start)}" required></label>
        <label class="tool-field">结束时间<input type="time" id="tool-end" step="300" value="${esc(d.end)}" required></label></div>
        <small>时间以 5 分钟为单位，不能跨天。两个时间相同即关闭补签。</small>`;
      action("保存时间", () => {
        const start = q("#tool-start").value,
          end = q("#tool-end").value;
        if (![start, end].every((t) => /^([01][0-9]|2[0-3]):[0-5][05]$/.test(t)))
          throw Error("请选择整 5 分钟的时间，如 08:10。");
        if (start > end) throw Error("结束时间不能早于开始时间。");
        return save({ start, end });
      });
    } else if (key === "priority") {
      const names = accounts(d).filter((a) =>
        ["trae", "wb"].some((p) => d.preferred?.[p] && a.key === p + ":" + d.preferred[p])
      );
      body.innerHTML =
        toggle("自动置顶临期账号", d.priority.enabled) +
        `<label class="tool-field">提前天数（1 至 30 天）<input type="number" id="tool-days" min="1" max="30" step="1" value="${esc(d.priority.days)}"></label>
        <small>每个平台优先显示最早到期且仍有积分的可用账号。仅改变控制台排序，不切换客户端登录，也不改变其他账号的签到。</small>
        <div class="tool-summary"><small>当前首选</small>${names.length ? names.map((a) => esc(a.service + " · " + a.name)).join("<br>") : "暂无首选账号"}</div>`;
      action("保存设置", () => {
        const days = q("#tool-days").valueAsNumber;
        if (!Number.isInteger(days) || days < 1 || days > 30) throw Error("请输入 1 至 30 之间的整数。");
        return save({ enabled: enabled(), days });
      });
    } else if (key === "relay") {
      const r = d.relay;
      body.innerHTML =
        toggle("启用通知中继", r.enabled) +
        `<div class="tool-summary">${r.host ? "已保存 · " + esc(r.host) : r.available ? "已绑定 NOTIFY_RELAY" : "尚未配置中继"}
          <small>${r.fingerprint ? "密钥指纹（SHA-256 前 16 位） · " + esc(r.fingerprint) : "未设置签名密钥"}</small></div>
        <label class="tool-field">自有 HTTPS 中继地址<input type="url" id="tool-relay" placeholder="${r.host ? "留空保留原地址" : "https://…"}" autocomplete="off" spellcheck="false" maxlength="2048"></label>
        <label class="tool-field">签名密钥（可选）<input type="password" id="tool-key" placeholder="${r.fingerprint ? "留空保留原密钥" : "至少 32 个字符"}" autocomplete="new-password" spellcheck="false"></label>
        <small>中继独立发送匿名签到统计，接收端自行配置转发目标。不会发送账号、令牌或原 Webhook 地址。自填地址优先，也可使用 Cloudflare 服务绑定 NOTIFY_RELAY。</small>
        <small>设置密钥后，X-Checkin-Signature 为原始 JSON 请求体的 HMAC-SHA256 十六进制签名。</small>`;
      if (r.configured || r.fingerprint || r.host) {
        action(
          "清除",
          () => {
            if (confirm("确认清除中继地址和签名密钥，并停用通知中继？"))
              return save({ enabled: false, clear: true, url: "", signingKey: "" });
          },
          "tool-danger"
        );
      }
      if (r.host || r.available) {
        action(
          "发送测试",
          async () => {
            if (q("#tool-relay").value.trim() || q("#tool-key").value) throw Error("请先保存中继设置。");
            if (!confirm("确认向已设置的中继发送测试通知？")) return;
            tell("正在发送…");
            await post({ action: "testRelay" });
            tell("测试通知已发送", "ok");
          },
          "btn-sec"
        );
      }
      action("保存设置", () => {
        const url = q("#tool-relay").value.trim(),
          signingKey = q("#tool-key").value;
        if (url && (!/^https:\/\//i.test(url) || !q("#tool-relay").checkValidity()))
          throw Error("请输入有效的 HTTPS 中继地址。");
        if (signingKey && signingKey.trim().length < 32) throw Error("签名密钥至少需要 32 个字符。");
        if (!url && enabled() && !r.host && !r.available) throw Error("请填写中继地址或配置服务绑定。");
        return save({ enabled: enabled(), url, signingKey, clear: false });
      });
    } else if (key === "hook") {
      const h = d.hook;
      body.innerHTML =
        toggle("发送签到通知", h.enabled) +
        `<label class="tool-field">HTTPS 回调地址<input type="url" id="tool-url" placeholder="${h.configured ? "留空保留原地址" : "https://…"}" autocomplete="off" spellcheck="false" maxlength="2048"></label>
        <small>${h.configured ? "已保存 · " + esc(h.host) : "尚未设置回调地址"}。仅填写你信任的地址，测试使用已保存的配置。</small>`;
      if (h.configured) {
        action(
          "移除",
          () => {
            if (confirm("确定移除已保存的回调地址并关闭 Webhook 通知？"))
              return save({ enabled: false, clear: true, url: "" });
          },
          "tool-danger"
        );
        action(
          "发送测试",
          async () => {
            if (q("#tool-url").value.trim()) throw Error("请先保存新地址，再发送测试。");
            if (!confirm("确认向已保存的地址发送一条测试通知？")) return;
            tell("正在发送…");
            await post({ action: "test" });
            tell("测试通知已发送", "ok");
          },
          "btn-sec"
        );
      }
      action("保存设置", () => {
        const url = q("#tool-url").value.trim();
        if (url && (!/^https:\/\//i.test(url) || !q("#tool-url").checkValidity()))
          throw Error("请输入有效的 HTTPS 地址。");
        if (!url && enabled() && !h.configured) throw Error("请先填写回调地址。");
        return save({ enabled: enabled(), url, clear: false });
      });
    }
  }
  function selectAccounts(key, d) {
    reset();
    const rows = accounts(d);
    const grouping = key === "group";
    if (!rows.length) {
      body.textContent = "没有可选账号，请先添加账号。";
      return;
    }
    const labels = [...new Set(rows.map((a) => a.group).filter(Boolean))];
    const services = [...new Set(rows.map((a) => a.service))];
    body.innerHTML = `<div class="tool-line">
      <select id="tool-service" aria-label="平台">${option("", "全部平台") + services.map((n) => option(n, n)).join("")}</select>
      <select id="tool-group" aria-label="分组">${option("*", "全部分组") + option("", "未分组") + labels.map((n, i) => option(String(i), n)).join("")}</select></div>
      ${
        grouping
          ? '<label class="tool-field">目标分组<input type="text" placeholder="输入或选择分组，留空移出分组" list="tool-choices" id="tool-name" maxlength="20" autocomplete="off"></label><datalist id="tool-choices">' +
            labels.map((n) => option(n, n)).join("") +
            "</datalist>"
          : '<label class="tool-field">操作<select id="tool-op"><option value="run">今日补签</option><option value="rename">逐个改名</option><option value="remove">删除账号</option></select></label>'
      }
      <div class="tool-line"><label><input type="checkbox" id="tool-all">全选当前结果</label><span class="muted" id="tool-count"></span></div>
      <div id="tool-rows"></div><small id="tool-note"></small>`;
    const op = () => (grouping ? "group" : q("#tool-op").value);
    const selected = () =>
      Array.from(body.querySelectorAll("[data-account]:checked")).map((c) => {
        const idx = Number(c.dataset.account);
        return { ...rows[idx], label: q('[data-label-index="' + idx + '"]')?.value.trim() };
      });
    const all = q("#tool-all");
    const go = action("执行", async () => {
      const picked = selected(),
        kind = op();
      if (!picked.length || picked.length > 10) throw Error("请一次选择 1 至 10 个账号。");
      if (grouping) {
        const name = q("#tool-name").value.trim();
        if (!name && !confirm("确定将所选的 " + picked.length + " 个账号移出分组？")) return;
        const updated = await post({ action: "group", keys: picked.map((a) => a.key), name });
        applyTools(updated);
        selectAccounts(key, updated);
        tell("已更新 " + picked.length + " 个账号的分组", "ok");
        return;
      }
      const items = picked.map((a) => ({
        key: a.key,
        ...(kind === "rename" ? { label: a.label } : {}),
      }));
      if (kind === "rename" && picked.some((a) => !a.label)) throw Error("请填写所选账号的新名称。");
      if (
        kind === "remove" &&
        !confirm(
          "确认从控制台删除以下 " +
            picked.length +
            " 个账号？此操作无法撤销。\n\n" +
            picked.map((a) => a.service + " · " + a.name).join("\n")
        )
      )
        return;
      tell("处理中，请稍候…");
      const response = await post({
        action: "batch",
        op: kind,
        items,
        ...(kind === "remove" ? { confirm: "DELETE" } : {}),
      });
      const result = picked.map((a) => ({ a, r: response.results?.find((r) => r.key === a.key) }));
      const n = result.filter(({ r }) => r?.ok).length;
      reset();
      body.innerHTML =
        "<div>" +
        result
          .map(
            ({ a, r }) =>
              `<div class="tool-row"><div class="tool-identity">${esc(a.name)}<small>${esc(a.service)}</small></div><div class="tool-identity">${esc(r?.msg || (r?.ok ? "完成" : "结果未确认"))}</div><span class="tag ${r?.ok ? "t-ok" : "t-warn"}">${r?.ok ? "完成" : "待检查"}</span></div>`
          )
          .join("") +
        "</div>";
      tell("已完成 " + n + " / " + picked.length, n === picked.length ? "ok" : "error");
      action("完成", () => sheet.close());
      await loadAll();
    });
    function update() {
      const count = selected().length;
      const total = body.querySelectorAll("[data-account]:enabled").length;
      q("#tool-count").textContent = "已选 " + count + " / " + total + " · 单次最多 10 个";
      all.disabled = !total;
      all.checked = !!count && count === total;
      all.indeterminate = !!count && count !== total;
      go.disabled = !count || count > 10;
      go.className = "btn " + (op() === "remove" ? "tool-danger" : "btn-pri");
      go.textContent =
        { run: "补签", remove: "删除", rename: "保存名称", group: "更新分组" }[op()] +
        (count ? " (" + count + ")" : "");
    }
    function draw() {
      const service = q("#tool-service").value,
        group = q("#tool-group").value,
        kind = op();
      q("#tool-rows").innerHTML =
        rows
          .map((a, i) => {
            if (
              (service && service !== a.service) ||
              (group !== "*" && a.group !== (group === "" ? "" : labels[Number(group)]))
            )
              return "";
            return `<div class="tool-row"><input type="checkbox" data-account="${i}" aria-label="选择 ${esc(a.name)}" id="tool-choice-${i}" ${kind === "run" && a.signed ? "disabled" : ""}>
          <label class="tool-identity" for="tool-choice-${i}">${esc(a.name)}<small>${esc(a.service + " · " + (a.group || "未分组"))}</small></label>
          ${kind === "rename" ? '<input aria-label="新名称" data-label-index="' + i + '" value="' + esc(a.name) + '" maxlength="40">' : "<small>" + (a.signed ? "今日已签" : "今日未签") + "</small>"}</div>`;
          })
          .join("") || "<small>没有匹配的账号</small>";
      q("#tool-note").textContent = {
        run: "只补签当天未完成的账号。",
        rename: "勾选账号后编辑新名称，未勾选的修改不会保存。",
        remove: "删除会移除控制台保存的账号，无法撤销。",
        group: "一个账号对应一个分组，可在批量操作中按组筛选。",
      }[kind];
      tell();
      update();
    }
    body.querySelectorAll("select").forEach((sel) => (sel.onchange = draw));
    q("#tool-rows").onchange = update;
    all.onchange = () => {
      body.querySelectorAll("[data-account]:enabled").forEach((el, i) => {
        el.checked = all.checked && i < 10;
      });
      update();
    };
    draw();
  }
  function report(d) {
    const today = d.today || bjToday();
    const dayOffset = (n) =>
      new Date(Date.parse(today + "T00:00:00Z") - n * 86400000).toISOString().slice(0, 10);
    const fmtGain = (x) => (x == null ? "—" : number(x));
    function draw(days) {
      reset();
      const dates = Array.from({ length: days }, (_, i) => dayOffset(i));
      const series = ["trae", "wb"].map((k) => new Map((d.series[k] || []).map((r) => [r.d, r])));
      const rows = dates.map((date) => [date, ...series.map((map) => map.get(date))]);
      const data = rows.flatMap(([, a, b]) => [a, b]).filter(Boolean);
      const sum = (k) => data.reduce((n, r) => n + (Number(r[k]) || 0), 0);
      const total = data.length ? number(sum("gain")) : "—";
      const covered = rows.filter(([, a, b]) => a || b).length;
      const both = rows.filter(([, a, b]) => a && b).length;
      body.innerHTML = `<div class="tool-line">${[7, 30].map((n) => '<button class="btn btn-sm ' + (n === days ? "btn-pri" : "btn-sec") + '" data-days="' + n + '" aria-pressed="' + (n === days) + '">近 ' + n + " 天</button>").join("")}<small>${esc(dates.at(-1))} 至 ${esc(today)}</small></div>
        <div class="tool-summary tool-stats"><div><small>签到积分</small><b>${total}</b></div><div><small>已签 / 应签</small><b>${data.length ? number(sum("s")) + " / " + number(sum("n")) : "—"}</b></div><div><small>有记录天数</small><b>${covered} / ${days}</b></div></div>
        <small>北京时间，两个平台都有快照的天数为 ${both}。仅汇总已有记录，缺失值用横线显示。积分为签到所得，不代表剩余余额。</small>
        <table class="tool-report"><thead><tr><th>日期</th><th>Trae</th><th>WorkBuddy</th><th>已签 / 应签</th></tr></thead><tbody>${rows.map(([date, a, b]) => `<tr><td>${esc(date.slice(5))}</td><td>${fmtGain(a?.gain)}</td><td>${fmtGain(b?.gain)}</td><td>${a || b ? number((+a?.s || 0) + (+b?.s || 0)) + " / " + number((+a?.n || 0) + (+b?.n || 0)) : "—"}</td></tr>`).join("")}</tbody></table>`;
      body
        .querySelectorAll("[data-days]")
        .forEach((btn) => (btn.onclick = () => draw(Number(btn.dataset.days))));
      action(
        "导出 CSV",
        () => {
          const csv = [
            "日期,Trae签到积分,Trae已签,Trae应签,WorkBuddy签到积分,WorkBuddy已签,WorkBuddy应签",
            ...rows.map(([date, a, b]) =>
              [
                date,
                ...[a, b].flatMap((r) =>
                  ["gain", "s", "n"].map((k) => (r?.[k] == null ? "" : Number(r[k])))
                ),
              ].join(",")
            ),
          ].join("\r\n");
          const link = document.createElement("a");
          link.href = URL.createObjectURL(
            new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" })
          );
          link.download = "签到报表-" + today + "-" + days + "天.csv";
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        },
        "btn-sec"
      );
    }
    draw(7);
  }
  async function open(key) {
    const current = ++revision;
    reset();
    q("#tool-title").textContent = tools[key][0];
    body.textContent = "正在加载…";
    if (!sheet.open) sheet.showModal();
    try {
      const data = await api(
        key === "report" ? "/api/history?days=30" : key === "logs" ? "/api/tools/logs" : "/api/tools"
      );
      if (current !== revision || !sheet.open || !state.tok) return;
      if (key === "report") return report(data);
      if (key === "logs") {
        const when = (ms) =>
          new Date(Number(ms) + 28800000).toISOString().slice(0, 19).replace("T", " ");
        body.innerHTML =
          "<small>北京时间 · 最新操作在前</small><div>" +
          (data.logs || [])
            .slice()
            .sort((a, b) => b.at - a.at)
            .map(
              (l) =>
                `<div class="tool-row"><div class="tool-identity">${esc(l.text)}<small>${when(l.at)}</small></div></div>`
            )
            .join("") +
          "</div>";
        if (!data.logs?.length) body.innerHTML = '<div class="empty">还没有操作记录</div>';
        action("刷新日志", () => open(key), "btn-sec");
        return;
      }
      if (key === "group" || key === "batch") return selectAccounts(key, data);
      settings(key, data);
    } catch (err) {
      if (current !== revision || !sheet.open) return;
      body.textContent = "读取失败，请重试。";
      tell(err.message, "error");
      action("重新加载", () => open(key));
    }
  }
  root.querySelectorAll("[data-tool]").forEach((btn) => (btn.onclick = () => open(btn.dataset.tool)));
})();
