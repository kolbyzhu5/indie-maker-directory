// analytics.js — 收录运营看板的聚合纯函数
//
// 唯一数据源：/api/admin 拉回的 submission Issue 队列（已经过 shapeIssue 解析），
// 其中 data 字段来自 submit-fields.js 的 parseIssueBody()，即 IMD-SUBMISSION 结构化块。
// 不落库、不采集访客级身份与设备信息、不调用 AI，也不改任何站内数据。
//
// 口径要点：
//   · 每日按北京时间（UTC+8）的 created_at 归集，不是 UTC，也不是审核时间；
//   · 「人数」有两个不可混用的口径：issue.user.login 去重 = 独立提交账号，
//     申请表单 maker 去重 = 独立开发者；
//   · 产品特点来自 name / description / categories / maker / status，主题词为规则词典命中；
//   · 输出全是纯数据，前端一律用 textContent 渲染，不拼 HTML。

import { normalizeUrl } from "./submit-fields.js";

export const RANGES = ["7d", "30d", "90d", "all"];
const RANGE_DAYS = { "7d": 7, "30d": 30, "90d": 90, all: null };
const DAY_MS = 24 * 60 * 60 * 1000;
const BEIJING_OFFSET = 8 * 60 * 60 * 1000;
const MAX_SERIES = 366;
const TOP_N = 8;
const RECENT_N = 10;

// 主题词典：从 name + description 里命中，每条申请对每个主题最多计一次。
// ASCII 词按单词边界匹配，避免 "ai" 命中 email / wait；中文词直接子串匹配。
export const TOPIC_RULES = [
  { name: "AI / 大模型", terms: ["ai", "gpt", "llm", "claude", "agent", "大模型", "智能", "生成式", "提示词", "模型"] },
  { name: "图像 / 设计", terms: ["图片", "图像", "设计", "海报", "抠图", "插画", "截图", "image", "photo", "design", "logo"] },
  { name: "开发 / 代码", terms: ["代码", "开发", "部署", "开发者", "code", "api", "github", "sdk", "debug", "sql"] },
  { name: "效率 / 自动化", terms: ["效率", "自动", "工作流", "批量", "快捷", "automation", "workflow", "no-code"] },
  { name: "文档 / 写作", terms: ["文档", "写作", "笔记", "翻译", "文案", "pdf", "markdown", "doc"] },
  { name: "音视频", terms: ["视频", "音频", "音乐", "剪辑", "播客", "video", "audio", "music"] },
  { name: "数据 / 分析", terms: ["数据", "分析", "统计", "监控", "报表", "data", "analytics", "dashboard"] },
  { name: "营销 / 增长", terms: ["营销", "增长", "推广", "流量", "广告", "落地页", "seo", "growth"] },
  { name: "浏览器扩展", terms: ["插件", "扩展", "浏览器", "extension", "chrome", "edge"] },
  { name: "教育 / 学习", terms: ["学习", "教育", "课程", "教学", "背单词", "learn", "study"] },
  { name: "开源 / 免费", terms: ["开源", "免费", "open source", "open-source", "free", "self-host"] }
];

const ASCII_TERM = /^[a-z0-9 +#._-]+$/u;

function hit(text, term) {
  if (!ASCII_TERM.test(term)) return text.includes(term);
  // 转义正则元字符，词典里的 no-code / open-source 等按字面量处理。
  const safe = term.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${safe}(?:$|[^a-z0-9])`, "u").test(text);
}

export function beijingDay(value) {
  const ms = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + BEIJING_OFFSET).toISOString().slice(0, 10);
}

function addDays(day, delta) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + delta * DAY_MS).toISOString().slice(0, 10);
}

function dayKeys(from, to) {
  const keys = [];
  for (let d = from; d <= to && keys.length < MAX_SERIES; d = addDays(d, 1)) keys.push(d);
  return keys;
}

function windowOf(range, now, earliest) {
  const to = beijingDay(now);
  const days = RANGE_DAYS[range];
  // from 是真实的统计区间：KPI / 构成 / 明细都按它过滤，不因图表上限丢数据。
  const from = days ? addDays(to, -(days - 1)) : (earliest && earliest < to ? earliest : to);
  // 只有趋势图的日期桶设上限，避免几百个空桶把响应撑大；更早的申请仍计入总数。
  const seriesFrom = from < addDays(to, -(MAX_SERIES - 1)) ? addDays(to, -(MAX_SERIES - 1)) : from;
  return { from, to, keys: dayKeys(seriesFrom, to) };
}

function outcomeOf(item) {
  if (item.approved) return "approved";
  if (item.rejected) return "rejected";
  return "pending";
}

function top(map, limit = TOP_N) {
  return [...map.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"))
    .slice(0, limit);
}

const clean = (v) => typeof v === "string" ? v.trim().toLowerCase() : "";

/**
 * @param {Array} items shapeIssue() 产出的队列条目
 * @param {{range?: string, now?: number|string|Date, scanned?: number, truncated?: boolean}} options
 */
export function aggregateAnalytics(items, options = {}) {
  const list = Array.isArray(items) ? items : [];
  const range = RANGES.includes(options.range) ? options.range : "30d";
  const now = options.now ?? Date.now();
  const nowMs = now instanceof Date ? now.getTime() : (typeof now === "number" ? now : Date.parse(now));
  const reference = Number.isFinite(nowMs) ? nowMs : Date.now();
  const parsed = list.map((item) => ({ item, day: beijingDay(item?.createdAt) })).filter((x) => x.day);
  const earliest = parsed.reduce((min, x) => x.day < min ? x.day : min, beijingDay(reference));
  const { from, to, keys } = windowOf(range, reference, earliest);
  const inRange = parsed.filter((x) => x.day >= from && x.day <= to);

  const dailyMap = new Map(keys.map((k) => [k, { date: k, total: 0, approved: 0, rejected: 0, pending: 0 }]));
  const categories = new Map();
  const topics = new Map();
  const statuses = new Map();
  const accounts = new Set();
  const makers = new Set();
  const urls = new Set();
  let approved = 0;
  let rejected = 0;
  let pending = 0;
  let parseable = 0;

  for (const { item, day } of inRange) {
    const outcome = outcomeOf(item);
    if (outcome === "approved") approved++;
    else if (outcome === "rejected") rejected++;
    else pending++;
    const bucket = dailyMap.get(day);
    if (bucket) { bucket.total++; bucket[outcome]++; }

    const account = clean(item?.account);
    if (account) accounts.add(account);
    const data = item?.data;
    if (!data || typeof data !== "object") continue;
    parseable++;
    const maker = clean(data.maker);
    if (maker) makers.add(maker);
    const url = normalizeUrl(data.url);
    if (url) urls.add(url);
    const status = clean(data.status) || "unknown";
    statuses.set(status, (statuses.get(status) || 0) + 1);
    const cats = Array.isArray(data.categories) ? data.categories : [];
    for (const c of new Set(cats.map((v) => String(v).trim()).filter(Boolean))) {
      categories.set(c, (categories.get(c) || 0) + 1);
    }
    const text = `${String(data.name || "")} ${String(data.description || "")}`.toLowerCase();
    for (const rule of TOPIC_RULES) {
      if (rule.terms.some((term) => hit(text, term))) topics.set(rule.name, (topics.get(rule.name) || 0) + 1);
    }
  }

  const total = inRange.length;
  const reviewed = approved + rejected;
  const repeat = total - urls.size;
  const recent = [...inRange]
    .sort((a, b) => Date.parse(b.item.createdAt) - Date.parse(a.item.createdAt))
    .slice(0, RECENT_N)
    .map(({ item, day }) => ({
      number: item.number,
      name: item.data?.name || item.title || `#${item.number}`,
      maker: item.data?.maker || "—",
      categories: Array.isArray(item.data?.categories) ? item.data.categories.slice(0, 3) : [],
      description: String(item.data?.description || "").slice(0, 120),
      day,
      createdAt: item.createdAt,
      outcome: outcomeOf(item),
      url: item.url || "",
      parseable: Boolean(item.data)
    }));

  return {
    meta: {
      range, from, to, timezone: "Asia/Shanghai (UTC+8)",
      total,
      scanned: Number.isFinite(options.scanned) ? options.scanned : list.length,
      truncated: Boolean(options.truncated),
      generatedAt: new Date(reference).toISOString()
    },
    kpi: {
      applications: total,
      accounts: accounts.size,
      makers: makers.size,
      approvalRate: reviewed ? Math.round(approved / reviewed * 1000) / 10 : 0,
      reviewed,
      pending,
      avgPerDay: keys.length ? Math.round(total / keys.length * 100) / 100 : 0
    },
    daily: keys.map((k) => dailyMap.get(k)),
    outcomes: { approved, rejected, pending },
    categories: top(categories),
    topics: top(topics),
    statuses: top(statuses, 5),
    people: {
      accounts: accounts.size,
      makers: makers.size,
      uniqueProducts: urls.size,
      repeatSubmissions: repeat,
      repeatRate: total ? Math.round(repeat / total * 1000) / 10 : 0
    },
    coverage: { parseable, unparsable: total - parseable },
    recent
  };
}
