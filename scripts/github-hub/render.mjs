// render.mjs — 从 data/github-trending.json 生成 /github/ 专区全部页面
// 展示规则（条目组件、口径分组、中文定位取值）都在 view.mjs，这里只负责拼页面和写文件。
// 样式在 /detail.css 的「GitHub 开源热门专区」一节；顶栏走 nav-items.mjs 单一定义源。
// 用法：node render.mjs

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { esc, fmt, repoSlug, periodLabel, editorialIndex, pitch, themeOf, rangeOf, dayLabel, groupByPeriod, splitInsight, space, item, bars, compositionRows, evergreenStats } from "./view.mjs";

// 与 pipeline.mjs / fetch.mjs 一致：按脚本位置推导站点根，CI runner 上无本机绝对路径。
const SITE = process.env.INDIEMAKER_SITE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const GH = path.join(SITE, "github");
const SITE_URL = "https://indiemaker.cn";
const { renderHeaderNav } = await import(pathToFileURL(path.join(SITE, "scripts/nav-items.mjs")).href);
const { BRAND_MARK } = await import(pathToFileURL(path.join(SITE, "scripts/brand.mjs")).href);

const isSkill = (i) => /Skill|技能包/.test([i.launch, i.theme].filter(Boolean).join(" "));
const FEATURE = 3; // 前三名单独做大卡，其余进网格
const MID = 4;     // 往期周报页：第 4–7 名用中卡，第 8 名起降为紧凑卡，形成密度梯度
const readable = (s) => String(s).replace(/\s+·\s+/g, "，");

async function main() {
  const data = JSON.parse(await readFile(path.join(SITE, "data/github-trending.json"), "utf8"));
  let zh = {};
  try { zh = JSON.parse(await readFile(path.join(SITE, "data/github-zh.json"), "utf8")); }
  catch (e) { console.log(`  ⚠ 读不到 data/github-zh.json，缺中文定位的项目显示原文：${e.message}`); }
  // 深度档案：自动生成基础档案，人工精写覆盖同一仓库；没档案时保持简版。
  const dossiers = new Map();
  const mergeDossiers = (entries) => {
    for (const [repo, entry] of Object.entries(entries)) if (entry) dossiers.set(repo.toLowerCase(), entry);
  };
  try { mergeDossiers(JSON.parse(await readFile(path.join(SITE, "data/github-dossiers.json"), "utf8"))); }
  catch (e) { console.log(`  ⚠ 读不到 data/github-dossiers.json，详情页跳过自动档案：${e.message}`); }
  // 精写档案覆盖层：人工逐个撰写的深度档案，优先级高于自动生成的版本。
  // 目录里每个 .json 是一个仓库的档案（文件名 = repoSlug.json），逐个覆盖进去。
  try {
    const { readdir } = await import("node:fs/promises");
    const dir = path.join(SITE, "data/github-dossiers-written");
    for (const f of (await readdir(dir)).filter((x) => x.endsWith(".json"))) {
      try {
        mergeDossiers(JSON.parse(await readFile(path.join(dir, f), "utf8")));
      } catch (e) { console.log(`  ⚠ 精写档案 ${f} 解析失败：${e.message}`); }
    }
  } catch {}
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

  // ── 深度档案渲染器 ──────────────────────────────────────────
  // 数据源 data/github-dossiers.json，按 section.type 选渲染形态。只服务写了档案的仓库。
  const safeHref = (u) => /^https?:\/\//i.test(String(u)) ? u : "#";
  const dossierHtml = (d) => {
    if (!d) return "";
    const panel = (title, inner) => `<section class="gh-panel gd-panel"><header class="gh-sec"><h2>${esc(title)}</h2></header>${inner}</section>`;
    const blocks = [];
    if (d.verdict) {
      blocks.push(`<div class="gd-verdict"><span class="gd-verdict-tag">一句话结论</span><p>${esc(d.verdict)}</p>${d.asOf ? `<small>数据核对截至 ${esc(d.asOf)}</small>` : ""}</div>`);
    }
    for (const s of d.sections || []) {
      switch (s.type) {
        case "prose":
          blocks.push(panel(s.title,
            `${(s.paras || []).map((p) => `<p class="gd-p">${esc(p)}</p>`).join("")}${(s.list || []).length ? `<ul class="gd-bullets">${s.list.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`));
          break;
        case "facts":
          blocks.push(panel(s.title, `<dl class="gd-facts">${(s.rows || []).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`));
          break;
        case "people":
          blocks.push(panel(s.title, `${s.note ? `<p class="gd-note">${esc(s.note)}</p>` : ""}<ul class="gd-people">${(s.items || []).map((it) => `<li class="gd-person"><div class="gd-person-top"><strong>${esc(it.name)}</strong><span>${esc(it.role || "")}</span></div>${it.note ? `<p>${esc(it.note)}</p>` : ""}${it.url ? `<a href="${esc(safeHref(it.url))}" target="_blank" rel="noopener">GitHub 主页 →</a>` : ""}</li>`).join("")}</ul>`));
          break;
        case "cards":
          blocks.push(panel(s.title, `<ul class="gd-cards">${(s.items || []).map((it) => `<li><strong>${esc(it.title)}</strong><p>${esc(it.desc)}</p></li>`).join("")}</ul>`));
          break;
        case "steps":
          blocks.push(panel(s.title, `${s.intro ? `<p class="gd-note">${esc(s.intro)}</p>` : ""}<ol class="gd-steps">${(s.items || []).map((it) => `<li><strong>${esc(String(it.title).replace(/^\d+\s*[·.]\s*/, ""))}</strong><p>${esc(it.desc)}</p>${it.code ? `<pre><code>${esc(it.code)}</code></pre>` : ""}</li>`).join("")}</ol>`));
          break;
        case "code":
          blocks.push(panel(s.title, `${s.intro ? `<p class="gd-note">${esc(s.intro)}</p>` : ""}${(s.tree || []).length ? `<pre class="gd-tree"><code>${esc(s.tree.join("\n"))}</code></pre>` : ""}${(s.modules || []).length ? `<dl class="gd-facts gd-modules">${s.modules.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}${(s.stack || []).length ? `<ul class="gd-stack">${s.stack.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}`));
          break;
        case "split": {
          const col = (title, arr, cls) => arr?.length ? `<div class="gd-split-col ${cls}"><h3>${esc(title)}</h3><ul>${arr.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "";
          blocks.push(panel(s.title, `<div class="gd-split-grid">${col("值得用", s.good, "is-good")}${col("要留意", s.watch, "is-watch")}</div>`));
          break;
        }
        case "links":
          blocks.push(panel(s.title, `<ul class="gd-links">${(s.items || []).map(([label, url]) => `<li><a href="${esc(safeHref(url))}" target="_blank" rel="noopener">${esc(label)}<span aria-hidden="true">↗</span></a></li>`).join("")}</ul>`));
          break;
      }
    }
    return `<section class="gd-dossier" id="deep-dive"><div class="gd-chapter"><b>深度解剖</b><p>${d._generated ? "自动整理：仓库 README 与 GitHub 公开数据。功能和安装方式以官方文档为准。" : "基于仓库 README、贡献者数据与公开资料整理，与上方的榜单快照分开看。"}</p></div><div class="gd-body">${blocks.join("")}</div></section>`;
  };

  // ── 公共外壳 ────────────────────────────────────────────────
  // 每页顶部是深色刊头：标题 + 主操作按钮 + 关键数字，右侧可放涨星榜图表。
  function shell({ title, desc, canonical, crumbs, h1, lead, body, ld, date = latest.date, actions = "", stats = [], aside = "" }) {
    const bc = crumbs.map((c, i) => c.href
      ? `<a href="${c.href}"${i === 0 ? ' data-i18n="navGithub"' : ""}>${esc(c.label)}</a><span class="sep">›</span>`
      : `<span class="current">${esc(c.label)}</span>`).join("");
    const statHtml = stats.length ? `<dl class="gh-stats">${stats.map(([k, v, sub]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd>${sub ? `<dd class="gh-stat-sub">${esc(sub)}</dd>` : ""}</div>`).join("")}</dl>` : "";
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
    <header class="gh-hero${aside ? " has-aside" : ""}">
      <div class="gh-hero-main">
        <h1>${esc(h1)}</h1>
        ${lead ? `<p class="gh-lead">${esc(lead)}</p>` : ""}
        ${actions}
      </div>
      ${aside}
      ${statHtml}
    </header>
${body}
  </main>
  <footer class="detail-footer"><p>数据来自 GitHub Trending，截至 ${esc(date)}。本站只做索引与摘要，不镜像代码。</p><p class="footer-links"><a href="/" data-i18n="backHome">首页</a> · <a href="/github/weekly/">往期周报</a> · <a href="/github/feed.xml">RSS</a> · <a href="/submit.html" data-i18n="footerSubmit">免费收录</a></p></footer>
  <script>document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest(".gh-copy");if(!b||!navigator.clipboard)return;navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function(){b.textContent="已复制";b.classList.add("is-done");setTimeout(function(){b.textContent="复制";b.classList.remove("is-done")},1600)})});</script>
</body>
</html>
`;
  }

  // ── 页面积木 ────────────────────────────────────────────────
  const head = (title, note = "", { more = "", count = null } = {}) => `<header class="gh-sec"><h2>${esc(title)}${count != null ? `<span class="gh-count">${count}</span>` : ""}</h2>${note ? `<p>${esc(note)}</p>` : ""}${more}</header>`;
  /** 一级分区：编号 + 标题 + 一句范围说明，下面才是 gh-sec 二级版块。 */
  const chapter = (no, title, desc, id) => `<header class="gh-chapter"${id ? ` id="${esc(id)}"` : ""}><b>${no}</b><div><h2>${esc(title)}</h2><p>${esc(desc)}</p></div></header>`;
  /** 紧凑榜：今日热榜的 12 条按 3 列铺开，与补充榜同属「快照」层，不再挂在长榜单右侧。 */
  const miniPanel = (items, date) => `<section class="gh-block gh-mini t-daily" id="daily">
      ${head("今日热榜", `GitHub 日榜 · ${dayLabel(date)}`, { count: items.length })}
      ${list(items, { depth: "brief", unit: "今日" })}
      ${mtNote(items)}
    </section>`;
  const list = (items, opts = {}, cls = "") => {
    const { from = 1, numbered = true, ...rest } = opts;
    const max = opts.max ?? Math.max(0, ...items.map((i) => i.gain || 0));
    const tag = numbered ? "ol" : "ul";
    return `<${tag} class="gh-list${cls ? ` ${cls}` : ""}">\n${items.map((i, k) => item(i, { ...rest, max, n: numbered ? from + k : null, p: pitchOf(i) })).join("\n")}\n</${tag}>`;
  };
  const buttons = (links) => `<nav class="gh-actions" aria-label="快捷入口">${links.filter(Boolean).map(([href, label, sub, primary]) => `<a class="gh-btn${primary ? "" : " is-ghost"}" href="${href}">${esc(label)}${sub ? `<span>${esc(sub)}</span>` : ""}</a>`).join("")}</nav>`;
  // 刊头右侧的涨星榜：全页唯一的动效（加载时条形依次长出，尊重减少动效设置）
  const race = (items, title) => {
    const list = items.filter((i) => i.gain).slice(0, 5);
    if (list.length < 2) return "";
    const max = list[0].gain;
    return `<figure class="gh-race"><figcaption>${esc(title)}</figcaption><ol>${list.map((i, k) => `<li style="--share:${Math.max(4, i.gain / max * 100).toFixed(1)}%;--i:${k}"><a href="/github/repo/${repoSlug(i.repo)}.html"><span>${esc(i.repo.split("/")[1])}</span><i></i><b>+${fmt(i.gain)}</b></a></li>`).join("")}</ol></figure>`;
  };
  // 机器翻译必须说清楚；没有机器译文时不出现这句话
  const mtNote = (items) => items.some((i) => pitchOf(i)?.by === "mt") ? '<p class="gh-foot">部分项目的中文说明由 GitHub 简介机器翻译而来。</p>' : "";
  const insightPanel = (w, title, cls = "") => w.insights?.length ? `<section class="gh-notes${cls ? ` ${cls}` : ""}" id="insights">
      ${head(title, "编辑判断，不参与排名", { count: w.insights.length })}
      <ul>${w.insights.map(splitInsight).map((s) => `<li>${s.head ? `<h3>${esc(s.head)}</h3>` : ""}<p>${esc(s.body)}</p></li>`).join("")}</ul>
    </section>` : "";
  /** 01 章节：费用 + 形态两组成图，回答「能不能直接用、这波是什么形态」。 */
  const compositionPanel = (w) => {
    const { cost, form } = compositionRows(w);
    const a = bars(cost), b = bars(form);
    if (!a && !b) return "";
    return `<section class="gh-block gh-composition">${head("成本与形态", `按本期 ${w.items.length} 个收录项目统计；字段缺失的项目不计入`)}<div class="gh-composition-grid">${a ? `<div><h3>模型与费用</h3>${a}</div>` : ""}${b ? `<div><h3>项目形态</h3>${b}</div>` : ""}</div></section>`;
  };
  /** 03 章节：跨期趋势，替代语言分布。同一仓库多期上榜只算一次。 */
  const evergreenPanel = (w, wide = false) => {
    const e = evergreenStats(w, weeks);
    if (!e.streak.length) return "";
    const max = e.streak[0].n;
    return `<section class="gh-panel gh-evergreen${wide ? " is-wide-only" : ""}">
      ${head("持续上榜", `按 ${e.weeks} 期周报的上榜记录统计`, { count: e.streak.length })}
      <p class="gh-evergreen-lead"><b>${e.fresh}<span> / ${e.total}</span></b>本期项目是首次上榜</p>
      <ol class="gh-evergreen-list">${e.streak.map((s, k) => `<li style="--share:${Math.round(s.n / max * 100)}%"><a href="/github/repo/${repoSlug(s.repo)}.html"><em>${k + 1}</em><span>${esc(s.repo.split("/")[1])}</span><i></i><b>${s.n} 期</b></a></li>`).join("")}</ol>
      <p class="gh-foot">连续上榜说明热度在延续，不代表项目质量或推荐度。</p>
    </section>`;
  };
  const weekSummary = (w) => themeOf(w) ? readable(themeOf(w)) : w.items.slice(0, 3).map((i) => i.repo.split("/")[1]).join("、");
  const weekLinks = (ws) => `<ul class="gh-archive">${ws.map((w, k) => `<li><a href="/github/weekly/${esc(w.week)}.html"><b>${esc(w.week)}</b><span>${esc(weekSummary(w))}</span><time datetime="${esc(w.date)}">${esc(w.date)}</time><em>${w.items.length} 项</em></a></li>`).join("")}</ul>`;

  /** 周报主体：前三名大卡，其余网格，日榜 / 月榜补充各自成组。首页与每期周报页共用。
   *  compact=true 时把长尾（第 10 名起）降为紧凑卡，避免往期周报页几十张大卡平铺。 */
  function weeklyParts(w, { compact = false } = {}) {
    const { mixed, groups } = groupByPeriod({ ...w, items: w.items.map((i) => ({ ...i, _raw: Boolean(w.generatedFrom) })) });
    const [main, ...extra] = groups;
    const unit = mixed ? "新增" : null;
    const max = Math.max(0, ...main.items.map((i) => i.gain || 0));
    const total = main.items.reduce((n, i) => n + (i.gain || 0), 0);
    const ranked = total > 0;
    const top = main.items.slice(0, FEATURE), after = main.items.slice(FEATURE);
    const rest = compact ? after.slice(0, MID) : after;
    const tail = compact ? after.slice(MID) : [];
    const note = !ranked ? "这一期没有留存新增星数，按原周报顺序排列"
      : mixed ? "日榜、周榜、月榜混合采集，按新增星数排列"
      : `${main.items.length} 个${periodLabel(main.period)}项目合计新增 ${fmt(total)} 星`;
    const EXTRA = {
      daily: ["日榜补充", "当天涨得快的项目。新增星数按当天计算，不与周榜比较"],
      weekly: ["周榜补充", "新增星数按一周计算"],
      monthly: ["月榜补充", "近一个月涨得快的项目。新增星数按整月计算，不与周榜比较"]
    };
    return {
      note, mixed, ranked, total, main,
      feature: `<section class="gh-block" id="top">${head(rest.length ? "前三名" : "本期项目", note)}${list(top, { max, open: true, unit }, "gh-feature")}</section>`,
      rest: rest.length ? `<section class="gh-block">${head(`第 ${FEATURE + 1} 至 ${FEATURE + rest.length} 名`, ranked ? "彩色条是新增星数，以第一名为满格" : "", { count: rest.length })}${list(rest, { max, from: FEATURE + 1, unit }, "gh-grid is-even")}</section>` : "",
      tail: tail.length ? `<section class="gh-block gh-mini t-${main.period}">${head(`第 ${FEATURE + MID + 1} 至 ${main.items.length} 名`, "点「示范 Prompt」展开并复制；点项目名看完整落地场景", { count: tail.length })}${list(tail, { max, from: FEATURE + MID + 1, depth: "brief", promptFold: true, unit })}</section>` : "",
      extras: extra.map((g) => `<section class="gh-block t-${g.period}">${head(...EXTRA[g.period], { count: g.items.length })}${list(g.items, { numbered: false }, "gh-grid gh-grid-3 is-even")}</section>`).join("\n    "),
      ordered: groups.flatMap((g) => g.items)
    };
  }
  const split = (main, side) => side ? `<div class="gh-split"><div class="gh-split-main">${main}</div><aside class="gh-side">${side}</aside></div>` : main;

  // ── 专区首页 ────────────────────────────────────────────────
  const cur = weeklyParts(latest);
  const lead1 = dailyTop[0];
  // 首页三层：① 本周精选（周报主榜）② 每日与补充榜单（三种时间口径的数据快照）③ 观察与归档
  const homeBody = `    ${chapter("01", "本周精选", "每周一从 GitHub Trending 挑出值得上手的项目，附中文定位、示范 Prompt 与落地场景。", "weekly")}
    ${cur.feature}
    ${cur.rest}
    ${compositionPanel(latest)}
    ${chapter("02", "每日与补充榜单", "三个口径分开陈列：今日热榜看当天，日榜补充看当日新增，月榜补充看整月；数字不跨口径比较。", "feeds")}
    ${dailyTop.length ? miniPanel(dailyTop, dailyDate) : ""}
    ${cur.extras}
    ${chapter("03", "观察与归档", "编辑判断、往期回看与持续上榜趋势，用来理解走向，不参与任何排名。", "reading")}
    ${insightPanel(latest, "本周观察", "is-wide")}
    <div class="gh-front gh-end is-paired">
      <section class="gh-panel">${head("往期周报", "", { more: '<a class="gh-btn is-ghost is-small" href="/github/weekly/">查看全部</a>' })}${weekLinks(weeks.slice(0, 6))}</section>
      ${evergreenPanel(latest)}
    </div>`;
  await write("index.html", shell({
    title: "GitHub 开源热门项目 · 每周速递 | AI 独立制造所",
    desc: `每天更新 GitHub 日榜，每周一精选值得上手的开源项目。${themeOf(latest) ? `本周：${readable(themeOf(latest))}。` : ""}附中文定位、示范 Prompt 与落地场景。`,
    canonical: `${SITE_URL}/github/`, crumbs: [{ label: "开源" }], date: dailyTop.length ? dailyDate : latest.date,
    h1: "GitHub 开源热门",
    lead: themeOf(latest) ? `本周看点：${readable(themeOf(latest))}。日榜每天更新，周报每周一挑出值得上手的项目。` : "日榜看今天谁涨得快，周报挑出值得上手的，并写清楚能拿来做什么。",
    actions: buttons([["#weekly", "本周精选", rangeOf(latest), true], dailyTop.length && ["#feeds", "今日与补充", dayLabel(dailyDate), true], ["#reading", "本周观察"], ["/github/skills/", "AI Skill 子榜"], ["/github/weekly/", "往期周报"], ["/github/feed.xml", "RSS"]]),
    aside: cur.ranked ? race(cur.main.items, cur.mixed ? "本周涨星前五" : `本周涨星前五 · ${periodLabel(cur.main.period)}`) : "",
    stats: [
      cur.ranked && ["本周新增星", `+${fmt(cur.total)}`, `${cur.main.items.length} 个${periodLabel(cur.main.period)}项目`],
      ["本周收录", `${latest.items.length} 个项目`, latest.items.length > cur.main.items.length ? `含日榜 / 月榜补充 ${latest.items.length - cur.main.items.length} 个` : ""],
      lead1 && ["今日日榜第一", lead1.repo.split("/")[1], `今日 +${fmt(lead1.gain)} 星`]
    ].filter(Boolean),
    body: homeBody,
    ld: { "@context": "https://schema.org", "@type": "CollectionPage", name: "GitHub 开源热门项目", url: `${SITE_URL}/github/`, inLanguage: "zh-CN", hasPart: cur.ordered.slice(0, 24).map((i) => ({ "@type": "SoftwareApplication", name: i.repo, url: i.url })) }
  }));

  // ── 每期周报页 ──────────────────────────────────────────────
  for (const [idx, w] of weeks.entries()) {
    const part = weeklyParts(w, { compact: true });
    // 03 章节回到双栏：两侧同为白底面板、标题同层，stretch 保证等高不重现高度差
    const side = insightPanel(w, "本期观察", "is-boxed");
    const dist = evergreenPanel(w);
    const distSolo = evergreenPanel(w, true); // 没有观察条目时独占整宽
    const notes = [];
    if (w.generatedFrom) notes.push(`本期由 ${w.generatedFrom.length} 份日快照自动汇总，没有示范 Prompt 和落地场景；人工精编版入库后会替换。`);
    else if (!w.items.every((i) => i.oneLiner && i.gain)) notes.push("这一期的原始周报字段不全，缺失内容留空，没有补写。");
    const newer = weeks[idx - 1], older = weeks[idx + 1];
    const body = `    ${chapter("01", "本期精选", `前三名完整展开，第 ${FEATURE + 1} 至 ${FEATURE + MID} 名中卡，其余按名次排成紧凑榜；点项目名看全部用法。`, "weekly")}
    ${part.feature}
    ${part.rest}
    ${part.tail}
    ${compositionPanel(w)}
    ${part.extras ? `${chapter("02", "补充榜单", "不同时间口径的项目单独成组，新增星数不跨口径比较。", "feeds")}${part.extras}` : ""}
    ${side || dist ? `${chapter("03", "观察与分布", "编辑判断与持续上榜趋势，用来理解走向，不参与排名。", "reading")}${side && dist ? `<div class="gh-front gh-end is-paired">${side}${dist}</div>` : side || distSolo}` : ""}
    ${mtNote(w.generatedFrom ? w.items.map((i) => ({ ...i, _raw: true })) : [])}
    ${notes.map((n) => `<p class="gh-foot">${esc(n)}</p>`).join("")}
    <nav class="gh-pager" aria-label="前后期周报">${older ? `<a class="gh-btn is-ghost" href="/github/weekly/${older.week}.html" rel="prev"><span>上一期</span>${older.week}</a>` : "<span></span>"}<a class="gh-btn is-ghost" href="/github/weekly/">全部周报</a>${newer ? `<a class="gh-btn is-ghost" href="/github/weekly/${newer.week}.html" rel="next"><span>下一期</span>${newer.week}</a>` : "<span></span>"}</nav>`;
    const summary = themeOf(w) ? readable(themeOf(w)) : "GitHub 热门开源项目";
    await write(`weekly/${w.week}.html`, shell({
      title: `GitHub 开源周报 ${w.week}（${w.date}）| AI 独立制造所`,
      desc: `${summary}，${w.items.length} 个项目。${w.items.some((i) => i.demoPrompt) ? "附一句话定位与示范 Prompt。" : ""}`,
      canonical: `${SITE_URL}/github/weekly/${w.week}.html`, date: w.date,
      crumbs: [{ href: "/github/", label: "开源" }, { href: "/github/weekly/", label: "往期周报" }, { label: w.week }],
      h1: `开源周报 ${w.week}`, lead: themeOf(w) ? `${summary}。` : "",
      actions: buttons([["#top", "前三名", "", true], w.insights?.length && ["#insights", "本期观察"], older && [`/github/weekly/${older.week}.html`, "上一期"], newer && [`/github/weekly/${newer.week}.html`, "下一期"]]),
      aside: part.ranked ? race(part.main.items, "本期涨星前五") : "",
      stats: [
        part.ranked && ["合计新增星", `+${fmt(part.total)}`, `${part.main.items.length} 个${part.mixed ? "" : periodLabel(part.main.period)}项目`],
        ["收录项目", `${w.items.length} 个`],
        ["统计区间", rangeOf(w)]
      ].filter(Boolean),
      body,
      ld: { "@context": "https://schema.org", "@type": "ItemList", name: `GitHub 开源周报 ${w.week}`, numberOfItems: w.items.length, itemListElement: part.ordered.map((i, n) => ({ "@type": "ListItem", position: n + 1, name: i.repo, url: i.url })) }
    }));
  }

  // ── 周报归档 ────────────────────────────────────────────────
  await write("weekly/index.html", shell({
    title: "GitHub 开源周报归档 | AI 独立制造所",
    desc: `按周回看 ${weeks.length} 期 GitHub 开源热门周报，共 ${all.length} 条项目记录。`,
    canonical: `${SITE_URL}/github/weekly/`, crumbs: [{ href: "/github/", label: "开源" }, { label: "往期周报" }],
    h1: "往期开源周报", lead: "每周一更新。点进任意一期，看当周前三名、完整榜单和编辑观察。",
    actions: buttons([[`/github/weekly/${latest.week}.html`, "最新一期", latest.week, true], ["/github/", "返回开源热门"]]),
    stats: [["周报期数", `${weeks.length} 期`], ["项目记录", `${all.length} 条`], ["不重复仓库", `${new Set(all.map((i) => i.repo)).size} 个`]],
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
    const dossier = dossiers.get(repo.toLowerCase());
    // 人工周报内容优先做主描述；日榜独有仓库用中文定位 + GitHub 原始简介
    const best = hits.find((h) => h.oneLiner && h.demoPrompt) || hits.find((h) => !h._daily) || hits[0];
    const p = pitchOf(best) || hits.map(pitchOf).find(Boolean);
    const source = hits.find((h) => h._raw && h.oneLiner && h.oneLiner !== p?.text)?.oneLiner;
    const stars = Math.max(0, ...hits.map((h) => h.stars || 0));
    const gainMax = Math.max(0, ...hits.map((h) => h.gain || 0));
    const hasGuide = best.demoPrompt || best.scenarios?.length;
    const gainText = (h) => h.gain ? `+${fmt(h.gain)}` : "—";
    const unitText = (h) => h.gain ? (h._mixed ? "新增" : { daily: "当日新增", weekly: "当周新增", monthly: "当月新增" }[h.period] || "新增") : "未留存新增星数";
    const log = `<section class="gh-panel">
        ${head("上榜记录", "", { count: hits.length })}
        <ul class="gh-log">${[...hits].sort((a, b) => b.date.localeCompare(a.date) || (a._daily ? -1 : 1)).map((h) => `<li class="t-${h.period || "weekly"}"><a href="${h._daily ? "/github/" : `/github/weekly/${esc(h.week)}.html`}"><em>${periodLabel(h.period)}</em><b>${h._daily ? "今日榜单快照" : `周报 ${esc(h.week)}`}</b><time datetime="${esc(h.date)}">${esc(h.date)}</time><span><strong>${gainText(h)}</strong>${unitText(h)}</span></a></li>`).join("")}</ul>
      </section>`;
    const main = hasGuide || source ? `<section class="gh-panel">
        ${hasGuide ? `${head("怎么用")}${list([{ ...best, gain: null, stars: null }], { numbered: false, open: true, max: 0, actions: false }, "gh-solo")}` : ""}
        ${source ? `<div class="gh-source-wrap">${head("GitHub 简介")}<p class="gh-source" lang="en">${esc(source)}</p></div>` : ""}
      </section>` : "";
    await write(`repo/${repoSlug(repo)}.html`, shell({
      title: `${repo} · GitHub 开源热门项目 | AI 独立制造所`,
      desc: `${repo}${p ? `：${p.text}` : ""}。共 ${hits.length} 条上榜记录${best.demoPrompt ? "，附示范 Prompt" : ""}。`,
      canonical: `${SITE_URL}/github/repo/${repoSlug(repo)}.html`, date: hits.map((h) => h.date).sort().at(-1),
      crumbs: [{ href: "/github/", label: "开源" }, { label: repo }],
      h1: repo, lead: space(p?.text),
      actions: `<nav class="gh-actions"><a class="gh-btn" href="${esc(best.url)}" target="_blank" rel="noopener">在 GitHub 打开</a>${dossier ? `<a class="gh-btn is-ghost" href="#deep-dive">看深度解剖 ↓</a>` : ""}<a class="gh-btn is-ghost" href="/github/">返回开源热门</a></nav>`,
      stats: [stars && ["GitHub 星数", fmt(stars), "上榜期间的最高记录"], ["上榜次数", `${hits.length} 次`], gainMax && ["单次最高新增", `+${fmt(gainMax)}`]].filter(Boolean),
      body: `    ${main ? split(main, log) : log}${dossierHtml(dossier)}`,
      ld: { "@context": "https://schema.org", "@type": "SoftwareApplication", name: repo, url: best.url, applicationCategory: "DeveloperApplication" }
    }));
  }

  // ── AI Skill 子榜 ───────────────────────────────────────────
  // 同一仓库多期上榜时取最近一期（weeks 为倒序，先到先得）
  const uniq = [];
  const seen = new Set();
  for (const i of all) if (isSkill(i) && !seen.has(i.repo)) { seen.add(i.repo); uniq.push(i); }
  const skillsBody = uniq.length
    ? `    <section class="gh-block">${head("全部技能项目", "按上榜时间倒序", { count: uniq.length })}<ul class="gh-list gh-grid gh-grid-3">\n${uniq.map((i) => item(i, { p: pitchOf(i), week: i.week, unit: i._mixed ? "新增" : null })).join("\n")}\n</ul></section>`
    : '    <section class="gh-panel gh-empty"><h2>这里暂时没有项目</h2><p>子榜从周报里筛选 AI Skill 类项目。可以先看<a href="/github/">今日热榜</a>或<a href="/github/weekly/">往期周报</a>。</p></section>';
  await write("skills/index.html", shell({
    title: "AI Skill 开源项目子榜 | AI 独立制造所",
    desc: `从 ${all.length} 条周报记录里筛出 ${uniq.length} 个 Agent 技能包 / AI Skill 项目，附一句话定位与示范 Prompt。`,
    canonical: `${SITE_URL}/github/skills/`, crumbs: [{ href: "/github/", label: "开源" }, { label: "AI Skill 子榜" }],
    h1: "AI Skill 子榜", lead: "从历期周报里筛出的 Agent 技能包和 AI Skill 项目，每个都附示范 Prompt，可以直接复制去试。",
    actions: buttons([["/github/", "返回开源热门", "", true], ["/github/weekly/", "往期周报"]]),
    stats: [["技能项目", `${uniq.length} 个`], ["覆盖周报", `${new Set(uniq.map((i) => i.week)).size} 期`], ["最近上榜", uniq[0]?.week || "—"]],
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