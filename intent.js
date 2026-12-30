// ── 搜索意图判别 + 混合下拉（纯前端、零后端、零成本）─────────────────
// 目标：把「用户自己选关键词 / AI」改成「系统判断意图」。
//   name / category / scene / keyword → 本地直接出结果，0 次网络请求
//   task                              → 才调用 glm-4-flash（submitTask）
// 本文件不碰 DOM，只做纯计算；app.js 负责渲染与交互。
//
// 与既有模块的关系：
//   semantic-search.js 提供同义词典 SYNONYMS、HOT_SCENES、expandQuery、suggest
//   task-search.js     提供 localTask / taskLabel（AI 前的本地任务兜底与标签）
import { SYNONYMS, HOT_SCENES, expandQuery, suggest } from "./semantic-search.js";
import { localTask, taskLabel } from "./task-search.js";
import { CONSTRAINTS, CONSTRAINT_KEYS, constraintLabel, detectConstraints } from "./search-rank.js";
import { AI_MAX_QUERY } from "./ai-search-core.js";

export const INTENTS = Object.freeze(["name", "category", "scene", "task", "keyword"]);
export const PANEL_GROUPS = Object.freeze(["understand", "ai", "open", "tasks", "examples", "categories"]);

// 空态「也可以直接说」：示范自然语言说法，点了直接走 AI。编辑维护，不冒充热度数据。
export const EXAMPLE_QUERIES = Object.freeze({
  zh: ["找个免费、不用注册的抠图工具", "把会议录音转成文字稿", "有没有本地离线的 PDF 编辑器", "帮我做一份简历，要能导出 PDF"],
  en: ["Free background remover, no sign-up", "Turn a meeting recording into text", "Offline PDF editor that runs locally", "Make a resume I can export as a PDF"]
});
export const MAX_PANEL_ITEMS = 7;

// Keep the original wording visible, but remove disabled requirements from both search paths.
export function composeTaskQuery(text, added = new Set(), removed = new Set(), locale = "zh") {
  const detected = detectConstraints(text);
  let query = String(text).trim();
  if (removed.size) query = query.normalize("NFKC");
  for (const key of CONSTRAINT_KEYS) {
    if (!removed.has(key)) continue;
    const { source, flags } = CONSTRAINTS[key].ask;
    query = query.replace(new RegExp(`(?:(?:最好|尽量|\\b(?:ideally|preferably)\\b)\\s*)?(?:${source})(?:的)?(?:\\s*、)?`, flags + "g"), "");
  }
  query = query.replace(/([，、,])(?:\s*[，、,])+/g, "$1").replace(/^[\s，、,]+|[\s，、,]+$/g, "").replace(/\s+/g, " ");
  if (!query) return "";
  const separator = locale === "zh" ? "，" : ", ";
  const addedKeys = CONSTRAINT_KEYS.filter((key) => added.has(key) && !removed.has(key));
  const labels = (keys) => keys.map((key) => constraintLabel(key, locale));
  const combined = [query, ...labels(addedKeys.filter((key) => !detected.includes(key)))].join(separator);
  if (combined.length <= AI_MAX_QUERY) return combined;
  // Budget for explicit requirements first: the API must see them even with a full-length task.
  const tail = labels(addedKeys).join(separator);
  const room = AI_MAX_QUERY - (tail ? separator.length + tail.length : 0);
  const cropped = query.slice(0, room).replace(/[\uD800-\uDBFF]$/u, "").replace(/[\s，、,]+$/u, "");
  return [cropped, tail].filter(Boolean).join(separator);
}

export function novelTaskRefinements(suggestions, text, active = []) {
  const current = norm(text);
  const constraints = new Set([...active, ...detectConstraints(text)]);
  const distinct = new Map();
  for (const suggestion of suggestions) {
    const key = norm(suggestion);
    if (!key || current.includes(key) || distinct.has(key)) continue;
    if (detectConstraints(suggestion).some((constraint) => constraints.has(constraint))) continue;
    distinct.set(key, suggestion.trim());
  }
  return [...distinct.values()].slice(0, 2);
}

const norm = (value = "") => String(value).toLowerCase().normalize("NFKC").trim().replace(/\s+/g, " ");

// 需求/动作线索：出现这些词才更像「交代一件事」而不是「报一个名字」
const TASK_CUES = /我想|我要|帮我|需要|怎么|如何|怎样|能不能|可以吗|想做|做个|做一个|生成|制作|处理|转换|转成|去掉|去除|移除|把|将|给|找|推荐|有没有|想要|写一份|做一份|\bi want\b|\bi need\b|\bhelp me\b|\bhow (?:do|can|to)\b|\bmake (?:me|a|an)\b|\bturn\s+.+?\s+into\b|\bcreate\b|\bgenerate\b|\bconvert\b|\bremove\b|\bfind\b|\blooking for\b/iu;

/**
 * 判别输入意图。按优先级短路：name → category → scene → task → keyword。
 * @param {string} query 用户输入
 * @param {object} ctx { projects, categories, locale }
 * @returns {{intent:string, confidence:number, explain:string, value:string, label:string}}
 */
export function detectIntent(query, { projects = [], categories = [], categoryLabels = {}, locale = "zh" } = {}) {
  const value = String(query || "").trim();
  const q = norm(value);
  if (!q) return { intent: "keyword", confidence: 0, explain: "", value, label: "" };

  // 1) 产品名：精确命中优先，其次是明确的前缀（≥2 字，避免单字误判）
  const exact = projects.find((p) => norm(p.name) === q);
  if (exact) return { intent: "name", confidence: 1, explain: exact.name, value, label: exact.name };
  if (q.length >= 2) {
    // 前缀命中要求覆盖产品名足够比例，否则「pdf」「ai」这类通用词会被某个长名字截胡，
    // 反而抢走了同义词表和分类的命中机会。
    const prefixed = projects.find((p) => norm(p.name).startsWith(q) && q.length / norm(p.name).length >= 0.4);
    if (prefixed) return { intent: "name", confidence: 0.85, explain: prefixed.name, value, label: prefixed.name };
  }

  // 2) 分类/标签：精确命中
  const category = categories.find((c) => norm(c) === q || norm(categoryLabels[c] || c) === q);
  if (category) return { intent: "category", confidence: 0.95, explain: category, value, label: category };

  // 3) 场景同义词表：HOT_SCENES 的 q / label，或 SYNONYMS 的触发词
  const scenes = HOT_SCENES[locale] || HOT_SCENES.zh;
  const scene = scenes.find((s) => norm(s.q) === q || norm(s.label) === q);
  if (scene) return { intent: "scene", confidence: 0.9, explain: scene.label, value, label: scene.label };
  if (Object.hasOwn(SYNONYMS, q)) return { intent: "scene", confidence: 0.85, explain: value, value, label: value };

  // 4) 任务句：线索命中 + 长度/词数加成；置信度不足则退回本地 keyword
  const tokens = q.split(" ").filter(Boolean);
  let score = 0.4;
  if (TASK_CUES.test(q)) score += 0.28;
  if (q.length >= 8) score += 0.14;
  if (tokens.length >= 3) score += 0.1;
  if (detectConstraints(q).length && (tokens.length >= 4 || /[，,、]/.test(q))) score += 0.12;
  if (/[?？。、]/.test(q)) score += 0.06;
  if (tokens.length <= 1 && /^[a-z0-9._-]+$/.test(q)) score -= 0.3; // 单个英文词更像名字/关键词
  const confidence = Math.max(0, Math.min(1, Math.round(score * 100) / 100));
  if (confidence >= 0.65) {
    const label = taskLabel(localTask(value).intent, locale);
    return { intent: "task", confidence, explain: label || value, value, label: label };
  }
  return { intent: "keyword", confidence, explain: value, value, label: "" };
}

/** 基于同义词组的共现，给输入找相关任务建议（零成本、可解释）。 */
export function relatedScenes(query, locale = "zh", limit = 3) {
  const scenes = HOT_SCENES[locale] || HOT_SCENES.zh;
  const q = norm(query);
  const words = new Set((expandQuery(q, locale) || []).flat().map(norm));
  const scored = scenes.map((s) => {
    const overlap = (expandQuery(s.q, locale) || []).flat().filter((w) => words.has(norm(w))).length;
    return { ...s, overlap, same: norm(s.q) === q || norm(s.label) === q };
  }).filter((s) => !s.same).sort((a, b) => b.overlap - a.overlap);
  return scored.filter((s) => s.overlap > 0).concat(scored.filter((s) => !s.overlap)).slice(0, limit)
    .map((s) => ({ kind: "scene", group: "tasks", label: s.label, value: s.q, hint: "" }));
}

/**
 * 构建混合下拉条目（扁平数组 + group 字段，天然支持方向键跨组连续）。
 * 分组顺序：understand → open → tasks → categories；总数 ≤ 7，label 归一化去重。
 * @returns {{items:object[], intent:string, confidence:number, explain:string}}
 */
export function buildPanel(query, { projects = [], categories = [], categoryLabels = {}, locale = "zh", detection = null } = {}) {
  const value = String(query || "").trim();
  const d = detection || detectIntent(value, { projects, categories, categoryLabels, locale });
  const catLabel = (c) => categoryLabels[c] || c;
  const scenes = HOT_SCENES[locale] || HOT_SCENES.zh;
  const items = [];
  const seen = new Set();
  const push = (item) => {
    const key = norm(item.label);
    if (!key || seen.has(key) || items.length >= MAX_PANEL_ITEMS) return;
    seen.add(key);
    items.push(item);
  };

  // 空态：常用任务 + 自然语言示例 + 分类入口。
  // 旧版在这里放「最新收录的 3 个产品」并标成热门，名不副实，已去掉。
  if (!value) {
    scenes.slice(0, 3).forEach((s) => push({ kind: "scene", group: "tasks", label: s.label, value: s.q, hint: "hot" }));
    (EXAMPLE_QUERIES[locale] || EXAMPLE_QUERIES.zh).slice(0, 2)
      .forEach((q) => push({ kind: "example", group: "examples", label: q, value: q, hint: "" }));
    categories.slice(0, 2).forEach((c) => push({ kind: "category", group: "categories", label: catLabel(c), value: c, hint: "" }));
    const emptyOrder = ["tasks", "examples", "categories"];
    items.sort((a, b) => emptyOrder.indexOf(a.group) - emptyOrder.indexOf(b.group));
    return { items, intent: d.intent, confidence: d.confidence, explain: d.explain };
  }

  // A 理解：只有任务句才有。点它不改变输入，交给「改一下」处理。
  if (d.intent === "task") {
    push({ kind: "understand", group: "understand", label: d.explain || value, value, hint: "" });
  }

  // B 直接打开：产品名联想（优先于场景词）
  const names = suggest(value, projects, 4);
  names.forEach((name) => {
    const p = projects.find((x) => x.name === name);
    push({ kind: "name", group: "open", label: name, value: name, hint: p?.categories?.[0] || "" });
  });
  if (d.intent === "category") {
    const key = categories.find((c) => norm(c) === norm(d.explain) || norm(catLabel(c)) === norm(d.explain));
    push({ kind: "category", group: "open", label: key ? catLabel(key) : d.explain, value: key || d.explain, hint: "" });
  }

  // C 相关任务：同义/共现词表
  relatedScenes(value, locale, 3).forEach(push);

  // D 分类入口
  const catHits = categories.filter((c) => norm(c).includes(norm(value)) || norm(value).includes(norm(c)) || norm(catLabel(c)).includes(norm(value))).slice(0, 2);
  catHits.forEach((c) => push({ kind: "category", group: "categories", label: catLabel(c), value: c, hint: "" }));

  // 保留分组顺序（push 已按 A→B→C→D，这里只是防御式排序）
  items.sort((a, b) => PANEL_GROUPS.indexOf(a.group) - PANEL_GROUPS.indexOf(b.group));
  return { items, intent: d.intent, confidence: d.confidence, explain: d.explain };
}
