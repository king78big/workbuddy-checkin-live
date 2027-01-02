async function dispatchGithub(env) {
  const repo = env.GH_REPO;
  const workflow = env.GH_WORKFLOW;
  if (!repo || !workflow || !env.GH_PAT) return "github-config-missing";
  const res = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`,
    {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${env.GH_PAT}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "workbuddy-checkin-worker",
      },
      body: JSON.stringify({ ref: env.GH_REF || "main" }),
    }
  );
  if (res.status === 204) return "github-dispatched";
  return `github-failed HTTP ${res.status}`;
}
export { dispatchGithub };
