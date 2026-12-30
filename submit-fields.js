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
export function makeIssueBody(value, meta = null) {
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
    `-->`,
    ...(meta ? [``, `<!-- IMD-META ${JSON.stringify(meta)} -->`] : [])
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

// ── 风控元数据与规则（2026-12-13 收录风控 v1）────────────────────────────
// IMD-META 是给机器看的隐藏块：IP 指纹（HMAC，不落明文）、站点键、PoW 指纹、风险标记。
// 只用于限流/去重/审核提示，parseIssueBody 不读它，公开字段不受影响。
export function parseIssueMeta(body) {
  if (typeof body !== "string") return null;
  const match = body.match(/<!-- IMD-META (\{[^\n]*?\}) -->/u);
  if (!match) return null;
  try { const v = JSON.parse(match[1]); return v && typeof v === "object" ? v : null; } catch { return null; }
}

// 同一主域名视为同一产品方。四类例外：
//   · 多段公共后缀（com.cn 等）取三段；
//   · 应用商店按产品编号区分，忽略地区、语言、推广参数（同一 App 的国区与美区链接算同一个）；
//   · 托管平台按平台根域前的一级租户子域区分（忽略更深层子域）；
//   · 路径型平台（GitHub、应用商店等）取主机名 + 前 N 段路径。
const MULTI_SUFFIX = new Set(["com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn", "ac.cn", "co.uk", "org.uk",
  "co.jp", "com.au", "com.hk", "com.tw", "com.sg", "co.kr", "co.in", "com.br"]);
// 更具体的后缀要排在前面：static.hf.space 必须先于 hf.space 匹配，否则租户名会被截成 "static"。
const SHARED_HOSTS = ["static.hf.space", "up.railway.app", "traesite.cn", "dpdns.org", "js.org", "github.io", "gitee.io", "vercel.app", "netlify.app", "pages.dev", "workers.dev",
  "edgeone.app", "edgeone.site", "edgeone.run", "deed.page", "here.now", "chatgpt.site", "web.app", "firebaseapp.com",
  "herokuapp.com", "onrender.com", "fly.dev", "replit.app", "repl.co", "glitch.me", "surge.sh", "notion.site",
  "framer.website", "framer.app", "webflow.io", "wixsite.com", "carrd.co", "streamlit.app", "hf.space",
  "itch.io", "blogspot.com", "substack.com", "lovable.app", "bolt.host", "my.canva.site"];
const PATH_HOSTS = { "github.com": 2, "gitee.com": 2, "gitlab.com": 2, "huggingface.co": 3, "mbd.pub": 3, "zhuankuai.com": 3,
  "store.steampowered.com": 2, "coolapk.com": 2, "npmjs.com": 3, "pgyer.com": 1, "minapp.com": 2,
  "chromewebstore.google.com": 3, "chrome.google.com": 4, "microsoftedge.microsoft.com": 4,
  "addons.mozilla.org": 4, "xiaostarfire.com": 4, "xiaostarfire.cn": 4,
  "producthunt.com": 2, "www.producthunt.com": 2 };
// 应用商店：从网址里取产品编号；取不到就退回完整网址，宁可漏判重复也不误伤。
const APPLE = { key: "apps.apple.com", id: (u) => u.pathname.match(/\/app\/(?:[^/]+\/)?id(\d+)/iu)?.[1] };
const queryId = (key, name) => ({ key, id: (u) => u.searchParams.get(name) });
const STORE_HOSTS = {
  "apps.apple.com": APPLE, "itunes.apple.com": APPLE,
  "play.google.com": queryId("play.google.com", "id"),
  "appgallery.huawei.com": queryId("appgallery.huawei.com", "id"),
  "marketplace.visualstudio.com": queryId("marketplace.visualstudio.com", "itemName"),
  "skillpay.alipay.com": queryId("skillpay.alipay.com", "productId"),
  "apps.microsoft.com": { key: "apps.microsoft.com", id: (u) => u.pathname.match(/\/detail\/(?:[^/]+\/)?([a-z0-9]{12})(?:\/|$)/iu)?.[1] }
};

export function siteKey(url) {
  let u;
  try { u = new URL(String(url)); } catch { return ""; }
  const host = u.hostname.toLowerCase().replace(/^www\./u, "").replace(/\.$/u, "");
  if (!host) return "";
  const store = Object.hasOwn(STORE_HOSTS, host) ? STORE_HOSTS[host] : null;
  if (store) {
    const id = store.id(u);
    return id ? store.key + "/" + id.toLowerCase() : normalizeUrl(u.href);
  }
  const depth = PATH_HOSTS[host] ?? PATH_HOSTS[u.hostname.toLowerCase()];
  if (depth) {
    const segs = u.pathname.toLowerCase().split("/").filter(Boolean).slice(0, depth);
    return [host, ...segs].join("/");
  }
  for (const shared of SHARED_HOSTS) {
    if (host === shared) return host;
    if (host.endsWith("." + shared)) {
      const sub = host.slice(0, -shared.length - 1).split(".").pop();
      return sub + "." + shared;
    }
  }
  if (/^[\d.]+$/u.test(host) || host.includes(":")) return host;
  const parts = host.split(".");
  const tail2 = parts.slice(-2).join(".");
  return parts.slice(MULTI_SUFFIX.has(tail2) ? -3 : -2).join(".");
}

// 站点键里真正由提交者取名的那一段（主域名去掉后缀；托管平台取子域）
function brandLabel(url) {
  const key = siteKey(url);
  if (!key) return "";
  const host = key.split("/")[0];
  const shared = SHARED_HOSTS.find((h) => host.endsWith("." + h));
  if (shared) return host.slice(0, -shared.length - 1);
  if (key.includes("/")) return "";
  const parts = host.split(".");
  return parts.slice(0, MULTI_SUFFIX.has(parts.slice(-2).join(".")) ? -2 : -1).join(".");
}

// 蹭热门模型/产品名的域名：nanobanana2.love、flux3maxai.com、seedance2.love、claudetokenizer.online……
const HOT_WORD_RE = /nano-?banana|seedance|seedream|kling|hailuo|minimax|midjourney|deepseek|qwen|claude|gemini|grok|chatgpt|openai|sora-?\d|sora(ai|video|gen)|veo-?\d|veo(ai|video|gen)|flux-?\d|flux(ai|max|pro|klein|dev|gen)|wan-?\d|wan(ai|video|gen)|gpt-?\d|gpt(image|gif|img|video|gen)|h\d+max|grow-?a-?garden|gta-?\d|gta(cheat|6)/u;
// 攻略 / wiki / 非官方粉丝站：不是独立开发者产品
const GUIDE_RE = /wiki|guide|walkthrough|cheats?\b|cheat|tier-?list|攻略|非官方|unofficial|fandom/iu;

export const RISK_TEXT = {
  "hot-word-domain": "域名蹭热门模型/产品名",
  "wiki-guide": "攻略 / wiki / 非官方站"
};

export function assessRisk(value) {
  const flags = [];
  if (!value || typeof value !== "object") return flags;
  const label = brandLabel(value.url);
  if (label && HOT_WORD_RE.test(label.replace(/[^a-z0-9-]/gu, ""))) flags.push("hot-word-domain");
  let path = "";
  try { path = new URL(String(value.url)).pathname.toLowerCase(); } catch { /* ignore */ }
  if (GUIDE_RE.test(siteKey(value.url)) || GUIDE_RE.test(path) || GUIDE_RE.test(String(value.name || ""))
    || /攻略|非官方|unofficial/iu.test(String(value.description || ""))) flags.push("wiki-guide");
  return flags;
}

// 开发者名归一：大小写、空白、常见标点不敏感
export function makerKey(maker) {
  return String(maker || "").normalize("NFKC").toLowerCase().replace(/[\s·.,，。_\-()（）]+/gu, "");
}