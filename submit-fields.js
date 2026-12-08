// submit-fields.js — 自助收录的单一字段定义与校验源
//
// 三个消费方共用，避免校验逻辑漂移：
//   · 浏览器 submit.js（提交前即时反馈）
//   · Edge Function edge-functions/api/submit.js（服务端门禁）
//   · scripts/submit-review.mjs（审核通过写入 custom-projects.json 前再校验一次）
//
// 字段严格对齐 data/custom-projects.json 的条目格式，写入时不做任何语义改写。

export const CATEGORIES = [
  "AI 工具", "开发工具", "图片工具", "免费工具", "音视频", "效率工具",
  "浏览器扩展", "文档办公", "游戏娱乐", "教育学习", "社交社区", "生活服务"
];

export const LIMITS = {
  name: 60,
  url: 300,
  description: 160,
  maker: 60,
  email: 120,
  categories: 3
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/iu;
const PRIVATE_HOST_RE = /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[::1\]|.*\.local$|.*\.internal$)/iu;

const clean = (v) => typeof v === "string" ? v.normalize("NFKC").trim() : "";

// 返回 { ok: true, value } 或 { ok: false, error: "code" }。
// value 里不含 email：联系邮箱只在需要补资料时用，绝不写入公开的审核队列。
export function validateSubmission(input) {
  if (!input || typeof input !== "object") return { ok: false, error: "input" };
  // honeypot：真人看不到也不会填，填了直接静默丢弃
  if (clean(input.website)) return { ok: false, error: "bot" };

  const name = clean(input.name);
  const url = clean(input.url);
  const description = clean(input.description);
  const maker = clean(input.maker);
  const email = clean(input.email);

  if (name.length < 2 || name.length > LIMITS.name) return { ok: false, error: "name" };
  if (description.length < 10 || description.length > LIMITS.description) return { ok: false, error: "description" };
  if (maker.length < 1 || maker.length > LIMITS.maker) return { ok: false, error: "maker" };
  if (email.length > LIMITS.email || (email && !EMAIL_RE.test(email))) return { ok: false, error: "email" };
  if (/[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu.test(name + description + maker)) return { ok: false, error: "private-input" };

  let parsed;
  try { parsed = new URL(url); } catch { return { ok: false, error: "url" }; }
  if (!["http:", "https:"].includes(parsed.protocol)) return { ok: false, error: "url" };
  if (url.length > LIMITS.url || parsed.username || parsed.password || PRIVATE_HOST_RE.test(parsed.hostname)) {
    return { ok: false, error: "url" };
  }

  const categories = Array.isArray(input.categories) ? [...new Set(input.categories.map(clean))] : [];
  if (categories.length < 1 || categories.length > LIMITS.categories) return { ok: false, error: "categories" };
  if (categories.some((c) => !CATEGORIES.includes(c))) return { ok: false, error: "categories" };

  return { ok: true, value: {
    name, url: parsed.href, description, maker, categories, status: "online"
    // email 只做格式校验，不进 value：公开的审核队列里绝不出现联系邮箱。
    // addedAt 由审核脚本在写入当天补齐，不由提交者提供（防止刷收录日期霸榜）。
  } };
}

// Issue 正文：人可读的审核信息 + 机器可读的 JSON 块（脚本只解析后者）
export function makeIssueBody(value) {
  const payload = {
    name: value.name, url: value.url, description: value.description,
    maker: value.maker, status: "online", categories: value.categories
  };
  return [
    `## 产品信息`,
    ``,
    `- 名称：${value.name}`,
    `- 网址：${value.url}`,
    `- 开发者：${value.maker}`,
    `- 分类：${value.categories.join("、")}`,
    ``,
    `### 一句话介绍`,
    ``,
    value.description,
    ``,
    `---`,
    ``,
    `<!-- IMD-SUBMISSION`,
    JSON.stringify(payload, null, 2),
    `-->`
  ].join("\n");
}

// 从 Issue 正文里取回结构化字段；解析不出就返回 { ok:false, error:"parse" }，绝不猜。
export function parseIssueBody(body) {
  if (typeof body !== "string") return { ok: false, error: "parse" };
  const match = body.match(/<!-- IMD-SUBMISSION\s*([\s\S]*?)\s*-->/u);
  if (!match) return { ok: false, error: "parse" };
  try { return validateSubmission(JSON.parse(match[1])); }
  catch { return { ok: false, error: "parse" }; }
}

// URL 去重口径：与 sync-data.mjs 一致（小写、去末尾斜杠、去常见跟踪参数）
export function normalizeUrl(url) {
  try {
    const u = new URL(String(url).toLowerCase());
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^utm_|ref$|from$/iu.test(k)) u.searchParams.delete(k);
    return (u.origin + u.pathname.replace(/\/+$/u, "") + (u.search ? u.search : "")).replace(/\?$/u, "");
  } catch { return ""; }
}
