function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function htmlResponse(body, status = 200) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a ?? ""));
  const y = new TextEncoder().encode(String(b ?? ""));
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function requireAdmin(request, env) {
  const given =
    request.headers.get("X-Admin-Token") ||
    (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!env.ADMIN_TOKEN) return { ok: false, res: json({ error: "未配置 ADMIN_TOKEN" }, 500) };
  if (!safeEqual(given, env.ADMIN_TOKEN))
    return { ok: false, res: json({ error: "登录密码不正确" }, 401) };
  return { ok: true };
}

function requireCron(request, env) {
  const secret = env.CRON_SECRET;
  const given = request.headers.get("X-Cron-Secret") || "";
  if (!secret) return { ok: false, res: json({ error: "未配置 CRON_SECRET" }, 500) };
  if (!safeEqual(given, secret)) return { ok: false, res: json({ error: "口令不对" }, 401) };
  return { ok: true };
}

function repath(request, path) {
  const u = new URL(request.url);
  u.pathname = path || "/";
  return new Request(u.toString(), request);
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}
export { htmlResponse, json, readBody, repath, requireAdmin, requireCron };
