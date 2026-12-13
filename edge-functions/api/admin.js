import { parseIssueBody, parseIssueMeta, makeIssueBody, assessRisk, siteKey, CATEGORIES } from "../../submit-fields.js";
import { aggregateAnalytics, RANGES } from "../../analytics.js";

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
//   POST {action:"review", number, decision, categories?, reason?}
//        → 可选先修正分类（PATCH 正文 JSON 块）/ 写入驳回原因（Issue 评论），再打标签
//   POST {action:"analytics", range:"7d"|"30d"|"90d"|"all"} → 运营看板聚合结果
//
// 全部走 POST：同源 GET 不带 Origin 头，会让「必须同源」这道校验形同虚设。
//
// 审核动作只补标签、不删 submission：submit-review.yml 要求 Issue 同时带 submission。
// 真正的写库与部署仍由既有工作流完成，本函数不碰站内数据。
//
// 安全加固（v2）：
//   - 会话载荷带当前口令的 HMAC 指纹，改 ADMIN_PASSCODE 后所有旧会话立即失效；
//   - 登录按客户端 IP 计数，10 分钟内错 5 次锁到窗口结束，成功登录清零；
//     绑定 ADMIN_RATE_KV 时计数跨 isolate 全局共享，否则退回本 isolate 内存；
//   - review 打标签前先 GET Issue，确认 open + submission + 未审核 + 正文可解析。

const REPO_DEFAULT = "kolbyzhu5/indie-maker-directory";
const ENDPOINT = "https://api.github.com/repos";
const COOKIE = "imd_admin";
const SESSION_TTL = 7 * 24 * 60 * 60;
const SESSION_VERSION = "v2";
const MAX_BODY = 4096;
const MAX_REASON = 500; // 驳回原因上限，与前端 maxlength 一致，防刷
const UPSTREAM_TIMEOUT = 9000;
// 登录失败锁定：10 分钟窗口内错 5 次，锁到窗口结束；成功登录立刻清零。
const LOGIN_WINDOW = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
// 看板聚合（v2 性能改造）：
//   - 缓存的是「Issue 明细」而不是「某个 range 的聚合结果」，7d/30d/90d/all 共用一份，切区间不再重拉；
//   - 60s 内直接用缓存；过期后只按 since=上次同步时间 增量拉「有变动的 Issue」（通常 1 次请求、几条数据）；
//   - 每 6 小时做一次全量重建，兜住「标签被移除 / Issue 被删」这类增量看不到的变化；
//   - 全量重建时首页单独拉，满页再按 3 页一批并发拉后续页，耗时从 N×RTT 降到约 N/3×RTT；
//   - 绑定了 KV（ADMIN_CACHE_KV，没有则复用 ADMIN_RATE_KV）时把明细快照写进 KV，跨 isolate / 冷启动共享。
// 总预算仍是 9s。
const ANALYTICS_TTL = 60_000;
const ANALYTICS_FULL_REBUILD = 6 * 60 * 60 * 1000;
const ANALYTICS_SINCE_SKEW = 5 * 60 * 1000; // since 回拨 5 分钟，吸收 GitHub updated_at 与本地时钟误差
const ANALYTICS_PER_PAGE = 100;
const ANALYTICS_MAX_PAGES = 10;
const ANALYTICS_PAGE_BATCH = 3;
const ANALYTICS_KV_KEY = "admin-analytics:issues:v1";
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
// per-isolate 失败计数；绑定了 ADMIN_RATE_KV 时优先用 KV 做跨 isolate 全局限流。
// key 是 HMAC(secret, 客户端 IP) 的十六进制串，不落明文 IP。
const loginFailures = new Map();
// 看板明细缓存（所有 range 共用）：{ items, at, fullAt, syncedAt, truncated }。
// review 成功后只把 at 置 0，下一次请求走增量同步，而不是丢掉整份明细去全量重拉。
let issueCache = null;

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

// 会话绑定「当前口令的指纹」：换 ADMIN_PASSCODE 后，所有旧会话的 tag 立刻不匹配，
// 无需再手动轮换 ADMIN_SESSION_SECRET 就能把已签发的 Cookie 全部踢下线。
async function passcodeTag(env) {
  return (await hmac(`passcode:${env.ADMIN_PASSCODE}`, env.ADMIN_SESSION_SECRET)).slice(0, 16);
}

async function makeSession(env) {
  const payload = `${SESSION_VERSION}.${Math.floor(Date.now() / 1000) + SESSION_TTL}.${await passcodeTag(env)}`;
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
  const [version, expRaw, tag] = payload.split(".");
  if (version !== SESSION_VERSION || !tag || !safeEqual(tag, await passcodeTag(env))) return false;
  const exp = Number(expRaw);
  return Number.isFinite(exp) && exp > Math.floor(Date.now() / 1000);
}

// 客户端标识：优先 x-forwarded-for 首段（边缘代理追加的原始 IP），不落明文 IP。
async function clientKey(request, env) {
  const forwarded = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  const ip = forwarded || (request.headers.get("x-real-ip") || "").trim() || "unknown";
  return hmac(`client:${ip}`, env.ADMIN_SESSION_SECRET);
}

// KV 可用则跨 isolate 全局计数；没绑定或 KV 出错则退回本 isolate 内存，不阻断登录。
async function readRate(key, env) {
  const kv = env.ADMIN_RATE_KV;
  if (kv && typeof kv.get === "function") {
    try {
      const raw = await kv.get(`admin-login:${key}`);
      const state = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (state && typeof state === "object") return state;
    } catch { /* 降级到内存 */ }
  }
  return loginFailures.get(key) || null;
}

async function writeRate(key, env, state) {
  const kv = env.ADMIN_RATE_KV;
  if (state === null) loginFailures.delete(key);
  else loginFailures.set(key, state);
  if (kv && typeof kv.put === "function") {
    try {
      if (state === null) {
        if (typeof kv.delete === "function") await kv.delete(`admin-login:${key}`);
      } else {
        await kv.put(`admin-login:${key}`, JSON.stringify(state), { expirationTtl: Math.ceil(LOGIN_WINDOW / 1000) });
      }
    } catch { /* 内存副本已写，忽略 KV 异常 */ }
  }
}

async function loginGate(key, env) {
  const state = await readRate(key, env);
  if (!state) return null;
  const now = Date.now();
  if (now - state.first >= LOGIN_WINDOW) { await writeRate(key, env, null); return null; }
  if (state.count >= LOGIN_MAX_FAILURES) {
    const retryAfter = Math.max(1, Math.ceil((state.first + LOGIN_WINDOW - now) / 1000));
    return reply(429, { error: "locked" }, { "Retry-After": String(retryAfter) });
  }
  return null;
}

async function recordLoginFailure(key, env) {
  const now = Date.now();
  const state = await readRate(key, env);
  const fresh = !state || now - state.first >= LOGIN_WINDOW
    ? { count: 1, first: now }
    : { count: state.count + 1, first: state.first };
  await writeRate(key, env, fresh);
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
  // Per-isolate safety belt：所有 action 的粗限流；登录另有按 IP 的失败锁定（见 loginGate）。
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

// 本地 dry-run 用的样例，形状与 shapeIssue() 输出严格一致，不发外联也不动真实 Issue。
// 字段集合由 tests/admin.test.mjs 的契约断言守着：shapeIssue() 加字段时这里必须同步补，
// 否则本地演练会给出与线上不同的结论（DEF-001）。
const DEV_ITEMS = [{
  // 用正整数假号，让 dry-run 也走完整的 number 校验，不给自己开后门。
  number: 900001, title: "[收录申请] [DEV] 本地演示产品", state: "open",
  url: "https://github.com/kolbyzhu5/indie-maker-directory/issues",
  createdAt: new Date(0).toISOString(), account: "qa-dev-bot", labels: ["submission"],
  approved: false, rejected: false,
  data: {
    name: "[DEV] 本地演示产品", url: "https://example.com/dev-demo",
    description: "用于本地端到端验收的样例数据，不会写入真实审核队列或站内数据。",
    maker: "QA Bot", categories: ["开发工具"], status: "online"
  },
  parseError: null, risk: [], site: "example.com"
}];

function issueLabels(issue) {
  return (issue.labels || []).map((l) => typeof l === "string" ? l : l?.name).filter(Boolean);
}

// 导出给契约断言复用：dry-run 样例与真实解析结果必须同形，避免两套形状漂移。
export function shapeIssue(issue) {
  const labels = issueLabels(issue);
  const parsed = parseIssueBody(issue.body || "");
  return {
    number: issue.number,
    title: issue.title,
    url: issue.html_url,
    state: issue.state,
    createdAt: issue.created_at,
    // 公开 GitHub 登录名，只用于「独立提交账号」去重；不下发任何邮箱或身份信息。
    account: typeof issue.user?.login === "string" ? issue.user.login : "",
    labels,
    approved: labels.includes("approved"),
    rejected: labels.includes("rejected"),
    data: parsed.ok ? parsed.value : null,
    parseError: parsed.ok ? null : parsed.error,
    // 收录风控 v1：规则命中项（XX Team / 蹭热词域名 / 攻略站）与站点键，供审核员一眼识别
    risk: parsed.ok ? assessRisk(parsed.value) : [],
    site: parsed.ok ? siteKey(parsed.value.url) : ""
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

// 本地看板演练数据：形状与 shapeIssue() 完全一致，跨度 12 天，覆盖三种结果与多类主题词。
// 只在 ADMIN_DRY_RUN=true 时出现，绝不进入生产响应，也不写真实 Issue。
const DEV_ANALYTICS_SEEDS = [
  ["AI 海报生成器", "用 AI 大模型自动生成海报图片，支持中文提示词", ["AI 工具", "图片工具"], "青禾", "maker-a", "approved"],
  ["PDF 中文翻译", "把 PDF 文档翻译成中文并保留排版，适合开发者阅读", ["文档办公", "AI 工具"], "Lin", "maker-a", "approved"],
  ["RepoPulse", "监控 GitHub 仓库数据，生成开源项目分析报表", ["开发工具", "效率工具"], "阿岩", "maker-b", "pending"],
  ["单词卡片", "面向背单词学习场景的浏览器扩展与笔记同步", ["浏览器扩展", "教育学习"], "Nina", "maker-c", "rejected"],
  ["剪映轻剪辑", "在线视频剪辑与音频降噪，免费使用无需部署", ["音视频", "免费工具"], "老周", "maker-c", "approved"],
  ["LandingKit", "快速生成 SEO 落地页，帮助独立开发者做增长推广", ["开发工具", "效率工具"], "Kai", "maker-d", "pending"],
  ["表格透视", "把 CSV 数据变成可视化 dashboard 与统计图表", ["文档办公", "效率工具"], "小满", "maker-b", "approved"],
  ["头像工坊", "图片抠图与设计素材生成，支持批量导出", ["图片工具"], "青禾", "maker-a", "pending"],
  ["CodeReview Bot", "接入 API 自动审查代码并给出 debug 建议", ["开发工具", "AI 工具"], "阿岩", "maker-b", "approved"],
  ["会议速记", "音视频转文字笔记，自动输出 Markdown 文档", ["效率工具", "文档办公"], "Nina", "maker-c", "pending"],
  ["自托管看板", "开源免费的 self-host 数据分析工具", ["开发工具", "免费工具"], "Kai", "maker-d", "rejected"],
  ["课程排期表", "给教育学习场景做课程表与工作流自动化", ["教育学习", "效率工具"], "小满", "maker-b", "approved"],
  ["截图美化", "浏览器插件一键截图并进行图像设计标注", ["浏览器扩展", "图片工具"], "老周", "maker-c", "pending"],
  ["PromptBase", "管理大模型提示词，支持 AI agent 工作流", ["AI 工具"], "青禾", "maker-a", "approved"],
  ["播客转写", "把播客音频转成中英翻译文档", ["音视频", "文档办公"], "Lin", "maker-a", "pending"],
  ["流量罗盘", "SEO 数据分析与营销增长监控", ["效率工具"], "Kai", "maker-d", "approved"],
  ["图标工厂", "批量生成 SVG 图片与设计资产", ["图片工具", "开发工具"], "小满", "maker-b", "pending"],
  ["学习打卡", "免费的学习笔记与背单词工作流", ["教育学习", "免费工具"], "Nina", "maker-c", "approved"]
];

function devAnalyticsItems() {
  const now = Date.now();
  return DEV_ANALYTICS_SEEDS.map(([name, description, categories, maker, account, outcome], i) => {
    const createdAt = new Date(now - (i % 12) * 86_400_000 - (i % 5) * 3_600_000).toISOString();
    const labels = ["submission"];
    if (outcome !== "pending") labels.push(outcome);
    return {
      number: 900100 + i, title: `[收录申请] ${name}`, state: outcome === "pending" ? "open" : "closed",
      url: "https://github.com/kolbyzhu5/indie-maker-directory/issues", createdAt, labels, account,
      approved: outcome === "approved", rejected: outcome === "rejected",
      data: { name, url: `https://example.com/dev-${i}`, description, maker, categories, status: "online" },
      parseError: null
    };
  });
}

function analyticsKv(env) {
  const kv = env.ADMIN_CACHE_KV || env.ADMIN_RATE_KV;
  return kv && typeof kv.get === "function" && typeof kv.put === "function" ? kv : null;
}

async function readIssueSnapshot(env) {
  const kv = analyticsKv(env);
  if (!kv) return null;
  try {
    const raw = await kv.get(ANALYTICS_KV_KEY);
    const snap = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (snap && Array.isArray(snap.items) && Number.isFinite(snap.fullAt) && typeof snap.syncedAt === "string") return snap;
  } catch { /* KV 异常降级为全量拉取 */ }
  return null;
}

async function writeIssueSnapshot(env, snap) {
  const kv = analyticsKv(env);
  if (!kv) return;
  try { await kv.put(ANALYTICS_KV_KEY, JSON.stringify(snap)); } catch { /* 内存副本已更新，忽略 KV 异常 */ }
}

function issuesPath(page, extra = "") {
  return `/issues?labels=submission&state=all&per_page=${ANALYTICS_PER_PAGE}&page=${page}${extra}`;
}

async function fetchIssuePage(env, upstreamFetch, path, signal) {
  const response = await github(env, upstreamFetch, path, { signal });
  if (!response.ok) return { status: response.status === 429 ? 429 : 502 };
  const issues = await response.json();
  if (!Array.isArray(issues)) return { status: 502 };
  return { issues };
}

// 全量：第 1 页单独拉（绝大多数时候 1 页就够）；满页后按 ANALYTICS_PAGE_BATCH 并发拉后续页。
// GitHub 单页上限 100，最多 10 页（1000 条），到上限就标记 truncated。
// 页码分页在拉取期间若有新 Issue 插入可能出现重复，最终按 number 去重。
async function fetchAllIssues(env, upstreamFetch, signal) {
  const sort = "&sort=created&direction=desc";
  const first = await fetchIssuePage(env, upstreamFetch, issuesPath(1, sort), signal);
  if (first.status) return first;
  const all = [...first.issues];
  let done = first.issues.length < ANALYTICS_PER_PAGE;
  for (let page = 2; !done && page <= ANALYTICS_MAX_PAGES; page += ANALYTICS_PAGE_BATCH) {
    const pages = [];
    for (let p = page; p < page + ANALYTICS_PAGE_BATCH && p <= ANALYTICS_MAX_PAGES; p++) pages.push(p);
    const results = await Promise.all(pages.map((p) => fetchIssuePage(env, upstreamFetch, issuesPath(p, sort), signal)));
    for (const r of results) {
      if (r.status) return r;
      all.push(...r.issues);
      if (r.issues.length < ANALYTICS_PER_PAGE) { done = true; break; }
    }
  }
  const byNumber = new Map();
  for (const issue of all) byNumber.set(issue.number, shapeIssue(issue));
  return { items: [...byNumber.values()], truncated: !done };
}

// 增量：只拉 since 之后有更新的 submission Issue（新提交、打标签、关单都会刷新 updated_at），按 number 合并。
async function fetchChangedIssues(env, upstreamFetch, since, signal) {
  const changed = [];
  const extra = `&sort=updated&direction=desc&since=${encodeURIComponent(since)}`;
  for (let page = 1; page <= ANALYTICS_MAX_PAGES; page++) {
    const r = await fetchIssuePage(env, upstreamFetch, issuesPath(page, extra), signal);
    if (r.status) return r;
    changed.push(...r.issues);
    if (r.issues.length < ANALYTICS_PER_PAGE) return { items: changed.map(shapeIssue) };
  }
  return { overflow: true }; // 变动过多，交给全量重建
}

function mergeIssues(items, changed) {
  const byNumber = new Map(items.map((i) => [i.number, i]));
  for (const item of changed) byNumber.set(item.number, item);
  return [...byNumber.values()];
}

async function loadIssues(env, upstreamFetch, signal) {
  const now = Date.now();
  if (!issueCache) {
    const snap = await readIssueSnapshot(env);
    if (snap) issueCache = { ...snap, at: 0 };
  }
  if (issueCache && now - issueCache.at < ANALYTICS_TTL) return { ...issueCache, cached: true };

  const syncStart = new Date(now - ANALYTICS_SINCE_SKEW).toISOString();
  if (issueCache && now - issueCache.fullAt < ANALYTICS_FULL_REBUILD) {
    const delta = await fetchChangedIssues(env, upstreamFetch, issueCache.syncedAt, signal);
    if (delta.status) return delta;
    if (!delta.overflow) {
      issueCache = { ...issueCache, items: mergeIssues(issueCache.items, delta.items), at: now, syncedAt: syncStart };
      await writeIssueSnapshot(env, { items: issueCache.items, fullAt: issueCache.fullAt, syncedAt: issueCache.syncedAt, truncated: issueCache.truncated });
      return issueCache;
    }
  }
  const full = await fetchAllIssues(env, upstreamFetch, signal);
  if (full.status) return full;
  issueCache = { items: full.items, truncated: full.truncated, at: now, fullAt: now, syncedAt: syncStart };
  await writeIssueSnapshot(env, { items: issueCache.items, fullAt: now, syncedAt: syncStart, truncated: full.truncated });
  return issueCache;
}

// 仅供单元测试：模拟冷启动（reset）或缓存过期（expire），生产代码不调用。
export const __analyticsCacheForTests = {
  reset() { issueCache = null; },
  expire() { if (issueCache) issueCache.at = 0; }
};

async function analytics(input, env, upstreamFetch) {
  const range = RANGES.includes(input.range) ? input.range : "30d";
  if (env.ADMIN_DRY_RUN === "true") {
    const items = devAnalyticsItems();
    return reply(200, { ok: true, dryRun: true, analytics: aggregateAnalytics(items, { range, scanned: items.length }) });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT);
  try {
    const result = await loadIssues(env, upstreamFetch, controller.signal);
    if (result.status) return reply(result.status, { error: "upstream" });
    // 聚合是纯内存计算（千条级 < 10ms），每次按 range 现算，不再按 range 分别缓存。
    const data = aggregateAnalytics(result.items, {
      range, scanned: result.items.length, truncated: result.truncated
    });
    return reply(200, { ok: true, ...(result.cached ? { cached: true } : {}), analytics: data });
  } catch { return reply(controller.signal.aborted ? 504 : 502, { error: "upstream" }); }
  finally { clearTimeout(timer); }
}

// 审核修正字段的校验：分类走 CATEGORIES 白名单（与提交端单一事实源一致），
// 驳回原因限长。两者都可选，缺省时行为与旧版完全一致（不写正文、不发评论）。
function normalizeCategories(value) {
  if (value === undefined) return null; // 未提供
  if (!Array.isArray(value)) return undefined; // 非法
  const list = [...new Set(value.map((c) => typeof c === "string" ? c.normalize("NFKC").trim() : ""))];
  if (list.length < 1 || list.length > 3 || list.some((c) => !CATEGORIES.includes(c))) return undefined;
  return list;
}

function normalizeReason(value) {
  if (value === undefined) return null;
  if (typeof value !== "string") return undefined;
  // 自由文本只 trim：不做 NFKC，否则中文标点会被改成半角，篡改用户写下的原因。
  const text = value.trim();
  if (!text || text.length > MAX_REASON) return undefined;
  return text;
}

// 打标签前先确认这个编号确实在审核队列里，避免会话被滥用给任意 Issue 打标签。
// 返回 { error, value }：error 为拒绝码，成功时 value 是已解析的提交字段，供分类纠错重建正文。
async function eligibleIssue(env, upstreamFetch, number, signal) {
  const response = await github(env, upstreamFetch, `/issues/${number}`, { signal });
  if (response.status === 404) return { error: "not-found" };
  if (!response.ok) return { error: "upstream" };
  const issue = await response.json();
  const labels = issueLabels(issue);
  if (issue.state !== "open") return { error: "not-open" };
  if (!labels.includes("submission")) return { error: "not-submission" };
  if (labels.includes("approved") || labels.includes("rejected")) return { error: "already-reviewed" };
  const parsed = parseIssueBody(issue.body || "");
  if (!parsed.ok) return { error: "unparsable" };
  return { error: null, value: parsed.value, meta: parseIssueMeta(issue.body || "") };
}

async function review(input, env, upstreamFetch) {
  const number = Number(input.number);
  const decision = input.decision;
  if (!Number.isInteger(number) || number <= 0) return reply(422, { error: "number" });
  if (decision !== "approved" && decision !== "rejected") return reply(422, { error: "decision" });

  // 修正字段按需校验：任何一个提供了但非法 → 422，且在任何外联之前拒绝。
  const categories = normalizeCategories(input.categories);
  const reason = normalizeReason(input.reason);
  if (categories === undefined) return reply(422, { error: "categories" });
  if (reason === undefined) return reply(422, { error: "reason" });
  // 驳回必须写明原因：原因既是用户可见的反馈，也是审核留痕。通过时忽略 reason 字段。
  if (decision === "rejected" && reason === null) return reply(422, { error: "reason-required" });

  if (env.ADMIN_DRY_RUN === "true") {
    // dry-run 也做归属校验，只是数据源换成本地样例，不发外联。
    const match = DEV_ITEMS.find((i) => i.number === number && i.state === "open" && i.labels.includes("submission"));
    if (!match) return reply(404, { error: "not-in-queue" });
    return reply(200, { ok: true, dryRun: true, number, decision,
      categoriesUpdated: !!(decision === "approved" && categories), reasonPosted: !!(decision === "rejected" && reason) });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT);
  try {
    const gate = await eligibleIssue(env, upstreamFetch, number, controller.signal);
    if (gate.error === "upstream") return reply(502, { error: "upstream" });
    if (gate.error) return reply(gate.error === "not-found" ? 404 : 409, { error: gate.error });
    if (decision === "approved" && assessRisk(gate.value).length && input.force !== true) {
      return reply(409, { error: "risk-confirm", risk: assessRisk(gate.value) });
    }

    // 分类纠错：只在通过且分类确有变化时 PATCH 正文。用同一份 makeIssueBody 重建，
    // 保证「人可读区 + IMD-SUBMISSION JSON 块」两处同步，下游 submit-review.mjs 解析到的一定是新分类。
    let categoriesUpdated = false;
    if (decision === "approved" && categories) {
      const current = gate.value.categories || [];
      const changed = current.length !== categories.length || categories.some((c) => !current.includes(c));
      if (changed) {
        const body = makeIssueBody({ ...gate.value, categories }, gate.meta);
        const patched = await github(env, upstreamFetch, `/issues/${number}`,
          { method: "PATCH", body: { body }, signal: controller.signal });
        if (!patched.ok) return reply(patched.status === 429 ? 429 : 502, { error: "upstream" });
        categoriesUpdated = true;
      }
    }

    // 驳回原因：写成 Issue 评论，用户凭提交后拿到的 Issue 链接即可看到，不依赖站内查询页。
    // 先发评论再打标签：Actions 的 reply-and-close 无论先后都能读到这条留言。
    let reasonPosted = false;
    if (decision === "rejected" && reason) {
      const comment = [
        "审核反馈（驳回原因）：",
        "",
        reason,
        "",
        "—— 以上内容由审核员填写。若已按说明调整，欢迎重新提交。",
        "Review feedback (reason for rejection):",
        "",
        reason
      ].join("\n");
      const posted = await github(env, upstreamFetch, `/issues/${number}/comments`,
        { method: "POST", body: { body: comment }, signal: controller.signal });
      if (!posted.ok) return reply(posted.status === 429 ? 429 : 502, { error: "upstream" });
      reasonPosted = true;
    }

    // POST /issues/:n/labels 是「追加」，不会移除 submission，审核工作流仍能被触发。
    // 风控命中的申请默认驳回：要通过必须显式 force=true（后台二次确认），并打 force-approve 留痕，
    // submit-review.mjs 见到这个标签才放行。
    const risk = assessRisk(gate.value);
    if (decision === "approved" && risk.length && input.force !== true) return reply(409, { error: "risk-confirm", risk });
    const labels = decision === "approved" && risk.length ? ["force-approve", "approved"] : [decision];
    const response = await github(env, upstreamFetch, `/issues/${number}/labels`,
      { method: "POST", body: { labels }, signal: controller.signal });
    if (!response.ok) return reply(response.status === 429 ? 429 : 502, { error: "upstream" });
    if (issueCache) issueCache.at = 0; // 审核结果变了：下一次看板请求走增量同步拿到新标签，不整份重拉
    return reply(200, { ok: true, number, decision, categoriesUpdated, reasonPosted,
      url: `https://github.com/${env.ADMIN_REPO || REPO_DEFAULT}/issues/${number}` });
  } catch { return reply(controller.signal.aborted ? 504 : 502, { error: "upstream" }); }
  finally { clearTimeout(timer); }
}

async function login(input, env, request) {
  const key = await clientKey(request, env);
  const blocked = await loginGate(key, env);
  if (blocked) return blocked;
  if (typeof input.passcode !== "string" || !safeEqual(input.passcode, env.ADMIN_PASSCODE)) {
    await recordLoginFailure(key, env);
    return reply(401, { error: "auth" });
  }
  await writeRate(key, env, null); // 登录成功立刻清零，避免误锁自己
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
    if (input.action === "login") return await login(input, env, request);
    if (input.action === "logout") return logout(env);
    if (input.action === "submissions" || input.action === "review" || input.action === "analytics") {
      if (!await validSession(request, env)) return reply(401, { error: "auth" });
      if (input.action === "submissions") return await submissions(env, upstreamFetch, input.state === "all" ? "all" : "open");
      if (input.action === "analytics") return await analytics(input, env, upstreamFetch);
      return await review(input, env, upstreamFetch);
    }
    return reply(404, { error: "action" });
  } catch { return reply(500, { error: "internal" }); }
  finally { inFlight--; }
}