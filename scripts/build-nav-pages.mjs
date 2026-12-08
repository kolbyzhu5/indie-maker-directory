// build-nav-pages.mjs — 生成跨页导航需要的栏目总览页（幂等）
//
// 方案稿 755524832728446 指出：四个栏目里「分类 / 榜单」已有子页但没有总览页，
// 顶栏若指向不存在的 URL 会被 EdgeOne 的软 404 兜底成「首页副本 + 200」，
// 既造死链又污染索引。本脚本补齐总览页，中文 2 页 + 英文 3 页：
//   /c/index.html        /best/index.html
//   /en/c/index.html     /en/best/index.html     /en/weekly.html
//
// 顶栏、当前态高亮、横滑条全部走 scripts/nav-items.mjs 的单一定义源，
// 与 align-generated.mjs 推平出来的 15k 个页面保持字节一致。
//
// 用法：npm run nav:pages（本地与 CI build 之后都要跑一次）

import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderHeaderNav } from "./nav-items.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://indiemaker.cn";

const RANKINGS = [
  ["best-ai-tools", "AI 工具精选", "Best AI Tools"],
  ["best-browser-extensions", "浏览器扩展精选", "Best Browser Extensions"],
  ["best-dev-tools", "开发者工具精选", "Best Dev Tools"],
  ["best-free-tools", "免费工具精选", "Best Free Tools"],
  ["best-indie-games", "独立游戏精选", "Best Indie Games"],
  ["best-productivity-tools", "效率工具精选", "Best Productivity Tools"]
];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const h1Of = async (f) => {
  const s = await readFile(path.join(ROOT, f), "utf8");
  return (s.match(/<h1[^>]*>([^<]+)/) || [])[1]?.trim() || f;
};
const countOf = async (f) => {
  const s = await readFile(path.join(ROOT, f), "utf8");
  return Number((s.match(/（(\d+) 个）/) || [])[1] || 0);
};

function page({ lang, title, desc, canonical, altHref, altLang, crumb, path: navPath, langHref, h1, lead, cards, collectionName, summary = null }) {
  const en = lang === "en";
  const brand = en
    ? `<a class="brand" href="/en/" aria-label="Indie Maker home"><span class="brand-seal">AI</span><span><strong>Indie Maker</strong><small>Indie developer &amp; OPC directory</small></span></a>`
    : `<a class="brand" href="/" aria-label="AI 独立制造所首页"><span class="brand-seal">独立</span><span><strong>AI 独立制造所</strong><small>独立开发者 · AI 工具导航</small></span></a>`;
  const home = en ? "/en/" : "/";
  const homeLabel = en ? "Home" : "首页";
  const ld = JSON.stringify({
    "@context": "https://schema.org", "@type": "CollectionPage",
    name: collectionName, url: canonical, inLanguage: lang,
    isPartOf: { "@type": "WebSite", name: en ? "Indie Maker" : "AI 独立制造所", url: `${SITE}/` }
  });
  const foot = en
    ? `<footer class="detail-footer"><p>Indie Maker · making sure good work gets seen</p><p class="footer-links"><a href="/en/">Home</a> · <a href="/en/about.html">About</a> · <a href="/submit.html?lang=en">Get listed free</a></p></footer>`
    : `<footer class="detail-footer"><p>AI 独立制造所 · 让好产品被看见</p><p class="footer-links"><a href="/" data-i18n="backHome">首页</a> · <a href="/about.html" data-i18n="aboutLink">关于本站</a> · <a href="/submit.html" data-i18n="footerSubmit">免费收录</a></p></footer>`;
  return `<!doctype html>
<html lang="${en ? "en" : "zh-CN"}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${canonical}">
  <link rel="alternate" hreflang="${altLang}" href="${altHref}">
  <link rel="alternate" hreflang="x-default" href="${canonical}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:url" content="${canonical}">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/detail.css">
  <script type="application/ld+json">${ld}</script>
</head>
<body>
  <div class="paper-noise" aria-hidden="true"></div>
  <header class="site-header">
    ${brand}
    ${renderHeaderNav(lang, navPath, langHref)}
  </header>
  <main class="detail-main">
    <nav class="breadcrumb" aria-label="${en ? "Breadcrumb" : "面包屑"}"><a href="${home}" data-i18n="backHome">${homeLabel}</a><span class="sep">›</span><span class="current">${esc(crumb)}</span></nav>
    <article class="detail-card">
      <h1>${esc(h1)}</h1>
      <p class="detail-desc">${esc(lead)}</p>
      ${summary ? `<div class="imd-summary">${summary.map(([label, value]) => `<div class="imd-summary-cell"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join("")}</div>` : ""}
      <div class="hub-grid">
${cards}
      </div>
    </article>
  </main>
  ${foot}
</body>
</html>
`;
}

function card(href, name, meta) {
  return `        <a class="hub-card" href="${href}"><span class="hub-name">${esc(name)}</span><span class="hub-meta">${esc(meta)}</span><span class="hub-arrow" aria-hidden="true">↗</span></a>`;
}

async function main() {
  const projectsRaw = JSON.parse(await readFile(path.join(ROOT, "data/projects.json"), "utf8"));
  const counts = projectsRaw.categoryCounts || {};
  const allProjects = Array.isArray(projectsRaw) ? projectsRaw : (projectsRaw.projects || []);
  const totalProducts = allProjects.length;
  // categoryCounts 只统计显式分类，「未分类」不在里面（否则卡片会显示 0 件），
  // 必须按 categories 为空单独数，与 build.mjs 的 uncategorized 归组口径一致。
  const uncategorizedCount = allProjects.filter((p) => !p.categories || p.categories.length === 0).length;
  // 排除 index.html 自身，否则总览页会把自己算成一个分类、还给自己生成一张卡片
  const catFiles = (await readdir(path.join(ROOT, "c"))).filter((f) => f.endsWith(".html") && f !== "index.html").sort();
  const enCatFiles = (await readdir(path.join(ROOT, "en/c"))).filter((f) => f.endsWith(".html") && f !== "index.html").sort();
  const weekFiles = (await readdir(path.join(ROOT, "weekly"))).filter((f) => /^\d{4}-W\d+\.html$/.test(f)).sort().reverse().slice(0, 12);
  const written = [];

  const write = async (rel, html) => {
    const dest = path.join(ROOT, rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, html, "utf8");
    written.push(rel);
  };

  // ── /c/ 分类总览 ──────────────────────────────────────────────
  const zhCats = [];
  for (const f of catFiles) {
    const name = await h1Of(`c/${f}`);
    const n = name === "未分类" ? uncategorizedCount : (counts[name] || 0);
    zhCats.push(card(`/c/${f}`, name, `${n.toLocaleString("zh-CN")} 件作品`));
  }
  await write("c/index.html", page({
    lang: "zh", path: "/c/", langHref: null, altLang: "en", altHref: `${SITE}/en/c/`,
    title: "全部分类 - 独立开发者 AI 工具目录 | AI 独立制造所",
    desc: "按用途浏览 4,071 件独立开发者作品：AI 工具、图片工具、浏览器扩展、开发工具、效率工具等 13 个分类，全站免费、无竞价排名。",
    canonical: `${SITE}/c/`, crumb: "分类", h1: "全部分类",
    lead: "按用途浏览全部作品。分类页按收录时间排序，不竞价、不插广告位；想按具体任务找工具，回首页直接描述你要做的事。",
    cards: zhCats.join("\n"), collectionName: "Indie Maker category index",
    summary: [["分类", String(zhCats.length)], ["收录作品", totalProducts.toLocaleString("zh-CN")], ["更新频率", "每日同步"]]
  }));

  const enCats = [];
  for (const f of enCatFiles) enCats.push(card(`/en/c/${f}`, (await h1Of(`en/c/${f}`)).replace(/&amp;/g, "&"), "Browse category"));
  await write("en/c/index.html", page({
    lang: "en", path: "/en/c/", langHref: "/c/", altLang: "zh-CN", altHref: `${SITE}/c/`,
    title: "All categories - Indie maker product directory | Indie Maker",
    desc: "Browse 4,071 indie-made products by category: AI tools, image tools, browser extensions, dev tools, productivity and more. Free, no paid rankings.",
    canonical: `${SITE}/en/c/`, crumb: "Categories", h1: "All categories",
    lead: "Browse the whole directory by what a product is for. No paid placements, no ads. To search by a concrete task, use the search box on the home page.",
    cards: enCats.join("\n"), collectionName: "Indie Maker category index (English)",
    summary: [["Categories", String(enCats.length)], ["Products", totalProducts.toLocaleString("en-US")], ["Updated", "daily"]]
  }));

  // ── /best/ 榜单总览 ────────────────────────────────────────────
  const zhRanks = [];
  const enRanks = [];
  let totalPicks = 0;
  for (const [slug, zh, en] of RANKINGS) {
    const n = await countOf(`${slug}.html`);
    totalPicks += n;
    zhRanks.push(card(`/${slug}.html`, zh, `${n} 个精选`));
    enRanks.push(card(`/en/${slug}.html`, en, `${n} picks`));
  }
  await write("best/index.html", page({
    lang: "zh", path: "/best/", langHref: null, altLang: "en", altHref: `${SITE}/en/best/`,
    title: "全部精选榜 - 好用的免费工具与独立游戏 | AI 独立制造所",
    desc: "6 份人工整理的精选榜：AI 工具、浏览器扩展、开发者工具、免费工具、独立游戏、效率工具。每份榜单按用途筛选，无竞价排名。",
    canonical: `${SITE}/best/`, crumb: "榜单", h1: "全部精选榜",
    lead: "从 4,071 件作品里挑出的可用清单。榜单按用途组织，附一句为什么值得试；没有付费位，也不会因为投稿多就往前排。",
    cards: zhRanks.join("\n"), collectionName: "Indie Maker ranking index",
    summary: [["精选榜", String(RANKINGS.length)], ["入选作品", String(totalPicks)], ["筛选自", "4,071 件"]]
  }));
  await write("en/best/index.html", page({
    lang: "en", path: "/en/best/", langHref: "/best/", altLang: "zh-CN", altHref: `${SITE}/best/`,
    title: "All rankings - best free indie tools & games | Indie Maker",
    desc: "Six curated rankings of indie-made AI tools, browser extensions, dev tools, free tools, indie games and productivity apps. No paid placements.",
    canonical: `${SITE}/en/best/`, crumb: "Rankings", h1: "All rankings",
    lead: "Hand-picked shortlists from 4,071 indie products, grouped by what you are trying to do. No sponsored slots, no paid ranking.",
    cards: enRanks.join("\n"), collectionName: "Indie Maker ranking index (English)",
    summary: [["Curated lists", String(RANKINGS.length)], ["Picks", String(totalPicks)], ["From", "4,071 products"]]
  }));

  // ── /en/weekly.html 英文周报入口 ───────────────────────────────
  const weeks = weekFiles.map((f) => card(`/weekly/${f}`, f.replace(".html", ""), "Chinese weekly digest"));
  weeks.push(card("/weekly/", "Full archive", "All weekly digests"));
  await write("en/weekly.html", page({
    lang: "en", path: "/en/weekly.html", langHref: "/weekly.html", altLang: "zh-CN", altHref: `${SITE}/weekly.html`,
    title: "Weekly digest - new indie products | Indie Maker",
    desc: "Weekly digest of newly listed indie-made tools, apps and games. The digest archive is currently published in Chinese.",
    canonical: `${SITE}/en/weekly.html`, crumb: "Weekly", h1: "Weekly digest",
    lead: "Every week we list the newly added indie products. The digest itself is published in Chinese; product pages are available in both languages.",
    cards: weeks.join("\n"), collectionName: "Indie Maker weekly digest index"
  }));

  console.log(`栏目总览页生成 ${written.length} 个：${written.join("、")}`);
}

main().catch((e) => { console.error("[nav:pages] 失败：", e); process.exitCode = 1; });
