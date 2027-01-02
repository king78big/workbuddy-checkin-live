import { acctKey, createAccountStore } from "../shared/accounts.js";
import { json, readBody } from "../shared/http.js";
import { recordCodec } from "../shared/records.js";
import { checkState, conciseMessage } from "../shared/status.js";
import { bjDateKey } from "../shared/time.js";

const { sealRecord, openRecord } = recordCodec("TRAE_MASTER_KEY", "trae-signin/v1/account");
const {
  getAccount,
  handleRename,
  listAccounts,
  putAccount,
  safePutAccount,
  saveIndex,
  saveIndexedAccount,
} = createAccountStore({
  binding: "TRAE_KV",
  openRecord,
  sealRecord,
});

async function handleRemove(request, env) {
  const body = await readBody(request);
  const id = String(body.id ?? "").trim();
  if (!id) return json({ error: "缺少 id" }, 400);
  await env.TRAE_KV.delete(acctKey(id));
  const list = (await listAccounts(env)).filter((x) => x.id !== id);
  await saveIndex(env, list);
  // 删账号后必须清掉余额缓存，否则「即将过期」会继续显示已删账号
  const rk = env.ROOT_KV || null;
  if (rk) await rk.delete("bal:cache").catch(() => null);
  return json({ ok: true, removed: id });
}

async function handleList(request, env) {
  const list = await listAccounts(env);
  const out = [];
  const now = Date.now();
  const today = bjDateKey(now);
  for (const meta of list) {
    const a = await getAccount(env, meta.id);
    if (!a) continue;
    const banState = checkState(a);
    out.push({
      id: a.id,
      label: a.label,
      lastState: a.lastState,
      lastMsg: conciseMessage(a.lastMsg),
      lastRun: a.lastRun ? new Date(a.lastRun + 8 * 36e5).toISOString().replace("Z", " +08:00") : null,
      lastOkDate: a.lastOkDate ?? null,
      lastCredit: a.lastCredit ?? null,
      credits: typeof a.credits === "number" ? Math.round(a.credits * 100) / 100 : null,
      totalCredit: a.totalCredit ?? 0,
      totalSigned: a.totalSigned ?? 0,
      cooldownUntil: Number(a.cooldownUntil || 0) > now ? a.cooldownUntil : 0,
      banState,
      banMsg:
        banState === "banned"
          ? "账号存在异常行为，已被限制使用（上游风控）"
          : banState === ""
            ? ""
            : a.banMsg || "",
      banCode: banState === "" ? null : a.banCode == null ? null : a.banCode,
      banResetAt: banState === "rate" ? a.banResetAt || null : null,
      // 检测时间始终下发（不随 banState 清空而消失）：前端要能显示「上次检测 N 分钟前」，
      // 用户才分得清「真的正常」和「根本没检测过」。
      banCheckedAt: a.banCheckedAt || null,
      banProbe: Array.isArray(a.banProbe) ? a.banProbe : null,
      hasKeys: !!(a.privateKeyPem && a.publicKeyPem),
      hasDevice: !!String(a.deviceId || "").trim(),

      today,
      signedToday: a.lastOkDate === today,
      ranToday: a.lastRun ? bjDateKey(a.lastRun) === today : false,
    });
  }
  return json({ count: out.length, today, accounts: out });
}
export {
  acctKey,
  getAccount,
  handleList,
  handleRemove,
  handleRename,
  listAccounts,
  openRecord,
  putAccount,
  safePutAccount,
  saveIndex,
  saveIndexedAccount,
  sealRecord,
};
