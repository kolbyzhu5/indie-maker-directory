import { assessRisk, makeIssueBody, makerKey, parseIssueBody, parseIssueMeta, siteKey, validateSubmission } from "../../submit-fields.js";

// POST /api/submit — 自助收录收单。
// 只做「校验 + 风控 + 开审核队列」，不写站内任何数据、不改上游内容。
// 审核通过后由 GitHub Actions 的 scripts/submit-review.mjs 写入 custom-projects.json。
//
// 收录风控 v1（2026-12-13，起因：12-10 有脚本 3 分钟灌 56 条「XX Team」申请）：
//   ① 工作量证明 PoW：先 POST {action:"challenge"} 领签名题目，浏览器算出 nonce 才能提交；
//      题目签发后至少过 MIN_DWELL 才收（真人填表远超这个时长，2 秒一条的脚本过不去），30 分钟过期，单次有效。
//   ② 每 IP 每小时 ≤ 3 条；③ 同一开发者 24 小时 ≤ 1 条；④ 同一主域名 7 天内已有未驳回申请 → 拒收。
//      ②③④ 的状态存在 GitHub Issue 正文的 IMD-META 隐藏块里（IP 只存 HMAC 指纹），
//      跨 isolate / 冷启动都成立，不依赖额外 KV。
//   ⑤ 命中风控规则（XX Team / 蹭热词域名 / 攻略 wiki 站）→ 照常建单留痕，但直接打 rejected 并关单。

const endpoint = "https://api.github.com/repos";
const maxBody = 4096;
const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff"
};
const reply = (status, data, extra = {}) => new Response(JSON.stringify(data), { status, headers: { ...headers, ...extra } });
const encoder = new TextEncoder();
const HOUR = 3600_000;
export const RULES = { ipPerHour: 3, makerPerDay: 1, siteWindowDays: 7, powBits: 18, minDwellMs: 8000, powTtlMs: 30 * 60_000 };
// GitHub Issues 列表是最终一致的：刚建的单 1 秒内可能还列不出来（上线实测：紧跟着的第 4 条漏过 IP 限流）。
// 本 isolate 自己刚建的单先记在内存里并入判定，补上这段读写延迟窗口。
const localRecent = [];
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

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function hmac(payload, secret) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
}
const sha256 = async (text) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
const secretOf = (env) => "imd-submit-guard:" + (env.SUBMIT_GUARD_SECRET || env.GITHUB_SUBMIT_TOKEN || "dry-run");
const powBits = (env) => Math.max(1, Math.min(24, Number(env.SUBMIT_POW_BITS) || RULES.powBits));
const minDwell = (env) => env.SUBMIT_MIN_DWELL_MS !== undefined ? Number(env.SUBMIT_MIN_DWELL_MS) : RULES.minDwellMs;

// 前导零比特数：sha256(token:nonce) 的十六进制串逐位数
export function leadingZeroBits(hexStr) {
  let bits = 0;
  for (const ch of hexStr) {
    const v = parseInt(ch, 16);
    if (v === 0) { bits += 4; continue; }
    bits += Math.clz32(v) - 28;
    break;
  }
  return bits;
}

async function issueChallenge(env) {
  const rand = hex(crypto.getRandomValues(new Uint8Array(12)));
  const payload = Date.now() + "." + rand;
  const token = payload + "." + (await hmac("pow:" + payload, secretOf(env))).slice(0, 32);
  return reply(200, { ok: true, token, bits: powBits(env), minDwellMs: minDwell(env) });
}

// 返回 { ok, error?, fp? }；fp 是 token 指纹，写进 IMD-META 防重放
async function verifyPow(pow, env) {
  if (!pow || typeof pow.token !== "string" || typeof pow.nonce !== "string" || pow.nonce.length > 32) return { ok: false, error: "pow" };
  const parts = pow.token.split(".");
  if (parts.length !== 3) return { ok: false, error: "pow" };
  const [ts, rand, sig] = parts;
  const expect = (await hmac("pow:" + ts + "." + rand, secretOf(env))).slice(0, 32);
  if (sig.length !== expect.length || sig !== expect) return { ok: false, error: "pow" };
  const age = Date.now() - Number(ts);
  if (!Number.isFinite(age) || age > RULES.powTtlMs) return { ok: false, error: "pow-expired" };
  if (age < minDwell(env)) return { ok: false, error: "too-fast" };
  if (leadingZeroBits(await sha256(pow.token + ":" + pow.nonce)) < powBits(env)) return { ok: false, error: "pow" };
  return { ok: true, fp: (await sha256("fp:" + pow.token)).slice(0, 16) };
}

// EdgeOne 函数里客户端 IP 的来源按可信度排序；取不到就不做 IP 维度限流（避免所有人共用 "unknown" 桶被误伤）
export function clientIp(request) {
  const eo = request.eo?.clientIp;
  if (typeof eo === "string" && eo) return { ip: eo, src: "eo" };
  for (const h of ["eo-connecting-ip", "eo-client-ip", "x-real-ip"]) {
    const v = (request.headers.get(h) || "").trim();
    if (v) return { ip: v, src: h };
  }
  const xff = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return xff ? { ip: xff, src: "xff" } : { ip: "", src: "none" };
}

function gh(env, upstreamFetch, path, { method = "GET", body, signal } = {}) {
  const repo = env.SUBMIT_REPO || "kolbyzhu5/indie-maker-directory";
  // 限流状态读自 GitHub，必须拿实时数据：禁用边缘/运行时缓存（GitHub 列表默认带 max-age=60），
  // 否则 60 秒内连续提交会读到旧列表，IP/开发者/防重放全部失效（上线实测发现）。
  const bust = method === "GET" ? (path.includes("?") ? "&" : "?") + "_t=" + Date.now() : "";
  return upstreamFetch(endpoint + "/" + repo + path + bust, {
    method, redirect: "error", signal,
    headers: {
      Authorization: "Bearer " + env.GITHUB_SUBMIT_TOKEN,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "indiemaker-cn-submit",
      "Cache-Control": "no-cache",
      ...(body === undefined ? {} : { "Content-Type": "application/json" })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

// 近 7 天的申请（按创建时间倒序，最多 3 页 = 300 条），供限流与去重判定
async function recentSubmissions(env, upstreamFetch, signal, now) {
  const since = new Date(now - RULES.siteWindowDays * 24 * HOUR).toISOString();
  const items = [];
  for (let page = 1; page <= 3; page++) {
    const res = await gh(env, upstreamFetch,
      "/issues?labels=submission&state=all&sort=created&direction=desc&per_page=100&page=" + page + "&since=" + encodeURIComponent(since), { signal });
    if (!res.ok) throw Object.assign(new Error("upstream"), { status: res.status });
    const batch = await res.json();
    if (!Array.isArray(batch)) throw new Error("upstream-format");
    for (const issue of batch) {
      const created = Date.parse(issue.created_at);
      if (!(created >= now - RULES.siteWindowDays * 24 * HOUR)) continue;
      const labels = (issue.labels || []).map((l) => typeof l === "string" ? l : l?.name);
      const parsed = parseIssueBody(issue.body || "");
      items.push({ created, rejected: labels.includes("rejected"), meta: parseIssueMeta(issue.body) || {},
        site: parsed.ok ? siteKey(parsed.value.url) : "", maker: parsed.ok ? makerKey(parsed.value.maker) : "" });
    }
    if (batch.length < 100) break;
  }
  return items;
}

// 纯函数：给定近期申请与本次指纹，判定是否放行。导出给测试。
export function throttleDecision(items, { ipHash, site, maker, powFp, now }) {
  if (powFp && items.some((i) => i.meta.pow === powFp)) return "pow-replay";
  if (ipHash && items.filter((i) => i.meta.ip === ipHash && i.created >= now - HOUR).length >= RULES.ipPerHour) return "rate-ip";
  if (maker && items.filter((i) => i.maker === maker && i.created >= now - 24 * HOUR).length >= RULES.makerPerDay) return "rate-maker";
  if (site && items.some((i) => i.site === site && !i.rejected)) return "duplicate-site";
  return null;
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
  if (input && input.action === "challenge") return issueChallenge(env);

  const result = validateSubmission(input);
  if (!result.ok) return reply(422, { error: result.error });

  // Per-isolate safety belt：挡突发并发；真正的按 IP / 开发者 / 域名限流在下面基于 GitHub 状态判定。
  const now = Date.now();
  if (now - windowStart >= 60_000) { windowStart = now; requests = 0; }
  if (inFlight >= 3 || requests >= 20) return reply(429, { error: "busy" }, { "Retry-After": "60" });
  requests++;

  const pow = await verifyPow(input.pow, env);
  if (!pow.ok) return reply(pow.error === "too-fast" ? 429 : 403, { error: pow.error });

  inFlight++;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const value = result.value;
    const { ip, src } = clientIp(request);
    const ipHash = ip ? (await hmac("ip:" + ip, secretOf(env))).slice(0, 16) : "";
    const site = siteKey(value.url);
    const maker = makerKey(value.maker);
    const risk = assessRisk(value);

    if (env.SUBMIT_DRY_RUN === "true") {
      // 本地端到端测试：完整走完校验、PoW 与限流，但不发外联、不落任何数据。
      return reply(200, { ok: true, number: 0, url: "", dryRun: true, risk });
    }

    while (localRecent.length && (localRecent[0].created < now - RULES.siteWindowDays * 24 * HOUR || localRecent.length > 500)) localRecent.shift();
    const items = [...await recentSubmissions(env, upstreamFetch, controller.signal, now), ...localRecent];
    const blocked = throttleDecision(items, { ipHash, site, maker, powFp: pow.fp, now });
    if (blocked) {
      return reply(blocked === "duplicate-site" ? 409 : 429, { error: blocked },
        blocked.startsWith("rate") ? { "Retry-After": blocked === "rate-ip" ? "3600" : "86400" } : {});
    }

    const title = "[收录申请] " + value.name.replace(/\s+/gu, " ");
    const meta = { v: 1, ip: ipHash, ipsrc: src, site, pow: pow.fp, risk };
    const labels = risk.length ? ["submission", "auto-flagged", "rejected"] : ["submission"];
    const response = await gh(env, upstreamFetch, "/issues", {
      method: "POST", signal: controller.signal, body: { title, body: makeIssueBody(value, meta), labels }
    });
    if (!response.ok) return reply(response.status === 429 ? 429 : 502, { error: "upstream" });
    const issue = await response.json();
    if (!Number.isInteger(issue?.number)) return reply(502, { error: "upstream-format" });
    localRecent.push({ created: now, rejected: risk.length > 0, meta, site, maker });
    if (risk.length) {
      // 默认驳回：留痕 + 关单。失败不影响回执（reject 工作流也会兜底关单）。
      try {
        await gh(env, upstreamFetch, "/issues/" + issue.number + "/comments", { method: "POST", signal: controller.signal,
          body: { body: "自动风控：命中收录规则（" + risk.join("、") + "），默认不收录。如确属独立开发者作品，请用真实开发者名、说明产品解决的问题后重新提交。\n\nAuto-flagged by listing rules (" + risk.join(", ") + "). Not listed by default." } });
        await gh(env, upstreamFetch, "/issues/" + issue.number, { method: "PATCH", signal: controller.signal,
          body: { state: "closed", state_reason: "not_planned" } });
      } catch { /* 忽略 */ }
    }
    const repo = env.SUBMIT_REPO || "kolbyzhu5/indie-maker-directory";
    return reply(200, { ok: true, number: issue.number, url: "https://github.com/" + repo + "/issues/" + issue.number, dryRun: false });
  } catch (e) {
    if (e?.status === 429 || e?.status === 403) return reply(429, { error: "upstream" });
    return reply(controller.signal.aborted ? 504 : 502, { error: "upstream" });
  }
  finally { clearTimeout(timer); inFlight--; }
}