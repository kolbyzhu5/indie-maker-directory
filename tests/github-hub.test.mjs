import test from "node:test";
import assert from "node:assert/strict";
import { editorialIndex, pitch, themeOf, rangeOf, groupByPeriod, splitInsight, space, item, compositionRows, evergreenStats } from "../scripts/github-hub/view.mjs";

const weeks = [
  { week: "2026-W50", items: [{ repo: "a/x", oneLiner: "一句中文定位" }] },
  { week: "2026-W49", generatedFrom: ["d"], items: [{ repo: "b/y", oneLiner: "机器汇总的中文不算人工" }] }
];

test("中文定位：人工周报优先，其次文案表，最后 GitHub 原文", () => {
  const editorial = editorialIndex(weeks);
  assert.equal(pitch({ repo: "A/X", oneLiner: "Raw english" }, { editorial, raw: true }).text, "一句中文定位");
  assert.equal(editorial.has("b/y"), false, "自动汇总周报不能当人工文案");
  const zh = { "c/z": { zh: "机器翻译", by: "mt" } };
  assert.deepEqual(pitch({ repo: "c/z", oneLiner: "Raw" }, { zh, raw: true }), { text: "机器翻译", lang: "zh", by: "mt" });
  assert.equal(pitch({ repo: "d/w", oneLiner: "Raw" }, { raw: true }).lang, "en");
  assert.equal(pitch({ repo: "d/w", oneLiner: null }), null);
});

test("三个榜单的新增星数时间窗不同，按口径分组且组内降序", () => {
  const { groups, mixed } = groupByPeriod({ items: [
    { repo: "a", period: "monthly", gain: 40000 }, { repo: "b", period: "weekly", gain: 10 },
    { repo: "c", period: "daily", gain: 900 }, { repo: "d", period: "weekly", gain: 300 }
  ] });
  assert.equal(mixed, false);
  assert.deepEqual(groups.map((g) => g.period), ["weekly", "daily", "monthly"]);
  assert.deepEqual(groups[0].items.map((i) => i.repo), ["d", "b"]);
  assert.equal(groupByPeriod({ theme: "周榜 13 + 日榜 / 月榜交叉补充", items: [{ repo: "a", period: "weekly" }] }).mixed, true);
});

test("早期模板误入 theme 的数据源说明不当主题句，但日期区间能取出来", () => {
  const w = { date: "2026-10-19", theme: "统计区间 2026.10.12 – 10.19 · 数据源 GitHub Trending" };
  assert.equal(themeOf(w), null);
  assert.equal(rangeOf(w), "10 月 12 日至 10 月 19 日");
  assert.equal(rangeOf({ date: "2026-12-07", range: "2026.12.01 – 12.07　|　小猪哥 AI" }), "12 月 1 日至 12 月 7 日");
  assert.equal(themeOf({ theme: "AI 从单兵到组队" }), "AI 从单兵到组队");
});

test("洞察拆成小标题与正文；排版补中英文空格", () => {
  assert.deepEqual(splitInsight("调度层赢了模型层。冠军 orca 一周涨星。"), { head: "调度层赢了模型层", body: "冠军 orca 一周涨星。" });
  assert.equal(splitInsight("没有句号的一句话").head, null);
  assert.equal(space("134份DESIGN.md喂给AI"), "134 份 DESIGN.md 喂给 AI");
});

test("日榜与周报同一组件：日榜不出 Prompt，周报出；英文原文标 lang；内容转义", () => {
  const it = { repo: "o/r", period: "weekly", gain: 50, stars: 1000, language: "Go", launch: "🧩 AI Skill · 🔌 MCP", model: "不需要", demoPrompt: "💬 示范 Prompt：试试<b>", scenarios: ["s1"] };
  const full = item(it, { max: 100, p: { text: "定位", lang: "zh" } });
  assert.match(full, /class="gh-item t-weekly" style="--share:50\.0%"/);
  assert.match(full, /class="is-free"|class="gh-copy" data-copy="试试&lt;b&gt;"/);
  assert.match(full, /查看详情/);
  assert.match(full, /AI Skill \/ MCP/);
  assert.match(full, /不需要模型/);
  assert.match(full, /试试&lt;b&gt;/);
  assert.doesNotMatch(full, /💬|示范 Prompt：/);
  const brief = item(it, { depth: "brief", p: { text: "Raw", lang: "en" } });
  assert.doesNotMatch(brief, /gh-prompt|gh-uses|AI Skill/);
  assert.match(brief, /lang="en"/);
  assert.match(item({ ...it, period: "daily" }, {}), /当日新增/);
});

test("成本与形态：形态去 emoji，费用按语义着色，缺字段不计入", () => {
  const w = { items: [
    { launch: "🧩 AI Skill", model: "免费：本地运行" },
    { launch: "🧩 AI Skill", model: "免费：自备 Key" },
    { launch: "💻 桌面客户端", model: "商业：需 Claude" },
    { model: "不需要" }
  ] };
  const { cost, form } = compositionRows(w);
  assert.deepEqual(form, [{ label: "AI Skill", value: 2, color: "#5d7267" }, { label: "桌面客户端", value: 1, color: "#5d7267" }]);
  assert.equal(cost.find((r) => r.label === "免费：本地运行").color, "#145747");
  assert.equal(cost.find((r) => r.label === "商业：需 Claude").color, "#a8470c");
  assert.equal(cost.find((r) => r.label === "不需要").color, "#8a9a92");
});

test("持续上榜：同一期重复只算一次，新面孔只比较本期之前", () => {
  const ws = [
    { week: "2026-W50", items: [{ repo: "A/keep" }, { repo: "A/keep" }, { repo: "B/new" }] },
    { week: "2026-W49", items: [{ repo: "A/keep" }, { repo: "C/old" }] },
    { week: "2026-W48", items: [{ repo: "A/keep" }, { repo: "C/old" }] }
  ];
  const e = evergreenStats(ws[0], ws);
  assert.equal(e.fresh, 1, "B/new 是首次上榜");
  assert.equal(e.total, 2, "同一仓库在本期重复出现只算一个");
  assert.equal(e.weeks, 3);
  assert.deepEqual(e.streak, [{ repo: "a/keep", n: 3 }, { repo: "c/old", n: 2 }]);
  assert.equal(evergreenStats(ws[1], ws).fresh, 0, "历史期不能把后来期次的项目算进已上榜");
});
