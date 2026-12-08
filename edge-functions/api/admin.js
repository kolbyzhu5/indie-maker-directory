import { parseIssueBody } from "../../submit-fields.js";

// GET/POST /api/admin — 收录审核后台的唯一后端端点。
//
// 为什么不是前端直连 GitHub：细粒度 PAT 只能待在服务端运行时（GITHUB_SUBMIT_TOKEN），
// 一旦下发到浏览器，任何人都能代表本站写 Issues。这里用「口令 → HMAC 会话 Cookie」
// 把审核能力关在门后，再通过已注入的 PAT 代理 GitHub Issues / labels。
//
// 单端点 + action 字段，避免依赖平台对 /api/admin/* 子路径的函数路由行为：
//   POST {action:"login", passcode}                  → 下发 HttpOnly 会话
//   POST {action:"logout"}                           → 清会话
//   POST {action:"submissions", state:"open"|"all"} → 列 submission 队列
//   POST {action:"review", number, decision}         → 打 approved / rejected 标签
//
// 全部走 POST：同源 GET 不带 Origin 头，会让「必须同源」这道校验形同虚设。
//
// 审核动作只补标签、不删 submission：submit-review.yml 要求 Issue 同时带 submission。
// 真正的写库与部署仍由既有工作流完成，本函数不碰站内数据。

const REPO_DEFAULT = "kolbyzhu5/indie-maker-directory";
const ENDPOINT = "https://api.github.com/repos";
const COOKIE = "imd_admin";
const SESSION_TTL = 7 * 24 * 60 * 60;
const MAX_BODY = 4096;
const UPSTREAM_TIMEOUT = 9000;
const BASE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer"
};
const reply = (status, data, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { ...BASE_HEADERS, ...extra } });

const encoder = new TextEncoder();
let inFlight = 0;
let windowStart = 0;
let requests = 0;

// 固定长度比较，避免用 === 提前退出泄露口令/签名前缀。
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmac(payload, secret) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function makeSession(env) {
  const payload = `v1.${Math.floor(Date.now() / 1000) + SESSION_TTL}`;
  return `${payload}.${await hmac(payload, env.ADMIN_SESSION_SECRET)}`;
}

async function validSession(request, env) {
  const raw = (request.headers.get("cookie") || "").split(";")
    .map((s) => s.trim()).find((s) => s.startsWith(`${COOKIE}=`));
  if (!raw) return false;
  const value = raw.slice(COOKIE.length + 1);
  const dot = value.lastIndexOf(".");
  if (dot < 1) return false;
  const payload = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  if (!safeEqual(sig, await hmac(payload, env.ADMIN_SESSION_SECRET))) return false;
  const exp = Number(payload.split(".")[1]);
  return Number.isFinite(exp) && exp > Math.floor(Date.now() / 1000);
}

function cookieHeader(token, env) {
  // dev-server 是 http://127.0.0.1；Secure 只在生产模式下加，否则本地登录态拿不到。
  const secure = env.ADMIN_DRY_RUN === "true" ? "" : "; Secure";
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL}${secure}`;
}

function guard(request, env) {
  // 总开关默认关闭：没配齐 env 时任何 action 都直接 503，不猜、不降级。
  if (env?.ADMIN_ENABLED !== "true" || !env.ADMIN_PASSCODE || !env.ADMIN_SESSION_SECRET
    || env.ADMIN_DRY_RUN !== "true" && !env.GITHUB_SUBMIT_TOKEN) return reply(503, { error: "unavailable" });
  const origin = request.headers.get("origin");
  const allowed = [new URL(request.url).origin, "https://indiemaker.cn", env.ADMIN_ORIGIN].filter(Boolean);
  if (!origin || request.headers.get("sec-fetch-site") === "cross-site" || !allowed.includes(origin)) {
    return reply(403, { error: "origin" });
  }
  // Per-isolate safety belt：登录接口同样限流，挡口令爆破。生产还应配平台侧 per-IP 规则。
  const now = Date.now();
  if (now - windowStart >= 60_000) { windowStart = now; requests = 0; }
  if (inFlight >= 8 || requests >= 120) return reply(429, { error: "busy" }, { "Retry-After": "60" });
  requests++;
  return null;
}

async function readBody(request) {
  if (Number(request.headers.get("content-length")) > MAX_BODY || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { void reader.cancel(); return null; }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch { return null; }
}

async function github(env, upstreamFetch, path, { method = "GET", body, signal } = {}) {
  const repo = env.ADMIN_REPO || REPO_DEFAULT;
  return upstreamFetch(`${ENDPOINT}/${repo}${path}`, {
    method, redirect: "error", signal,
    headers: {
      Authorization: `Bearer ${env.GITHUB_SUBMIT_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "indiemaker-cn-admin",
      ...(body === undefined ? {} : { "Content-Type": "application/json" })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

// 本地 dry-run 用的样例，形状与真实解析结果一致，不发外联也不动真实 Issue。
const DEV_ITEMS = [{
  // 用正整数假号，让 dry-run 也走完整的 number 校验，不给自己开后门。
  number: 900001, title: "[收录申请] [DEV] 本地演示产品", state: "open",
  url: "https://github.com/kolbyzhu5/indie-maker-directory/issues",
  createdAt: new Date(0).toISOString(), labels: ["submission"],
  data: {
    name: "[DEV] 本地演示产品", url: "https://example.com/dev-demo",
    description: "用于本地端到端验收的样例数据，不会写入真实审核队列或站内数据。",
    maker: "QA Bot", categories: ["开发工具"], status: "online"
  }
}];

function shapeIssue(issue) {
  const labels = (issue.labels || []).map((l) => typeof l === "string" ? l : l?.name).filter(Boolean);
  const parsed = parseIssueBody(issue.body || "");
  return {
    number: issue.number,
    title: issue.title,
    url: issue.html_url,
    state: issue.state,
    createdAt: issue.created_at,
    labels,
    approved: labels.includes("approved"),
    rejected: labels.includes("rejected"),
    data: parsed.ok ? parsed.value : null,
    parseError: parsed.ok ? null : parsed.error
  };
}

async function submissions(env, upstreamFetch, state) {
  if (env.ADMIN_DRY_RUN === "true") {
    return reply(200, { ok: true, dryRun: true, items: state === "all" ? DEV_ITEMS : DEV_ITEMS.filter((i) => i.state === "open") });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT);
  try {
    const response = await github(env, upstreamFetch,
      `/issues?labels=submission&state=${state}&per_page=50&sort=created&direction=desc`, { signal: controller.signal });
    if (!response.ok) return reply(response.status === 429 ? 429 : 502, { error: "upstream" });
    const issues = await response.json();
    if (!Array.isArray(issues)) return reply(502, { error: "upstream-format" });
    return reply(200, { ok: true, items: issues.map(shapeIssue) });
  } catch { return reply(controller.signal.aborted ? 504 : 502, { error: "upstream" }); }
  finally { clearTimeout(timer); }
}

async function review(input, env, upstreamFetch) {
  const number = Number(input.number);
  const decision = input.decision;
  if (!Number.isInteger(number) || number <= 0) return reply(422, { error: "number" });
  if (decision !== "approved" && decision !== "rejected") return reply(422, { error: "decision" });
  if (env.ADMIN_DRY_RUN === "true") {
    return reply(200, { ok: true, dryRun: true, number, decision });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT);
  try {
    // POST /issues/:n/labels 是「追加」，不会移除 submission，审核工作流仍能被触发。
    const response = await github(env, upstreamFetch, `/issues/${number}/labels`,
      { method: "POST", body: { labels: [decision] }, signal: controller.signal });
    if (!response.ok) return reply(response.status === 429 ? 429 : 502, { error: "upstream" });
    return reply(200, { ok: true, number, decision, url: `https://github.com/${env.ADMIN_REPO || REPO_DEFAULT}/issues/${number}` });
  } catch { return reply(controller.signal.aborted ? 504 : 502, { error: "upstream" }); }
  finally { clearTimeout(timer); }
}

async function login(input, env) {
  if (typeof input.passcode !== "string" || !safeEqual(input.passcode, env.ADMIN_PASSCODE)) {
    return reply(401, { error: "auth" });
  }
  return reply(200, { ok: true }, { "Set-Cookie": cookieHeader(await makeSession(env), env) });
}

const logout = (env) => reply(200, { ok: true }, {
  "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${env.ADMIN_DRY_RUN === "true" ? "" : "; Secure"}`
});

export function onRequest(context, upstreamFetch = fetch) {
  const request = context?.request;
  if (!request) return reply(400, { error: "request" });
  return handle({ request, env: context.env || {} }, upstreamFetch);
}

async function handle({ request, env }, upstreamFetch) {
  const blocked = guard(request, env);
  if (blocked) return blocked;
  inFlight++;
  try {
    if (request.method !== "POST") return reply(405, { error: "method" }, { Allow: "POST" });
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return reply(415, { error: "content-type" });
    }
    const input = await readBody(request);
    if (!input || typeof input !== "object") return reply(400, { error: "body" });
    if (input.action === "login") return await login(input, env);
    if (input.action === "logout") return logout(env);
    if (input.action === "submissions" || input.action === "review") {
      if (!await validSession(request, env)) return reply(401, { error: "auth" });
      return input.action === "submissions"
        ? await submissions(env, upstreamFetch, input.state === "all" ? "all" : "open")
        : await review(input, env, upstreamFetch);
    }
    return reply(404, { error: "action" });
  } catch { return reply(500, { error: "internal" }); }
  finally { inFlight--; }
}
