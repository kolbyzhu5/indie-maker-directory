// Navigation acceptance: check the source tree locally or the final dist/ in CI.
// npm run check:nav             → generated source pages, never a stale dist/
// npm run check:nav -- --dist   → final deployment artifact, never source fallback

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { NAV_HREFS_ZH, NAV_HREFS_EN, navItemsFor, navLocale, currentNavId, renderHeaderNav, renderNavStrip, langHrefFromHtml } from "./nav-items.mjs";
import { BRAND_MARK, BRAND_SEAL_RE, INLINE_BRAND_MARK } from "./brand.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_DIRS = new Set(["p", "c", "best", "en", "topic", "weekly", "github", "ph"]);
const CONCURRENCY = 32;
const MAIN_NAV = /<nav class="top-nav"[^>]*>[\s\S]*?<\/nav>/g;
const HOME_NAV = /<nav class="mainnav discover-nav"[^>]*>[\s\S]*?<\/nav>/g;
const MOBILE_NAV = /<nav class="nav-strip"[^>]*>[\s\S]*?<\/nav>/g;
// admin.html 是内部审核后台：没有站内导航、语言胶囊与统一 LOGO，刻意不参与导航门禁。
const NO_NAV = /^\/(?:404\.html|admin\.html|baidu_verify[^/]*\.html)$/;
const NO_BRAND = /^\/(?:admin|baidu_verify[^/]*)\.html$/;
const CANONICAL = /<link\s+rel="canonical"\s+href="([^"]+)"/;
// 只认真正的 href 属性：首页链接带 data-en-href，贪婪的 \bhref= 会误抓到它。
const hrefsOf = (block) => [...block.matchAll(/<a\b[^>]*?\shref="([^"]+)"[^>]*>/g)].map((m) => m[1]);
const fileFor = (url) => url.endsWith("/") ? `${url.slice(1)}index.html` : url.slice(1);

// Include archive/subsection paths that are linked one click past the top bar.
export const REQUIRED_NAV_ROUTES = Object.freeze([...new Set([
  "/", "/en/", ...NAV_HREFS_ZH, ...NAV_HREFS_EN,
  "/weekly/", "/github/weekly/", "/github/skills/", "/ph/rank/", "/ph/community/", "/ph/insights/"
])]);
const REQUIRED = new Map(REQUIRED_NAV_ROUTES.map((route) => [fileFor(route), route]));
// [SEO P1] 站内导航入口仍用 /en/（一跳 301，edgeone.json 维护），但英文首页的
// canonical 必须指向 200 终态 /en/index.html，否则 canonical 与 301 互指。
// 这里只覆盖 canonical 校验期望，不改 REQUIRED_NAV_ROUTES（导航链接口径不动）。
REQUIRED.set("en/index.html", "/en/index.html");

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

export function inspectNavHtml(html, relFile, { hasFile = () => true } = {}) {
  const rel = `/${relFile}`.replace(/\/index\.html$/, "/");
  const locale = navLocale(rel);
  const isHome = rel === "/" || rel === "/en/";
  const issues = [];
  const route = REQUIRED.get(relFile);
  if (route && html.match(CANONICAL)?.[1] !== `https://indiemaker.cn${route}`) {
    issues.push(`入口 canonical 不匹配 ${route}，可能是其他页面副本`);
  }

  // LOGO 唯一性：全站（含 404）都必须是首页同款图形，不能残留 brand-seal。
  // 百度验证页是纯文本，不参与品牌检查。
  if (!NO_BRAND.test(rel)) {
    if (BRAND_SEAL_RE.test(html)) issues.push("仍残留旧 brand-seal LOGO");
    if (!html.includes(BRAND_MARK) && !html.includes(INLINE_BRAND_MARK)) issues.push("缺少统一 brand-mark LOGO");
  }

  if (NO_NAV.test(rel)) return issues;
  const main = [...html.matchAll(isHome ? HOME_NAV : MAIN_NAV)];
  const mobile = [...html.matchAll(MOBILE_NAV)];
  const expected = locale === "en" ? NAV_HREFS_EN : NAV_HREFS_ZH;
  const current = navItemsFor(locale).findIndex((item) => item.id === currentNavId(rel));
  if (main.length !== 1) issues.push(`桌面顶栏应有 1 个，实得 ${main.length}`);
  else checkBlock(main[0][0], expected, current, "桌面顶栏", issues);
  if (mobile.length !== 1) issues.push(`窄屏栏目条应有 1 个，实得 ${mobile.length}`);
  else checkBlock(mobile[0][0], hrefsOf(renderNavStrip(locale, rel)), current, "窄屏栏目条", issues);

  if (!isHome && main.length === 1) {
    const expectedLang = langHrefFromHtml(html, locale);
    const fresh = renderHeaderNav(locale, rel, expectedLang);
    if (!html.includes(fresh)) issues.push("顶栏三段结构与 nav-items.mjs 不一致");
    // 语言切换必须保持当前页上下文，且目标页真实存在（不能一律跳 /en/ 或造死链）。
    const lang = html.match(/<a class="detail-lang" href="([^"]+)"[^>]*hreflang="([^"]+)"/);
    const wantLang = locale === "en" ? "zh-CN" : "en";
    if (!lang) issues.push("缺少语言切换胶囊");
    else {
      if (lang[2] !== wantLang) issues.push(`语言切换 hreflang=${lang[2]} ≠ ${wantLang}`);
      if (lang[1] !== expectedLang) issues.push(`语言切换 href ${lang[1]} ≠ ${expectedLang}`);
      if (!hasFile(lang[1])) issues.push(`语言切换目标不存在：${lang[1]}`);
    }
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
      for (const issue of inspectNavHtml(s, file, { hasFile: (href) => seen.has(fileFor(href.split(/[?#]/)[0])) })) problems.push(`/${file}: ${issue}`);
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
