import test from "node:test";
import assert from "node:assert/strict";
import { pendingCustomProjects } from "../scripts/check-sync-needed.mjs";

// 审核通过后只写 data/custom-projects.json，合入发生在 sync-data.mjs。
// 门禁必须能认出「有新品待合入」，否则上游不变时 sync 被跳过、产品永远不上架。
test("人工收录源有未合入条目时列出待合入名称", () => {
  const data = { projects: [{ url: "https://a.com/", source: "upstream" }] };
  const custom = { projects: [{ name: "HappyWanGen", url: "https://happywangen.com/" }] };
  assert.deepEqual(pendingCustomProjects(data, custom), ["HappyWanGen"]);
});

test("已合入的 custom 条目不再放行", () => {
  const data = { projects: [{ url: "https://happywangen.com/", source: "custom" }] };
  const custom = { projects: [{ name: "HappyWanGen", url: "https://happywangen.com/" }] };
  assert.deepEqual(pendingCustomProjects(data, custom), []);
});

test("custom 与上游重名时按 sync-data 的去重口径视为已合入", () => {
  const data = { projects: [{ url: "https://a.com/", source: "upstream" }] };
  const custom = { projects: [{ name: "重复品", url: "https://a.com/" }] };
  assert.deepEqual(pendingCustomProjects(data, custom), []);
});

test("URL 大小写与首尾空格容错，缺字段不抛错", () => {
  const data = { projects: [{ url: "HTTPS://A.COM/" }] };
  // 尾斜杠按 sync-data 的 toLowerCase() 口径是不同 key，这里只测大小写与空格。
  const custom = { projects: [{ name: "A", url: "  https://a.com/  " }, { name: "无网址" }] };
  assert.deepEqual(pendingCustomProjects(data, custom), []);
  assert.deepEqual(pendingCustomProjects({}, {}), []);
  assert.deepEqual(pendingCustomProjects(null, null), []);
  assert.deepEqual(pendingCustomProjects({ projects: null }, { projects: [{}] }), []);
});

test("多条待合入时全部列出（供诊断日志）", () => {
  const data = { projects: [] };
  const custom = { projects: [{ name: "A", url: "https://a.com" }, { name: "B", url: "https://b.com" }] };
  assert.deepEqual(pendingCustomProjects(data, custom), ["A", "B"]);
});
test("delisted custom entries are pending only while still live as custom", () => {
  const custom = { projects: [{ name: "Spam", url: "https://spam.test/", delisted: true }] };
  assert.deepEqual(pendingCustomProjects({ projects: [{ url: "https://spam.test/", source: "custom" }] }, custom), ["Spam"]);
  assert.deepEqual(pendingCustomProjects({ projects: [] }, custom), []);
  assert.deepEqual(pendingCustomProjects({ projects: [{ url: "https://spam.test/", source: "upstream" }] }, custom), []);
});
