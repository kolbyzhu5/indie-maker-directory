import { makeIssueBody, validateSubmission } from "../../submit-fields.js";

// POST /api/submit — 自助收录收单。
// 只做「校验 + 限流 + 开审核队列」，不写站内任何数据、不改上游内容。
// 审核通过后由 GitHub Actions 的 scripts/submit-review.mjs 写入 custom-projects.json。

const endpoint = "https://api.github.com/repos";
const maxBody = 4096;
const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff"
};
const reply = (status, data, extra = {}) => new Response(JSON.stringify(data), { status, headers: { ...headers, ...extra } });
let inFlight = 0;
let windowStart = 0;
let requests = 0;

async function readBody(request) {
  if (Number(request.headers.get("content-length")) > maxBody || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBody) { void reader.cancel(); return null; }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch { return null; }
}

const methodNotAllowed = () => reply(405, { error: "method" }, { Allow: "POST" });

export function onRequest(context) {
  return context?.request?.method === "POST" ? onRequestPost(context) : methodNotAllowed();
}

export async function onRequestPost({ request, env }, upstreamFetch = fetch) {
  if (request.method !== "POST") return methodNotAllowed();
  // 总开关：默认关闭。本地测试用 SUBMIT_DRY_RUN=true，不会向 GitHub 发任何请求。
  if (env?.SUBMIT_ENABLED !== "true" || !env.SUBMIT_DRY_RUN && !env.GITHUB_SUBMIT_TOKEN) {
    return reply(503, { error: "unavailable" });
  }
  const origin = request.headers.get("origin");
  if (!origin || request.headers.get("sec-fetch-site") === "cross-site"
    || !["https://indiemaker.cn", new URL(request.url).origin, env.SUBMIT_ORIGIN].includes(origin)) {
    return reply(403, { error: "origin" });
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return reply(415, { error: "content-type" });
  }
  const input = await readBody(request);
  const result = validateSubmission(input);
  if (!result.ok) return reply(422, { error: result.error });

  // Per-isolate safety belt；公开启用前还需在 EdgeOne 配 per-IP 速率规则。
  const now = Date.now();
  if (now - windowStart >= 60_000) { windowStart = now; requests = 0; }
  if (inFlight >= 3 || requests >= 20) return reply(429, { error: "busy" }, { "Retry-After": "60" });
  requests++;
  inFlight++;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const value = result.value;
    const title = `[收录申请] ${value.name.replace(/\s+/gu, " ")}`;
    const body = makeIssueBody(value);

    if (env.SUBMIT_DRY_RUN === "true") {
      // 本地端到端测试：完整走完校验与限流，但不发外联、不落任何数据。
      return reply(200, { ok: true, number: 0, url: "", dryRun: true });
    }

    const repo = env.SUBMIT_REPO || "kolbyzhu5/indie-maker-directory";
    const response = await upstreamFetch(`${endpoint}/${repo}/issues`, {
      method: "POST", redirect: "error", signal: controller.signal,
      headers: {
        Authorization: `Bearer ${env.GITHUB_SUBMIT_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "indiemaker-cn-submit",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ title, body, labels: ["submission"] })
    });
    if (!response.ok) return reply(response.status === 429 ? 429 : 502, { error: "upstream" });
    const issue = await response.json();
    if (!Number.isInteger(issue?.number)) return reply(502, { error: "upstream-format" });
    return reply(200, {
      ok: true,
      number: issue.number,
      url: `https://github.com/${repo}/issues/${issue.number}`,
      dryRun: false
    });
  } catch { return reply(controller.signal.aborted ? 504 : 502, { error: "upstream" }); }
  finally { clearTimeout(timer); inFlight--; }
}
