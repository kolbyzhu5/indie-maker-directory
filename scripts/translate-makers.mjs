#!/usr/bin/env node
// ── 作者名（maker）英文化 · 增量补充 ────────────────────────────────
// 用途：英文静态页（分类页/榜单页/local-first）里 "By {maker}" 曾直接输出中文作者名。
// 本脚本维护 data/makers-en.json（maker 字符串 → { makerEn }），只补新增的中文 maker：
//   · 已有的映射（含 scripts/gen-makers-en.py 一次性生成的 318 条）一律不重翻。
//   · 新 maker 用 clients5.google.com 机翻（与 translate.mjs 同一引擎）。
//   · 中文原名与 projects.json 一字不动，只改英文展示层。
//   · CI 里 continue-on-error：接口偶发 429/失败时保留已有映射，下次自动补。
// 用法：
//   node scripts/translate-makers.mjs            # 全量（自动跳过已完成）
//   node scripts/translate-makers.mjs --sample 5 # 抽样打印（不写文件）
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SRC = path.join(ROOT, "data", "projects.json");
const OUT = path.join(ROOT, "data", "makers-en.json");

const args = process.argv.slice(2);
const SAMPLE = args.includes("--sample") ? Number(args[args.indexOf("--sample") + 1]) : 0;
const GAP_MS = Number(process.env.T_GAP || 300);
const BATCH_SIZE = Number(process.env.T_BATCH || 15);

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const hasCJK = (s) => /[\u4e00-\u9fff]/.test(s || "");

async function translateBatch(texts) {
  const qs = texts.map((t) => `q=${encodeURIComponent(t)}`).join("&");
  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=zh-CN&tl=en&${qs}`;
  for (let i = 0; i < 3; i++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 12000);
    try {
      const res = await fetch(url, { signal: ac.signal, headers: { "User-Agent": UA } });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) { await sleep(1500 * (i + 1)); continue; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data) || data.length !== texts.length) throw new Error(`条数不匹配 ${data?.length}/${texts.length}`);
      return data.map((item) => (Array.isArray(item) ? item.map((s) => (typeof s === "string" ? s : s?.[0] || "")).join("") : String(item)).trim());
    } catch (e) {
      clearTimeout(timer);
      if (i === 2) return null;
      await sleep(1200 * (i + 1));
    }
  }
}

function looksUntranslated(src, out) {
  const cjk = (s) => ((s == null ? "" : String(s)).match(/[\u4e00-\u9fff]/g) || []).length;
  if (cjk(src) === 0) return false;
  return cjk(out) > Math.max(1, cjk(src) * 0.5);
}

async function main() {
  const data = JSON.parse(await readFile(SRC, "utf8"));
  let cache = {};
  try { cache = JSON.parse(await readFile(OUT, "utf8")); } catch {}

  // 收集所有含中文的 maker（去重），跳过已有有效映射
  const makers = [...new Set(data.projects.map((p) => p.maker).filter((m) => m && hasCJK(m)))];
  const todo = makers.filter((m) => !cache[m]?.makerEn || looksUntranslated(m, cache[m].makerEn));
  console.log(`[translate-makers] 中文 maker ${makers.length}，待补 ${todo.length}`);
  if (!todo.length) { console.log("[translate-makers] 无新增，退出"); return; }

  if (SAMPLE) {
    for (const m of todo.slice(0, SAMPLE)) console.log(`  ${m} => ${cache[m]?.makerEn || "(待翻)"}`);
    return;
  }

  let done = 0, failed = 0;
  const today = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < todo.length; i += BATCH_SIZE) {
    const batch = todo.slice(i, i + BATCH_SIZE);
    const out = await translateBatch(batch);
    if (!out) { failed += batch.length; console.log(`[translate-makers] 批次失败，跳过 ${batch.length} 条`); continue; }
    batch.forEach((m, j) => {
      const en = out[j];
      if (en && !looksUntranslated(m, en)) { cache[m] = { makerEn: en, at: today }; done++; }
      else failed++;
    });
    await sleep(GAP_MS);
  }
  await writeFile(OUT, JSON.stringify(cache, null, 2) + "\n", "utf8");
  console.log(`[translate-makers] 完成：新增 ${done}，失败 ${failed}，映射总数 ${Object.keys(cache).length}`);
}

main().catch((e) => { console.error("[translate-makers] 致命错误", e); process.exit(1); });
