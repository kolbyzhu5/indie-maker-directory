// render.mjs — 从 data/github-trending.json 生成 /github/ 专区全部页面
// 展示规则（条目组件、口径分组、中文定位取值）都在 view.mjs，这里只负责拼页面和写文件。
// 样式在 /detail.css 的「GitHub 开源热门专区」一节；顶栏走 nav-items.mjs 单一定义源。
// 用法：node render.mjs

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { esc, fmt, repoSlug, periodLabel, editorialIndex, pitch, themeOf, rangeOf, dayLabel, groupByPeriod, splitInsight, space, item, bars, languageRows } from "./view.mjs";

// 与 pipeline.mjs / fetch.mjs 一致：按脚本位置推导站点根，CI runner 上无本机绝对路径。
const SITE = process.env.INDIEMAKER_SITE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const GH = path.join(SITE, "github");
const SITE_URL = "https://indiemaker.cn";
const { renderHeaderNav } = await import(pathToFileURL(path.join(SITE, "scripts/nav-items.mjs")).href);
const { BRAND_MARK } = await import(pathToFileURL(path.join(SITE, "scripts/brand.mjs")).href);

const isSkill = (i) => /Skill|技能包/.test([i.launch, i.theme].filter(Boolean).join(" "));
const LEAD = 5; // 主面板放前 5 名（前 3 名展开场景），与右侧 12 行日榜高度接近
const readable = (s) => String(s).replace(/\s+·\s+/g, "，");

async function main() {
  const data = JSON.parse(await readFile(path.join(SITE, "data/github-trending.json"), "utf8"));
  let zh = {};
  try { zh = JSON.parse(await readFile(path.join(SITE, "data/github-zh.json"), "utf8")); }
  catch (e) { console.log(`  ⚠ 读不到 data/github-zh.json，缺中文定位的项目显示原文：${e.message}`); }
  const weeks = data.weeks || [];
  if (!weeks.length) throw new Error("没有周报数据，请先跑 normalize.mjs --history");
  const latest = weeks[0];
  const editorial = editorialIndex(weeks);
  const all = weeks.flatMap((w) => w.items.map((i) => ({ ...i, week: w.week, date: w.date, _raw: Boolean(w.generatedFrom), _mixed: groupByPeriod(w).mixed })));
  const dailyDate = data.dailyDate || new Date().toISOString().slice(0, 10);
  const dailyAll = (data.daily || []).map((i) => ({ ...i, _daily: true, _raw: true, date: dailyDate }));
  // 沿用 GitHub Trending 日榜自身的名次顺序，序号才不会跳
  const dailyTop = dailyAll.filter((i) => i.period === "daily")
    .sort((a, b) => (a.rank || 99) - (b.rank || 99)).slice(0, 12);
  const stats = { files: 0 };

  const write = async (rel, html) => {
    const dest = path.join(GH, rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, html, "utf8");
    stats.files++;
  };
  const pitchOf = (i) => pitch(i, { editorial, zh, raw: i._raw });

  // ── 公共外壳 ────────────────────────────────────────────────
  function shell({ title, desc, canonical, crumbs, h1, lead, body, ld, date = latest.date, actions = "" }) {
    const bc = crumbs.map((c, i) => c.href
      ? `<a href="${c.href}"${i === 0 ? ' data-i18n="navGithub"' : ""}>${esc(c.label)}</a><span class="sep">›</span>`
      : `<span class="current">${esc(c.label)}</span>`).join("");
    return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${canonical}">
  <link rel="alternate" hreflang="zh-CN" href="${canonical}">
  <link rel="alternate" hreflang="x-default" href="${canonical}">
  <meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${canonical}">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/detail.css">
  <link rel="alternate" type="application/rss+xml" title="GitHub 开源热门" href="/github/feed.xml">
  <script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>
</head>
<body class="gh-hub">
  <div class="paper-noise" aria-hidden="true"></div>
  <header class="site-header">
    <a class="brand" href="/" aria-label="AI 独立制造所首页">${BRAND_MARK}<span><strong>AI 独立制造所</strong><small>独立开发者 · AI 工具导航</small></span></a>
    ${renderHeaderNav("zh", "/github/", null)}
  </header>
  <main class="detail-main">
    <nav class="breadcrumb" aria-label="面包屑"><a href="/" data-i18n="backHome">首页</a><span class="sep">›</span>${bc}</nav>
    <header class="gh-intro">
      <h1>${esc(h1)}</h1>
      ${lead ? `<p>${esc(lead)}</p>` : ""}
      ${actions}
    </header>
${body}
  </main>
  <footer class="detail-footer"><p>数据来自 GitHub Trending，截至 ${esc(date)}。本站只做索引与摘要，不镜像代码。</p><p class="footer-links"><a href="/" data-i18n="backHome">首页</a> · <a href="/github/weekly/">往期周报</a> · <a href="/github/feed.xml">RSS</a> · <a href="/submit.html" data-i18n="footerSubmit">免费收录</a></p></footer>
</body>
</html>
`;
  }

  // ── 页面积木 ────────────────────────────────────────────────
  const head = (title, note = "", more = "") => `<header class="gh-sec"><h2>${esc(title)}</h2>${note ? `<p>${esc(note)}</p>` : ""}${more}</header>`;
  const list = (items, opts = {}, cls = "") => {
    const { from = 1, numbered = true, openTop = 0, ...rest } = opts;
    const max = opts.max ?? Math.max(0, ...items.map((i) => i.gain || 0));
    const tag = numbered ? "ol" : "ul";
    return `<${tag} class="gh-list${cls ? ` ${cls}` : ""}">\n${items.map((i, k) => item(i, { ...rest, max, open: rest.open || k < openTop, n: numbered ? from + k : null, p: pitchOf(i) })).join("\n")}\n</${tag}>`;
  };
  // 机器翻译必须说清楚；没有机器译文时不出现这句话
  const mtNote = (items) => items.some((i) => pitchOf(i)?.by === "mt") ? '<p class="gh-foot">部分项目的中文说明由 GitHub 简介机器翻译而来。</p>' : "";
  const insightPanel = (w, title) => w.insights?.length ? `<section class="gh-notes" id="insights">
      <h2>${esc(title)}</h2>
      <ol>${w.insights.map(splitInsight).map((s) => `<li>${s.head ? `<h3>${esc(s.head)}</h3>` : ""}<p>${esc(s.body)}</p></li>`).join("")}</ol>
    </section>` : "";
  const languagePanel = (w) => {
    const b = bars(languageRows(w));
    return b ? `<section class="gh-panel">${head("语言分布", "按收录项目数统计")}${b}</section>` : "";
  };
  const weekSummary = (w) => themeOf(w) ? readable(themeOf(w)) : w.items.slice(0, 3).map((i) => i.repo.split("/")[1]).join("、");
  const weekLinks = (ws) => `<ul class="gh-archive">${ws.map((w) => `<li><a href="/github/weekly/${esc(w.week)}.html"><b>${esc(w.week)}</b><span>${esc(weekSummary(w))}</span><time datetime="${esc(w.date)}">${esc(w.date)}</time><em>${w.items.length} 个项目</em></a></li>`).join("")}</ul>`;

  /** 周报主体：首组前三名单独展开，其余按口径分组。首页与每期周报页共用。 */
  function weeklyParts(w) {
    const { mixed, groups } = groupByPeriod({ ...w, items: w.items.map((i) => ({ ...i, _raw: Boolean(w.generatedFrom) })) });
    const [main, ...extra] = groups;
    const unit = mixed ? "新增" : null;
    const max = Math.max(0, ...main.items.map((i) => i.gain || 0));
    const total = main.items.reduce((n, i) => n + (i.gain || 0), 0);
    const ranked = total > 0;
    const top = main.items.slice(0, LEAD), rest = main.items.slice(LEAD);
    const note = !ranked ? "这一期没有留存新增星数，按原周报顺序排列"
      : mixed ? "日榜、周榜、月榜混合采集，按新增星数排列"
      : `${main.items.length} 个${periodLabel(main.period)}项目合计新增 ${fmt(total)} 星`;
    const EXTRA = {
      daily: ["日榜补充", "当天涨得快的项目。新增星数按当天计算，不与周榜比较"],
      weekly: ["周榜补充", "新增星数按一周计算"],
      monthly: ["月榜补充", "近一个月涨得快的项目。新增星数按整月计算，不与周榜比较"]
    };
    return {
      note,
      top: list(top, { max, openTop: 3, unit }),
      rest: [
        rest.length ? `<section class="gh-block">${head(`第 ${LEAD + 1} 至 ${main.items.length} 名`, ranked ? "分隔线的深色段代表新增星数，以第一名为满格" : "")}${list(rest, { max, from: LEAD + 1, unit }, "gh-cols")}</section>` : "",
        ...extra.map((g) => `<section class="gh-block">${head(...EXTRA[g.period])}${list(g.items, { numbered: false }, "gh-cols")}</section>`)
      ].filter(Boolean).join("\n    "),
      ordered: groups.flatMap((g) => g.items)
    };
  }

  // ── 专区首页 ────────────────────────────────────────────────
  const cur = weeklyParts(latest);
  const tabs = `<nav class="gh-tabs" aria-label="本页内容">
        <a href="#weekly">本周精选<span>${esc(rangeOf(latest))}</span></a>
        ${dailyTop.length ? `<a href="#daily">今日热榜<span>${esc(dayLabel(dailyDate))}</span></a>` : ""}
        <a href="/github/skills/">AI Skill 子榜</a>
        <a href="/github/weekly/">往期周报</a>
        <a href="/github/feed.xml">RSS 订阅</a>
      </nav>`;
  const homeBody = `    <div class="gh-front${dailyTop.length ? "" : " is-single"}">
      <section class="gh-panel" id="weekly">
        ${head("本周精选", cur.note)}
        ${themeOf(latest) ? `<p class="gh-theme">${esc(readable(themeOf(latest)))}</p>` : ""}
        ${cur.top}
      </section>
      ${dailyTop.length ? `<section class="gh-panel gh-brief" id="daily">
        ${head("今日热榜", "按 GitHub 日榜名次排列")}
        ${list(dailyTop, { depth: "brief", unit: "今日新增" })}
        ${mtNote(dailyTop)}
      </section>` : ""}
    </div>
    ${cur.rest}
    ${insightPanel(latest, "本周观察")}
    <div class="gh-front gh-end">
      <section class="gh-panel">${head("往期周报", "", '<a href="/github/weekly/">查看全部</a>')}${weekLinks(weeks.slice(0, 8))}</section>
      ${languagePanel(latest)}
    </div>`;
  await write("index.html", shell({
    title: "GitHub 开源热门项目 · 每周速递 | AI 独立制造所",
    desc: `每天更新 GitHub 日榜，每周一精选值得上手的开源项目。${themeOf(latest) ? `本周：${readable(themeOf(latest))}。` : ""}附中文定位、示范 Prompt 与落地场景。`,
    canonical: `${SITE_URL}/github/`, crumbs: [{ label: "开源" }], date: dailyTop.length ? dailyDate : latest.date,
    h1: "GitHub 开源热门", lead: "日榜看今天谁涨得快，周报挑出值得上手的，并写清楚能拿来做什么。",
    actions: tabs, body: homeBody,
    ld: { "@context": "https://schema.org", "@type": "CollectionPage", name: "GitHub 开源热门项目", url: `${SITE_URL}/github/`, inLanguage: "zh-CN", hasPart: cur.ordered.slice(0, 24).map((i) => ({ "@type": "SoftwareApplication", name: i.repo, url: i.url })) }
  }));

  // ── 每期周报页 ──────────────────────────────────────────────
  for (const [idx, w] of weeks.entries()) {
    const part = weeklyParts(w);
    const side = insightPanel(w, "本期观察") || languagePanel(w);
    const notes = [];
    if (w.generatedFrom) notes.push(`本期由 ${w.generatedFrom.length} 份日快照自动汇总，没有示范 Prompt 和落地场景；人工精编版入库后会替换。`);
    else if (!w.items.every((i) => i.oneLiner && i.gain)) notes.push("这一期的原始周报字段不全，缺失内容留空，没有补写。");
    const newer = weeks[idx - 1], older = weeks[idx + 1];
    const body = `    <div class="gh-front${side ? "" : " is-single"}">
      <section class="gh-panel">${head(w.items.length > LEAD ? `前 ${LEAD} 名` : "本期项目", part.note)}${part.top}</section>
      ${side}
    </div>
    ${part.rest}
    ${side && w.insights?.length ? languagePanel(w) : ""}
    ${mtNote(w.generatedFrom ? w.items.map((i) => ({ ...i, _raw: true })) : [])}
    ${notes.map((n) => `<p class="gh-foot">${esc(n)}</p>`).join("")}
    <nav class="gh-pager" aria-label="前后期周报">${older ? `<a href="/github/weekly/${older.week}.html" rel="prev"><span>上一期</span>${older.week}</a>` : "<span></span>"}<a href="/github/weekly/">全部周报</a>${newer ? `<a href="/github/weekly/${newer.week}.html" rel="next"><span>下一期</span>${newer.week}</a>` : "<span></span>"}</nav>`;
    const summary = themeOf(w) ? readable(themeOf(w)) : "GitHub 热门开源项目";
    await write(`weekly/${w.week}.html`, shell({
      title: `GitHub 开源周报 ${w.week}（${w.date}）| AI 独立制造所`,
      desc: `${summary}，${w.items.length} 个项目。${w.items.some((i) => i.demoPrompt) ? "附一句话定位与示范 Prompt。" : ""}`,
      canonical: `${SITE_URL}/github/weekly/${w.week}.html`, date: w.date,
      crumbs: [{ href: "/github/", label: "开源" }, { href: "/github/weekly/", label: "往期周报" }, { label: w.week }],
      h1: `开源周报 ${w.week}`, lead: `${themeOf(w) ? `${summary}。` : ""}${rangeOf(w)}，收录 ${w.items.length} 个项目。`,
      body,
      ld: { "@context": "https://schema.org", "@type": "ItemList", name: `GitHub 开源周报 ${w.week}`, numberOfItems: w.items.length, itemListElement: part.ordered.map((i, n) => ({ "@type": "ListItem", position: n + 1, name: i.repo, url: i.url })) }
    }));
  }

  // ── 周报归档 ────────────────────────────────────────────────
  await write("weekly/index.html", shell({
    title: "GitHub 开源周报归档 | AI 独立制造所",
    desc: `按周回看 ${weeks.length} 期 GitHub 开源热门周报，共 ${all.length} 条项目记录。`,
    canonical: `${SITE_URL}/github/weekly/`, crumbs: [{ href: "/github/", label: "开源" }, { label: "往期周报" }],
    h1: "往期开源周报", lead: `共 ${weeks.length} 期、${all.length} 条项目记录，每周一更新。`,
    body: `    <section class="gh-panel">${weekLinks(weeks)}</section>`,
    ld: { "@context": "https://schema.org", "@type": "CollectionPage", name: "GitHub 开源周报归档", url: `${SITE_URL}/github/weekly/` }
  }));

  // ── 项目详情页 ──────────────────────────────────────────────
  const byRepo = new Map();
  for (const it of [...all, ...dailyAll]) {
    if (!byRepo.has(it.repo)) byRepo.set(it.repo, []);
    byRepo.get(it.repo).push(it);
  }
  for (const [repo, hits] of byRepo) {
    // 人工周报内容优先做主描述；日榜独有仓库用中文定位 + GitHub 原始简介
    const best = hits.find((h) => h.oneLiner && h.demoPrompt) || hits.find((h) => !h._daily) || hits[0];
    const p = pitchOf(best) || hits.map(pitchOf).find(Boolean);
    const source = hits.find((h) => h._raw && h.oneLiner && h.oneLiner !== p?.text)?.oneLiner;
    const stars = Math.max(0, ...hits.map((h) => h.stars || 0));
    const hasGuide = best.demoPrompt || best.scenarios?.length;
    const gainText = (h) => h.gain ? `${h._mixed ? "" : { daily: "当日", weekly: "当周", monthly: "当月" }[h.period] || ""}新增 ${fmt(h.gain)} 星` : "未留存新增星数";
    const body = `    <div class="gh-front${hasGuide || source ? "" : " is-single"}">
      ${hasGuide || source ? `<section class="gh-panel">
        ${hasGuide ? `${head("怎么用")}${list([{ ...best, gain: null, stars: null }], { numbered: false, open: true, max: 0 }, "gh-solo")}` : ""}
        ${source ? `${head("GitHub 简介")}<p class="gh-source">${esc(source)}</p>` : ""}
      </section>` : ""}
      <section class="gh-panel">
        ${head("上榜记录", stars ? `最高记录 ${fmt(stars)} 星` : "")}
        <ul class="gh-log">${[...hits].sort((a, b) => b.date.localeCompare(a.date) || (a._daily ? -1 : 1)).map((h) => `<li><a href="${h._daily ? "/github/" : `/github/weekly/${esc(h.week)}.html`}"><b>${h._daily ? periodLabel(h.period) : `周报 ${esc(h.week)}`}</b><time datetime="${esc(h.date)}">${esc(h.date)}</time><span>${gainText(h)}</span></a></li>`).join("")}</ul>
      </section>
    </div>`;
    await write(`repo/${repoSlug(repo)}.html`, shell({
      title: `${repo} · GitHub 开源热门项目 | AI 独立制造所`,
      desc: `${repo}${p ? `：${p.text}` : ""}。共 ${hits.length} 条上榜记录${best.demoPrompt ? "，附示范 Prompt" : ""}。`,
      canonical: `${SITE_URL}/github/repo/${repoSlug(repo)}.html`, date: hits.map((h) => h.date).sort().at(-1),
      crumbs: [{ href: "/github/", label: "开源" }, { label: repo }],
      h1: repo, lead: space(p?.text),
      actions: `<p class="gh-cta"><a href="${esc(best.url)}" target="_blank" rel="noopener">在 GitHub 打开</a></p>`,
      body,
      ld: { "@context": "https://schema.org", "@type": "SoftwareApplication", name: repo, url: best.url, applicationCategory: "DeveloperApplication" }
    }));
  }

  // ── AI Skill 子榜 ───────────────────────────────────────────
  // 同一仓库多期上榜时取最近一期（weeks 为倒序，先到先得）
  const uniq = [];
  const seen = new Set();
  for (const i of all) if (isSkill(i) && !seen.has(i.repo)) { seen.add(i.repo); uniq.push(i); }
  const skillsBody = uniq.length
    ? `    <section class="gh-block"><ul class="gh-list gh-cols">\n${uniq.map((i) => item(i, { p: pitchOf(i), week: i.week, unit: i._mixed ? "新增" : null })).join("\n")}\n</ul></section>`
    : '    <section class="gh-panel gh-empty"><h2>这里暂时没有项目</h2><p>子榜从周报里筛选 AI Skill 类项目。可以先看<a href="/github/">今日热榜</a>或<a href="/github/weekly/">往期周报</a>。</p></section>';
  await write("skills/index.html", shell({
    title: "AI Skill 开源项目子榜 | AI 独立制造所",
    desc: `从 ${all.length} 条周报记录里筛出 ${uniq.length} 个 Agent 技能包 / AI Skill 项目，附一句话定位与示范 Prompt。`,
    canonical: `${SITE_URL}/github/skills/`, crumbs: [{ href: "/github/", label: "开源" }, { label: "AI Skill 子榜" }],
    h1: "AI Skill 子榜", lead: `从历期周报里筛出的 ${uniq.length} 个技能类项目，最近上榜的排在前面。`,
    body: skillsBody,
    ld: { "@context": "https://schema.org", "@type": "CollectionPage", name: "AI Skill 开源项目子榜", url: `${SITE_URL}/github/skills/` }
  }));

  // ── RSS ─────────────────────────────────────────────────────
  const rssItems = weeks.slice(0, 14).map((w) => `    <item><title>${esc(w.week)} GitHub 开源周报：${esc(weekSummary(w))}</title><link>${SITE_URL}/github/weekly/${esc(w.week)}.html</link><guid isPermaLink="true">${SITE_URL}/github/weekly/${esc(w.week)}.html</guid><pubDate>${new Date(`${w.date}T08:00:00+08:00`).toUTCString()}</pubDate><description>${esc(`${w.items.length} 个项目。${(w.insights || [])[0] || ""}`)}</description></item>`).join("\n");
  await write("feed.xml", `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>AI 独立制造所 · GitHub 开源热门</title>
  <link>${SITE_URL}/github/</link>
  <description>每周 GitHub Trending 热门开源项目：一句话定位、示范 Prompt 与落地场景。</description>
  <language>zh-CN</language>
  <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${rssItems}
</channel></rss>
`);

  console.log(`专区页面生成 ${stats.files} 个：首页 1 · 周报 ${weeks.length} · 归档 1 · 项目详情 ${byRepo.size} · 子榜 1 · RSS 1`);
  console.log(`今日热榜 ${dailyTop.length} 项（采集 ${dailyDate}）· AI Skill 子榜 ${uniq.length} 项 · 周报数据截至 ${latest.date}`);
}

main().catch((e) => { console.error("[render] 失败：", e); process.exitCode = 1; });
