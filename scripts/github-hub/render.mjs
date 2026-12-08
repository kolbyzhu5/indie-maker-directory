// render.mjs — 从 data/github-trending.json 生成 /github/ 专区全部页面
// 页面一律复用站内 /styles.css + /detail.css 冷绿体系，顶栏走 nav-items.mjs 单一定义源。
// 用法：node render.mjs

import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

// 与 pipeline.mjs / fetch.mjs 一致：按脚本位置推导站点根，CI runner 上无本机绝对路径。
const SITE = process.env.INDIEMAKER_SITE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const GH = path.join(SITE, "github");
const SITE_URL = "https://indiemaker.cn";
const { renderHeaderNav } = await import(pathToFileURL(path.join(SITE, "scripts/nav-items.mjs")).href);
const { BRAND_MARK } = await import(pathToFileURL(path.join(SITE, "scripts/brand.mjs")).href);

const esc = (s) => s == null ? "" : String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmt = (n) => n == null ? "—" : Number(n).toLocaleString("en-US");
const repoSlug = (repo) => String(repo).replace("/", "-").replace(/[^A-Za-z0-9._-]/g, "-").toLowerCase();
const periodLabel = (p) => p === "monthly" ? "月榜" : p === "daily" ? "日榜" : "周榜";

async function main() {
  const data = JSON.parse(await readFile(path.join(SITE, "data/github-trending.json"), "utf8"));
  const weeks = data.weeks || [];
  if (!weeks.length) throw new Error("没有周报数据，请先跑 normalize.mjs --history");
  const latest = weeks[0];
  const all = weeks.flatMap((w) => w.items.map((i) => ({ ...i, week: w.week, date: w.date })));
  const dailyDate = data.dailyDate || new Date().toISOString().slice(0, 10);
  const dailyAll = (data.daily || []).map((i) => ({ ...i, _daily: true, date: dailyDate }));
  // 沿用 GitHub Trending 日榜自身的名次顺序，卡片左上角的 rank 才不会跳号
  const dailyTop = dailyAll.filter((i) => i.period === "daily")
    .sort((a, b) => (a.rank || 99) - (b.rank || 99)).slice(0, 12);
  const stats = { files: 0 };

  const write = async (rel, html) => {
    const dest = path.join(GH, rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, html, "utf8");
    stats.files++;
  };

  // 三段式数据摘要：标签与数值分层，避免旧版「浅绿胶囊里混排小字」
  function statbar(cells) {
    return `<div class="gh-statbar">${cells.map(([label, value, cls]) =>
      `<div class="gh-stat"><span class="gh-stat-label">${esc(label)}</span><strong class="gh-stat-value${cls ? ` ${cls}` : ""}">${esc(value)}</strong></div>`).join("")}</div>`;
  }

  function shell({ title, desc, canonical, navPath = "/github/", crumb, crumbs = null, h1, lead, body, ld = null, feed = true, kicker = "开源观察 · GitHub Trending" }) {
    const trail = crumbs || [{ href: "/github/", label: "开源" }, { label: crumb }];
    const bc = trail.map((c, i) => c.href
      ? `<a href="${c.href}"${i === 0 ? ' data-i18n="navGithub"' : ""}>${esc(c.label)}</a><span class="sep">›</span>`
      : `<span class="current">${esc(c.label)}</span>`).join("");
    const ldTag = ld ? `<script type="application/ld+json">${JSON.stringify(ld)}</script>` : "";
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
  ${feed ? '<link rel="alternate" type="application/rss+xml" title="GitHub 开源热门" href="/github/feed.xml">' : ""}
  ${ldTag}
</head>
<body class="gh-hub">
  <div class="paper-noise" aria-hidden="true"></div>
  <header class="site-header">
    <a class="brand" href="/" aria-label="AI 独立制造所首页">${BRAND_MARK}<span><strong>AI 独立制造所</strong><small>独立开发者 · AI 工具导航</small></span></a>
    ${renderHeaderNav("zh", navPath, null)}
  </header>
  <main class="detail-main">
    <nav class="breadcrumb" aria-label="面包屑"><a href="/" data-i18n="backHome">首页</a><span class="sep">›</span>${bc}</nav>
    <article class="detail-card">
      <p class="gh-kicker">${esc(kicker)}<span class="gh-kicker-sep" aria-hidden="true"></span><time datetime="${esc(latest.date)}">数据截至 ${esc(latest.date)}</time></p>
      <h1>${esc(h1)}</h1>
      <p class="detail-desc">${esc(lead)}</p>
${body}
    </article>
  </main>
  <footer class="detail-footer"><p>数据来源：GitHub Trending（weekly / daily / monthly）· 数据截至 ${esc(latest.date)}</p><p class="footer-links"><a href="/" data-i18n="backHome">首页</a> · <a href="/github/weekly/">周报归档</a> · <a href="/github/feed.xml">RSS</a> · <a href="/submit.html" data-i18n="footerSubmit">免费收录</a></p></footer>
</body>
</html>
`;
  }

  function card(it, showWeek = false) {
    const chips = [it.language, it.launch, it.model, it.theme].filter(Boolean).map((c) => `<span class="gh-chip">${esc(c)}</span>`).join("");
    const scenes = (it.scenarios || []).length
      ? `<div class="gh-scenes"><b>落地场景</b><ul>${it.scenarios.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>` : "";
    const prompt = it.demoPrompt ? `<div class="gh-prompt"><span>示范 Prompt</span><code>${esc(it.demoPrompt)}</code></div>` : "";
    return `        <div class="gh-card">
          <div class="gh-card-head"><span class="gh-rank${it.rank <= 3 ? " gh-rank-top" : ""}">${esc(it.rank || "·")}</span><a class="gh-repo" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.repo)}</a><span class="gh-stars">${fmt(it.stars)} · +${fmt(it.gain)}</span></div>
          ${it.oneLiner ? `<div class="gh-pos">${esc(it.oneLiner)}</div>` : ""}
          <div class="gh-chips"><span class="gh-chip gh-chip-period">${periodLabel(it.period)}</span>${chips}</div>
          ${prompt}${scenes}
          <div class="gh-card-foot"><a href="/github/repo/${repoSlug(it.repo)}.html">项目详情</a>${showWeek ? `<span>·</span><a href="/github/weekly/${esc(it.week)}.html">${esc(it.week)}</a>` : ""}</div>
        </div>`;
  }

  function bars(rows, title) {
    if (!rows || !rows.length) return "";
    const max = Math.max(...rows.map((r) => r.value || 0)) || 1;
    return `<div class="gh-bars"><h3>${esc(title)}</h3>${rows.map((r) => `<div class="gh-bar"><span class="gh-bar-label">${esc(r.label || "—")}</span><span class="gh-bar-track"><span class="gh-bar-fill" style="width:${Math.round((r.value || 0) / max * 100)}%"></span></span><span class="gh-bar-val">${r.value}</span></div>`).join("")}</div>`;
  }

  // ── 专区首页 ────────────────────────────────────────────────
  const skillsCount = latest.items.filter((i) => /Skill|技能包/.test([i.launch, i.theme].filter(Boolean).join(" "))).length;
  const homeBody = `      ${statbar([["本周新增 Star", `+${fmt(latest.totalGain)}`], ["本周收录项目", String(latest.items.length)], ["AI Skill 相关", String(skillsCount)]])}
      <div class="gh-actions"><span>日榜随采集刷新 · 周报每周一更新</span><span><a href="/github/weekly/">周报归档</a> · <a href="/github/skills/">AI Skill 子榜</a> · <a href="/github/feed.xml">RSS 订阅</a></span></div>
      ${dailyTop.length ? `<h2 class="gh-h2">今日热榜 <small>GitHub Trending 日榜 · 采集于 ${esc(dailyDate)}</small></h2>
      <div class="gh-grid">
${dailyTop.map((i) => card(i)).join("\n")}
      </div>` : ""}
      <h2 class="gh-h2">本周周报 Top ${latest.items.length} <small>按本周新增 Star 排序</small></h2>
      <div class="gh-grid">
${latest.items.map((i) => card(i)).join("\n")}
      </div>
      <div class="gh-weekbar"><span>${esc(latest.week)} 完整周报：Top ${latest.items.length} + Top 3 速览 + 主题分布 + ${latest.insights.length} 条趋势洞察</span><a href="/github/weekly/${esc(latest.week)}.html">查看周报</a></div>
      <h2 class="gh-h2">最近周报</h2><div class="gh-weeks">${weeks.slice(0, 8).map((w) => `<a href="/github/weekly/${esc(w.week)}.html"><b>${esc(w.week)}</b><span>${esc(w.date)}</span><span>${esc(w.theme || "周报归档")}</span></a>`).join("")}</div>
      <h2 class="gh-h2">本周分布</h2><div class="gh-dist">${bars(latest.distributions?.theme, "主题分类")}${bars(latest.distributions?.language, "语言分布")}</div>`;
  await write("index.html", shell({
    title: "GitHub 开源热门项目 · 每周速递 | AI 独立制造所",
    desc: `每周整理 GitHub Trending 热门开源项目：${esc(latest.theme || "")}。附一句话定位、示范 Prompt 与落地场景，全站免费无竞价排名。`,
    canonical: `${SITE_URL}/github/`, crumb: "本周热门", h1: "这周 GitHub 上值得上手的项目",
    lead: `${latest.theme || "GitHub 热门开源周报"}。数据来自 GitHub Trending（周榜 / 日榜 / 月榜交叉补充），采集于 ${latest.date}；本站只做索引与摘要，不镜像代码。`,
    body: homeBody,
    ld: { "@context": "https://schema.org", "@type": "CollectionPage", name: "GitHub 开源热门项目", url: `${SITE_URL}/github/`, inLanguage: "zh-CN", hasPart: latest.items.slice(0, 24).map((i) => ({ "@type": "SoftwareApplication", name: i.repo, url: i.url })) }
  }));

  // ── 每期周报页 ──────────────────────────────────────────────
  for (const w of weeks) {
    const top3 = w.items.slice(0, 3);
    // Top 3 深度速览：只对有内容的项目出列表，没有场景时给诚实说明，不留空 <ul>
    const top3Html = `<div class="gh-top3">${top3.map((i) => `<div><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.repo)}</a><b>+${fmt(i.gain)}</b><p>${esc(i.oneLiner || "本期未收录一句话定位，字段按原样留空。")}</p>${(i.scenarios || []).length
      ? `<ul>${i.scenarios.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>`
      : `<p class="gh-empty">本期未整理落地场景，字段按原样留空，不做补全或推测。</p>`}</div>`).join("")}</div>`;
    // 自动汇总版与人工精编版分开说明，并解释卡片上「日榜 / 周榜 / 月榜」的混合口径
    const periods = [...new Set(w.items.map((i) => i.period).filter(Boolean))];
    const notes = [];
    if (w.generatedFrom) notes.push(`本期为自动汇总版：由 ${w.generatedFrom.length} 份 GitHub Trending 日快照机器合成，只保留 GitHub 原始简介、星数与语言，不编造示范 Prompt、落地场景或主题标签；人工精编周报入库后会自动替换本版。`);
    if (periods.length > 1) notes.push(`卡片上的「日榜 / 周榜 / 月榜」指该项目被采集时所在的榜单口径，本期为 ${periods.map(periodLabel).join(" / ")} 混合收录，按新增 Star 统一排序。`);
    if (!w.items.every((i) => i.oneLiner)) notes.push("早期周报模板字段不全，缺失字段按原样留空，未做补全或推测。");
    const body = `      ${statbar([["合计新增 Star", `+${fmt(w.totalGain)}`], ["收录项目", String(w.items.length)], ["报告日期", w.date, "is-text"]])}
      ${notes.length ? `<p class="gh-note">${notes.map(esc).join("<br>")}</p>` : ""}
      <div class="gh-grid">
${w.items.map((i) => card(i)).join("\n")}
      </div>
      ${top3.length ? `<h2 class="gh-h2">Top 3 深度速览</h2>${top3Html}` : ""}
      ${bars(w.distributions?.theme, "主题分类") || bars(w.distributions?.language, "语言分布") ? `<h2 class="gh-h2">主题与语言分布</h2><div class="gh-dist">${bars(w.distributions?.theme, "主题分类")}${bars(w.distributions?.language, "语言分布")}</div>` : ""}
      ${w.insights.length ? `<h2 class="gh-h2">趋势洞察</h2><div class="gh-insight"><ul>${w.insights.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>` : ""}
      <div class="gh-weekbar"><span>本期共 ${w.items.length} 个项目 · ${esc(w.range || w.date)}</span><a href="/github/weekly/">全部周报</a></div>`;
    await write(`weekly/${w.week}.html`, shell({
      title: `GitHub 开源周报 ${esc(w.week)}（${esc(w.date)}）| AI 独立制造所`,
      desc: `${esc(w.theme || "GitHub 热门开源周报")}，${w.items.length} 个项目，合计 +${fmt(w.totalGain)} 星。附一句话定位、示范 Prompt 与落地场景。`,
      canonical: `${SITE_URL}/github/weekly/${w.week}.html`, navPath: "/github/",
      crumbs: [{ href: "/github/", label: "开源" }, { href: "/github/weekly/", label: "周报归档" }, { label: w.week }],
      h1: `开源周报 ${w.week}`, lead: `${w.theme || "本周 GitHub Trending 热门开源项目"}。${w.range || w.date}`,
      kicker: w.generatedFrom ? "开源观察 · 自动汇总周报" : "开源观察 · GitHub 周报",
      body,
      ld: { "@context": "https://schema.org", "@type": "ItemList", name: `GitHub 开源周报 ${w.week}`, numberOfItems: w.items.length, itemListElement: w.items.map((i, n) => ({ "@type": "ListItem", position: n + 1, name: i.repo, url: i.url })) }
    }));
  }

  // ── 周报归档 ────────────────────────────────────────────────
  await write("weekly/index.html", shell({
    title: "GitHub 开源周报归档 | AI 独立制造所",
    desc: `按周回看 ${weeks.length} 期 GitHub 开源热门周报，共 ${all.length} 条项目记录，附主题句、趋势洞察与分布统计。`,
    canonical: `${SITE_URL}/github/weekly/`, crumbs: [{ href: "/github/", label: "开源" }, { label: "周报归档" }], kicker: "开源观察 · 周报归档",
    h1: "开源周报归档", lead: `${weeks.length} 期周报、${all.length} 条项目记录，每周一更新。早期模板字段不全的期数按原样保留，不补推测数据。`,
    body: `      <div class="gh-weeks gh-weeks-all">${weeks.map((w) => `<a href="/github/weekly/${esc(w.week)}.html"><b>${esc(w.week)}</b><span>${esc(w.date)}</span><span>${esc(w.theme || "周报归档")}</span><span>+${fmt(w.totalGain)} 星</span></a>`).join("")}</div>`,
    ld: { "@context": "https://schema.org", "@type": "CollectionPage", name: "GitHub 开源周报归档", url: `${SITE_URL}/github/weekly/` }
  }));

  // ── 项目详情页 ──────────────────────────────────────────────
  const byRepo = new Map();
  for (const it of [...all, ...dailyAll]) {
    if (!byRepo.has(it.repo)) byRepo.set(it.repo, []);
    byRepo.get(it.repo).push(it);
  }
  for (const [repo, hits] of byRepo) {
    // 人工周报卡片优先做主描述；日榜独有仓库才用 Trending 原始简介
    const best = hits.find((h) => h.oneLiner && h.demoPrompt) || hits.find((h) => !h._daily) || hits[0];
    const body = `      ${statbar([["最高星数", fmt(Math.max(...hits.map((h) => h.stars || 0)))], ["上榜期数", String(hits.length)], ["最高周增", `+${fmt(Math.max(...hits.map((h) => h.gain || 0)))}`]])}
      ${best.oneLiner ? `<div class="gh-pos gh-pos-big">${esc(best.oneLiner)}</div>` : ""}
      <div class="gh-chips">${[best.language, best.launch, best.model, best.theme].filter(Boolean).map((c) => `<span class="gh-chip">${esc(c)}</span>`).join("")}</div>
      ${best.demoPrompt ? `<div class="gh-prompt"><span>示范 Prompt</span><code>${esc(best.demoPrompt)}</code></div>` : ""}
      ${(best.scenarios || []).length ? `<div class="gh-scenes"><b>落地场景</b><ul>${best.scenarios.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>` : ""}
      <div class="gh-card-foot"><a href="${esc(best.url)}" target="_blank" rel="noopener">在 GitHub 打开</a></div>
      <h2 class="gh-h2">上榜记录</h2><div class="gh-weeks">${hits.map((h) => h._daily
        ? `<a href="/github/"><b>日榜 / ${esc(periodLabel(h.period))}</b><span>${esc(h.date)}</span><span>第 ${h.rank || "—"} 名 · +${fmt(h.gain)} 星</span></a>`
        : `<a href="/github/weekly/${esc(h.week)}.html"><b>${esc(h.week)}</b><span>${esc(h.date)}</span><span>第 ${h.rank || "—"} 名 · +${fmt(h.gain)} 星</span></a>`).join("")}</div>`;
    await write(`repo/${repoSlug(repo)}.html`, shell({
      title: `${esc(repo)} · GitHub 开源热门项目 | AI 独立制造所`,
      desc: `${esc(repo)}${best.oneLiner ? `：${esc(best.oneLiner)}` : ""}。上榜 ${hits.length} 期，附示范 Prompt 与落地场景。`,
      canonical: `${SITE_URL}/github/repo/${repoSlug(repo)}.html`,
      crumbs: [{ href: "/github/", label: "开源" }, { label: repo }], kicker: "开源观察 · 项目档案",
      h1: repo, lead: `${best.oneLiner || "GitHub Trending 上榜开源项目"}。数据来源与采集时间见页脚，本站只做索引与摘要。`,
      body,
      ld: { "@context": "https://schema.org", "@type": "SoftwareApplication", name: repo, url: best.url, applicationCategory: "DeveloperApplication" }
    }));
  }

  // ── AI Skill 子榜 ───────────────────────────────────────────
  const skillItems = all.filter((i) => /Skill|技能包/.test([i.launch, i.theme].filter(Boolean).join(" ")));
  const uniq = [...new Map(skillItems.map((i) => [i.repo, i])).values()];
  const skillsBody = uniq.length
    ? `      <div class="gh-grid">\n${uniq.map((i) => card(i, true)).join("\n")}\n      </div>`
    : `      <div class="gh-empty-state"><strong>本期还没有命中 AI Skill 关键词的项目</strong>子榜按周报里的「启动方式 / 主题」字段筛选，自动汇总版周报不含主题标签，因此暂时为空。<br>可先看 <a href="/github/">今日热榜与周报</a> 或 <a href="/github/weekly/">周报归档</a>，人工精编周报入库后这里会自动补齐。</div>`;
  await write("skills/index.html", shell({
    title: "AI Skill 开源项目子榜 | AI 独立制造所",
    desc: `从 ${all.length} 条周报记录里筛出 ${uniq.length} 个 Agent 技能包 / AI Skill 项目，附一句话定位、示范 Prompt 与落地场景。`,
    canonical: `${SITE_URL}/github/skills/`, crumbs: [{ href: "/github/", label: "开源" }, { label: "AI Skill 子榜" }], kicker: "开源观察 · AI Skill 子榜",
    h1: "AI Skill 开源项目子榜", lead: `按「启动方式 / 主题」命中 AI Skill 或技能包关键词筛出 ${uniq.length} 个项目，每周随周报更新。`,
    body: skillsBody,
    ld: { "@context": "https://schema.org", "@type": "CollectionPage", name: "AI Skill 开源项目子榜", url: `${SITE_URL}/github/skills/` }
  }));

  // ── RSS ─────────────────────────────────────────────────────
  const rssItems = weeks.slice(0, 14).map((w) => `    <item><title>${esc(w.week)} GitHub 开源周报：${esc(w.theme || w.date)}</title><link>${SITE_URL}/github/weekly/${esc(w.week)}.html</link><guid isPermaLink="true">${SITE_URL}/github/weekly/${esc(w.week)}.html</guid><pubDate>${new Date(`${w.date}T08:00:00+08:00`).toUTCString()}</pubDate><description>${esc(`${w.items.length} 个项目，合计 +${fmt(w.totalGain)} 星。${(w.insights || [])[0] || ""}`)}</description></item>`).join("\n");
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
