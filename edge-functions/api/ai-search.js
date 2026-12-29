// POST /api/ai-search —— 自然语言找产品：混合召回 + GLM 精排 + 推荐理由
//
// 链路：
//   1. 浏览器先用本地相关度排序（search-rank.js）挑出 ≤30 个候选，随请求送来。
//      → 不依赖边缘端加载全量目录，向量不可用时照样能工作。
//   2. 若 /data/search-vectors.{json,bin} 可用：智谱 embedding-3 把查询转成向量，
//      余弦取 Top12 补进候选（解决「白底去掉」对不上「背景移除」这类说法差异）。
//   3. glm-4-flash 一次调用完成：概括任务、识别约束、挑 ≤6 个并写理由、给追问、给关键词。
//   4. 输出只接受候选编号 → 映射回 id，模型无法凭空捏造产品。
// 任何一步失败都不影响站点：浏览器会保留本地相关度结果。
import {
  AI_MAX_QUERY, cosineTopK, mergeCandidates, parseModelResult, sanitizeCandidates, systemPrompt, userPrompt
} from "../../ai-search-core.js";

const CHAT = "https://open.bigmodel.cn/api/paas/v4/chat/completions";
const EMBED = "https://open.bigmodel.cn/api/paas/v4/embeddings";
const MAX_BODY = 16384;
const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff" };
const reply = (status, data, extra = {}) => new Response(JSON.stringify(data), { status, headers: { ...headers, ...extra } });
const methodNotAllowed = () => reply(405, { error: "method" }, { Allow: "POST" });

// 每个 isolate 的保险丝；对外仍应在 EdgeOne 配按 IP 的限频规则。
let inFlight = 0;
let windowStart = 0;
let requests = 0;

// 结果缓存：同一句话 + 同一批候选，1 小时内直接复用（热门说法几乎零成本）。
const CACHE_TTL = 60 * 60 * 1000;
const CACHE_MAX = 300;
const cache = new Map();
function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL) { cache.delete(key); return null; }
  cache.delete(key);
  cache.set(key, hit);
  return hit.value;
}
function cacheSet(key, value) {
  cache.set(key, { at: Date.now(), value });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}
export function _resetForTests() { cache.clear(); vectors = null; vectorsAt = 0; vectorsLoading = null; inFlight = 0; requests = 0; windowStart = 0; }

// 向量：首次请求时从站点自身拉取，按 isolate 缓存 6 小时；失败负缓存 5 分钟，避免每次都卡在超时上。
let vectors = null;
let vectorsAt = 0;
let vectorsLoading = null;
async function loadVectors(env, upstreamFetch) {
  if (env?.AI_SEARCH_VECTORS === "off") return null;
  const ttl = vectors ? 6 * 60 * 60 * 1000 : 5 * 60 * 1000;
  if (vectorsAt && Date.now() - vectorsAt < ttl) return vectors;
  if (vectorsLoading) return vectorsLoading;
  const base = (env?.AI_SEARCH_DATA_ORIGIN || "https://indiemaker.cn").replace(/\/+$/, "");
  vectorsLoading = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const [metaRes, binRes] = await Promise.all([
        upstreamFetch(base + "/data/search-vectors.json", { signal: controller.signal }),
        upstreamFetch(base + "/data/search-vectors.bin", { signal: controller.signal })
      ]);
      if (!metaRes.ok || !binRes.ok) throw new Error("vectors unavailable");
      const meta = await metaRes.json();
      const matrix = new Int8Array(await binRes.arrayBuffer());
      const dims = Number(meta?.dims);
      if (!Array.isArray(meta?.items) || !Number.isInteger(dims) || dims < 16 || matrix.length !== dims * meta.items.length) throw new Error("vectors mismatch");
      vectors = { model: meta.model || "embedding-3", dims, items: meta.items, matrix };
    } catch {
      vectors = null;
    } finally {
      clearTimeout(timer);
      vectorsAt = Date.now();
      vectorsLoading = null;
    }
    return vectors;
  })();
  return vectorsLoading;
}

async function embedQuery(query, env, store, upstreamFetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1800);
  try {
    const response = await upstreamFetch(EMBED, {
      method: "POST", redirect: "error", signal: controller.signal,
      headers: { Authorization: "Bearer " + env.ZHIPU_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ model: store.model, input: query, dimensions: store.dims })
    });
    if (!response.ok) return null;
    const payload = await response.json();
    const vec = payload?.data?.[0]?.embedding;
    return Array.isArray(vec) && vec.length === store.dims ? vec : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

// 冷启动时向量还没拉下来：最多等 1.2 秒，等不到就本次跳过（加载在后台继续，下一次请求可用）。
async function vectorCandidates(query, env, upstreamFetch) {
  let wait;
  const store = await Promise.race([
    loadVectors(env, upstreamFetch),
    new Promise((resolve) => { wait = setTimeout(() => resolve(null), 1200); })
  ]).finally(() => clearTimeout(wait));
  if (!store) return [];
  const vec = await embedQuery(query, env, store, upstreamFetch);
  if (!vec) return [];
  return cosineTopK(vec, store.matrix, store.dims, 12)
    .filter((hit) => hit.score >= 0.3)
    .map(({ row }) => store.items[row])
    .filter((item) => item && typeof item.id === "string")
    .map((item) => ({ id: item.id, name: String(item.n || ""), desc: String(item.d || ""), cats: Array.isArray(item.c) ? item.c : [] }));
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

const hashKey = (text) => {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

export function onRequest(context) {
  return context?.request?.method === "POST" ? onRequestPost(context) : methodNotAllowed();
}

export async function onRequestPost({ request, env }, upstreamFetch = fetch) {
  if (request.method !== "POST") return methodNotAllowed();
  if (env?.AI_SEARCH_ENABLED !== "true" || !env.ZHIPU_API_KEY) return reply(503, { error: "unavailable" });
  const origin = request.headers.get("origin");
  if (!origin || request.headers.get("sec-fetch-site") === "cross-site"
    || !["https://indiemaker.cn", new URL(request.url).origin, env.AI_SEARCH_ORIGIN].includes(origin)) return reply(403, { error: "origin" });
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return reply(415, { error: "content-type" });
  const body = await readBody(request);
  const query = typeof body?.query === "string" ? body.query.normalize("NFKC").trim() : "";
  const locale = body?.locale;
  if (query.length < 2 || query.length > AI_MAX_QUERY || !["zh", "en"].includes(locale)) return reply(400, { error: "input" });
  if (/[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\d[\s-]?){7,}|https?:\/\//iu.test(query)) return reply(422, { error: "private-input" });
  const provided = sanitizeCandidates(body?.candidates);

  const key = locale + "|" + query.toLowerCase() + "|" + hashKey(provided.map((c) => c.id).join(","));
  const cached = cacheGet(key);
  if (cached) return reply(200, { ...cached, cached: true });

  const now = Date.now();
  if (now - windowStart >= 60_000) { windowStart = now; requests = 0; }
  if (inFlight >= 6 || requests >= 90) return reply(429, { error: "busy" }, { "Retry-After": "15" });
  requests++;
  inFlight++;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 11000);
  try {
    const extra = await vectorCandidates(query, env, upstreamFetch).catch(() => []);
    const candidates = mergeCandidates(provided, extra);
    if (!candidates.length) return reply(200, { task: "", constraints: [], picks: [], refine: [], terms: [], vector: false });

    const model = env.ZHIPU_MODEL || "glm-4-flash";
    const tuning = model.startsWith("glm-5")
      ? { thinking: { type: "enabled" }, reasoning_effort: env.ZHIPU_EFFORT || "low" }
      : { thinking: { type: "disabled" } };
    const response = await upstreamFetch(CHAT, {
      method: "POST", redirect: "error", signal: controller.signal,
      headers: { Authorization: "Bearer " + env.ZHIPU_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: systemPrompt(locale) }, { role: "user", content: userPrompt(query, candidates, locale) }],
        ...tuning, response_format: { type: "json_object" }, max_tokens: 700, temperature: 0.2, stream: false
      })
    });
    if (!response.ok) return reply(response.status === 429 ? 429 : 502, { error: "upstream" });
    const payload = await response.json();
    const raw = payload?.choices?.[0]?.message?.content;
    const result = typeof raw === "string" && raw.length <= 8192 ? parseModelResult(raw, candidates) : null;
    if (!result) return reply(502, { error: "upstream-format" });
    const value = { ...result, vector: extra.length > 0 };
    cacheSet(key, value);
    return reply(200, value);
  } catch { return reply(controller.signal.aborted ? 504 : 502, { error: "upstream" }); }
  finally { clearTimeout(timer); inFlight--; }
}