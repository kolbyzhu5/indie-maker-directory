// align-generated.mjs — 把「首页 discover 视觉体系 + 跨页导航」推平到全部已生成静态页
//
// 背景：build.mjs / en-pages.mjs 的模板已经更新，但仓库里还有 15000+ 个历史生成的
// HTML。本地全量构建在受限环境下跑不动，所以用这个幂等脚本直接对齐已生成页，
// 保证「本地看到的」和「CI 构建出来的」完全一致。
//
// 五件事（全部幂等，可重复运行）：
//   1. 删除 Google Fonts 三行 preconnect/css2（国内不可达，且字体已换系统栈）
//   2. 用 scripts/nav-items.mjs 的单一定义源重建全站顶栏：
//      四个真实栏目 URL + 薄荷收录按钮 + 语言切换 + 窄屏横滑条；
//      aria-current 按文件路径前缀在生成期判定，不依赖运行时 JS
//   3. 中文栏目页面包屑补一层栏目层级（分类/榜单/专题）
//   4. 中文页页脚补「支持本站」
//   5. dist/ 镜像一并推平：路径先剥掉 dist/ 前缀，保证与根目录页面拿到相同高亮态
//   6. LOGO 统一为 scripts/brand.mjs 的单一图形；语言胶囊改为逐页对应的另一语言 URL
//   7. 二级页内联 i18n：英文界面下跳对应英文页，或至少把顶栏 href 切到英文路由
//
// 用法：npm run align                     全量推平
//       npm run align -- --only=p         只推平某个目录（受写入配额限制时分片跑）
//       npm run align -- --only=.         只推平根目录 html
//   只处理 *.html，不触碰 SSG 占位注释，不改动任何结构化数据 / canonical / sitemap。

import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderHeaderNav, navLocale, currentNavId, navHref, langHrefFromHtml, normalizeLangHref, NAV_ITEMS } from "./nav-items.mjs";
import { BRAND_MARK, BRAND_SEAL_RE, INLINE_BRAND_MARK } from "./brand.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = new Set(["node_modules", ".git", ".edgeone", ".github", "docs", "data", "scripts", "tests", "assets", "edge-functions"]);
const CONCURRENCY = 32;

// ── 1. Google Fonts（三行固定形态，逐行删，容错单独残留）─────────────
const FONT_LINES = /^[ \t]*<link (?:rel="preconnect" href="https:\/\/fonts\.(?:googleapis|gstatic)\.com"(?: crossorigin)?|href="https:\/\/fonts\.googleapis\.com\/css2[^"]*" rel="stylesheet")>[ \t]*\r?\n/gm;

// ── 2. 顶栏：整段替换历史 top-nav（含可选的紧邻 utility）──────────────
// 首页用 .mainnav.discover-nav，不匹配此正则，由 index.html / en/index.html 自行维护。
// 末尾的 nav-strip 用 * 收干净：renderHeaderNav() 本身就含横滑条，
// 若只替换 nav + utility，每跑一次就会多出一条 nav-strip（曾实测重复累加）。
const NAV_BLOCK = /<nav class="top-nav"[^>]*>[\s\S]*?<\/nav>(?:\s*<div class="utility">[\s\S]*?<\/div>)?(?:\s*<nav class="nav-strip"[^>]*>[\s\S]*?<\/nav>)*/;
// 语言胶囊：两个方向都从 head 的 <link rel="alternate"> 解析逐页对应 URL。
// 目标文件不存在的（如 /github/repo/* 没有英文版）退回另一语言首页，避免造死链。
const existsCache = new Map();
function alternateExists(href) {
  if (existsCache.has(href)) return existsCache.get(href);
  const u = href.split(/[?#]/)[0];
  const file = path.join(ROOT, u.endsWith("/") ? `${u.slice(1)}index.html` : u.slice(1));
  const ok = existsSync(file);
  existsCache.set(href, ok);
  return ok;
}
function safeLangHref(html, locale) {
  const href = langHrefFromHtml(html, locale);
  return alternateExists(href) ? href : normalizeLangHref(locale, null);
}

// ── 3. 面包屑栏目层级：只认「首页 › current」这种扁平形态，详情页不误伤 ──
const FLAT_CRUMB = /(<nav class="breadcrumb"[^>]*>\s*<a href="\/"[^>]*>首页<\/a><span class="sep">›<\/span>)(<span class="current")/;
function crumbInsert(rel, locale) {
  if (locale === "en") return ""; // 英文页面包屑结构不同，保持原状
  const item = NAV_ITEMS.find((i) => i.id === currentNavId(rel));
  if (!item) return "";
  const href = navHref(item, "zh");
  // rel 无前导斜杠、href 有前导斜杠，必须归一化后再比；
  // 否则 best/index.html 会被误判成子页，补出「首页 › 榜单 › 榜单」重复层。
  const r = rel.startsWith("/") ? rel : `/${rel}`;
  if (r === href || r === `${href}index.html`) return ""; // 总览页不再给自己加父级
  return `<a href="${href}" data-i18n="${item.i18n}">${item.zh}</a><span class="sep">›</span>`;
}

// ── 7. 二级页内联 i18n：英文界面不再出现「英文文案 + 中文导航 href」──────
// 旧脚本只按 localStorage 翻 data-i18n 文案，不改任何 href；英文偏好用户落到中文页时
// 点「Categories」却进 /c/。优先整页跳到 head 里声明的英文对应页；没有对应页的
// （如 /github/repo/*）再退一步，只把顶栏链接换成英文路由。
const EN_REDIRECT_OLD = '  if (getCurrentLocale() === "en" && enRedirect) { location.replace(enRedirect); }';
const EN_REDIRECT_NEW = `  const redirectEnglish = () => {
    if (getCurrentLocale() !== "en") return;
    const altEn = document.querySelector('link[rel="alternate"][hreflang="en"]');
    if (altEn) {
      const target = new URL(altEn.getAttribute("href"), location.href);
      // 英文页自身的 hreflang="en" 是自引用，必须排除，否则会无限重载。
      if (target.pathname !== location.pathname) { location.replace(target.pathname + target.search + location.hash); return; }
    }
    if (enRedirect) location.replace(enRedirect);
  };
  redirectEnglish();`;
const IP_OLD = "if (loc && loc !== getCurrentLocale()) { setLocale(loc); applyInnerI18n(); }";
const IP_NEW = "if (loc && loc !== getCurrentLocale()) { setLocale(loc); applyInnerI18n(); redirectEnglish(); }";
const LANG_CLICK_OLD = "  redirectEnglish();\n  const applyInnerI18n = () => {";
const LANG_CLICK_NEW = `  redirectEnglish();
  // 手动点语言胶囊 = 明确选择，写进 localStorage，压过下一页的自动英文跳转，
  // 否则「英文页 → 点中文 → 中文页又自动弹回英文」会来回打转。
  // 脚本在 <head> 里执行，body 还没解析，必须用 document 上的事件委托。
  document.addEventListener("click", (ev) => {
    const a = ev.target.closest?.("a.detail-lang");
    if (!a) return;
    try { localStorage.setItem("imd.locale", a.getAttribute("hreflang") === "zh-CN" ? "zh" : "en"); } catch {}
  });
  const applyInnerI18n = () => {`;
// 上一版推平用的是「直接查 DOM 绑事件」，在 <head> 里查不到 body 元素；升级为事件委托。
const LANG_DELEGATE_OLD = `  document.querySelectorAll("a.detail-lang").forEach((a) => {
    a.addEventListener("click", () => {
      try { localStorage.setItem("imd.locale", a.getAttribute("hreflang") === "zh-CN" ? "zh" : "en"); } catch {}
    });
  });`;
const LANG_DELEGATE_NEW = `  document.addEventListener("click", (ev) => {
    const a = ev.target.closest?.("a.detail-lang");
    if (!a) return;
    try { localStorage.setItem("imd.locale", a.getAttribute("hreflang") === "zh-CN" ? "zh" : "en"); } catch {}
  });`;
const INNER_RETURN_OLD = "    if (zh) return;";
const INNER_RETURN_NEW = `    if (zh) return;
    const EN_HREFS = { "/c/": "/en/c/", "/best/": "/en/best/", "/topic/pdf.html": "/en/topic/pdf.html", "/weekly.html": "/en/weekly.html", "/submit.html": "/submit.html?lang=en" };
    document.querySelectorAll(".site-header a[href]").forEach((a) => {
      const u = a.getAttribute("href").split("?")[0];
      if (EN_HREFS[u]) a.setAttribute("href", EN_HREFS[u]);
    });`;

// ── 4. 中文页页脚补「支持本站」────────────────────────────────────────
const SUPPORT_LINK = ' · <a href="/about.html#support" data-i18n="footerSupport">支持本站</a></p>';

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

/** 站点根相对路径；dist 镜像剥掉前缀，让镜像页拿到与源页相同的高亮判定。 */
function sitePath(file) {
  let rel = "/" + path.relative(ROOT, file).split(path.sep).join("/");
  if (rel.startsWith("/dist/")) rel = rel.slice(5);
  // 去掉 "index.html" 后 rel 已是 "/best/"（含尾斜杠），不能再补一个 "/"，
  // 否则会变成 "/best//"，总览页被误判成子页并补出重复面包屑层。
  if (rel.endsWith("/index.html")) rel = rel.slice(0, -10);
  return rel;
}

async function align(file, counters) {
  const before = await readFile(file, "utf8");
  const rel = sitePath(file);
  const locale = navLocale(rel);
  let s = before;

  const fonts = (s.match(FONT_LINES) || []).length;
  if (fonts) s = s.replace(FONT_LINES, "");

  // 顶栏：用单一定义源重建；语言胶囊按 head 的 alternate 逐页对应。
  let nav = 0;
  const m = s.match(NAV_BLOCK);
  if (m) {
    const fresh = renderHeaderNav(locale, rel, safeLangHref(s, locale));
    if (m[0] !== fresh) {
      s = s.replace(NAV_BLOCK, () => fresh);
      nav++;
    }
  }

  // Secondary pages reuse the homepage drawing without embedding it on every page.
  let brand = 0;
  if (BRAND_SEAL_RE.test(s)) {
    s = s.replace(BRAND_SEAL_RE, () => { brand++; return BRAND_MARK; });
  } else if (m && s.includes(INLINE_BRAND_MARK)) {
    s = s.replace(INLINE_BRAND_MARK, () => { brand++; return BRAND_MARK; });
  }

  // 内联 i18n：定点替换，全部幂等（新串里不再含旧串）。
  let inner = 0;
  if (s.includes(EN_REDIRECT_OLD)) {
    s = s.replace(EN_REDIRECT_OLD, () => EN_REDIRECT_NEW);
    s = s.replace(IP_OLD, () => IP_NEW);
    s = s.replace(INNER_RETURN_OLD, () => INNER_RETURN_NEW);
    inner++;
  }
  if (s.includes(LANG_CLICK_OLD)) {
    s = s.replace(LANG_CLICK_OLD, () => LANG_CLICK_NEW);
    inner++;
  }
  if (s.includes(LANG_DELEGATE_OLD)) {
    s = s.replace(LANG_DELEGATE_OLD, () => LANG_DELEGATE_NEW);
    inner++;
  }

  // 面包屑补层（必须在顶栏替换之后，互不影响）
  let crumb = 0;
  const insert = crumbInsert(rel, locale);
  if (insert) {
    s = s.replace(FLAT_CRUMB, (all, head, tail) => { crumb++; return head + insert + tail; });
  }

  // 只改中文页脚：必须同时含 data-i18n 与中文链接文案，排除英文页。
  let support = 0;
  if (!s.includes('data-i18n="footerSupport"')) {
    s = s.replace(/^([ \t]*<p class="footer-links">[^\n]*)<\/p>/gm, (mm, inner) => {
      if (!/data-i18n="aboutLink"|data-i18n="privacyLink"/.test(inner)) return mm;
      support++;
      return inner + SUPPORT_LINK;
    });
  }

  if (s === before) { counters.skipped++; return; }
  await writeFile(file, s, "utf8");
  counters.changed++;
  if (fonts) counters.fonts += fonts;
  counters.nav += nav;
  counters.brand += brand;
  counters.inner += inner;
  counters.crumb += crumb;
  counters.support += support;
}

async function main() {
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7) || null;
  let files;
  if (only === ".") {
    files = (await readdir(ROOT, { withFileTypes: true }))
      .filter((e) => e.isFile() && e.name.endsWith(".html"))
      .map((e) => path.join(ROOT, e.name));
  } else {
    files = await collect(only ? path.join(ROOT, only) : ROOT, []);
  }
  if (only) console.log(`分片模式：--only=${only}`);
  const counters = { changed: 0, skipped: 0, fonts: 0, nav: 0, brand: 0, inner: 0, crumb: 0, support: 0 };
  let cursor = 0;
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    for (;;) {
      const i = cursor++;
      if (i >= files.length) return;
      await align(files[i], counters);
    }
  });
  await Promise.all(workers);
  console.log(`扫描 ${files.length} 个 HTML`);
  console.log(`改写 ${counters.changed} 个，无需改动 ${counters.skipped} 个`);
  console.log(`  删除字体 link 行 ${counters.fonts}`);
  console.log(`  顶栏重建         ${counters.nav}`);
  console.log(`  LOGO 统一图形    ${counters.brand}`);
  console.log(`  内联 i18n 修复   ${counters.inner}`);
  console.log(`  面包屑补栏目层   ${counters.crumb}`);
  console.log(`  页脚补支持本站   ${counters.support}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
