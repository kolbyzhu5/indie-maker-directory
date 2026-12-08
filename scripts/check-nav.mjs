// Navigation acceptance: check the source tree locally or the final dist/ in CI.
// npm run check:nav             → generated source pages, never a stale dist/
// npm run check:nav -- --dist   → final deployment artifact, never source fallback

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { NAV_HREFS_ZH, NAV_HREFS_EN, NAV_ITEMS, navLocale, currentNavId, renderHeaderNav, renderNavStrip } from "./nav-items.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_DIRS = new Set(["p", "c", "best", "en", "topic", "weekly", "github"]);
const CONCURRENCY = 32;
const MAIN_NAV = /<nav class="top-nav"[^>]*>[\s\S]*?<\/nav>/g;
const HOME_NAV = /<nav class="mainnav discover-nav"[^>]*>[\s\S]*?<\/nav>/g;
const MOBILE_NAV = /<nav class="nav-strip"[^>]*>[\s\S]*?<\/nav>/g;
const NO_NAV = /^\/(?:404\.html|baidu_verify[^/]*\.html)$/;
const CANONICAL = /<link\s+rel="canonical"\s+href="([^"]+)"/;
const hrefsOf = (block) => [...block.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map((m) => m[1]);
const fileFor = (url) => url.endsWith("/") ? `${url.slice(1)}index.html` : url.slice(1);

// Include archive/subsection paths that are linked one click past the top bar.
export const REQUIRED_NAV_ROUTES = Object.freeze([...new Set([
  "/", "/en/", ...NAV_HREFS_ZH, ...NAV_HREFS_EN,
  "/weekly/", "/github/weekly/", "/github/skills/"
])]);
const REQUIRED = new Map(REQUIRED_NAV_ROUTES.map((route) => [fileFor(route), route]));

async function collect(dir, source, prefix = "", out = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const rel = prefix + entry.name;
    if (entry.isFile() && entry.name.endsWith(".html")) out.push(rel);
    else if (entry.isDirectory() && (!source || prefix || SOURCE_DIRS.has(entry.name))) {
      await collect(path.join(dir, entry.name), source, `${rel}/`, out);
    }
  }
  return out;
}

function checkBlock(block, expected, wantCurrent, label, issues) {
  const actual = hrefsOf(block);
  if (actual.length !== expected.length || actual.some((href, i) => href !== expected[i])) {
    issues.push(`${label}链接 ${actual.join(",")} ≠ ${expected.join(",")}`);
  }
  if (actual.some((href) => href.includes("#"))) issues.push(`${label}仍有 # 锚点`);
  const anchors = [...block.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
  const active = anchors.flatMap((a, i) => /\baria-current="page"/.test(a) ? [i] : []);
  if (wantCurrent < 0 ? active.length > 0 : active.length !== 1 || active[0] !== wantCurrent) {
    issues.push(`${label} aria-current 错误（期望 ${expected[wantCurrent] ?? "无"}）`);
  }
}

export function inspectNavHtml(html, relFile) {
  const rel = `/${relFile}`.replace(/\/index\.html$/, "/");
  const locale = navLocale(rel);
  const isHome = rel === "/" || rel === "/en/";
  const issues = [];
  const route = REQUIRED.get(relFile);
  if (route && html.match(CANONICAL)?.[1] !== `https://indiemaker.cn${route}`) {
    issues.push(`入口 canonical 不匹配 ${route}，可能是其他页面副本`);
  }

  if (NO_NAV.test(rel)) return issues;
  const main = [...html.matchAll(isHome ? HOME_NAV : MAIN_NAV)];
  const mobile = [...html.matchAll(MOBILE_NAV)];
  const expected = locale === "en" ? NAV_HREFS_EN : NAV_HREFS_ZH;
  const current = NAV_ITEMS.findIndex((item) => item.id === currentNavId(rel));
  if (main.length !== 1) issues.push(`桌面顶栏应有 1 个，实得 ${main.length}`);
  else checkBlock(main[0][0], expected, current, "桌面顶栏", issues);
  if (mobile.length !== 1) issues.push(`窄屏栏目条应有 1 个，实得 ${mobile.length}`);
  else checkBlock(mobile[0][0], hrefsOf(renderNavStrip(locale, rel)), current, "窄屏栏目条", issues);

  if (!isHome && main.length === 1) {
    const fresh = renderHeaderNav(locale, rel, html.match(/href="([^"]+)"[^>]*hreflang="zh-CN"[^>]*>中文<\/a>/)?.[1] ?? null);
    if (!html.includes(fresh)) issues.push("顶栏三段结构与 nav-items.mjs 不一致");
  }
  return issues;
}

export async function auditNavigation(dir, { source = false } = {}) {
  const files = await collect(dir, source);
  const seen = new Set(files);
  const problems = [];
  for (const [file, route] of REQUIRED) {
    if (!seen.has(file)) problems.push(`${route}: 缺少入口文件 ${file}`);
  }
  let cursor = 0;
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (cursor < files.length) {
      const file = files[cursor++];
      let s;
      try { s = await readFile(path.join(dir, file), "utf8"); }
      catch (err) { throw new Error(`无法读取导航页面 /${file}: ${err.message}`, { cause: err }); }
      for (const issue of inspectNavHtml(s, file)) problems.push(`/${file}: ${issue}`);
    }
  });
  await Promise.all(workers);
  return { scanned: files.length, problems: problems.sort() };
}

async function main() {
  const args = process.argv.slice(2);
  const dist = args.length === 1 && args[0] === "--dist";
  if (args.length && !dist) throw new Error("用法：npm run check:nav -- [--dist]");
  const { scanned, problems } = await auditNavigation(dist ? path.join(ROOT, "dist") : ROOT, { source: !dist });
  console.log(`导航一致性（${dist ? "dist 部署产物" : "源页面"}）：扫描 ${scanned} 个 HTML，检查 ${REQUIRED.size} 个入口，问题 ${problems.length} 条`);
  for (const problem of problems.slice(0, 12)) console.log(`  ✗ ${problem}`);
  if (problems.length > 12) console.log(`  … 另有 ${problems.length - 12} 条`);
  if (problems.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(`[check:nav] 失败：${error.message}`); process.exitCode = 1; });
}
