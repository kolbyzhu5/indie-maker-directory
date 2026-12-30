import assert from "node:assert/strict";
import test from "node:test";
import { detectIntent, buildPanel, relatedScenes, composeTaskQuery, novelTaskRefinements, EXAMPLE_QUERIES, MAX_PANEL_ITEMS } from "../intent.js";
import { AI_MAX_QUERY } from "../ai-search-core.js";
import { detectConstraints } from "../search-rank.js";
import { HOT_SCENES } from "../semantic-search.js";

const projects = [
  { name: "0trace", categories: ["AI 工具"] },
  { name: "PDF 转 Word", categories: ["效率 & 办公"] },
  { name: "Notea", categories: ["知识笔记"] }
];
const categories = ["AI 工具", "效率 & 办公", "知识笔记", "图片处理"];
const ctx = { projects, categories, locale: "zh" };
const ctxEn = { ...ctx, locale: "en" };

test("intent router short-circuits in priority order", () => {
  assert.equal(detectIntent("0trace", ctx).intent, "name");
  assert.equal(detectIntent("PDF 转 Word", ctx).confidence, 1);
  assert.equal(detectIntent("not", ctx).intent, "name"); // 明确前缀
  assert.equal(detectIntent("AI 工具", ctx).intent, "category");
  assert.equal(detectIntent("抠图", ctx).intent, "scene");
  assert.equal(detectIntent("remove background", ctxEn).intent, "scene");
  assert.equal(detectIntent("pdf", ctx).intent, "scene"); // SYNONYMS 触发词
});

test("only real task sentences reach AI", () => {
  const cases = [
    "帮我把这几张产品图的背景去掉",
    "我想制作 PPT",
    "How do I convert a video to text",
    "我要处理图片"
  ];
  for (const q of cases) {
    const d = detectIntent(q, ctx);
    assert.equal(d.intent, "task", `${q} → ${d.intent} (${d.confidence})`);
    assert.ok(d.confidence >= 0.65);
  }
  assert.equal(detectIntent("0trace", ctx).intent, "name");
  assert.equal(detectIntent("foobar", ctx).intent, "keyword");
  assert.equal(detectIntent("a", ctx).intent, "keyword");
  assert.equal(detectIntent("", ctx).confidence, 0);
});

test("four starter examples per locale route to AI when typed", () => {
  for (const [locale, examples] of Object.entries(EXAMPLE_QUERIES)) {
    assert.equal(examples.length, 4);
    for (const query of examples) assert.equal(detectIntent(query, { ...ctx, locale }).intent, "task", query);
  }
});

test("composeTaskQuery removes disabled requirements without changing the task", () => {
  assert.equal(composeTaskQuery("把会议录音转成文字稿，最好不用上传", new Set(), new Set(["local"])), "把会议录音转成文字稿");
  assert.equal(composeTaskQuery("找个免费、不用注册的抠图工具", new Set(), new Set(["free", "noLogin"])), "找个抠图工具");
  assert.equal(composeTaskQuery("Find a ＰＤＦ editor, preferably without uploading", new Set(["free"]), new Set(["local"]), "en"), "Find a PDF editor, Free");
  assert.equal(composeTaskQuery("  ", new Set(["free"])), "");
  assert.equal(composeTaskQuery("Free PDF editor", new Set(["free"]), new Set(), "en"), "Free PDF editor");
});

test("explicit requirements fit within the API budget even at the textarea limit", () => {
  const result = composeTaskQuery("🟢".repeat(80), new Set(["mobile", "local"]), new Set(), "en");
  assert.ok(result.length <= AI_MAX_QUERY);
  assert.doesNotMatch(result, /[\uD800-\uDFFF]/u);
  assert.deepEqual(detectConstraints(result), ["local", "mobile"]);
});

test("follow-up choices skip equivalent phrases, active requirements and repeats", () => {
  assert.deepEqual(novelTaskRefinements([" FREE ", "No sign-up", "Offline", " Batch export ", "batch export", "PDF", "Custom templates", "Extra"], "Find a free PDF editor", ["noLogin", "local"]), ["Batch export", "Custom templates"]);
});

test("task explanation reuses the local task label when available", () => {
  assert.equal(detectIntent("我想制作 PPT", ctx).explain, "制作 PPT");
  assert.equal(detectIntent("帮我去掉图片背景", ctx).explain, "图片去背景");
  assert.equal(detectIntent("帮我把这几张产品图的背景去掉", ctx).explain, "帮我把这几张产品图的背景去掉");
  assert.equal(detectIntent("帮我制作 PPT", ctxEn).explain, "Create a presentation");
});

test("empty panel is a mixed flow, not a static scene list", () => {
  const { items } = buildPanel("", ctx);
  assert.ok(items.length > 0 && items.length <= MAX_PANEL_ITEMS);
  assert.ok(items.some((i) => i.kind === "scene"));
  // 自然语言示例取代「最新收录的 3 个产品冒充热门」
  assert.ok(items.some((i) => i.kind === "example"));
  assert.ok(!items.some((i) => i.kind === "name"));
  assert.ok(items.some((i) => i.kind === "category"));
  assert.equal(items[0].group, "tasks");
  assert.equal(new Set(items.map((i) => i.label.toLowerCase())).size, items.length);
});

test("task input gets an understand row first; local input does not", () => {
  const q = "帮我把这几张产品图的背景去掉";
  const { items, intent } = buildPanel(q, ctx);
  assert.equal(intent, "task");
  assert.equal(items[0].kind, "understand");
  assert.equal(items[0].group, "understand");
  assert.ok(items[0].label.length > 0);
  const local = buildPanel("抠图", ctx);
  assert.notEqual(local.items[0]?.kind, "understand");
});

test("panel groups stay in A→B→C→D order, dedupe, and cap at 7", () => {
  const order = ["understand", "open", "tasks", "categories"];
  for (const q of ["抠图", "去背景", "pdf", "0trace", "我想制作 PPT", "AI", "n"]) {
    const { items } = buildPanel(q, ctx);
    assert.ok(items.length <= MAX_PANEL_ITEMS, q);
    assert.equal(new Set(items.map((i) => i.label.toLowerCase().normalize("NFKC"))).size, items.length, q);
    const ranks = items.map((i) => order.indexOf(i.group));
    assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), q);
  }
});

test("product names win over scene words with the same label", () => {
  const clash = { ...ctx, projects: [{ name: "抠图去背景", categories: ["图片处理"] }] };
  const { items } = buildPanel("抠图", clash);
  const first = items.find((i) => i.label === "抠图去背景");
  assert.equal(first.kind, "name");
});

test("relatedScenes prefers synonym co-occurrence over the fixed list", () => {
  const hits = relatedScenes("抠图", "zh", 3);
  assert.ok(hits.length > 0 && hits.length <= 3);
  assert.ok(hits.every((h) => h.kind === "scene" && h.group === "tasks"));
  assert.ok(hits.every((h) => h.label !== "抠图去背景"));
  const zhTop = HOT_SCENES.zh[0].label;
  assert.equal(relatedScenes("", "zh", 1)[0]?.label === undefined || relatedScenes("", "zh", 1)[0]?.group, "tasks");
  assert.equal(typeof zhTop, "string");
});

test("panel works with empty data without throwing", () => {
  for (const q of ["", "抠图", "我想制作 PPT"]) {
    const { items, intent } = buildPanel(q, { locale: "en" });
    assert.ok(["name", "category", "scene", "task", "keyword"].includes(intent));
    assert.ok(Array.isArray(items));
  }
});
