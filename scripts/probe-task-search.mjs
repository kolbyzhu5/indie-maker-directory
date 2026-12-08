#!/usr/bin/env node
// 智谱 task-search 真实调用探针
//
// 用途：在接入 EdgeOne 之前，先用真实模型验证 prompt 的分类效果与延迟。
// 密钥只从环境变量读，绝不打印、绝不写文件。
//
//   set -a; . ./.env; set +a; node scripts/probe-task-search.mjs
//
// prompt 直接从 edge-functions/api/task-search.js 里提取，保证与线上一致，
// 不会出现「脚本测好了、线上 prompt 却是旧的」这种漂移。

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { TASK_LABELS, validTaskResult } from "../task-search.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const endpoint = "https://open.bigmodel.cn/api/paas/v4/chat/completions";

function loadPrompt() {
  const src = readFileSync(join(root, "edge-functions/api/task-search.js"), "utf8");
  const match = src.match(/const prompt = `([\s\S]*?)`;/);
  if (!match) throw new Error("无法从 Edge Function 中提取 prompt，请检查源码结构");
  return match[1].replace("${JSON.stringify(TASK_LABELS)}", JSON.stringify(TASK_LABELS));
}

const cases = [
  { q: "我想做一个 PPT", locale: "zh", expect: "slides" },
  { q: "帮我把这张图的背景去掉", locale: "zh", expect: "image-background" },
  { q: "图片太大了，压缩一下", locale: "zh", expect: "image-compress" },
  { q: "生成一张海报图", locale: "zh", expect: "image-generate" },
  { q: "我想修一下这张照片", locale: "zh", expect: "image-edit" },
  { q: "把这个视频转成文字", locale: "zh", expect: "video-transcribe" },
  { q: "我想写一份简历", locale: "zh", expect: "resume" },
  { q: "怎么把几个 PDF 合并成一个", locale: "zh", expect: "pdf" },
  { q: "推荐一个好用的记账软件", locale: "zh", expect: "other", expectTerms: true },
  { q: "今天天气怎么样", locale: "zh", expect: "other", expectTerms: false },
  { q: "i need to build a slide deck for a pitch", locale: "en", expect: "slides" },
  { q: "remove background from this photo", locale: "en", expect: "image-background" },
  { q: "compress these images before uploading", locale: "en", expect: "image-compress" },
  { q: "transcribe a video into subtitles", locale: "en", expect: "video-transcribe" },
  { q: "help me write a resume", locale: "en", expect: "resume" },
  { q: "what is the capital of France", locale: "en", expect: "other", expectTerms: false }
];

// 探针用自己的宽松超时，目的是测出模型的真实延迟分布。
// 线上 Edge Function 的超时是 3s，若这里经常超过 3s，说明线上必须调整超时策略。
const TIMEOUT_MS = Number(process.env.PROBE_TIMEOUT_MS || 10_000);
const GAP_MS = Number(process.env.PROBE_GAP_MS || 2500);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function callModel(prompt, query, key, attempt = 0) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "glm-4-flash",
        messages: [{ role: "system", content: prompt }, { role: "user", content: query }],
        thinking: { type: "disabled" },
        response_format: { type: "json_object" },
        max_tokens: 128,
        temperature: 0.1,
        stream: false
      })
    });
    const ms = Date.now() - started;
    // 免费额度下 1302（速率限制）很常见，退避后重试，否则测不出真实分类效果
    if (res.status === 429 && attempt < 2) {
      const backoff = attempt === 0 ? 8000 : 20000;
      console.log(`    ⋯ 触发限流，${backoff / 1000}s 后重试（第 ${attempt + 1} 次）`);
      clearTimeout(timer);
      await wait(backoff);
      return callModel(prompt, query, key, attempt + 1);
    }
    if (!res.ok) {
      return { ok: false, status: res.status, ms, error: (await res.text()).slice(0, 160) };
    }
    const payload = await res.json();
    const raw = payload?.choices?.[0]?.message?.content;
    if (typeof raw !== "string") return { ok: false, status: 200, ms, error: "响应里没有 content" };
    const task = validTaskResult(JSON.parse(raw));
    return task ? { ok: true, ms, task } : { ok: false, status: 200, ms, error: `校验未通过: ${raw.slice(0, 120)}` };
  } catch (err) {
    return { ok: false, status: 0, ms: Date.now() - started, error: controller.signal.aborted ? `超时(>${TIMEOUT_MS / 1000}s)` : String(err.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

const key = process.env.ZHIPU_API_KEY;
if (!key || key.trim().length < 8) {
  console.error("缺少 ZHIPU_API_KEY。\n");
  console.error("第一步，写入密钥（终端里不会回显，也不进 shell history）：");
  console.error("  read -rs K; printf 'ZHIPU_API_KEY=%s\\nAI_SEARCH_ENABLED=true\\n' \"$K\" > .env; chmod 600 .env; unset K");
  console.error("");
  console.error("第二步，跑探针：");
  console.error("  npm run probe:ai\n");
  process.exit(2);
}
console.log(`密钥已读取：${key.trim().length} 字符（未回显）`);

const prompt = loadPrompt();
const limit = Number(process.env.PROBE_LIMIT || cases.length);
const runCases = cases.slice(0, Math.min(limit, cases.length));
const timings = [];
let hit = 0;
const failures = [];

for (const [i, item] of runCases.entries()) {
  if (i > 0) await wait(GAP_MS);
  const result = await callModel(prompt, item.q, key.trim());
  if (result.ok) timings.push(result.ms);
  const label = `${String(i + 1).padStart(2, "0")}. ${item.q}`;
  if (!result.ok) {
    failures.push(`${label} → 调用失败 ${result.error}`);
    console.log(`${label}\n    ✗ ${result.error} (${result.ms}ms)`);
    continue;
  }
  const { intent, terms } = result.task;
  const intentOk = intent === item.expect;
  const termsOk = item.expectTerms === undefined ? true : (item.expectTerms ? terms.length > 0 : terms.length === 0);
  if (intentOk && termsOk) hit++; else failures.push(`${label} → 期望 ${item.expect}${item.expectTerms === false ? "/无词" : ""}，实际 ${intent}/${JSON.stringify(terms)}`);
  console.log(`${label}\n    ${intentOk && termsOk ? "✓" : "✗"} intent=${intent} terms=${JSON.stringify(terms)} (${result.ms}ms)`);
}

const pass = Math.round((hit / runCases.length) * 100);
console.log(`\n结果：${hit}/${runCases.length} 通过（${pass}%）`);
if (timings.length) {
  const sorted = [...timings].sort((a, b) => a - b);
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  console.log(`延迟：P50 ${at(0.5)}ms · P95 ${at(0.95)}ms · 最大 ${sorted[sorted.length - 1]}ms（样本 ${sorted.length}）`);
  const over3s = sorted.filter((ms) => ms > 3000).length;
  console.log(`其中超过线上 3s 超时的：${over3s}/${sorted.length}`);
}
if (failures.length) {
  console.log("\n未通过项：");
  for (const f of failures) console.log("  - " + f);
}
process.exit(hit === runCases.length ? 0 : 1);
