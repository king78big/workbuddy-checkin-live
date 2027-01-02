var $ = function (s) {
  return document.querySelector(s);
};
var PWD_KEY = "{{PASSWORD_KEY}}";
var state = { tok: "", tab: "trae", data: { trae: null, wb: null }, upd: null };

/* 主题 */
function applyTheme(dark) {
  document.documentElement.setAttribute("data-dark", dark ? "1" : "0");
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute("content", dark ? "#000000" : "#f5f5f7");
}
(function () {
  try {
    var saved = localStorage.getItem("{{THEME_KEY}}");
    var dark = saved
      ? saved === "dark"
      : window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(dark);
    var tbtn = document.getElementById("themeBtn");
    if (tbtn)
      tbtn.onclick = function () {
        var cur = document.documentElement.getAttribute("data-dark") === "1";
        applyTheme(!cur);
        try {
          localStorage.setItem("{{THEME_KEY}}", cur ? "light" : "dark");
        } catch (e) {}
      };
  } catch (e) {}
})();
function applyTools(d) {
  state.tools = d;
  var el = $("#scheduleNote");
  if (el)
    el.textContent =
      "北京时间 " + d.start + " 自动签到" + (d.end !== d.start ? " · " + d.end + " 补签未完成账号" : "");
  if (state.data.trae) renderTrae(state.data.trae);
  if (state.data.wb) renderWb(state.data.wb);
}
function orderedAccounts(p, d) {
  var preferred = state.tools?.preferred?.[p];
  if (!preferred) return d.accounts;
  return d.accounts.slice().sort(function (a, b) {
    return Number(b.id === preferred) - Number(a.id === preferred);
  });
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
  });
}
function fmt(n) {
  return n == null || n === "" ? "—" : String(n);
}

/* 状态由服务端按当天判定（signedToday / ranToday），前端不自行推测 */
function bjToday() {
  return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
}
function bjHour() {
  return new Date(Date.now() + 8 * 3600e3).getUTCHours();
}
