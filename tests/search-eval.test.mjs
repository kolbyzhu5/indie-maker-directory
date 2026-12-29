import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { evaluateLocal, metrics } from "../scripts/eval-search.mjs";

// 搜索质量回归门槛：30 条固定说法跑真实目录数据。
// 2026-12-29 基线：旧逻辑 P@5 55% / Hit@3 63% / 9 条零结果 → 新相关度排序 P@5 91% / Hit@3 100% / 0 条零结果。
// 目录每天在涨，门槛留了余量；跌破说明排序逻辑或词典被改坏了。
test("local relevance ranking stays above the quality bar on the fixed eval set", async () => {
  const projects = JSON.parse(readFileSync(new URL("../data/projects.json", import.meta.url), "utf8")).projects;
  const { queries } = JSON.parse(readFileSync(new URL("./fixtures/search-eval.json", import.meta.url), "utf8"));
  assert.ok(queries.length >= 30);
  const result = await evaluateLocal(projects, queries);
  assert.ok(result.now.p5 >= 0.8, `P@5 ${result.now.p5}`);
  assert.ok(result.now.hit3 >= 0.9, `Hit@3 ${result.now.hit3}`);
  assert.equal(result.zeroNow, 0);
  assert.ok(result.now.mrr > result.before.mrr);
});

test("eval metrics", () => {
  const rel = (id) => id.startsWith("r");
  assert.deepEqual(metrics(["x", "r1", "r2", "x", "x"], rel), { p5: 0.4, hit3: 1, rr: 0.5 });
  assert.deepEqual(metrics([], rel), { p5: 0, hit3: 0, rr: 0 });
});
