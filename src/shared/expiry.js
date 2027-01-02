// 页面、通知和临期首选共用同一套到期计算。快照当天数可用时精度约为 0.01 天。
export const DAY_MS = 86_400_000;
export const EXPIRY_DAYS = 15;

export function expMs(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const ms = n >= 1e12 ? n : n * 1000;
  return ms <= 8.64e15 ? ms : 0;
}

// 有绝对时间时以它为准。只有旧快照才可能仅包含账号级别的剩余天数。
export function dueEntries(row, sampled, now, limit = EXPIRY_DAYS) {
  if (!row || row.err || (row.remain != null && row.remain !== "" && Number(row.remain) <= 0)) return [];
  const packs =
    Array.isArray(row.packs) && row.packs.length
      ? row.packs
      : [{ name: row.note, left: row.remain, exp: row.expireAt, days: row.days }];
  const items = [];
  for (const pack of packs) {
    if (!pack) continue;
    const amount = Math.round(Number(pack.left) * 100);
    if (!Number.isSafeInteger(amount) || amount < 1) continue;
    const absolute = expMs(pack.exp);
    const until =
      absolute || (Number.isFinite(pack.days) ? (expMs(sampled) || now) + pack.days * DAY_MS : 0);
    const remaining = until - now;
    if (!(remaining > 0 && remaining <= limit * DAY_MS)) continue;
    items.push({
      name: String(pack.name || "积分包"),
      amount,
      until,
      remaining,
      estimated: !absolute,
      count: Number.isSafeInteger(pack.n) && pack.n > 0 ? pack.n : 1,
    });
  }
  return items.sort((a, b) => a.until - b.until);
}

export function collectDue(snapshot, accounts, now = Date.now()) {
  const groups = new Map();
  const owners = new Set();
  let cents = 0;
  let count = 0;
  for (const platform of ["trae", "wb"]) {
    const current = accounts?.[platform]?.accounts;
    const active = Array.isArray(current)
      ? new Map(current.filter(Boolean).map((a) => [String(a.id), a.label]))
      : null;
    const rows = snapshot?.platforms?.[platform]?.rows || [];
    rows.forEach((row, index) => {
      if (!row) return;
      const id = row.id == null ? "" : String(row.id);
      if (active && id && !active.has(id)) return;
      const owner = JSON.stringify([platform, id || index]);
      for (const entry of dueEntries(row, snapshot.at, now)) {
        const key = JSON.stringify([owner, entry.name]);
        if (!groups.has(key)) {
          const label = active?.get(id) || row.label || "未命名账号";
          groups.set(key, { platform, label, name: entry.name, entries: [] });
        }
        groups.get(key).entries.push(entry);
        owners.add(owner);
        cents += entry.amount;
        count += entry.count;
      }
    });
  }
  const sorted = [...groups.values()];
  sorted.sort((a, b) => a.entries[0].until - b.entries[0].until);
  return { groups: sorted, cents, count, owners: owners.size };
}
