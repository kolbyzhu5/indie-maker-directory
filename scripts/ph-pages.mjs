import { BRAND_MARK } from "./brand.mjs";
import { renderHeaderNav } from "./nav-items.mjs";
import { ISSUE, SOURCES, CLUSTERS, DISCUSSIONS, TRENDS, SENTIMENTS, MATCHES } from "./ph-preview-data.mjs";

const TITLE = "AI 产品需求报告 · Product Hunt 四合一报告";
const OFFICIAL = "https://www.producthunt.com/leaderboard/daily";
const routes = [
  { id: "map", label: "机会地图", path: "/ph/", cadence: "周更研判", description: "从新品和社区反馈判断哪些问题值得做，下一步怎样验证。", icon: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 12l7-7"/>' },
  { id: "rank", label: "本站新品榜", path: "/ph/rank/", description: "按北京时间查看最近 14 天本站新收录的可用产品。",  icon: '<path d="M4 19V11m5 8V5m5 14v-6m5 6V8M3 20h18"/>' },
  { id: "community", label: "社区热议", path: "/ph/community/", cadence: "编辑选题", description: "从论坛和产品评论里找出开发者反复遇到的问题。", icon: '<path d="M20 10.8a7.7 7.7 0 0 1-8 7.5H6l-2 2v-6a7.3 7.3 0 0 1-.8-3.5 8.4 8.4 0 0 1 16.8 0Z"/><path d="M8 11h.01m4 0h.01m4 0h.01"/>' },
  { id: "insights", label: "趋势洞察", path: "/ph/insights/", cadence: "周更研判", description: "对照产品供给和用户需求，区分已有人做、值得验证和尚缺证据。", icon: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5M8.5 11.5l2-2 1.5 1.5"/>' },
];

const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const dateText = (day) => day.replaceAll("-", ".");
const external = (url, label) => `<a href="${esc(url)}">${esc(label)} <span aria-hidden="true">↗</span></a>`;
const icon = (shape) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg>`;
const arrow = '<span aria-hidden="true">→</span>';
const sources = (ids) => `<ul class="ph-sources" aria-label="来源">${ids.map((id) => { const s = SOURCES[id]; return `<li>${external(s.url, s.title)}</li>`; }).join("")}</ul>`;
const note = (text) => `<p class="ph-note">${text}</p>`;
const option = (value, label = value) => `<option value="${esc(value)}">${esc(label)}</option>`;

function sectionHead(kicker, title, text = "") {
  return `<header class="ph-section-head"><p class="ph-kicker">${esc(kicker)}</p><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ""}</header>`;
}

function mapPage() {
  const recommendations = CLUSTERS.slice(0, 3).map((c, i) => `<li class="ph-panel ph-rec"><span class="ph-index" aria-hidden="true">0${i + 1}</span><span class="ph-tag">${esc(c.area)}</span><h3>${esc(c.title)}</h3><p>${esc(c.audience)}</p><a class="ph-text-link" href="#${c.id}">看证据与验证动作 ${arrow}</a></li>`).join("");
  const clusters = CLUSTERS.map((c) => `<details class="ph-panel ph-cluster" id="${c.id}"><summary><span><span class="ph-tag">${esc(c.area)}</span><strong>${esc(c.title)}</strong></span><span class="ph-signal">${esc(c.signal)}</span></summary><div class="ph-cluster-body"><dl><div><dt>谁会遇到</dt><dd>${esc(c.audience)}</dd></div><div><dt>实际痛点</dt><dd>${esc(c.pain)}</dd></div><div><dt>已有替代</dt><dd>${esc(c.existing)}</dd></div><div><dt>反例和边界</dt><dd>${esc(c.caveat)}</dd></div></dl><div class="ph-callout"><strong>这一周可以怎么验证</strong><p>${esc(c.experiment)}</p></div>${sources(c.refs)}</div></details>`).join("");
  return `<div class="ph-lead-grid">
    <article class="ph-feature"><div class="ph-feature-copy"><p class="ph-kicker">本期判断 · ${esc(ISSUE.label)}</p><h2>${esc(ISSUE.headline)}</h2><p>${esc(ISSUE.summary)}</p><a class="ph-text-link" href="#verify">展开案例与实验 ${arrow}</a></div>
      <div class="ph-proof" aria-hidden="true"><span>页面状态 <b>已提交</b></span><span>真正要核对 <b>邮件已到件？</b></span></div></article>
    <aside class="ph-panel ph-sidebar" aria-label="近期数据入口"><p class="ph-kicker">数据与证据</p><h2>从新品回到问题</h2><a href="/ph/rank/"><span><strong>本站新品榜</strong><small>查看本站每日新收录的产品</small></span>${arrow}</a><a href="/ph/community/"><span><strong>社区讨论</strong><small>直接打开原帖核对语境</small></span>${arrow}</a><a href="/ph/insights/"><span><strong>本期趋势</strong><small>${esc(ISSUE.coverage)} · 周报归档尚未接入</small></span>${arrow}</a></aside>
  </div>
  <section>${sectionHead("独立开发者优先看", "三个值得验证的方向", "按验证成本和证据清晰度排序，不代表市场规模或付费意愿。")}<ol class="ph-rec-grid">${recommendations}</ol></section>
  <section>${sectionHead("需求集群", "顺着证据看下去", "每条都区分实际痛点、已有方案和目前还不知道的事。")}<div class="ph-stack">${clusters}</div></section>`;
}

function rankDay(day, i) {
  const products = day.products;
  const total = products.length;
  const ai = products.filter((p) => p.ai).length;
  const categories = [...new Set(products.flatMap((p) => p.tags))];
  const stats = [[total, "收录产品"], [ai, "AI 工具"], [total ? `${Math.round(ai / total * 100)}%` : "—", "AI 工具占比"], [categories.length, "覆盖分类"]];
  return `<section class="ph-board" data-board="${esc(day.date)}"${i ? " hidden" : ""}>
    <p class="ph-board-meta"><span class="ph-tag">收录日期</span><time datetime="${esc(day.date)}">${dateText(day.date)}</time></p>
    <dl class="ph-stat-grid">${stats.map(([value, label]) => `<div class="ph-panel"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>
    ${total ? `<div class="ph-filter ph-categories"><strong>分类分布</strong>${categories.map((tag) => `<span class="ph-tag">${esc(tag)} ${products.filter((p) => p.tags.includes(tag)).length}</span>`).join("")}<span class="ph-muted">同一产品可有多个标签。</span></div>
    <ol class="ph-panel ph-ranking" aria-label="本站新收录产品">${products.map((p, j) => `<li data-product data-ai="${p.ai}" data-tags="${esc(JSON.stringify(p.tags))}"><span class="ph-place" aria-hidden="true">${String(j + 1).padStart(2, "0")}</span><div><h3><a href="${esc(p.url)}">${esc(p.name)}</a></h3>${p.summary ? `<p>${esc(p.summary)}</p>` : ""}<div class="ph-tags">${p.tags.map((tag) => `<span class="ph-tag${tag === "AI 工具" ? " ph-ai-tag" : ""}">${esc(tag)}</span>`).join("")}</div></div></li>`).join("")}</ol>`
    : `<p class="ph-panel ph-empty">该日暂无新收录的可用产品。可切换日期查看往期。</p>`}
  </section>`;
}

function rankPage(rankDays) {
  const today = rankDays[0]?.date;
  const head = `<section aria-labelledby="ph-rank-heading"${today ? ` data-directory-day="${esc(today)}"` : ""}><div class="ph-section-head ph-section-row"><div><p class="ph-kicker">独立开发者产品目录</p><h2 id="ph-rank-heading">本站新品榜</h2></div>${external(OFFICIAL, "另看 Product Hunt 官方榜")}</div>`;
  if (!today) return `${head}${note("本站暂无收录数据。")}</section>`;
  return `${head}${note(`榜期更新至 <time datetime="${esc(today)}">${dateText(today)}</time>（北京时间）。展示本站最近 14 天新收录、目前可用的产品；同日按名称排列，不代表热度或质量，也不是 Product Hunt 排名。`)}
    <div class="ph-filter ph-controls" data-controls hidden>
      <label>收录日期 <select id="ph-day">${rankDays.map((d) => option(d.date, dateText(d.date))).join("")}</select></label>
      <label>分类 <select id="ph-category">${option("", "全部分类")}${[...new Set(rankDays.flatMap((d) => d.products.flatMap((p) => p.tags)))].map((tag) => option(tag)).join("")}</select></label>
      <label class="ph-check"><input type="checkbox" id="ph-ai"> 只看 AI 产品</label>
    </div><p class="ph-result" data-rank-result role="status" hidden></p>
    ${rankDays.map(rankDay).join("")}
    <p class="ph-panel ph-empty" data-rank-empty hidden>没有符合当前条件的产品。试试切换分类，或取消「只看 AI 产品」。</p>
    <noscript><p class="ph-note">启用 JavaScript 后可切换榜期和筛选产品。</p></noscript>
  </section>`;
}

function communityPage() {
  const labels = { forum: "论坛话题", launch: "产品评论" };
  return `<section>${sectionHead("从话题回到需求", "最近讨论", "仅展示编辑选题和中文摘要，不搬运楼层，也不编造互动量。日期是采样日期，不是发帖日期。")}<div class="ph-filter ph-controls" data-controls hidden>
    <label>来源 <select id="ph-source">${option("", "全部来源")}${Object.entries(labels).map(([id, label]) => option(id, label)).join("")}</select></label>
    <label>主题 <select id="ph-topic">${option("", "全部主题")}${[...new Set(DISCUSSIONS.map((d) => d.topic))].map((topic) => option(topic)).join("")}</select></label>
  </div><p class="ph-result" data-community-result role="status" hidden></p>
  <div class="ph-stack">${DISCUSSIONS.map((d) => `<article class="ph-panel ph-discussion" id="topic-${d.id}" data-discussion="${d.type}" data-topic="${esc(d.topic)}"><div class="ph-tags"><span class="ph-tag ph-warm">${labels[d.type]}</span><span class="ph-tag">${esc(d.topic)}</span><time datetime="${d.date}">采样 ${dateText(d.date)}</time></div><h3>${esc(SOURCES[d.id].title)}</h3><p>${esc(d.summary)}</p><p class="ph-takeaway"><strong>可验证的启发</strong> ${esc(d.takeaway)}</p>${external(SOURCES[d.id].url, "去 Product Hunt 看原文")}</article>`).join("")}</div>
  <p class="ph-panel ph-empty" data-community-empty hidden>当前没有符合筛选条件的选题。试试放宽来源或主题。</p></section>`;
}

function insightList(entries) {
  return `<div class="ph-stack">${entries.map((item) => `<article class="ph-panel ph-insight"><h3>${esc(item.title)}</h3><p>${esc(item.text)}</p>${sources(item.refs)}</article>`).join("")}</div>`;
}

function insightPage() {
  return `<article class="ph-feature ph-insight-lead"><div class="ph-feature-copy"><p class="ph-kicker">${esc(ISSUE.label)} · ${esc(ISSUE.coverage)}</p><h2>工作区有人做了，真实结果还得有人验</h2><p>先把验证对象缩成一件看得见的事：一次邮件到达、一次记录写入，或一次确实进入了人工审批。</p><a class="ph-text-link" href="#ph-match">看供需对照 ${arrow}</a></div></article>
  <section id="ph-match">${sectionHead("从判断回到证据", "供需对照", "只评价当前样本覆盖情况，不推断全市场是否已有解法。")}<div class="ph-panel ph-match"><div class="ph-match-label" aria-hidden="true"><span>用户在问什么</span><span>产品已做什么</span><span>下一步验证什么</span></div>
  ${MATCHES.map((r) => `<article><div><span class="ph-mobile-label">需求</span><h3>${esc(r.demand)}</h3></div><div><span class="ph-mobile-label">供给</span>${esc(r.supply)}</div><div><span class="ph-mobile-label">待验证</span><a href="/ph/#${r.ref}">${esc(r.gap)}</a><br><span class="ph-tag">${esc(r.verdict)}</span></div></article>`).join("")}</div></section>
  <div class="ph-analysis-grid"><section>${sectionHead("供给侧", "产品趋势")}${insightList(TRENDS)}</section><section>${sectionHead("需求侧", "社区反馈")}${insightList(SENTIMENTS)}</section></div>`;
}

const layout = { map: mapPage, rank: rankPage, community: communityPage, insights: insightPage };
function shell(route, siteUrl, rankDays) {
  const isRank = route.id === "rank";
  const edition = isRank ? "本站收录 · 每日更新" : `模板预览 <span aria-hidden="true">/</span> ${route.cadence}`;
  const subtitle = isRank ? "按日期发现独立开发者新品" : "Product Hunt 四合一报告";
  const footer = isRank ? `<p>数据来源：<a href="/">本站产品目录</a>。</p>` : `<p>来源：${external("https://www.producthunt.com/", "Product Hunt")}。本站与 Product Hunt 无官方隶属关系。</p>`;
  const tabNav = routes.map((tab) => `<a href="${tab.path}"${tab.id === route.id ? ' aria-current="page"' : ""}>${icon(tab.icon)}<span>${tab.label}</span></a>`).join("");
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(isRank ? "本站新品榜 | AI 独立制造所" : route.id === "map" ? TITLE : `${route.label} | ${TITLE}`)}</title>
<meta name="description" content="${esc(route.description)}"><meta name="robots" content="noindex, follow"><link rel="canonical" href="${esc(siteUrl + route.path)}">
<link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/detail.css"><link rel="stylesheet" href="/assets/ph.css">
<script type="module" src="/assets/ph.js"></script></head>
<body class="ph-page ph-${route.id}"><a class="ph-skip" href="#main">跳到正文</a>
<header class="site-header"><a class="brand" href="/" aria-label="AI 独立制造所首页">${BRAND_MARK}<span><strong>AI 独立制造所</strong><small>独立开发者 · AI 工具导航</small></span></a>${renderHeaderNav("zh", route.path)}</header>
<div class="ph-mast"><div class="ph-shell"><nav class="breadcrumb" aria-label="面包屑"><a href="/">首页</a><span class="sep" aria-hidden="true">›</span>${route.id === "map" ? '<span aria-current="page">AI 需求</span>' : '<a href="/ph/">AI 需求</a><span class="sep" aria-hidden="true">›</span><span aria-current="page">' + route.label + '</span>'}</nav>
<div class="ph-mast-line"><div><h1>AI 产品需求报告</h1><p>${subtitle}</p></div><span class="ph-edition">${edition}</span></div>
<nav class="ph-tabs" aria-label="AI 需求专题页面">${tabNav}</nav></div></div>
<main class="ph-shell ph-main" id="main" tabindex="-1">${layout[route.id](rankDays)}</main>
<footer class="ph-shell ph-footer"><p><strong>AI 独立制造所</strong> · ${isRank ? "本站新品榜" : "编辑观察样刊，数据与后台尚未接入。"}</p>${footer}</footer></body></html>`;
}

export function buildPhPages({ siteUrl, rankDays = [] }) {
  return routes.map((route) => [`${route.path.slice(1)}index.html`, shell(route, siteUrl, rankDays)]);
}
