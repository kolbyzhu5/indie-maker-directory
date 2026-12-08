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
//
// 用法：npm run align                     全量推平
//       npm run align -- --only=p         只推平某个目录（受写入配额限制时分片跑）
//       npm run align -- --only=.         只推平根目录 html
//   只处理 *.html，不触碰 SSG 占位注释，不改动任何结构化数据 / canonical / sitemap。

import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderHeaderNav, navLocale, currentNavId, navHref, NAV_ITEMS } from "./nav-items.mjs";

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
// 英文页的语言胶囊是逐页对应的中文 URL，必须保留，不能一律写成 "/"。
const LANG_HREF = /<a[^>]*href="([^"]+)"[^>]*hreflang="zh-CN"[^>]*>中文<\/a>/;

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

  // 顶栏：用单一定义源重建；旧语言 href 从旧块里捞出来沿用。
  let nav = 0;
  const m = s.match(NAV_BLOCK);
  if (m) {
    const langHref = m[0].match(LANG_HREF)?.[1] || null;
    const fresh = renderHeaderNav(locale, rel, langHref);
    if (m[0] !== fresh) {
      s = s.replace(NAV_BLOCK, () => fresh);
      nav++;
    }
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
  const counters = { changed: 0, skipped: 0, fonts: 0, nav: 0, crumb: 0, support: 0 };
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
  console.log(`  面包屑补栏目层   ${counters.crumb}`);
  console.log(`  页脚补支持本站   ${counters.support}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
