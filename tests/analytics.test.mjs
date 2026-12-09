import test from "node:test";
import assert from "node:assert/strict";
import { aggregateAnalytics, beijingDay, RANGES, TOPIC_RULES } from "../analytics.js";

const NOW = "2026-12-09T00:00:00Z"; // 北京时间 2026-12-09 08:00
const data = (over = {}) => ({
  name: "AI 图片工具", url: "https://example.com/tool", maker: "独立开发者",
  description: "用 AI 自动生成海报图片，支持中文提示词与批量导出",
  categories: ["AI 工具", "图片工具"], status: "online", ...over
});
const item = (over = {}) => ({
  number: 1, title: "[收录申请] AI 图片工具", state: "open", account: "maker-account",
  createdAt: "2026-12-08T03:00:00Z", labels: ["submission"], approved: false, rejected: false,
  url: "https://github.com/kolbyzhu5/indie-maker-directory/issues/1",
  data: data(), parseError: null, ...over
});
const run = (items, over = {}) => aggregateAnalytics(items, { range: "30d", now: NOW, ...over });

test("北京时间跨日归集：UTC 17:00 算次日，趋势补齐零日", () => {
  assert.equal(beijingDay("2026-12-08T15:44:51Z"), "2026-12-08");
  assert.equal(beijingDay("2026-12-08T17:00:00Z"), "2026-12-09");
  assert.equal(beijingDay("not-a-date"), "");
  const a = run([item({ createdAt: "2026-12-08T17:00:00Z" })], { range: "7d" });
  assert.equal(a.meta.from, "2026-12-03");
  assert.equal(a.meta.to, "2026-12-09");
  assert.equal(a.meta.timezone, "Asia/Shanghai (UTC+8)");
  assert.equal(a.daily.length, 7);
  assert.equal(a.daily[6].total, 1);
  assert.equal(a.daily[6].date, "2026-12-09");
  assert.equal(a.daily[5].total, 0);
  assert.equal(a.meta.total, 1);
});

test("区间外的申请不计入，range=all 从最早一天起且趋势有上限", () => {
  const items = [item({ createdAt: "2025-01-01T00:00:00Z" }), item({ number: 2, createdAt: NOW })];
  const seven = run(items, { range: "7d" });
  assert.equal(seven.meta.total, 1);
  assert.equal(seven.recent[0].number, 2);
  const all = run(items, { range: "all" });
  assert.equal(all.meta.total, 2); // 统计区间不因图表上限丢数据
  assert.equal(all.meta.from, "2025-01-01");
  assert.equal(all.daily.length, 366); // 只有趋势桶设 366 天上限
  assert.deepEqual(RANGES, ["7d", "30d", "90d", "all"]);
  const fallback = aggregateAnalytics(items, { range: "hack", now: NOW });
  assert.equal(fallback.meta.range, "30d");
});

test("结果构成、通过率与人数双口径互不混用", () => {
  const a = run([
    item({ number: 1, approved: true }),
    item({ number: 2, rejected: true, account: "maker-account" }),
    item({ number: 3, account: "another-account", data: data({ maker: "独立开发者" }) })
  ]);
  assert.deepEqual(a.outcomes, { approved: 1, rejected: 1, pending: 1 });
  assert.equal(a.kpi.approvalRate, 50); // 1 / (1 + 1)
  assert.equal(a.kpi.reviewed, 2);
  assert.equal(a.kpi.pending, 1);
  assert.equal(a.kpi.accounts, 2); // issue.user.login 去重
  assert.equal(a.kpi.makers, 1);   // 表单 maker 去重
  assert.equal(a.people.accounts, 2);
  assert.equal(a.people.makers, 1);
  assert.equal(a.kpi.avgPerDay, 0.1);
});

test("分类多标签计数、主题词命中与重复提交率", () => {
  const a = run([
    item({ number: 1 }),
    item({ number: 2, data: data({ url: "https://example.com/tool/" }) }), // 与 #1 去重后同产品
    item({ number: 3, data: data({ name: "代码调试助手", description: "接入 API 自动审查代码并给出 debug 建议", url: "https://example.com/code", categories: ["开发工具"] }) })
  ]);
  assert.equal(a.categories.find((c) => c.name === "AI 工具").count, 2);
  assert.equal(a.categories.find((c) => c.name === "开发工具").count, 1);
  assert.ok(a.topics.some((t) => t.name === "AI / 大模型" && t.count >= 2));
  assert.ok(a.topics.some((t) => t.name === "开发 / 代码"));
  assert.equal(a.people.uniqueProducts, 2);
  assert.equal(a.people.repeatSubmissions, 1);
  assert.equal(a.people.repeatRate, 33.3);
  assert.equal(a.statuses[0].name, "online");
  // ASCII 词按单词边界匹配，"email" 不应被 "ai" 命中
  assert.ok(!TOPIC_RULES.find((r) => r.name === "AI / 大模型").terms.includes("email"));
  const onlyEmail = run([item({ data: data({ name: "Email 助手", description: "管理邮件与等待队列的普通工具" }) })]);
  assert.ok(!onlyEmail.topics.some((t) => t.name === "AI / 大模型"));
});

test("无法解析的 Issue 计入申请量，但不进产品特点", () => {
  const a = run([
    item({ number: 1 }),
    item({ number: 2, title: "[收录申请] 手工单", data: null, parseError: "parse" })
  ]);
  assert.equal(a.meta.total, 2);
  assert.equal(a.coverage.parseable, 1);
  assert.equal(a.coverage.unparsable, 1);
  assert.deepEqual(a.topics.find((t) => t.name === "AI / 大模型")?.count, 1);
  assert.equal(a.recent[1].name, "[收录申请] 手工单");
});

test("最近申请按提交时间倒序，最多 10 条且字段裁剪", () => {
  const items = Array.from({ length: 14 }, (_, i) => item({
    number: 100 + i, createdAt: `2026-12-08T0${i % 10}:00:00Z`,
    data: data({ description: "x".repeat(200) })
  }));
  const a = run(items, { range: "all" });
  assert.equal(a.recent.length, 10);
  assert.ok(a.recent[0].description.length <= 120);
  assert.ok(Date.parse(a.recent[0].createdAt) >= Date.parse(a.recent[1].createdAt));
  assert.equal(a.recent[0].outcome, "pending");
});

test("空队列与脏数据不抛错，scan/truncated 元信息透传", () => {
  const a = run([], { scanned: 123, truncated: true });
  assert.equal(a.meta.total, 0);
  assert.equal(a.meta.scanned, 123);
  assert.equal(a.meta.truncated, true);
  assert.equal(a.kpi.approvalRate, 0);
  assert.equal(a.people.repeatRate, 0);
  assert.equal(a.recent.length, 0);
  assert.equal(a.daily.length, 30);
  assert.equal(aggregateAnalytics(null, { now: NOW }).meta.total, 0);
});
