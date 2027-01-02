import { acctKey, createAccountStore } from "../shared/accounts.js";
import { json, readBody } from "../shared/http.js";
import { recordCodec } from "../shared/records.js";
import { checkState, conciseMessage } from "../shared/status.js";
import { regionOf } from "./config.js";

const { sealRecord, openRecord } = recordCodec("WB_MASTER_KEY", "wb-signin/v1/account");
const {
  getAccount,
  handleRename,
  listAccounts,
  putAccount,
  safePutAccount,
  saveIndex,
  saveIndexedAccount,
} = createAccountStore({
  binding: "WB_KV",
  openRecord,
  sealRecord,
  defaultRegion: "cn",
  writeError: "wb putAccount failed:",
});

async function handleList(request, env) {
  const list = await listAccounts(env);
  const out = [];
  const today = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10);
  for (const meta of list) {
    const a = await getAccount(env, meta.id);
    if (!a) continue;
    const banStateEff = checkState(a);
    out.push({
      id: a.id,
      label: a.label,
      region: regionOf(a.region).key,
      regionName: regionOf(a.region).name,
      lastState: a.lastState,
      lastMsg: conciseMessage(a.lastMsg),
      lastRun: a.lastRun ? new Date(a.lastRun + 8 * 36e5).toISOString().replace("Z", " +08:00") : null,
      lastOkDate: a.lastOkDate ?? null,
      streak: a.streak ?? null,
      total: a.total ?? null,
      // 本次获得的积分：UI 需要单独的「本次」列，不能拿 total（余额）充当
      lastCredit: a.lastCredit ?? null,
      plan: a.plan ?? null,
      totalSigned: a.totalSigned ?? 0,
      authMode: a.authMode === "token" ? "token" : "refresh",
      uid: a.uid || "",
      uin: a.uin || "",
      accessExp: a.accessExp || null,
      banState: banStateEff,
      // 封禁文案固定输出：旧版本写入 KV 的中英拼接旧值不再透出界面
      banMsg:
        banStateEff === "banned"
          ? "账号存在异常行为，已被限制使用（上游风控）"
          : banStateEff === ""
            ? ""
            : a.banMsg || "",
      banCode: banStateEff === "" ? null : (a.banCode ?? null),
      banResetAt: banStateEff === "rate" ? a.banResetAt || null : null,
      banCheckedAt: a.banCheckedAt || null,
      banProbe: Array.isArray(a.banProbe) ? a.banProbe : null,
      // 永远不返回令牌，连指纹都不给
    });
  }
  // 与 Trae 侧对齐：把服务端的「今天」一起下发。
  // 否则前端 state.today 只能靠 Trae 列表填，只加载 WorkBuddy 时日期门禁会失效。
  return json({ count: out.length, today, accounts: out });
}

async function handleRemove(request, env) {
  const body = await readBody(request);
  const id = String(body.id ?? "").trim();
  if (!id) return json({ error: "缺少 id" }, 400);
  await env.WB_KV.delete(acctKey(id));
  await env.WB_KV.delete("login-needed:" + id).catch(() => null);
  const list = (await listAccounts(env)).filter((x) => x.id !== id);
  await saveIndex(env, list);
  // 删账号后必须清掉余额缓存，否则「即将过期」会继续显示已删账号
  const rk2 = env.ROOT_KV || null;
  if (rk2) await rk2.delete("bal:cache").catch(() => null);
  return json({ ok: true, removed: id });
}

export {
  acctKey,
  getAccount,
  handleList,
  handleRemove,
  handleRename,
  listAccounts,
  openRecord,
  saveIndexedAccount,
  putAccount,
  safePutAccount,
  saveIndex,
  sealRecord,
};
