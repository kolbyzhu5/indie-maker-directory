// check-nav.mjs — 跨页导航一致性门禁（CI 与本地验收共用）
//
// 方案稿 755524832728446 验收标准 ①②③：顶栏无 # 锚点残留、各页顶栏 DOM 一致、
// aria-current 在 5 类页面判定正确。build 模板、align 推平、CI 三方共用
// scripts/nav-items.mjs，任何一处走偏都会在这里被拦下。
//
// 用法：npm run check:nav（非零退出即视为失败）

import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NAV_ITEMS, NAV_HREFS_ZH, NAV_HREFS_EN, navLocale, currentNavId, renderHeaderNav } from "./nav-items.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = new Set(["node_modules", ".git", ".edgeone", ".github", "docs", "data", "scripts", "tests", "assets", "edge-functions"]);
const CONCURRENCY = 32;
const NAV_BLOCK = /<nav class="top-nav"[^>]*>[\s\S]*?<\/nav>/;
const HOME_NAV = /<nav class="mainnav discover-nav"[^>]*>[\s\S]*?<\/nav>/;
const HREFS = /<a [^>]*href="([^"]+)"/g;

async function collect(dir, out = []) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name.startsWith(".") || SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await collect(full, out);
    else if (e.isFile() && e.name.endsWith(".html")) out.push(full);
  }
  return out;
}

function sitePath(file) {
  let rel = "/" + path.relative(ROOT, file).split(path.sep).join("/");
  if (rel.startsWith("/dist/")) rel = rel.slice(5);
  if (rel.endsWith("/index.html")) rel = rel.slice(0, -10);
  return rel;
}

const hrefsOf = (block) => [...block.matchAll(HREFS)].map((m) => m[1]);
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

async function check(file, bad) {
  const s = await readFile(file, "utf8");
  const rel = sitePath(file);
  const locale = navLocale(rel);
  const expect = locale === "en" ? NAV_HREFS_EN : NAV_HREFS_ZH;
  const nav = s.match(NAV_BLOCK)?.[0] || s.match(HOME_NAV)?.[0] || null;

  if (!nav) {
    // 只有入口类静态页（404、og、验证文件）允许没有导航
    if (!/\/(404|9082|baidu_verify)/.test(rel)) bad.push(`${rel}: 找不到顶栏`);
    return;
  }
  const links = hrefsOf(nav).slice(0, NAV_ITEMS.length);
  if (!eq(links, expect)) bad.push(`${rel}: 栏目链接 ${links.join(",")} ≠ ${expect.join(",")}`);
  if (/#/.test(nav)) bad.push(`${rel}: 顶栏仍有 # 锚点残留`);

  // aria-current 只允许出现在当前栏目那一项上
  const cur = currentNavId(rel);
  const wantCur = cur === null ? -1 : NAV_ITEMS.findIndex((i) => i.id === cur);
  const anchors = [...nav.matchAll(/<a [^>]*>/g)].map((m) => m[0]);
  const marked = anchors.map((a) => /aria-current="page"/.test(a));
  if (marked.filter(Boolean).length > 1 || (wantCur >= 0 && !marked[wantCur]) || (wantCur < 0 && marked.some(Boolean))) {
    bad.push(`${rel}: aria-current 判定错误（期望 ${wantCur < 0 ? "无" : expect[wantCur]}，实得 ${marked.join("/")}）`);
  }

  // 三段结构：nav + utility + nav-strip，缺一即说明推平不完整
  if (s.includes('<nav class="top-nav"')) {
    const fresh = renderHeaderNav(locale, rel, s.match(/href="([^"]+)"[^>]*hreflang="zh-CN"[^>]*>中文<\/a>/)?.[1] || null);
    if (!s.includes(fresh)) bad.push(`${rel}: 顶栏三段结构与 nav-items.mjs 不一致`);
    if (!s.includes('class="nav-strip"')) bad.push(`${rel}: 缺少窄屏横滑栏目条`);
  }
}

async function main() {
  const files = await collect(ROOT);
  const bad = [];
  let cursor = 0;
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    for (;;) {
      const i = cursor++;
      if (i >= files.length) return;
      await check(files[i], bad);
    }
  });
  await Promise.all(workers);

  // 5 个总览页必须真实存在（EdgeOne 对未知路径会返回首页副本 + 200，制造假页）
  for (const p of ["c/index.html", "best/index.html", "en/c/index.html", "en/best/index.html", "en/weekly.html"]) {
    try { if (!(await stat(path.join(ROOT, p))).isFile()) bad.push(`缺总览页 /${p}`); }
    catch { bad.push(`缺总览页 /${p}`); }
  }
  // 顶栏 8 个目标 URL 必须落到真实文件
  for (const u of [...NAV_HREFS_ZH, ...NAV_HREFS_EN]) {
    const rel = u.slice(1).replace(/\/$/, "/index.html");
    try { if (!(await stat(path.join(ROOT, rel))).isFile()) bad.push(`死链 ${u}`); }
    catch { bad.push(`死链 ${u}`); }
  }

  console.log(`导航一致性：扫描 ${files.length} 个 HTML，问题 ${bad.length} 条`);
  for (const b of bad.slice(0, 12)) console.log(`  ✗ ${b}`);
  if (bad.length > 12) console.log(`  … 另有 ${bad.length - 12} 条`);
  if (bad.length) process.exitCode = 1;
}

main().catch((e) => { console.error("[check:nav] 失败：", e); process.exitCode = 1; });
