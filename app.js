import { t, setLocale, getCurrentLocale, getSavedLocale, browserLocale, detectLocaleByIP, categoryName } from "./i18n.js";
import { expandQuery, matchesGroups } from "./semantic-search.js";
import { buildPanel, detectIntent } from "./intent.js";
import { createSearchIndex, rankProjects, relevantSlice, detectConstraints, constraintLabel, CONSTRAINTS } from "./search-rank.js";
import { toCandidate, validAiResponse, AI_MAX_CANDIDATES } from "./ai-search-core.js";

import { FIRST_PAGE, NEXT_PAGE, projectCardMarkup, shotUrl } from "./discover-ui.js";
import { localTask, taskLabel, taskTerms, validTaskResult, mayTrackKeyword } from "./task-search.js";

// 封面图挂了就移除 img，露出下面的首字母色块；否则浏览器会在左上角画破图图标。
// 用捕获阶段监听（图片 error 不冒泡），并补一次已失败图片的扫描，覆盖脚本晚于图片加载的情况。
document.addEventListener("error", (event) => {
  const img = event.target;
  if (img instanceof HTMLImageElement && img.closest(".sponsor-shot, .project-shot")) img.remove();
}, true);
for (const img of document.querySelectorAll(".sponsor-shot img, .project-shot img")) {
  if (img.complete && img.naturalWidth === 0) img.remove();
}

// ── 精选专题轮播 ────────────────────────────────────────────────────────
// 渐进增强：服务端渲染的是可横滑的 scroll-snap 轨道；这里只加自动翻页、左右按钮、
// 暂停键和随机起点（让每次访问看到的不总是前三张）。
// 自动翻页在这些情况下停：悬停、键盘焦点在区内、标签页不可见、区块不在视口、
// 系统开启「减少动态效果」、用户按了暂停。手动操作后重新计时，不和用户抢。
function initFeaturedCarousel() {
  const root = document.querySelector("#recommendations.featured");
  const track = root?.querySelector(".featured-track");
  const cards = track ? [...track.children] : [];
  if (!root || cards.length < 2) return;
  const controls = root.querySelector(".featured-controls");
  const toggle = root.querySelector(".featured-toggle");
  const count = root.querySelector(".featured-count");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  // 桌面一组 3 张、共 22 张：3.5s 一组约 28s 走完一轮（5s 需 40s）。
  // 用翻页速度换暴露量，不靠加大首屏高度——两行 6 张会把目录推下 400px。
  const INTERVAL = 3500;
  let timer = 0;
  let userPaused = reduce.matches;
  let hovering = false;
  let focused = false;
  let visible = false;

  const step = () => (cards[1].offsetLeft - cards[0].offsetLeft) || cards[0].offsetWidth || 1;
  const perView = () => Math.max(1, Math.round(track.clientWidth / step()));
  const maxIndex = () => Math.max(0, cards.length - perView());
  const current = () => Math.min(maxIndex(), Math.round(track.scrollLeft / step()));
  const goTo = (index, smooth = true) => {
    track.scrollTo({ left: index * step(), behavior: smooth && !reduce.matches ? "smooth" : "auto" });
  };
  const next = () => { const i = current(); goTo(i >= maxIndex() ? 0 : Math.min(i + perView(), maxIndex())); };
  const prev = () => { const i = current(); goTo(i <= 0 ? maxIndex() : Math.max(i - perView(), 0)); };

  const render = () => {
    const i = current();
    const last = Math.min(i + perView(), cards.length);
    count.textContent = perView() > 1 ? `${i + 1}–${last} / ${cards.length}` : `${i + 1} / ${cards.length}`;
    const paused = userPaused;
    root.classList.toggle("is-paused", paused);
    toggle.setAttribute("aria-label", paused ? toggle.dataset.playLabel : toggle.dataset.pauseLabel);
    // 自动轮播时不播报，避免读屏器每 5 秒被打断；停下来后翻页才播报。
    track.setAttribute("aria-live", running() ? "off" : "polite");
  };
  const running = () => !userPaused && !hovering && !focused && visible && !document.hidden;
  const schedule = () => {
    clearTimeout(timer);
    if (running()) timer = setTimeout(() => { next(); schedule(); }, INTERVAL);
    render();
  };

  controls.hidden = false;
  root.querySelector(".featured-next").addEventListener("click", () => { next(); schedule(); });
  root.querySelector(".featured-prev").addEventListener("click", () => { prev(); schedule(); });
  toggle.addEventListener("click", () => { userPaused = !userPaused; schedule(); });
  root.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { hovering = true; schedule(); } });
  root.addEventListener("pointerleave", () => { hovering = false; schedule(); });
  // 只有键盘焦点才暂停（:focus-visible）；鼠标点完箭头按钮不该让轮播永久停住。
  root.addEventListener("focusin", (e) => { focused = e.target.matches(":focus-visible"); schedule(); });
  root.addEventListener("focusout", (e) => { if (!root.contains(e.relatedTarget)) { focused = false; schedule(); } });
  // 触摸 / 触控板横滑也算手动操作：重新计时，不在手指刚松开时就被拽走。
  ["pointerdown", "wheel", "touchstart"].forEach((type) => track.addEventListener(type, schedule, { passive: true }));
  let raf = 0;
  track.addEventListener("scroll", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); }, { passive: true });
  document.addEventListener("visibilitychange", schedule);
  reduce.addEventListener?.("change", () => { if (reduce.matches) userPaused = true; schedule(); });
  window.addEventListener("resize", schedule);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; schedule(); }, { threshold: 0.35 }).observe(track);

  // 随机起点：按整组对齐，每次访问看到不同的一组；只滚动轨道本身，不影响页面滚动位置。
  const groups = Math.floor(maxIndex() / perView()) + 1;
  goTo(Math.min(maxIndex(), Math.floor(Math.random() * groups) * perView()), false);
  schedule();
}
initFeaturedCarousel();

const englishHome = /\/en\/(?:index\.html)?$/.test(location.pathname);
// 用户在首页手动切过语言时，把选择写进 ?lang=，让当前英文界面可复制分享、刷新不回退。
let explicitLang = null;
const siteAsset = (file) => new URL(file, import.meta.url).href;
const directory = document.querySelector("#directory");
const form = document.querySelector("#discoverSearch");
const directoryTitle = document.querySelector("#directoryTitle");

const state = {
  data: null,
  slugMap: new Map(), // id -> 详情页 slug（与 scripts/build.mjs 逻辑一致）
  descEnMap: null,    // id -> { descEn }（英文界面的机翻描述，异步加载）
  nameEnMap: null,    // id -> { nameEn }（英文界面的机翻产品名，异步加载；slug 不变只改展示名）
  cityEnMap: null,    // 中文城市/地区名 -> 英文（data/cities-en.json，与 scripts/en-pages.mjs 的 CITY_EN 同源）
  query: "",
  shareKeyword: false,
  task: null,
  taskStatus: "",
  edition: "all",
  statuses: new Set(["online", "developing"]),
  category: "",
  sort: "newest",
  sortTouched: false, // 用户手动选过排序；没选过时，有搜索词就自动按「最相关」
  ai: null,           // 最近一次 AI 精排结果 { query, task, constraints, picks, refine, terms, vector }
  removedConstraints: new Set(), // 用户在结果区点掉的要求（只影响本地排序加权）
  fuzzy: false,       // 精确匹配为 0、改用相关度兜底
  limit: FIRST_PAGE,
  smartOpen: false,  // 智能下拉是否展开
  smartIndex: -1,    // 键盘选中的下拉项（跨组连续）
  intent: "keyword", // 当前输入的判别结果
  keywordOnly: false,// 用户手动覆盖成「仅按关键词」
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
  smartPanel: document.querySelector("#smartPanel"),
  mainSearch: document.querySelector("#mainSearch"),
  keywordOverride: document.querySelector("#keywordOverride"),
  explainBar: document.querySelector("#explainBar"),
  explainText: document.querySelector("#explainText"),
  explainEdit: document.querySelector("#explainEdit"),
  intentLive: document.querySelector("#intentLive"),
  zeroHint: document.querySelector("#zeroHint")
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

// 版面切换与「含已停止」都是按钮/单个复选框（原型目录工具栏形态），
// 状态仍是 state.edition / state.statuses，DOM 同步收在这里，读写各一处。
function syncEditionUI() {
  document.querySelectorAll("#editions [data-edition]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.edition === state.edition));
  });
}
function syncStatusUI() {
  const box = document.querySelector("#includeInactive");
  if (box) box.checked = state.statuses.has("inactive");
}
function syncCategoryUI() {
  const select = document.querySelector("#categorySelect");
  if (select) select.value = state.category || "";
}
function setStatusFromBox(checked) {
  state.statuses = checked ? new Set(["online", "developing", "inactive"]) : new Set(["online", "developing"]);
}

function readURLState() {
  const params = new URLSearchParams(location.search);
  state.query = (params.get("q") || "").slice(0, 160);
  state.shareKeyword = mayTrackKeyword(state.query);
  state.edition = ["main", "programmer", "game"].includes(params.get("edition")) ? params.get("edition") : "all";
  state.category = params.get("category") || "";
  elements.search.value = state.query;
  syncEditionUI();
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
  const lang = englishHome ? null : (explicitLang || new URLSearchParams(location.search).get("lang"));
  if (lang === "zh" || lang === "en") params.set("lang", lang);
  if (state.query && state.shareKeyword) params.set("q", state.query);
  if (state.edition !== "all") params.set("edition", state.edition);
  if (state.category) params.set("category", state.category);
  const next = `${location.pathname}${params.size ? `?${params}` : ""}${location.hash}`;
  if (next === `${location.pathname}${location.search}${location.hash}`) return;
  try {
    History.prototype.replaceState.call(history, null, "", next);
  } catch {
    history.replaceState(null, "", next); // 兜底：宁可多记一次，也不能让 URL 不更新
  }
}

// ── 搜索行为结构化埋点 ────────────────────────────────────────────────
// 历史约束（结论已被推翻，保留记录）：2026-11-30 认为「Umami 免费版 /events 接口不返回自定义
// 事件的 data 字段 → site-filter 的 kind、lang-switch 的 to 全部丢失」。
// 2026-12-03 实测：data 是存下来的（/events 每条事件带 hasData=1，只是列表接口不回 payload），
// 用 /event-data/values?eventName=&propertyName= 可完整取回（当日 outbound 的 placement/target
// 已能按值计数，日报已接入）。→ 事件名里塞参数是为了成对/兼容旧报表，不是必须；
// 新埋点优先用 data-umami-event-* 属性。
// 搜索词仍编进【事件名】，因为 search-log 解析器按 search|<词> 解析，改格式要同步 umami-report.mjs。
// URL 的 ?q= 作为第二信源（syncURL 已写入，日报可交叉验证）。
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
  if (!q || !state.shareKeyword) { lastLoggedQuery = null; return; }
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
  if (!q || !state.shareKeyword) return; // AI 任务只计匿名事件，不记录原文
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

// ── 相关度排序（search-rank.js）────────────────────────────────────────
// 旧逻辑：命中即入列，一律按收录时间倒序 → 顺带提了一句「抠图」的产品排在专做抠图的前面。
// 现在：有搜索词时默认「最相关」（用户手动选过排序则尊重用户），AI 精排的产品钉在最前。
let searchIndex = null;
let searchIndexKey = "";
function getSearchIndex() {
  const locale = getCurrentLocale();
  const enReady = locale === "en" ? `${state.descEnMap ? 1 : 0}${state.nameEnMap ? 1 : 0}` : "";
  const key = `${locale}|${state.data?.projects.length || 0}|${enReady}`;
  if (!searchIndex || key !== searchIndexKey) {
    searchIndex = createSearchIndex(state.data?.projects || [], locale === "en"
      ? { text: (p) => [state.nameEnMap?.[p.id]?.nameEn, state.descEnMap?.[p.id]?.descEn].filter(Boolean).join(" ") }
      : {});
    searchIndexKey = key;
  }
  return searchIndex;
}
function effectiveSort() { return state.sortTouched ? state.sort : (state.query ? "relevance" : "newest"); }
function currentAi() { return state.ai && state.ai.query === state.query ? state.ai : null; }
// 用户要求：AI 识别的 + 本地正则识别的，减去用户在结果区点掉的
function activeConstraints() {
  const ai = currentAi();
  const keys = new Set([...(ai?.constraints || []), ...(state.task || ai ? detectConstraints(state.query) : [])]);
  return [...keys].filter((key) => CONSTRAINTS[key] && !state.removedConstraints.has(key));
}
function passesFilters(project) {
  if (state.edition !== "all" && project.edition !== state.edition) return false;
  if (!state.statuses.has(project.status)) return false;
  if (state.category && !project.categories.includes(state.category)) return false;
  return true;
}

function filteredProjects() {
  // 两层：① 精确匹配（同义词组 组内 OR / 组间 AND，沿用旧口径，保证关键词搜索结果稳定）
  //       ② 相关度排序（BM25 + 同义词 + 约束加权）。自然语言任务额外并入「足够相关」的结果，
  //          精确匹配为 0 时用相关度兜底，不再直接给用户一个空页面。
  const locale = getCurrentLocale();
  state.fuzzy = false;
  const base = state.data.projects.filter(passesFilters);
  if (!state.query) return sortProjects(base, new Map(), []);
  const ai = currentAi();
  const terms = state.task ? [...new Set([...state.task.terms, ...taskTerms(state.task.intent)])].filter((term) => !/^(ai|tool[s]?|image[s]?|picture[s]?|ppt|slides?|工具|图片|简历制作工具)$/i.test(term)) : [];
  const groups = expandQuery(state.query, locale);
  const alternatives = terms.map((term) => [expandQuery(term, locale), normalize(term)]).filter(([group]) => group.length);
  const strict = base.filter((project) => {
    const translated = locale === "en" ? state.descEnMap?.[project.id]?.descEn : "";
    const productText = normalize([project.name, displayName(project), project.description, translated].join(" "));
    const haystack = [productText, normalize([project.maker, project.city, ...project.categories, ...project.categories.map(categoryName)].join(" "))].join(" ");
    return matchesGroups(groups, haystack, normalize(state.query)) || alternatives.some(([group, term]) =>
      state.task?.intent === "slides" ? productText.replace(/(?<=[\p{Script=Han}])\s+(?=[a-z])/gu, "").includes(term) : matchesGroups(group, productText, term));
  });
  const ranked = rankProjects(getSearchIndex(), state.query, {
    extraTerms: [...terms, ...(ai?.terms || [])],
    constraints: activeConstraints(),
    filter: passesFilters
  });
  const scores = new Map(ranked.map((r) => [r.p.id, r.score]));
  let list = strict;
  if (state.task || ai) {
    const seen = new Set(list.map((p) => p.id));
    list = list.concat(relevantSlice(ranked, { ratio: 0.22, max: 120 }).map((r) => r.p).filter((p) => !seen.has(p.id)));
  }
  if (!list.length) {
    list = relevantSlice(ranked, { ratio: 0.25, max: 60 }).map((r) => r.p);
    state.fuzzy = list.length > 0;
  }
  // AI 精排的产品即使不在上面两层里，只要通过当前筛选也要出现
  if (ai?.picks.length) {
    const seen = new Set(list.map((p) => p.id));
    const byId = new Map(base.map((p) => [p.id, p]));
    for (const pick of ai.picks) if (!seen.has(pick.id) && byId.has(pick.id)) list.push(byId.get(pick.id));
  }
  return sortProjects(list, scores, ai ? ai.picks.map((p) => p.id) : []);
}

function sortProjects(list, scores, pickIds) {
  const sort = effectiveSort();
  const lang = getCurrentLocale() === "zh" ? "zh-CN" : "en";
  const pickRank = new Map(pickIds.map((id, i) => [id, i]));
  const big = Number.MAX_SAFE_INTEGER;
  return list.sort((a, b) => {
    if (sort === "name") return displayName(a).localeCompare(displayName(b), lang);
    if (sort === "maker") return a.maker.localeCompare(b.maker, lang);
    if (sort === "relevance") {
      const pa = pickRank.has(a.id) ? pickRank.get(a.id) : big;
      const pb = pickRank.has(b.id) ? pickRank.get(b.id) : big;
      if (pa !== pb) return pa - pb;
      const diff = (scores.get(b.id) || 0) - (scores.get(a.id) || 0);
      if (diff) return diff;
    }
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

function cardTemplate(project, index = 0) {
  const cityLabel = displayCity(project.city) ? ` · ${displayCity(project.city)}` : "";
  const slug = state.slugMap.get(project.id);
  // 英文界面 + 已有翻译时显示英文描述（data/descriptions-en.json，异步加载）
  const desc = (getCurrentLocale() === "en" && state.descEnMap?.[project.id]?.descEn) || project.description;
  // 卡片结构统一由 discover-ui.js 提供，与构建期 SSG 快照、英文首页保持同一份模板
  return projectCardMarkup({
    href: slug ? detailHref(slug) : project.url,
    external: !slug,
    name: displayName(project),
    maker: `${project.maker}${cityLabel}`,
    description: desc,
    addedAt: project.addedAt,
    edition: t(editionKeyMap[project.edition] || "editionMain"),
    statusLabel: project.status === "online" ? "" : t(project.status === "inactive" ? "statusInactive" : "statusDeveloping"),
    categories: project.categories.map((tag) => categoryName(tag)),
    detailLabel: t("cardDetail"),
    visitLabel: t("cardVisit"),
    visitHref: project.url,
    outbound: outboundAttrs("card", slug),
    seed: index,
    shot: shotUrl(state.shotsMap?.[slug]?.f, import.meta.url)
  });
}

let taskRequest;
function stopTask() {
  taskRequest?.abort();
  taskRequest = null;
  state.task = null;
  state.taskStatus = "";
  state.ai = null;
  state.removedConstraints = new Set();
}

// ── AI 精排请求（/api/ai-search）──────────────────────────────────────
// 下拉停顿预取与回车提交共用：同一句话只请求一次（内存缓存 + 在途去重）。
// 候选由本地相关度排序给出，边缘端可再用向量补召回，模型只能从候选里挑。
const aiCache = new Map();
let aiInflight = null;
const aiKey = (query) => `${getCurrentLocale()}|${String(query).trim().toLowerCase()}`;
function aiCandidates(query) {
  // 不再拼「相关场景词」：场景表没有交集时会退回固定的头几条（抠图 / 字幕），把无关产品塞进候选
  const local = localTask(query);
  const ranked = rankProjects(getSearchIndex(), query, {
    extraTerms: local.terms,
    filter: (p) => p.status !== "inactive"
  });
  // 英文界面送机翻名称/简介，模型写英文理由时有据可依
  const en = getCurrentLocale() === "en";
  const asCandidate = (p) => toCandidate(en ? { ...p, name: displayName(p), description: state.descEnMap?.[p.id]?.descEn || p.description } : p);
  return { count: relevantSlice(ranked).length, list: ranked.slice(0, AI_MAX_CANDIDATES).map((r) => asCandidate(r.p)) };
}
function latencyBucket(ms) { return ms < 2000 ? "lt2s" : ms < 4000 ? "2-4s" : ms < 8000 ? "4-8s" : "gt8s"; }
function requestAi(query) {
  const key = aiKey(query);
  if (aiCache.has(key)) return { promise: Promise.resolve(aiCache.get(key)), controller: null };
  if (aiInflight?.key === key) return aiInflight;
  aiInflight?.controller.abort();
  const controller = new AbortController();
  const started = performance.now();
  // 边缘端总预算 11s，前端多留 1s 余量，免得先于后端放弃
  const timer = setTimeout(() => controller.abort(), 12000);
  const { list, count } = aiCandidates(query);
  const promise = fetch("/api/ai-search", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal, cache: "no-store",
    body: JSON.stringify({ query, locale: getCurrentLocale(), candidates: list })
  })
    .then((response) => { if (!response.ok) throw new Error(`AI search ${response.status}`); return response.json(); })
    .then((payload) => {
      const result = validAiResponse(payload);
      if (!result) throw new Error("Invalid AI result");
      const known = new Set(state.data.projects.map((p) => p.id));
      result.picks = result.picks.filter((p) => known.has(p.id));
      result.query = query.trim();
      result.pool = count;
      aiCache.set(key, result);
      while (aiCache.size > 40) aiCache.delete(aiCache.keys().next().value);
      if (!payload.cached) trackEvent(`ai-latency|${latencyBucket(performance.now() - started)}`);
      return result;
    })
    .finally(() => { clearTimeout(timer); if (aiInflight?.key === key) aiInflight = null; });
  aiInflight = { key, promise, controller, pool: count };
  return aiInflight;
}

function renderTask() {
  const status = document.querySelector("#taskStatus");
  const section = document.querySelector("#taskPromotion");
  const cards = document.querySelector("#taskCards");
  if (!status || !section || !cards) return;
  const label = taskLabel(state.task?.intent, getCurrentLocale());
  // AI 各阶段（理解中 / 已挑选 / 没挑到 / 不可用）统一由结果区的 AI 推荐卡承担，这里不再重复播报。
  status.hidden = true;
  if (state.taskStatus === "discoverAiLocal") announce(t("smartLiveFallback"));
  const message = state.taskStatus ? t(state.taskStatus) : "";
  const text = state.taskStatus === "discoverAiMatched" && label ? `${message} ${label}` : message;
  if (status.textContent !== text) status.textContent = text;

  // A model result alone cannot select a promotion. Require an editorial tag and
  // independent evidence from the original task. Never inject these into the grid.
  const intent = state.task?.intent;
  const picks = intent && intent !== "other" && intent === localTask(state.query).intent
    ? [...document.querySelectorAll(`#recommendations[data-affiliate-locale="${getCurrentLocale()}"] [data-tasks]`)]
        .filter((card) => card.dataset.tasks.split(" ").includes(intent))
        .sort((a, b) => Number(b.dataset.commission === "true") - Number(a.dataset.commission === "true")).slice(0, 2)
    : [];
  section.hidden = !picks.length;
  const signature = picks.map((card) => card.querySelector("a").dataset.umamiEvent).join(";");
  if (cards.dataset.signature !== signature) {
    cards.dataset.signature = signature;
    cards.replaceChildren(...picks.map((card) => {
      const copy = card.cloneNode(true);
      const link = copy.querySelector("a");
      link.setAttribute("aria-describedby", "taskPromotionTitle");
      link.dataset.umamiEvent += "|task";
      return copy;
    }));
  }
  const commissioned = picks.some((card) => card.dataset.commission === "true");
  document.querySelector("#taskPromotionBadge").textContent = t(commissioned ? "discoverAiAd" : "discoverAiOfficial");
  document.querySelector("#taskPromotionNote").textContent = t(commissioned ? "discoverAiCommission" : "discoverAiNoCommission");
}

async function submitTask(query) {
  stopTask();
  clearExplain();
  state.query = query.trim();
  state.shareKeyword = false;
  state.limit = FIRST_PAGE;
  const fallback = localTask(query);
  // AI 返回前先用本地相关度排序给结果区兜底（filteredProjects 在任务模式下并入相关结果），用户不用盯着空列表等
  state.task = fallback;
  const apply = (result) => {
    state.ai = result;
    state.task = { intent: fallback.intent, terms: result.terms.length ? result.terms : state.task.terms };
    state.taskStatus = result.picks.length ? "discoverAiMatched" : (result.terms.length ? "discoverAiKeywords" : "discoverAiNoMatch");
    trackEvent(`ai-search|${result.picks.length ? "matched" : "empty"}`);
    if (!result.picks.length) announce(t("smartLiveFallback"));
  };
  const cached = aiCache.get(aiKey(query));
  if (cached) {
    apply(cached);
    trackEvent("ai-prefetch|hit");
  } else {
    state.taskStatus = "discoverAiPending";
  }
  closeSmartPanel();
  syncSearchUI();
  render();
  directory.focus();
  if (cached) return;
  const request = requestAi(query);
  taskRequest = request.controller;
  state.aiPool = request.pool || 0;
  renderAiPicks();
  try {
    const result = await request.promise;
    if (state.query !== query.trim() || !state.task) return;
    apply(result);
  } catch {
    if (state.query !== query.trim() || !state.task) return;
    state.taskStatus = "discoverAiLocal";
    trackEvent("ai-search|fallback");
  } finally {
    if (state.query === query.trim()) {
      taskRequest = null;
      syncSearchUI();
      render();
    }
  }
}

// ── 结果区：AI 推荐卡（带理由）+ 你的要求（可去掉）+ 追问 ─────────────────
function aiPicksSection() {
  let section = document.querySelector("#aiPicks");
  if (section) return section;
  const anchor = document.querySelector("#taskPromotion") || elements.grid;
  if (!anchor) return null;
  section = document.createElement("section");
  section.id = "aiPicks";
  section.className = "ai-picks";
  section.hidden = true;
  section.setAttribute("aria-labelledby", "aiPicksTitle");
  section.setAttribute("aria-live", "polite");
  anchor.parentNode.insertBefore(section, anchor);
  section.addEventListener("click", onAiPicksClick);
  return section;
}
function aiPickedProjects() {
  const ai = currentAi();
  if (!ai) return [];
  const byId = new Map(state.data.projects.map((p) => [p.id, p]));
  return ai.picks.map((pick) => ({ pick, project: byId.get(pick.id) })).filter((x) => x.project && passesFilters(x.project));
}
function renderAiPicks() {
  const section = aiPicksSection();
  if (!section) return;
  const ai = currentAi();
  const pending = state.taskStatus === "discoverAiPending" && !!state.query;
  const picks = aiPickedProjects();
  const failed = state.task && !pending && (state.taskStatus === "discoverAiLocal" || (ai && !picks.length));
  if (!pending && !picks.length && !failed) { section.hidden = true; section.innerHTML = ""; return; }
  const locale = getCurrentLocale();
  section.hidden = false;
  section.classList.toggle("is-pending", pending);
  if (pending) {
    section.innerHTML = `<div class="ai-picks-head"><span class="ai-badge" aria-hidden="true">AI</span><h3 id="aiPicksTitle">${escapeHTML(t("aiPending", state.aiPool || 0))}</h3></div>` +
      `<ol class="ai-pick-list is-skeleton" aria-hidden="true">${"<li class=\"ai-pick\"><span></span><span></span></li>".repeat(3)}</ol>`;
    return;
  }
  if (failed) {
    section.innerHTML = `<p class="ai-picks-fallback"><span class="ai-badge" aria-hidden="true">AI</span>${escapeHTML(t(state.taskStatus === "discoverAiLocal" ? "aiPicksError" : "aiPicksEmpty"))}</p>`;
    return;
  }
  const constraints = activeConstraints();
  const allConstraints = [...new Set([...(ai.constraints || []), ...detectConstraints(state.query)])].filter((k) => CONSTRAINTS[k]);
  const chips = allConstraints.map((key) => {
    const on = constraints.includes(key);
    return `<button type="button" class="ai-chip${on ? "" : " is-off"}" data-ai-constraint="${key}" aria-pressed="${on}" title="${escapeHTML(t("aiConstraintOff"))}">${escapeHTML(constraintLabel(key, locale))}<span aria-hidden="true">${on ? "×" : "+"}</span></button>`;
  }).join("");
  const items = picks.map(({ pick, project }, i) => {
    const slug = state.slugMap.get(project.id);
    const href = slug ? detailHref(slug) : project.url;
    const text = normalize([project.name, project.description, ...(project.categories || [])].join(" "));
    const met = constraints.filter((key) => CONSTRAINTS[key].has.test(text) || (CONSTRAINTS[key].cat && project.categories.includes(CONSTRAINTS[key].cat)));
    return `<li class="ai-pick">` +
      `<a class="ai-pick-main" href="${escapeHTML(href)}" data-ai-rank="${i + 1}"${slug ? "" : " target=\"_blank\" rel=\"noopener\""}>` +
        `<span class="ai-pick-rank" aria-hidden="true">${i + 1}</span>` +
        `<span class="ai-pick-body"><span class="ai-pick-title"><strong>${escapeHTML(displayName(project))}</strong>` +
        met.map((key) => `<em>${escapeHTML(constraintLabel(key, locale))}</em>`).join("") +
        `<small>${escapeHTML(categoryName(project.categories[0] || ""))}</small></span>` +
        `<span class="ai-pick-why">${escapeHTML(pick.why || cleanText(project.description).slice(0, 48))}</span></span></a>` +
      `<a class="ai-pick-visit" href="${escapeHTML(project.url)}" target="_blank" rel="noopener" data-ai-visit="${i + 1}"${outboundAttrs("ai-pick", slug)}>${escapeHTML(t("aiPicksVisit"))}</a>` +
    `</li>`;
  }).join("");
  const refine = (ai.refine || []).map((text, i) => `<button type="button" class="ai-refine-chip" data-ai-refine="${i + 1}">${escapeHTML(text)}</button>`).join("");
  section.innerHTML =
    `<div class="ai-picks-head"><span class="ai-badge" aria-hidden="true">AI</span><h3 id="aiPicksTitle">${escapeHTML(t("aiPicksTitle", picks.length, ai.task))}</h3></div>` +
    (chips ? `<div class="ai-constraints"><span>${escapeHTML(t("aiConstraintsLabel"))}</span>${chips}</div>` : "") +
    `<ol class="ai-pick-list">${items}</ol>` +
    (refine ? `<div class="ai-refine"><span>${escapeHTML(t("aiPicksRefine"))}</span>${refine}</div>` : "") +
    `<p class="ai-picks-note">${escapeHTML(t("aiPicksNote"))}</p>`;
}
function onAiPicksClick(event) {
  const chip = event.target.closest("[data-ai-constraint]");
  if (chip) {
    const key = chip.dataset.aiConstraint;
    const off = !state.removedConstraints.has(key);
    if (off) state.removedConstraints.add(key); else state.removedConstraints.delete(key);
    trackEvent(`ai-constraint|${off ? "off" : "on"}|${key}`);
    render();
    return;
  }
  const refine = event.target.closest("[data-ai-refine]");
  if (refine) {
    const next = `${state.query}${getCurrentLocale() === "zh" ? "，" : ", "}${refine.textContent.trim()}`.slice(0, 160);
    trackEvent(`ai-refine|${refine.dataset.aiRefine}`);
    elements.search.value = next;
    state.keywordOnly = false;
    void submitTask(next);
    return;
  }
  const visit = event.target.closest("[data-ai-visit]");
  if (visit) { trackEvent(`ai-pick|outbound|${visit.dataset.aiVisit}`); return; }
  const main = event.target.closest("[data-ai-rank]");
  if (main) trackEvent(`ai-pick|results|${main.dataset.aiRank}`);
}

function render() {
  if (!state.data) return;
  renderTask();
  const projects = filteredProjects();
  state.lastResultCount = projects.length;
  renderAiPicks();
  // AI 已挑出的产品在推荐卡里展示，网格里不再重复；计数仍包含它们
  const shownPicks = new Set(aiPickedProjects().map((x) => x.project.id));
  const gridProjects = shownPicks.size ? projects.filter((p) => !shownPicks.has(p.id)) : projects;
  ensureRelevanceOption();
  elements.sort.value = effectiveSort();
  // 每次有 query 的渲染都尝试上报；logSearch 内部去重（同词只记一次）。
  // 搜索词编码进事件名，结果数决定 search0 事件——零结果是最有价值的信号。
  logSearch(state.query, projects.length, state.lastSearchSource);
  state.lastSearchSource = null; // 来源只绑第一次，避免后续 render 重复打 source 事件
  elements.resultCount.textContent = t("resultsCount", projects.length);
  const filters = [
    state.query && `“${state.query}”`,
    state.edition !== "all" && t(editionKeyMap[state.edition]),
    state.category && categoryName(state.category)
  ].filter(Boolean);
  const isFiltered = filters.length > 0 || !state.statuses.has("online") || !state.statuses.has("developing") || state.statuses.has("inactive") || state.sort !== "newest";
  directoryTitle.textContent = t(isFiltered ? "discoverResults" : "discoverLatest");
  elements.clear.hidden = !elements.search.value;
  elements.activeFilter.textContent = filters.join(" · ");
  elements.grid.innerHTML = gridProjects.slice(0, state.limit).map(cardTemplate).join("");
  elements.grid.hidden = gridProjects.length === 0;
  elements.empty.hidden = projects.length !== 0;
  elements.loadMore.hidden = gridProjects.length <= state.limit;
  const remaining = Math.min(NEXT_PAGE, gridProjects.length - state.limit);
  renderFuzzyNote();
  if (!elements.loadMore.hidden) elements.loadMore.textContent = t("resultsLoadMoreCount", remaining);
  elements.quickTags.querySelectorAll("[data-category]").forEach((link) => {
    link.setAttribute("aria-current", String(link.dataset.category === state.category));
  });
  syncEditionUI();
  syncStatusUI();
  syncCategoryUI();
  const resetButton = document.querySelector("#resetFilters");
  if (resetButton) resetButton.hidden = !isFiltered;
  renderExplain();
  renderZeroHint();
  syncURL();
}

// 「最相关」只在有搜索词时可选；静态页面里没有这个选项，运行时补上（中英首页共用）
function ensureRelevanceOption() {
  let option = elements.sort.querySelector('option[value="relevance"]');
  if (!option) {
    option = new Option(t("sortRelevance"), "relevance");
    option.dataset.i18n = "sortRelevance";
    elements.sort.prepend(option);
  }
  option.textContent = t("sortRelevance");
  option.hidden = option.disabled = !state.query;
}
function renderFuzzyNote() {
  let note = document.querySelector("#fuzzyNote");
  if (!note) {
    note = document.createElement("p");
    note.id = "fuzzyNote";
    note.className = "fuzzy-note";
    note.setAttribute("role", "status");
    elements.grid.parentNode.insertBefore(note, elements.grid);
  }
  const show = state.fuzzy && !currentAi()?.picks.length && !state.task;
  note.hidden = !show;
  note.textContent = show ? t("aiFuzzy") : "";
}

function reset() {
  stopTask();
  clearExplain();
  state.keywordOnly = false;
  state.query = "";
  state.shareKeyword = false;
  state.edition = "all";
  state.category = "";
  state.statuses = new Set(["online", "developing"]);
  state.sort = "newest";
  state.sortTouched = false;
  elements.sort.value = "newest";
  state.limit = FIRST_PAGE;
  elements.search.value = "";
  syncSearchUI();
  render();
}

// ── 意图判别 + 混合智能下拉（零后端）────────────────────────────────
// name / category / scene / keyword 本地短路出结果，只有 task 才走 AI。
// 下拉是 A理解 / B直接打开 / C相关任务 / D分类入口 的混合流，随输入实时变化。
function panelContext() {
  const categories = [...(elements.quickTags?.querySelectorAll("[data-category]") || [])].map((link) => link.dataset.category);
  const categoryLabels = Object.fromEntries(categories.map((key) => [key, categoryName(key)]));
  return { projects: state.data?.projects || [], categories, categoryLabels, locale: getCurrentLocale() };
}
function panelData() {
  const ctx = panelContext();
  return buildPanel(elements.search.value, { ...ctx, detection: detectIntent(elements.search.value, ctx) });
}
// 下拉模型：AI 推荐（有缓存结果时）排最前，其余沿用本地混合流。
// 「理解」行不可选，不进键盘索引；其余条目跨组扁平连续。
function panelModel() {
  const data = panelData();
  const value = elements.search.value.trim();
  const intent = state.keywordOnly ? "keyword" : data.intent;
  let ai = null;
  let aiState = "";
  if (intent === "task" && value.length >= 4) {
    ai = aiCache.get(aiKey(value)) || null;
    aiState = ai ? "ready" : aiInflight?.key === aiKey(value) ? "pending" : "idle";
  }
  const byId = new Map((state.data?.projects || []).map((p) => [p.id, p]));
  const aiItems = (ai?.picks || []).filter((pick) => byId.has(pick.id)).slice(0, 3).map((pick, i) => ({
    kind: "ai", group: "ai", label: displayName(byId.get(pick.id)), value: pick.id, hint: pick.why, rank: i + 1
  }));
  // 有 AI 推荐时，「相关任务」多半是固定兜底词，反而干扰，收起
  const rest = data.items.filter((item) => item.group !== "understand"
    && !(aiItems.length && (item.group === "tasks" || (item.kind === "name" && aiItems.some((a) => a.label === item.label)))));
  return { data, intent, ai, aiState, understand: data.items.find((item) => item.group === "understand"), items: [...aiItems, ...rest] };
}
function panelItems() { return panelModel().items; }
function effectiveIntent(value) {
  const d = detectIntent(value, panelContext());
  return state.keywordOnly ? "keyword" : d.intent;
}

const GROUP_TITLE = { ai: "smartAiGroup", open: "smartGroupOpen", tasks: "smartGroupTasks", examples: "smartExamples", categories: "smartGroupCategories" };
const KIND_BADGE = { scene: "smartSceneBadge", category: "smartGroupCategories", ai: "smartAiBadge", example: "smartExampleBadge" };
function renderSmartPanel() {
  const panel = elements.smartPanel;
  if (!panel) return;
  elements.search.setAttribute("aria-expanded", state.smartOpen && state.data ? "true" : "false");
  elements.search.removeAttribute("aria-activedescendant");
  if (!state.smartOpen || !state.data) { panel.hidden = true; return; }
  const model = panelModel();
  const { items, ai, aiState, understand } = model;
  const q = normalize(elements.search.value);
  panel.dataset.intent = model.intent;
  const head = q ? "" :
    `<div class="smart-panel-head"><span>${escapeHTML(t("smartSceneTitle"))}</span><span>${escapeHTML(t("smartPlainHint"))}</span></div>`;
  let understandRow = "";
  if (aiState === "ready" && (ai.task || ai.picks.length)) {
    const cons = (ai.constraints || []).map((key) => constraintLabel(key, getCurrentLocale())).filter(Boolean);
    understandRow = `<div class="smart-understand is-ai"><span class="smart-understand-label">${escapeHTML(t("smartAiUnderstand"))} ${escapeHTML([ai.task || understand?.label || "", ...cons].filter(Boolean).join(" · "))}</span><button type="button" data-smart-edit>${escapeHTML(t("smartUnderstandEdit"))}</button></div>`;
  } else if (aiState === "pending") {
    understandRow = `<div class="smart-understand is-thinking"><span class="smart-understand-label">${escapeHTML(t("smartAiThinking"))}</span></div>`;
  } else if (understand) {
    understandRow = `<div class="smart-understand"><span class="smart-understand-label">${escapeHTML(t("smartUnderstand"))} ${escapeHTML(understand.label)}</span><span class="smart-understand-hint">${escapeHTML(t("smartAiEnter"))}</span><button type="button" data-smart-edit>${escapeHTML(t("smartUnderstandEdit"))}</button></div>`;
  }
  let group = "";
  const rows = items.map((item, i) => {
    const title = item.group !== group ? `<div class="smart-group-head" role="presentation">${escapeHTML(t(GROUP_TITLE[item.group] || "smartGroupOpen"))}</div>` : "";
    group = item.group;
    const badge = t(KIND_BADGE[item.kind] || "smartSuggestBadge");
    const hint = item.hint === "hot" ? t("smartHot")
      : item.kind === "ai" ? item.hint
      : item.kind === "name" ? (item.hint ? categoryName(item.hint) : t("smartEnter"))
      : t("smartEnter");
    return title +
      `<button type="button" id="smart-option-${i}" role="option" tabindex="-1" aria-selected="${i === state.smartIndex}" class="smart-item${i === state.smartIndex ? " is-active" : ""}" data-smart-index="${i}" data-smart-kind="${item.kind}" data-smart-value="${escapeHTML(item.value)}" data-smart-label="${escapeHTML(item.label)}">` +
        `<span class="smart-item-kind kind-${item.kind}">${escapeHTML(badge)}</span>` +
        `<span class="smart-item-label">${escapeHTML(item.label)}</span>` +
        `<span class="smart-item-hint${item.kind === "ai" ? " is-why" : ""}" aria-hidden="true">${escapeHTML(hint)}</span>` +
      `</button>`;
  }).join("");
  const foot = q && !items.length ? `<div class="smart-panel-foot">${escapeHTML(t("smartPlainHint"))}</div>` : "";
  panel.innerHTML = head + understandRow + `<div class="smart-panel-list" role="group" aria-label="${escapeHTML(t("smartSceneTitle"))}">${rows}</div>` + foot;
  panel.hidden = false;
  if (state.smartIndex >= 0 && items[state.smartIndex]) elements.search.setAttribute("aria-activedescendant", `smart-option-${state.smartIndex}`);
}

// 输入框、主动作、覆盖入口、意图色带跟着意图一起变形
let lastLoggedIntent = null;
function syncSearchUI() {
  const value = elements.search.value.trim();
  const intent = effectiveIntent(value);
  state.intent = intent;
  if (elements.mainSearch) {
    elements.mainSearch.textContent = t(intent === "task" ? "discoverFindTools" : "discoverSearch");
    const loading = !!taskRequest && state.taskStatus === "discoverAiPending";
    elements.mainSearch.disabled = loading;
    elements.mainSearch.classList.toggle("is-loading", loading);
  }
  if (elements.keywordOverride) elements.keywordOverride.hidden = !value;
  if (elements.smartPanel) elements.smartPanel.dataset.intent = intent;
  if (value && lastLoggedIntent !== `${value}|${intent}`) {
    lastLoggedIntent = `${value}|${intent}`;
    trackEvent(`intent|${intent}`);
  }
  if (!value) lastLoggedIntent = null;
}
function announce(message) {
  if (elements.intentLive && elements.intentLive.textContent !== message) elements.intentLive.textContent = message;
}
function renderExplain() {
  if (!elements.explainBar) return;
  const ok = !!state.task && (state.taskStatus === "discoverAiMatched" || state.taskStatus === "discoverAiKeywords");
  elements.explainBar.hidden = !ok;
  if (!ok) return;
  const label = currentAi()?.task || taskLabel(state.task.intent, getCurrentLocale()) || state.task.terms?.[0] || t("smartPlainHint");
  const cons = activeConstraints().map((key) => constraintLabel(key, getCurrentLocale()));
  elements.explainText.textContent = `${t("discoverExplainPrefix")} ${[label, ...cons].join(" · ")} · ${t("explainReordered", state.lastResultCount)}`;
  announce(t("smartLiveUnderstood").replace("{0}", label));
}
function renderZeroHint() {
  const hint = elements.zeroHint;
  if (!hint) return;
  if (!state.query || state.lastResultCount !== 0) { hint.hidden = true; hint.innerHTML = ""; return; }
  const picks = panelData().items.filter((i) => i.group !== "understand" && (i.kind === "scene" || i.kind === "category")).slice(0, 3);
  const links = picks.map((i) => `<button type="button" data-zero-value="${escapeHTML(i.value)}" data-zero-kind="${i.kind}">${escapeHTML(i.label)}</button>`).join("、");
  hint.innerHTML = `${escapeHTML(t("smartEmptyHint"))}${links ? ` ${links} · ` : " "}<a href="/submit.html">${escapeHTML(t("smartSubmitLink"))}</a>`;
  hint.hidden = false;
}
function editExplanation() {
  closeSmartPanel();
  elements.search.focus();
  elements.search.select();
  openSmartPanel();
  trackEvent("explain-edit|" + encTerm(state.task ? taskLabel(state.task.intent, getCurrentLocale()) : ""));
}
function openSmartPanel() {
  state.smartOpen = true;
  state.smartIndex = -1;
  syncSearchUI();
  renderSmartPanel();
}
function closeSmartPanel() {
  state.smartOpen = false;
  state.smartIndex = -1;
  elements.search.setAttribute("aria-expanded", "false");
  elements.search.removeAttribute("aria-activedescendant");
  if (elements.smartPanel) elements.smartPanel.hidden = true;
}
function applySmartValue(value, kind, label) {
  if (kind === "ai") {
    // AI 推荐：直接打开详情页（没有详情页的去官网）
    const project = state.data.projects.find((p) => p.id === value);
    const rank = panelItems().find((item) => item.kind === "ai" && item.value === value)?.rank || 0;
    trackEvent(`ai-pick|panel|${rank}`);
    if (!project) return;
    const slug = state.slugMap.get(project.id);
    closeSmartPanel();
    location.assign(slug ? detailHref(slug) : project.url);
    return;
  }
  if (kind === "example") {
    trackEvent(`panel|example|${encTerm(value)}`);
    elements.search.value = value;
    state.keywordOnly = false;
    void submitTask(value);
    return;
  }
  stopTask();
  clearExplain();
  state.keywordOnly = false;
  if (kind === "category") {
    elements.search.value = "";
    state.query = "";
    state.shareKeyword = false;
    state.category = value;
  } else {
    elements.search.value = value;
    state.query = value.trim();
    state.shareKeyword = mayTrackKeyword(state.query);
    state.lastSearchSource = kind === "scene" ? "scene" : "suggest";
  }
  state.limit = FIRST_PAGE;
  // 保留既有 scene|/suggest| 事件口径，同时用 panel| 记更细的 kind
  if (kind === "scene" || kind === "name" || kind === "category") logPanelClick(kind === "scene" ? "scene" : "suggest", label || value);
  trackEvent(`panel|${kind}|${encTerm(label || value)}`);
  closeSmartPanel();
  syncSearchUI();
  render();
  directory.focus();
}
function clearExplain() {
  if (elements.explainBar) elements.explainBar.hidden = true;
  announce("");
}

// 注入 ItemList 结构化数据（帮助 Google 展示富结果）
// ⚠️ item 的 url 必须指向【本站在该产品上的详情页】，而不是产品官网。
// 目录站的「条目」就是本站的收录页；指向外站既不符合语义，也把权重让了出去。
const SITE_URL = "https://indiemaker.cn";
function injectItemListJSONLD() {
  if (!state.data) return;
  if (document.querySelector('script[data-seo="itemlist"]')) return; // Preserve the indexed locale's static list.
  const items = state.data.projects.filter((project) => project.status !== "inactive").slice(0, FIRST_PAGE).map((project, index) => ({
    "@type": "ListItem",
    "position": index + 1,
    "name": displayName(project),
    "url": `${SITE_URL}${englishHome ? "/en" : ""}/p/${state.slugMap.get(project.id)}.html`
  }));
  const ld = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "name": "全网独立开发者及OPC产品列表",
    "itemListElement": items
  };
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
    if (el.id === "syncTime" || el.id === "resultCount") return; // Keep static counts until the dataset is loaded.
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
  document.querySelectorAll("[data-en-href]").forEach((a) => {
    a.dataset.zhHref ||= a.getAttribute("href");
    a.setAttribute("href", isZh ? a.dataset.zhHref : a.dataset.enHref);
  });
  document.querySelectorAll("[data-zh-only]").forEach((link) => { link.hidden = !isZh; });
  elements.quickTags.querySelectorAll("[data-category]").forEach((a) => {
    a.dataset.categoryPath ||= a.getAttribute("href").replace(/^\/en\//, "/");
    a.setAttribute("href", `${isZh ? "" : "/en"}${a.dataset.categoryPath}`);
  });
  document.querySelectorAll("[data-affiliate-locale]").forEach((section) => {
    section.hidden = section.dataset.affiliateLocale !== getCurrentLocale();
  });
  if (englishHome) return; // Keep the canonical English home's editorial metadata.
  document.title = isZh ? "AI 独立制造所 - 独立开发者项目导航 | AI 工具合集" : "Indie Maker · AI tools directory for indie developers";
  // 产品数动态化：优先用真实数据，避免硬编码数字过时拖累 SERP 相关性
  const totalCount = state.data?.counts?.total;
  const totalLabel = totalCount ? `${totalCount.toLocaleString("zh-CN")}+` : "数千";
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
  elements.quickTags.querySelectorAll("[data-category]").forEach((link) => {
    link.querySelector(".discover-category-label").textContent = categoryName(link.dataset.category);
  });
  // 工具栏分类下拉：首项「全部分类」+ 12 个分类名都要跟着界面语言走
  const catSelect = document.querySelector("#categorySelect");
  if (catSelect) {
    if (catSelect.options[0]) catSelect.options[0].textContent = t("categoryAll");
    [...catSelect.options].slice(1).forEach((option) => { option.textContent = categoryName(option.value); });
  }
  const catToggleLabel = document.querySelector("#toggleCatsLabel");
  if (catToggleLabel) catToggleLabel.textContent = t(elements.quickTags.classList.contains("is-open") ? "discoverFewerCats" : "discoverMoreCats");
  if (state.query) elements.clear.hidden = false;
  syncSearchUI(); // 主动作、覆盖入口、解释条文案随语言切换
  if (state.smartOpen) renderSmartPanel(); // 下拉标题/场景词随语言切换
  render();
}

function toggleLocale() {
  const next = getCurrentLocale() === "zh" ? "en" : "zh";
  setLocale(next);
  explicitLang = next;
  // applyLocale() 会同步 [data-en-href]：顶栏、横滑条、收录按钮、品牌链接一起切到目标语言路由，
  // 不再出现「文案变英文、点栏目却跳中文页」。
  applyLocale();
  renderLocaleDependent();
  syncURL();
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
  // 走浏览器默认缓存（Cache-Control: public,max-age=0,must-revalidate + ETag）：
  // 每次发起条件请求，内容未变返回 304（0B），内容一变 ETag 变化即拿新文件，
  // 既保住翻译新鲜度，又不重复下载约 408KB。
  // 2026-12-09 实测：EdgeOne CDN 对 /data/* 已改为 max-age=0 并带 ETag，
  // 旧注释里「CDN 缓存一年、必须 no-store」的前提不再成立（原 2026-11-23 踩坑）。
  enDescPromise = Promise.all([
    fetch(siteAsset("data/descriptions-en.json")),
    fetch(siteAsset("data/names-en.json")),
    fetch(siteAsset("data/cities-en.json"))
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

// 停顿 650ms 且判定为需求句时，后台预取 AI 推荐：下拉里先给 3 个，回车直接复用、不再等待。
let aiTimer;
function scheduleAiPrefetch() {
  clearTimeout(aiTimer);
  const value = elements.search.value.trim();
  if (!state.data || state.keywordOnly || value.length < 4 || effectiveIntent(value) !== "task") return;
  aiTimer = setTimeout(() => {
    if (elements.search.value.trim() !== value) return;
    const request = requestAi(value);
    if (state.smartOpen) renderSmartPanel();
    const refresh = () => { if (state.smartOpen && elements.search.value.trim() === value) renderSmartPanel(); };
    request.promise.then(refresh, refresh);
  }, 650);
}

function bindEvents() {
  let timer;
  const focusDirectory = () => directory.focus();
  const setKeyword = () => {
    stopTask();
    clearExplain();
    state.query = elements.search.value.trim();
    state.shareKeyword = mayTrackKeyword(state.query);
    state.limit = FIRST_PAGE;
    closeSmartPanel();
    syncSearchUI();
    render();
    reportFilterUse("search");
    focusDirectory();
  };
  document.querySelector(".discover-examples").addEventListener("click", (event) => {
    const button = event.target.closest("[data-query]");
    if (!button || !state.data) return;
    clearTimeout(timer);
    const query = button.textContent.trim();
    elements.search.value = query;
    state.keywordOnly = false;
    void submitTask(query);
  });
  form.addEventListener("submit", (event) => {
    if (!state.data) return;
    event.preventDefault();
    clearTimeout(timer);
    const query = elements.search.value.trim();
    // 意图由系统判断：只有 task 才调 AI，其余全部本地出结果。
    if (!state.keywordOnly && effectiveIntent(query) === "task") void submitTask(query);
    else setKeyword();
  });
  elements.keywordOverride?.addEventListener("click", () => {
    clearTimeout(timer);
    state.keywordOnly = true;
    trackEvent("override-keyword|" + encTerm(elements.search.value.trim()));
    syncSearchUI();
    setKeyword();
  });
  elements.explainEdit?.addEventListener("click", editExplanation);
  elements.zeroHint?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-zero-value]");
    if (button) applySmartValue(button.dataset.zeroValue, button.dataset.zeroKind, button.textContent);
  });
  elements.search.addEventListener("input", () => {
    clearTimeout(timer);
    stopTask();
    clearExplain();
    state.keywordOnly = false;
    renderTask();
    elements.clear.hidden = !elements.search.value;
    openSmartPanel();
    scheduleAiPrefetch();
    timer = setTimeout(() => {
      state.query = elements.search.value.trim();
      // Do not save in-progress typing to analytics or the address bar.
      state.shareKeyword = false;
      state.limit = FIRST_PAGE;
      render();
    // 2026-12-09 输入延迟基线（headless Chromium / 30 次单键 + 5 轮连击）：
    // 意图判别同步 P50 6.2ms、P95 8.7ms，连击每键均值 6.2ms 且 0 个 >50ms 长任务，
    // CPU 有余量，瓶颈其实是这段防抖本身。120ms → 80ms，端到端 P50 146.5ms → 约 106ms。
    }, 80);
  });
  form.addEventListener("focusout", (event) => {
    if (!form.contains(event.relatedTarget)) closeSmartPanel();
  });
  elements.search.addEventListener("focus", openSmartPanel);
  // 键盘：上下选、回车确认、Esc 关闭。下拉用 mousedown 命中（避免 blur 先触发关闭）。
  elements.search.addEventListener("keydown", (event) => {
    if (event.isComposing || !state.smartOpen || elements.smartPanel?.hidden) return;
    const items = panelItems();
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!items.length) return;
      event.preventDefault();
      state.smartIndex = event.key === "ArrowDown"
        ? (state.smartIndex + 1) % items.length
        : (state.smartIndex < 0 ? items.length - 1 : (state.smartIndex - 1 + items.length) % items.length);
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
      if (event.target.closest("[data-smart-value]")) event.preventDefault();
    });
    elements.smartPanel.addEventListener("click", (event) => {
      if (event.target.closest("[data-smart-edit]")) { editExplanation(); return; }
      const item = event.target.closest("[data-smart-value]");
      if (!item) return;
      clearTimeout(timer);
      const value = item.getAttribute("data-smart-value");
      const label = item.getAttribute("data-smart-label") || value;
      applySmartValue(value, item.getAttribute("data-smart-kind") || "name", label);
    });
  }
  // 点搜索框外面关闭下拉
  document.addEventListener("mousedown", (event) => {
    if (!state.smartOpen) return;
    if (event.target.closest(".search-wrap") || event.target.closest("#smartPanel")) return;
    closeSmartPanel();
  });
  elements.clear.addEventListener("click", () => { clearTimeout(timer); stopTask(); clearExplain(); state.keywordOnly = false; state.shareKeyword = false; state.query = ""; state.limit = FIRST_PAGE; elements.search.value = ""; elements.search.focus(); closeSmartPanel(); syncSearchUI(); render(); elements.clear.hidden = true; });
  // 目录工具栏：版面按钮组（原型形态，替代旧侧栏单选）+ 分类下拉 + 含已停止
  document.querySelector("#editions").addEventListener("click", (event) => {
    const button = event.target.closest("[data-edition]");
    if (!button || !state.data) return;
    state.edition = button.dataset.edition;
    state.limit = FIRST_PAGE;
    render();
    reportFilterUse("edition");
  });
  document.querySelector("#includeInactive").addEventListener("change", (event) => {
    setStatusFromBox(event.target.checked);
    state.limit = FIRST_PAGE;
    render();
    reportFilterUse("status");
  });
  const categorySelect = document.querySelector("#categorySelect");
  if (categorySelect) {
    // 选项直接复用分类卡里的 SSG 数据，避免再维护一份 12 条分类清单
    const options = [...elements.quickTags.querySelectorAll("[data-category]")].map((link) => ({
      value: link.dataset.category,
      label: link.querySelector(".discover-category-label")?.textContent || link.dataset.category
    }));
    categorySelect.append(...options.map((item) => new Option(item.label, item.value)));
    categorySelect.addEventListener("change", () => {
      state.category = categorySelect.value;
      state.limit = FIRST_PAGE;
      render();
      reportFilterUse("category");
    });
  }
  // 分类卡默认只露 8 个，展开/收起全部 12 个
  const toggleCats = document.querySelector("#toggleCats");
  if (toggleCats) {
    toggleCats.hidden = false;
    toggleCats.addEventListener("click", () => {
      const open = elements.quickTags.classList.toggle("is-open");
      toggleCats.setAttribute("aria-expanded", String(open));
      const label = document.querySelector("#toggleCatsLabel");
      if (label) label.textContent = t(open ? "discoverFewerCats" : "discoverMoreCats");
      toggleCats.querySelector(".icon")?.classList.toggle("is-up", open);
    });
  }
  elements.sort.addEventListener("change", () => { state.sort = elements.sort.value; state.sortTouched = true; state.limit = FIRST_PAGE; render(); reportFilterUse("sort"); });
  elements.quickTags.addEventListener("click", (event) => {
    const link = event.target.closest("[data-category]");
    if (!link || !state.data || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    state.category = state.category === link.dataset.category ? "" : link.dataset.category;
    state.limit = FIRST_PAGE;
    render();
    reportFilterUse("category");
    focusDirectory();
  });
  elements.loadMore.addEventListener("click", () => {
    const offset = state.limit;
    state.limit += NEXT_PAGE;
    render();
    elements.grid.children[offset]?.querySelector("h3 a")?.focus();
  });
  // 搜索转化：在搜索态（state.query 非空）点详情/点外链，记录 conv|detail|词 / conv|outbound|词。
  // 事件委托，动态卡片同样有效；.visit 的 outbound 声明式埋点照常触发，本事件是额外的搜索口径。
  elements.grid.addEventListener("click", (event) => {
    if (!state.query) return;
    if (event.target.closest("a.visit")) logConversion("outbound");
    else if (event.target.closest("a.detail, h3 a[href*='/p/']")) logConversion("detail");
  });
  document.querySelector("#resetFilters").addEventListener("click", () => { clearTimeout(timer); reset(); });
  document.querySelector("#emptyReset").addEventListener("click", () => { clearTimeout(timer); reset(); focusDirectory(); });
  elements.langToggle?.addEventListener("click", toggleLocale);
  document.addEventListener("keydown", (event) => {
    if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.isComposing || event.target.closest?.("input, textarea, select, [contenteditable]")) return;
    event.preventDefault();
    elements.search.focus();
  });
}

// 数据源顺序：站点本地副本优先 → COS 主库（回退）
// ⚠️ 本地 data/projects.json 与 /p/ 详情页在同一次 build 的同一个部署包里，slug 永远一致；
// COS 由 sync 第一步即上传，可能超前于站点部署——若 COS 优先，前端会渲染出「尚无详情页」的
// 新产品卡片，点详情 404（2026-09-15 实际事故）。正确性优先于及时性，故本地在前。
const DATA_URLS = [
  siteAsset("data/projects.json"),
  "https://indie-maker-data-1300618702.cos.ap-guangzhou.myqcloud.com/data/projects.json"
];

async function loadData() {
  let lastError = null;
  for (const url of DATA_URLS) {
    try {
      // 不加 no-store：CDN 返回 max-age=0,must-revalidate + ETag，条件请求命中时
      // 只回 304（0B / 约 150ms），内容变化则自动拉新文件，新鲜度不受影响。
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      console.warn(`[data] ${url} 不可用，尝试下一个数据源：${error.message}`);
    }
  }
  throw lastError || new Error("所有数据源均不可用");
}

// 产品封面图索引（scripts/fetch-shots.mjs 生成）。
// 拿不到就不显示图，卡片自动退回首字母色块 —— 所以这里失败不能影响主流程。
async function loadShots() {
  try {
    const response = await fetch(siteAsset("data/shots.json"));
    if (!response.ok) return {};
    return await response.json();
  } catch {
    return {};
  }
}

async function init() {
  // locale 决策：用户选择 > 浏览器 > 默认 zh
  const saved = getSavedLocale();
  const urlLang = new URLSearchParams(location.search).get("lang");
  const explicitChinese = urlLang === "zh";
  const explicitEnglish = urlLang === "en";
  const initial = englishHome ? "en" : (explicitChinese ? "zh" : explicitEnglish ? "en" : saved || browserLocale());
  setLocale(initial, !englishHome);

  // 首次应用 i18n（无数据时 render 会 return，但 DOM 文本已更新）
  applyLocale();

  readURLState();
  bindEvents();
  // 封面图索引与主数据并行拉，避免多等一个来回
  const shotsPromise = loadShots();
  try {
    state.data = await loadData();
    // 清洗上游 Markdown 残骸（本地副本与 COS 回退来源都可能带语法）
    for (const p of state.data.projects) {
      if (p.description) p.description = cleanText(p.description);
      if (p.maker) p.maker = cleanText(p.maker);
    }
    state.slugMap = buildSlugMap(state.data.projects);
    state.shotsMap = await shotsPromise;
    const total = state.data.counts.total;
    const fmt = (n) => Number(n).toLocaleString(getCurrentLocale() === "en" ? "en" : "zh-CN");
    document.querySelector("#countAll").textContent = fmt(total);
    document.querySelector("#countMain").textContent = fmt(state.data.counts.main);
    document.querySelector("#countProgrammer").textContent = fmt(state.data.counts.programmer);
    document.querySelector("#countGame").textContent = fmt(state.data.counts.game);
    renderLocaleDependent();
    document.querySelectorAll(".discover-examples").forEach((element) => { element.hidden = false; });
    syncSearchUI();
    injectItemListJSONLD();
    // 初始 locale 已是英文（saved 或浏览器语言）→ 预取英文描述
    ensureEnDescriptions();

    // 数据加载完后再根据 IP 智能切换（仅在用户没手动选过、且当前与 IP 推断不同时）。
    // fire-and-forget：这是增强项，不该让 init 收尾去等一个外部接口；
    // detectLocaleByIP 自带 800ms 硬超时与会话级缓存，失败静默降级到浏览器语言。
    // 2026-12-03 修正：IP 只用来「补中文」，不允许把中文浏览器降级成英文。
    // 旧逻辑只要 IP 语言 ≠ 当前语言就切换 → 海外（JP/US/SG）中文浏览器用户第一跳被翻成英文，
    // 点任何卡片都跳 /en/p/（实测 12/3 会话 1e1ea119：JP·zh-CN 在 / 搜中文「湾区 AI 日报」→ 落 /en/p/ai-3207e9）。
    // 与既定优先级「用户选择 > 浏览器 > IP」对齐：中文浏览器保持中文，非中文浏览器在 CN 才升中文。
    if (!englishHome && !explicitChinese && !explicitEnglish && !saved) {
      void detectLocaleByIP().then((ipLocale) => {
        if (ipLocale === "zh" && getCurrentLocale() === initial && ipLocale !== initial) {
          setLocale(ipLocale);
          applyLocale();
          renderLocaleDependent();
          ensureEnDescriptions();
          try { sessionStorage.setItem("imd.ipDetected", "1"); } catch {}
        }
      }).catch(() => {});
    }
  } catch (error) {
    elements.resultCount.textContent = t("errorTitle");
    elements.grid.innerHTML = `<div class="empty-state"><h2>${escapeHTML(t("errorHeading"))}</h2><p>${escapeHTML(t("errorBody", error.message))}</p></div>`;
  }
}

init();