import { LOCALES, t, setLocale, getCurrentLocale, getSavedLocale, browserLocale, detectLocaleByIP, categoryName } from "./i18n.js";
import { expandQuery, matchesGroups, suggest, HOT_SCENES } from "./semantic-search.js";

const state = {
  data: null,
  slugMap: new Map(), // id -> 详情页 slug（与 scripts/build.mjs 逻辑一致）
  descEnMap: null,    // id -> { descEn }（英文界面的机翻描述，异步加载）
  nameEnMap: null,    // id -> { nameEn }（英文界面的机翻产品名，异步加载；slug 不变只改展示名）
  cityEnMap: null,    // 中文城市/地区名 -> 英文（data/cities-en.json，与 scripts/en-pages.mjs 的 CITY_EN 同源）
  query: "",
  edition: "all",
  statuses: new Set(["online", "developing"]),
  category: "",
  sort: "newest",
  limit: 48,
  smartOpen: false,  // 智能下拉是否展开
  smartIndex: -1,    // 键盘选中的下拉项
  lastResultCount: 0 // 最近一次筛选的结果数（搜索埋点判零结果用）
};

const elements = {
  search: document.querySelector("#searchInput"),
  clear: document.querySelector("#clearSearch"),
  quickTags: document.querySelector("#quickTags"),
  grid: document.querySelector("#projectGrid"),
  empty: document.querySelector("#emptyState"),
  resultCount: document.querySelector("#resultCount"),
  activeFilter: document.querySelector("#activeFilter"),
  loadMore: document.querySelector("#loadMore"),
  sort: document.querySelector("#sortSelect"),
  langToggle: document.querySelector("#langToggle"),
  smartPanel: document.querySelector("#smartPanel")
};

const editionKeyMap = { main: "editionMain", programmer: "editionProgrammer", game: "editionGame" };
const escapeHTML = (value = "") => value.replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]);
const normalize = (value = "") => value.toLowerCase().normalize("NFKC");

// ── 数据文本清洗（与 scripts/build.mjs 的 cleanText 必须保持一致）──
// 上游仓库的 description / maker 里混有 Markdown 语法，前端渲染卡片时会露出
// 「- [GitHub 仓库](https://...)」这类残骸。这里只做语法→纯文本的降级还原。
function cleanText(value = "") {
  return String(value)
    .replace(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, (_, text, url) => text.trim() || url)
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/__([^_\n]+)__/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ── slug 生成（必须与 scripts/build.mjs 完全一致，否则详情链接会 404）──
function asciiSlug(name) {
  return String(name).toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
function hash8(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, "0");
}
function buildSlugMap(projects) {
  const baseCount = new Map();
  for (const p of projects) {
    const base = asciiSlug(p.name) || "project";
    baseCount.set(base, (baseCount.get(base) || 0) + 1);
  }
  const map = new Map();
  const used = new Set();
  for (const p of projects) {
    const base = asciiSlug(p.name) || "project";
    let slug = baseCount.get(base) === 1 ? base : `${base}-${hash8(p.id).slice(0, 6)}`;
    // 二次碰撞兜底：djb2 高 24 位对「只差末位」的相邻 id（如 custom-20261130-10/-14）会撞车，
    // 先到者保留原 slug（URL 不变），后到者改用完整 8 位 hash，再不行加序号
    if (used.has(slug)) slug = `${base}-${hash8(p.id)}`;
    for (let n = 2; used.has(slug); n++) slug = `${base}-${hash8(p.id)}-${n}`;
    used.add(slug);
    map.set(p.id, slug);
  }
  return map;
}
// ───────────────────────────────────────────────────────────────

function readURLState() {
  const params = new URLSearchParams(location.search);
  state.query = params.get("q") || "";
  state.edition = ["main", "programmer", "game"].includes(params.get("edition")) ? params.get("edition") : "all";
  state.category = params.get("category") || "";
  elements.search.value = state.query;
  document.querySelector(`input[name="edition"][value="${state.edition}"]`).checked = true;
}

// Umami 追踪器会挂钩 history.replaceState/pushState（挂在 history 实例上），
// URL 一变就上报 1 次 pageview。而搜索框每停顿一次、每次点筛选都会 render() → syncURL()，
// 于是「筛一下」被当成「换了个页面」反复计数（实测单个搜索框吃掉全窗口 66% 的浏览数，
// 并污染「多路径 = 真人」这条判据）。加大防抖无效 —— 打字间隔实测 1–11s。
// 解法：URL 照常更新（筛选结果仍可复制分享），但绕开被挂钩的实例方法，直接调原型上的
// 原生方法 → Umami 收不到 URL 变化，不再记 pageview。
// 真正的页面跳转是整页加载，不经过这里，所以不会漏记任何真实 pageview。
function syncURL() {
  const params = new URLSearchParams();
  if (state.query) params.set("q", state.query);
  if (state.edition !== "all") params.set("edition", state.edition);
  if (state.category) params.set("category", state.category);
  const next = params.size ? `?${params}` : location.pathname;
  try {
    History.prototype.replaceState.call(history, null, "", next);
  } catch {
    history.replaceState(null, "", next); // 兜底：宁可多记一次，也不能让 URL 不更新
  }
}

// ── 搜索行为结构化埋点 ────────────────────────────────────────────────
// 约束：Umami 免费版 /events 接口【不返回自定义事件的 data 字段】（2026-11-30 实测：
// site-filter 的 kind、lang-switch 的 to 全部丢失）。所以搜索词必须编进【事件名】本身，
// 否则拉不回来看不到。URL 的 ?q= 作为第二信源（syncURL 已写入，日报可交叉验证）。
//
// 事件名规范（search-log 解析器依赖此格式，改动必须同步 umami-report.mjs）：
//   search|<词>         用户提交了一次搜索（source=input/scene/suggest 放 URL 无法带，见下）
//   search0|<词>        搜索结果数为 0（最有价值：暴露选品缺口 / 词典缺失）
//   scene|<词>          点击了智能下拉里的「热门场景词」（<词>是场景标签，如"抠图去背景"）
//   suggest|<词>        点击了智能下拉里的「联想词」（<词>是产品名/分类名）
//   src-scene|<词>      通过场景词触发的搜索（把来源与搜索词绑在同一事件里）
//   src-suggest|<词>    通过联想词触发的搜索
//   conv|detail|<词>    搜索后点进了详情页
//   conv|outbound|<词>  搜索后点了外链出站
// 词用 encodeURIComponent 编码（避免 | 分隔冲突 + 中文正常入库），日报侧 decode。
// 所有事件都不改 URL、不产生 pageview（syncURL 已绕开 Umami 挂钩）。

const SEARCH_EVENT = "search";
const encTerm = (s) => encodeURIComponent(String(s ?? "").slice(0, 80));
function trackEvent(name) {
  try { window.umami?.track?.(name); } catch { /* 埋点失败不影响功能 */ }
}

// 一次「完整搜索」= 用户停止输入后的最终 query。去掉旧的 800ms 防抖去重（会丢记录），
// 改为：每次 render 里若 query 非空且与上次上报不同，就上报一次。同一 query 反复 render
// （改排序/翻页）不重复上报；清空再输入同一词算新的一次（lastLoggedQuery 被清空）。
let lastLoggedQuery = null;
function logSearch(query, resultCount, source) {
  const q = String(query || "").trim();
  if (!q) { lastLoggedQuery = null; return; }
  if (q === lastLoggedQuery) return;
  lastLoggedQuery = q;
  const term = encTerm(q);
  trackEvent(`${SEARCH_EVENT}|${term}`);
  if (resultCount === 0) trackEvent(`search0|${term}`);
  if (source === "scene") trackEvent(`src-scene|${term}`);
  else if (source === "suggest") trackEvent(`src-suggest|${term}`);
}

// 场景词/联想词点击：与 logSearch 的 source 事件区分开——这里记录「下拉本身被用了」，
// 即使点击后用户没等搜索完成也能留下信号。
function logPanelClick(kind, label) {
  trackEvent(`${kind}|${encTerm(label)}`);
}

// 搜索后的转化：点详情/点出站。词取当前 state.query（用户此刻正处于搜索结果里）。
function logConversion(type) {
  const q = String(state.query || "").trim();
  if (!q) return; // 没在搜索态，不算搜索转化
  trackEvent(`conv|${type}|${encTerm(q)}`);
}

// 其余筛选（edition/status/sort/category）沿用 site-filter，保留 800ms 去重即可。
let filterReportTimer;
function reportFilterUse(kind) {
  clearTimeout(filterReportTimer);
  filterReportTimer = setTimeout(() => {
    try { window.umami?.track?.("site-filter", { kind }); } catch { /* 埋点失败不影响功能 */ }
  }, 800);
}

function filteredProjects() {
  // 智能语义匹配：把「抠图」「去背景」「把视频转文字」这类大白话/场景词
  // 扩展成同义词组，组内 OR、组间 AND。纯前端词典，不依赖后端与 LLM。
  // 兼容英文界面：expandQuery 对中英触发词都做了映射。
  const groups = expandQuery(state.query, getCurrentLocale());
  const list = state.data.projects.filter((project) => {
    if (state.edition !== "all" && project.edition !== state.edition) return false;
    if (!state.statuses.has(project.status)) return false;
    if (state.category && !project.categories.includes(state.category)) return false;
    if (!groups.length) return true;
    const haystack = normalize([project.name, displayName(project), project.description, project.maker, project.city, ...project.categories].join(" "));
    return matchesGroups(groups, haystack, normalize(state.query));
  });
  return list.sort((a, b) => {
    if (state.sort === "name") return displayName(a).localeCompare(displayName(b), getCurrentLocale() === "zh" ? "zh-CN" : "en");
    if (state.sort === "maker") return a.maker.localeCompare(b.maker, getCurrentLocale() === "zh" ? "zh-CN" : "en");
    return b.addedAt.localeCompare(a.addedAt);
  });
}

// 外链点击埋点属性。与 scripts/build.mjs 的 outboundAttrs() 必须保持一致，
// 否则「静态快照卡片」与「JS 重绘卡片」会被记成两套口径。
// 首页卡片由本文件整体重绘（render() 里 grid.innerHTML = …），所以这里的埋点是主路径，
// SSR 那份只是首屏快照。声明式属性由追踪器在 document 上做事件委托捕获，动态元素同样有效。
function outboundAttrs(placement, slug) {
  const target = slug ? ` data-umami-event-target="${slug}"` : "";
  return ` data-umami-event="outbound" data-umami-event-placement="${placement}"${target}`;
}

// 英文界面下详情链接指向英文镜像页（en/p/），中文界面保持 /p/
function detailHref(slug) {
  return `${getCurrentLocale() === "en" ? "/en/p" : "/p"}/${slug}.html`;
}

// 英文界面下的展示名（data/names-en.json 机翻；加载完成前回退原始名）
function displayName(project) {
  return (getCurrentLocale() === "en" && state.nameEnMap?.[project.id]?.nameEn) || project.name;
}

// 英文界面下的城市展示（data/cities-en.json，与 en-pages.mjs 的 CITY_EN 同源）。
// 已知中国城市→拼音、省份→英文、海外→英文；URL/人名/单字符等脏值 → 空串（隐藏）。非英文界面原样返回。
const _isGarbageCity = (v) => /^(https?:|mailto:|www\.|github\.com|twitter\.com|xiaoyuzhoufm|okjk\.co)/i.test(String(v).trim()) || /^[@.#]/.test(v) || (v.length <= 1 && !(state.cityEnMap && state.cityEnMap[v]));
function displayCity(raw) {
  if (!raw) return "";
  const v = String(raw).trim();
  if (!v) return "";
  if (getCurrentLocale() !== "en") return v;
  // 映射未加载时先原样返回（加载完成后 render 会重绘），避免误过滤
  if (!state.cityEnMap) return v;
  if (_isGarbageCity(v)) return "";
  if (state.cityEnMap[v]) return state.cityEnMap[v];
  // 已是纯英文/数字组合 → 规范化首字母大写
  if (!/[\u4e00-\u9fff]/.test(v) && /^[A-Za-z0-9 .,·&\-']+$/.test(v)) return v.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  return ""; // 含中文且不在映射表 → 隐藏
}

function cardTemplate(project, index) {
  const city = displayCity(project.city) ? ` · ${escapeHTML(displayCity(project.city))}` : "";
  const tags = project.categories.slice(0, 3).map((tag) => `<span>${escapeHTML(categoryName(tag))}</span>`).join("");
  const editionLabel = t(editionKeyMap[project.edition] || "editionMain");
  const slug = state.slugMap.get(project.id);
  // 英文界面 + 已有翻译时显示英文描述（data/descriptions-en.json，异步加载）
  const desc = (getCurrentLocale() === "en" && state.descEnMap?.[project.id]?.descEn) || project.description;
  const visit = `<a class="visit" href="${escapeHTML(project.url)}" target="_blank" rel="noreferrer"${outboundAttrs("card", slug)}>${t("cardVisit")}</a>`;
  const detail = slug
    ? `<span class="card-links"><a class="detail" href="${detailHref(slug)}">${t("cardDetail")}</a>${visit}</span>`
    : visit;
  return `<article class="project-card" style="animation-delay:${Math.min(index, 12) * 22}ms">
    <div class="card-top"><span class="edition-badge">${editionLabel}</span><time class="card-date">${project.addedAt}</time></div>
    <h2><a href="${slug ? detailHref(slug) : escapeHTML(project.url)}"${slug ? "" : ' target="_blank" rel="noreferrer"'}>${escapeHTML(displayName(project))}</a></h2>
    <p>${escapeHTML(desc)}</p>
    <div class="card-tags">${tags}</div>
    <div class="card-footer"><span class="maker">${escapeHTML(project.maker)}${city}</span>${detail}</div>
  </article>`;
}

function render() {
  if (!state.data) return;
  const projects = filteredProjects();
  state.lastResultCount = projects.length;
  // 每次有 query 的渲染都尝试上报；logSearch 内部去重（同词只记一次）。
  // 搜索词编码进事件名，结果数决定 search0 事件——零结果是最有价值的信号。
  logSearch(state.query, projects.length, state.lastSearchSource);
  state.lastSearchSource = null; // 来源只绑第一次，避免后续 render 重复打 source 事件
  elements.resultCount.textContent = t("resultsCount", projects.length);
  const filters = [
    state.query && `“${state.query}”`,
    state.edition !== "all" && t(editionKeyMap[state.edition]),
    state.category
  ].filter(Boolean);
  elements.activeFilter.textContent = filters.join(" · ");
  elements.grid.innerHTML = projects.slice(0, state.limit).map(cardTemplate).join("");
  elements.grid.hidden = projects.length === 0;
  elements.empty.hidden = projects.length !== 0;
  elements.loadMore.hidden = projects.length <= state.limit;
  const remaining = Math.min(48, projects.length - state.limit);
  elements.loadMore.lastChild.textContent = `${t("resultsLoadMoreCount", remaining)} ↓`;
  document.querySelectorAll("#quickTags button").forEach((button) => button.classList.toggle("active", button.dataset.category === state.category));
  syncURL();
}

function reset() {
  state.query = "";
  state.edition = "all";
  state.category = "";
  state.statuses = new Set(["online", "developing"]);
  state.limit = 48;
  elements.search.value = "";
  document.querySelector('input[name="edition"][value="all"]').checked = true;
  document.querySelectorAll('input[name="status"]').forEach((input) => { input.checked = input.value !== "inactive"; });
  render();
}

// ── 智能搜索下拉（零后端）──────────────────────────────────────────
// 两种状态：
//   ① 空输入 + 聚焦 → 展示「热门场景词」（点一下就按场景搜，教用户会搜）
//   ② 有输入 → 展示联想词（产品名/分类前缀匹配）+ 一行「用大白话回车搜索」
// 下拉是纯粹的辅助，最终筛选仍走 filteredProjects 的语义匹配。
function panelItems() {
  const q = normalize(elements.search.value);
  if (!q) {
    return (HOT_SCENES[getCurrentLocale()] || HOT_SCENES.zh).map((s) => ({ kind: "scene", label: s.label, value: s.q }));
  }
  const hits = suggest(elements.search.value, state.data?.projects || [], 6);
  return hits.map((name) => ({ kind: "suggest", label: name, value: name }));
}

function renderSmartPanel() {
  const panel = elements.smartPanel;
  if (!panel) return;
  if (!state.smartOpen || !state.data) { panel.hidden = true; return; }
  const items = panelItems();
  const q = normalize(elements.search.value);
  // 有输入但联想为空（例如输入的是场景词）：给一行「回车智能搜索」提示，
  // 避免下拉凭空消失让用户以为没反应。搜索本身仍走 filteredProjects 的语义匹配。
  if (!items.length) {
    if (!q) { panel.hidden = true; return; }
    panel.innerHTML = `<div class="smart-panel-head">${escapeHTML(t("smartPlainHint"))}</div>`;
    panel.hidden = false;
    return;
  }
  const head = q ? t("smartSuggestTitle") : t("smartSceneTitle");
  const rows = items.map((item, i) =>
    `<button type="button" class="smart-item${i === state.smartIndex ? " is-active" : ""}" data-smart-index="${i}" data-smart-value="${escapeHTML(item.value)}" data-smart-label="${escapeHTML(item.label)}">` +
      `<span class="smart-item-kind ${item.kind}">${item.kind === "scene" ? escapeHTML(t("smartSceneBadge")) : escapeHTML(t("smartSuggestBadge"))}</span>` +
      `<span class="smart-item-label">${escapeHTML(item.label)}</span>` +
      `<span class="smart-item-go" aria-hidden="true">↗</span>` +
    `</button>`
  ).join("");
  panel.innerHTML = `<div class="smart-panel-head">${escapeHTML(head)}</div><div class="smart-panel-list">${rows}</div>`;
  panel.hidden = false;
}

function openSmartPanel() {
  state.smartOpen = true;
  state.smartIndex = -1;
  elements.search.setAttribute("aria-expanded", "true");
  renderSmartPanel();
}

function closeSmartPanel() {
  state.smartOpen = false;
  state.smartIndex = -1;
  elements.search.setAttribute("aria-expanded", "false");
  if (elements.smartPanel) elements.smartPanel.hidden = true;
}

function applySmartValue(value, source, label) {
  elements.search.value = value;
  state.query = value.trim();
  state.limit = 48;
  // 来源传给 render 里的 logSearch，绑定到 search 事件（scene/suggest 来源事件）
  state.lastSearchSource = source || null;
  // 下拉项被点击本身就是信号：记录用户看到的 label（场景词"抠图去背景"比 value"抠图"更有意义）
  if (source === "scene" || source === "suggest") logPanelClick(source, label || value);
  closeSmartPanel();
  render();
}

// 注入 ItemList 结构化数据（帮助 Google 展示富结果）
// ⚠️ item 的 url 必须指向【本站在该产品上的详情页】，而不是产品官网。
// 目录站的「条目」就是本站的收录页；指向外站既不符合语义，也把权重让了出去。
const SITE_URL = "https://indiemaker.cn";
function injectItemListJSONLD() {
  if (!state.data) return;
  const items = state.data.projects.slice(0, 10).map((project, index) => ({
    "@type": "ListItem",
    "position": index + 1,
    "name": displayName(project),
    "url": `${SITE_URL}/p/${state.slugMap.get(project.id)}.html`
  }));
  const ld = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "name": "全网独立开发者及OPC产品列表",
    "itemListElement": items
  };
  document.querySelectorAll('script[data-seo="itemlist"]').forEach((node) => node.remove());
  const script = document.createElement("script");
  script.type = "application/ld+json";
  script.dataset.seo = "itemlist";
  script.textContent = JSON.stringify(ld);
  document.head.appendChild(script);
}

// 应用 locale：更新所有 data-i18n 元素
function applyLocale() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    // 元素若带 data-i18n-attr，只更新属性，不覆盖子内容
    if (el.hasAttribute("data-i18n-attr")) {
      el.setAttribute(el.getAttribute("data-i18n-attr"), t(key));
    } else {
      el.textContent = t(key);
    }
  });
  // 同一个元素既翻译属性又翻译文本时（如带 aria-label 的按钮），用 data-i18n-text 补充
  document.querySelectorAll("[data-i18n-text]").forEach((el) => {
    el.textContent = t(el.getAttribute("data-i18n-text"));
  });
  // 分类名（含首页频道入口里的榜单名与分类名）：data-i18n-cat 存的是中文原名，
  // 按当前 locale 经 categoryName() 映射成界面语言。此前 SSR 卡片标签没人处理这层，
  // 切到英文时分类标签仍是中文，与此处一并修掉。
  document.querySelectorAll("[data-i18n-cat]").forEach((el) => {
    el.textContent = categoryName(el.getAttribute("data-i18n-cat"));
  });
  // 页脚「关于本站」：英文界面下指向英文版 About（/en/about.html），中文界面回 /about.html
  document.querySelectorAll('a[data-i18n="aboutLink"]').forEach((a) => {
    a.setAttribute("href", getCurrentLocale() === "en" ? "/en/about.html" : "/about.html");
  });
  // 首页支持入口随界面语言直达对应 About 支持区，不改变其他页脚或数据逻辑。
  document.querySelectorAll(".imd-footer .footer-support-link").forEach((a) => {
    a.setAttribute("href", getCurrentLocale() === "en" ? "/en/about.html#support" : "/about.html#support");
  });
  // 动态重建：需要根据 locale 重绘
  const isZh = getCurrentLocale() === "zh";
  document.documentElement.lang = isZh ? "zh-CN" : "en";
  document.title = isZh ? "AI 独立制造所 - 独立开发者项目导航 | AI 工具合集" : "Indie Maker · AI tools directory for indie developers";
  // 产品数动态化：优先用真实数据，避免硬编码数字过时拖累 SERP 相关性
  const totalCount = state.data?.counts?.total;
  const totalLabel = totalCount ? `${totalCount.toLocaleString("zh-CN")}+` : "2900+";
  const desc = isZh
    ? `发现全网独立开发者及OPC创造的网站、应用、工具与游戏，每日自动同步更新。涵盖 AI 工具、音视频、效率工具、开发工具、独立游戏等 ${totalLabel} 精选产品。`
    : `Discover websites, apps, tools and games built by indie developers and OPCs worldwide, synced daily. ${totalLabel} handpicked products across AI, productivity, dev tools and more.`;
  document.querySelector('meta[name="description"]')?.setAttribute("content", desc);
  document.querySelector('meta[property="og:title"]')?.setAttribute("content", document.title);
  document.querySelector('meta[property="og:description"]')?.setAttribute("content", desc);
  document.querySelector('meta[name="twitter:title"]')?.setAttribute("content", document.title);
  document.querySelector('meta[name="twitter:description"]')?.setAttribute("content", desc);
  if (state.data) {
    const total = state.data.counts.total;
    const loc = getCurrentLocale();
    document.querySelector("#heroTotal").textContent = loc === "zh" ? total.toLocaleString("zh-CN") : total.toLocaleString("en");
    document.querySelector("#syncTime").textContent = t("syncTime", new Date(state.data.generatedAt));
    render();
  }
}

// 重绘「依赖 locale 的动态内容」（分类胶囊、卡片网格、总量与同步时间）。
// 这些是 JS 用 innerHTML 渲染出来的，身上没有 data-i18n 标记，applyLocale() 覆盖不到，
// 因此切换语言时必须单独重绘一次，否则会出现「界面文案切了、分类胶囊没切」的割裂。
function renderLocaleDependent() {
  if (!state.data) return;
  const loc = getCurrentLocale();
  const total = state.data.counts.total;
  const heroTotal = document.querySelector("#heroTotal");
  if (heroTotal) heroTotal.textContent = loc === "zh" ? total.toLocaleString("zh-CN") : total.toLocaleString("en");
  const syncEl = document.querySelector("#syncTime");
  if (syncEl) syncEl.textContent = t("syncTime", new Date(state.data.generatedAt));
  const categories = Object.entries(state.data.categoryCounts).sort((a, b) => b[1] - a[1]).slice(0, 9);
  elements.quickTags.innerHTML = categories.map(([name, count]) => `<button type="button" data-category="${escapeHTML(name)}">${escapeHTML(categoryName(name))} <small>${count}</small></button>`).join("");
  if (state.smartOpen) renderSmartPanel(); // 下拉标题/场景词随语言切换
  render();
}

function toggleLocale() {
  const next = getCurrentLocale() === "zh" ? "en" : "zh";
  setLocale(next);
  applyLocale();
  renderLocaleDependent();
  document.documentElement.lang = next === "zh" ? "zh-CN" : "en";
  ensureEnDescriptions();
  // 语言切换量：用来判断英文界面的真实需求强度（站内海外访客占 46%，但「会点切换」才是真需求）。
  // 这里用命令式而非 data-umami-event：「目标语言」每次点击都在翻转，属性只能写死一个值。
  // 追踪尚在加载时不报错、也不补发 —— 切语言是低价值事件，丢一两条无妨。
  window.umami?.track("lang-switch", { to: next });
}

// 英文界面下的描述/产品名映射（scripts/translate*.mjs 生成的机翻，中文原文不动）。
// 异步加载：加载完成前卡片显示中文原文，完成后重渲染一次。
let enDescPromise = null;
function ensureEnDescriptions() {
  if (getCurrentLocale() !== "en" || state.descEnMap || enDescPromise) return;
  // ⚠️ 必须 no-store：这三个 JSON 每天由 CI 重写，但 EdgeOne CDN 给 /data/* 设了
  // max-age=31536000（缓存一年）。不加 no-store 时浏览器会锁死首次缓存的旧文件，
  // 新收录产品的英文翻译永远拿不到 → 英文首页卡片 fallback 显示中文（2026-11-23 踩坑）。
  // 与 projects.json 的加载方式保持一致（它本来就是 no-store，所以产品列表一直是新的）。
  enDescPromise = Promise.all([
    fetch("/data/descriptions-en.json", { cache: "no-store" }),
    fetch("/data/names-en.json", { cache: "no-store" }),
    fetch("/data/cities-en.json", { cache: "no-store" })
  ])
    .then(([rDesc, rNames, rCity]) => Promise.all([rDesc.ok ? rDesc.json() : {}, rNames.ok ? rNames.json() : {}, rCity.ok ? rCity.json() : {}]))
    .then(([map, names, cities]) => {
      // 与 project.description 同待遇：翻译文件翻自上游原始数据，可能含 Markdown 残骸，载入时清洗
      for (const k of Object.keys(map)) if (map[k]?.descEn) map[k].descEn = cleanText(map[k].descEn);
      for (const k of Object.keys(names)) if (names[k]?.nameEn) names[k].nameEn = cleanText(names[k].nameEn);
      state.descEnMap = map;
      state.nameEnMap = names;
      state.cityEnMap = cities;
      if (getCurrentLocale() === "en") render();
    })
    .catch(() => {}); // 加载失败就保持中文原文，静默降级
}

function bindEvents() {
  let timer;
  elements.search.addEventListener("input", () => {
    clearTimeout(timer);
    openSmartPanel();
    timer = setTimeout(() => { state.query = elements.search.value.trim(); state.limit = 48; render(); reportFilterUse("search"); }, 120);
  });
  elements.search.addEventListener("focus", openSmartPanel);
  // 键盘：上下选、回车确认、Esc 关闭。下拉用 mousedown 命中（避免 blur 先触发关闭）。
  elements.search.addEventListener("keydown", (event) => {
    if (!state.smartOpen || elements.smartPanel?.hidden) return;
    const items = panelItems();
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!items.length) return;
      event.preventDefault();
      state.smartIndex = event.key === "ArrowDown"
        ? (state.smartIndex + 1) % items.length
        : (state.smartIndex - 1 + items.length) % items.length;
      renderSmartPanel();
    } else if (event.key === "Enter") {
      if (state.smartIndex >= 0 && items[state.smartIndex]) {
        event.preventDefault();
        const picked = items[state.smartIndex];
        applySmartValue(picked.value, picked.kind, picked.label);
      } else {
        closeSmartPanel();
      }
    } else if (event.key === "Escape") {
      closeSmartPanel();
    }
  });
  if (elements.smartPanel) {
    elements.smartPanel.addEventListener("mousedown", (event) => {
      const item = event.target.closest("[data-smart-value]");
      if (!item) return;
      event.preventDefault(); // 阻止 input 失焦，让点击走完
      const value = item.getAttribute("data-smart-value");
      const label = item.getAttribute("data-smart-label") || value;
      const kind = item.querySelector(".smart-item-kind")?.classList.contains("scene") ? "scene" : "suggest";
      applySmartValue(value, kind, label);
    });
  }
  // 点搜索框外面关闭下拉
  document.addEventListener("mousedown", (event) => {
    if (!state.smartOpen) return;
    if (event.target.closest(".search-wrap") || event.target.closest("#smartPanel")) return;
    closeSmartPanel();
  });
  elements.clear.addEventListener("click", () => { state.query = ""; elements.search.value = ""; closeSmartPanel(); elements.search.focus(); render(); });
  document.querySelectorAll('input[name="edition"]').forEach((input) => input.addEventListener("change", () => { state.edition = input.value; state.limit = 48; render(); reportFilterUse("edition"); }));
  document.querySelectorAll('input[name="status"]').forEach((input) => input.addEventListener("change", () => { input.checked ? state.statuses.add(input.value) : state.statuses.delete(input.value); state.limit = 48; render(); reportFilterUse("status"); }));
  elements.sort.addEventListener("change", () => { state.sort = elements.sort.value; render(); reportFilterUse("sort"); });
  elements.quickTags.addEventListener("click", (event) => { const button = event.target.closest("button"); if (!button) return; state.category = state.category === button.dataset.category ? "" : button.dataset.category; state.limit = 48; render(); reportFilterUse("category"); });
  elements.loadMore.addEventListener("click", () => { state.limit += 48; render(); });
  // 搜索转化：在搜索态（state.query 非空）点详情/点外链，记录 conv|detail|词 / conv|outbound|词。
  // 事件委托，动态卡片同样有效；.visit 的 outbound 声明式埋点照常触发，本事件是额外的搜索口径。
  elements.grid.addEventListener("click", (event) => {
    if (!state.query) return;
    if (event.target.closest("a.visit")) logConversion("outbound");
    else if (event.target.closest("a.detail") || event.target.closest("h2 a[href*='/p/']") || event.target.closest("h2 a[href*='/en/p/']")) logConversion("detail");
  });
  document.querySelector("#resetFilters").addEventListener("click", reset);
  document.querySelector("#emptyReset").addEventListener("click", reset);
  elements.langToggle.addEventListener("click", toggleLocale);
  document.addEventListener("keydown", (event) => { if (event.key === "/" && document.activeElement !== elements.search) { event.preventDefault(); elements.search.focus(); } });
}

// 数据源顺序：站点本地副本优先 → COS 主库（回退）
// ⚠️ 本地 data/projects.json 与 /p/ 详情页在同一次 build 的同一个部署包里，slug 永远一致；
// COS 由 sync 第一步即上传，可能超前于站点部署——若 COS 优先，前端会渲染出「尚无详情页」的
// 新产品卡片，点详情 404（2026-09-15 实际事故）。正确性优先于及时性，故本地在前。
const DATA_URLS = [
  "data/projects.json",
  "https://indie-maker-data-1300618702.cos.ap-guangzhou.myqcloud.com/data/projects.json"
];

async function loadData() {
  let lastError = null;
  for (const url of DATA_URLS) {
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      console.warn(`[data] ${url} 不可用，尝试下一个数据源：${error.message}`);
    }
  }
  throw lastError || new Error("所有数据源均不可用");
}

async function init() {
  // locale 决策：用户选择 > 浏览器 > 默认 zh
  const saved = getSavedLocale();
  const initial = saved || browserLocale();
  setLocale(initial);

  // 首次应用 i18n（无数据时 render 会 return，但 DOM 文本已更新）
  applyLocale();

  readURLState();
  bindEvents();
  try {
    state.data = await loadData();
    // 清洗上游 Markdown 残骸（本地副本与 COS 回退来源都可能带语法）
    for (const p of state.data.projects) {
      if (p.description) p.description = cleanText(p.description);
      if (p.maker) p.maker = cleanText(p.maker);
    }
    state.slugMap = buildSlugMap(state.data.projects);
    const total = state.data.counts.total;
    document.querySelector("#countAll").textContent = total;
    document.querySelector("#countMain").textContent = state.data.counts.main;
    document.querySelector("#countProgrammer").textContent = state.data.counts.programmer;
    document.querySelector("#countGame").textContent = state.data.counts.game;
    renderLocaleDependent();
    injectItemListJSONLD();
    // 初始 locale 已是英文（saved 或浏览器语言）→ 预取英文描述
    ensureEnDescriptions();

    // 数据加载完后再根据 IP 智能切换（仅在用户没手动选过、且当前与 IP 推断不同时）
    if (!saved) {
      const ipLocale = await detectLocaleByIP();
      if (ipLocale && ipLocale !== getCurrentLocale()) {
        setLocale(ipLocale);
        applyLocale();
        renderLocaleDependent();
        ensureEnDescriptions();
        try { sessionStorage.setItem("imd.ipDetected", "1"); } catch {}
      }
    }
  } catch (error) {
    elements.resultCount.textContent = t("errorTitle");
    elements.grid.innerHTML = `<div class="empty-state"><h2>${escapeHTML(t("errorHeading"))}</h2><p>${escapeHTML(t("errorBody", error.message))}</p></div>`;
  }
}

init();
