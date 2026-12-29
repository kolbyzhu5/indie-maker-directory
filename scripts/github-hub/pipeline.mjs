// pipeline.mjs — 开源专区定时流水线编排（CI 与本地自动化共用）
//
// fetch → normalize（日更合并 / 周报合成）→ 补缺档案 → render → publish
// 榜单不变也尝试补档；榜单和档案均无更新且已有页面时才跳过渲染。
//
// 用法：
//   node scripts/github-hub/pipeline.mjs --mode=auto      CI 用：本周周报没出就补，否则日更
//   node scripts/github-hub/pipeline.mjs --mode=daily
//   node scripts/github-hub/pipeline.mjs --mode=weekly [--full-check]
//   node scripts/github-hub/pipeline.mjs --mode=daily --force
// 全程只写本地文件，不部署、不 commit/push（提交与部署由 GitHub Actions 负责）。

import { readdir, readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = process.env.INDIEMAKER_SITE || path.resolve(HERE, "../..");
const RAW = path.join(SITE, "data/github-raw");
const STATE = path.join(SITE, "data/github-hub-state.json");
const HOME = path.join(SITE, "github/index.html");
const argv = process.argv.slice(2);
const argMode = argv.includes("--mode=weekly") ? "weekly" : argv.includes("--mode=daily") ? "daily" : "auto";
const force = argv.includes("--force");
const fullCheck = argv.includes("--full-check");

/**
 * CI 自闭环：不依赖本机定时器和星期几，只看「本周（UTC 周一）的周报是否已经存在」。
 * 最新周报日期早于本周一 → 补一期周报；否则走日更。
 * GitHub cron 延迟甚至整天不触发时，后续任意一轮都会自动补上（与 workflow 的 Catch-up 同思路）。
 * UTC 周一 00:13 = 北京周一 08:13，与「每周一 08:00 出周报」的节奏对齐。
 */
async function autoMode() {
  let latest = "";
  try {
    const d = JSON.parse(await readFile(path.join(SITE, "data/github-trending.json"), "utf8"));
    latest = (d.weeks || [])[0]?.date || "";
  } catch {}
  const now = new Date();
  const dow = (now.getUTCDay() + 6) % 7; // 周一 = 0
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - dow))
    .toISOString().slice(0, 10);
  return latest < monday ? "weekly" : "daily";
}

function run(script, args = []) {
  const r = spawnSync(process.execPath, [path.join(HERE, script), ...args], { cwd: SITE, encoding: "utf8" });
  const out = ((r.stdout || "") + (r.stderr || "")).trim();
  if (out) console.log(out.split("\n").filter(Boolean).map((l) => `  ${l}`).join("\n"));
  if (r.status !== 0) throw new Error(`${script} 退出码 ${r.status}`);
}
const exists = async (p) => { try { return (await stat(p)).isFile(); } catch { return false; } };

async function main() {
  const mode = argMode === "auto" ? await autoMode() : argMode;
  if (argMode === "auto") console.log(`[pipeline] auto → ${mode}`);
  console.log(`[pipeline] mode=${mode} force=${force} fullCheck=${fullCheck} site=${SITE}`);
  console.log("— 1/5 采集");
  run("fetch.mjs");

  let files = [];
  try { files = (await readdir(RAW)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort(); } catch {}
  const snap = files.length ? JSON.parse(await readFile(path.join(RAW, files.at(-1)), "utf8")) : null;
  const fingerprint = snap?.fingerprint || createHash("sha256").update(JSON.stringify(snap?.items || [])).digest("hex").slice(0, 16);
  let state = {};
  try { state = JSON.parse(await readFile(STATE, "utf8")); } catch {}
  const outputReady = await exists(HOME);
  const normalize = mode === "weekly" || force || state.fingerprint !== fingerprint || !outputReady;

  if (normalize) {
    console.log(`— 2/5 归一化（${mode === "weekly" ? "合成周报" : "合并当日快照"}）`);
    run("normalize.mjs", mode === "weekly" ? ["--week"] : []);
    // 翻译接口限流不挡榜单；详情页可使用 GitHub 原文。
    try { run("localize.mjs"); } catch (e) { console.log(`  ⚠ 中文定位未补全：${e.message}`); }
  }

  console.log("— 3/5 增量补齐缺失的项目档案");
  try { run("build-dossiers.mjs", ["--auto"]); }
  catch (e) { console.log(`  ⚠ 档案未补齐，下一轮重试：${e.message}`); }
  const dossierData = await readFile(path.join(SITE, "data/github-dossiers.json")).catch(() => null);
  const dossierFingerprint = dossierData ? createHash("sha256").update(dossierData).digest("hex") : null;
  if (!normalize && dossierFingerprint === (state.dossierFingerprint ?? null)) {
    console.log(`[pipeline] 榜单和档案均未变化，跳过渲染/发布`);
    return;
  }

  console.log("— 4/5 渲染专区页面");
  run("render.mjs");
  console.log("— 5/5 本地发布检查");
  run("publish.mjs", fullCheck ? ["--full-check"] : []);

  await writeFile(STATE, JSON.stringify({
    fingerprint, dossierFingerprint, lastRun: new Date().toISOString(), mode,
    renders: (state.renders || 0) + 1, snapshot: files.at(-1) || null
  }, null, 2) + "\n", "utf8");
  console.log(`[pipeline] 完成（指纹 ${fingerprint} · 第 ${(state.renders || 0) + 1} 次渲染）`);
}

main().catch((e) => { console.error("[pipeline] 失败：", e.message || e); process.exitCode = 1; });
