/**
 * 榜单反查索引（2026-12-11）
 *
 * 为什么要做这个：详情页此前**一条「榜单」内链都没有**（实测 12/11 `curl /p/flowpick.html`
 * 里 `href="/best-*"` 命中 0 次）。而转化数据反复指向同一条动线 ——
 * 「榜单页 → 详情页 → 出站」：12/11 `bba98267` 从 /best-browser-extensions 点进 FlowPick、
 * 网页视频港，13 秒内出站（当日唯一完成转化的会话）；12/5、12/8、12/10 同型。
 * 详情页是外部流量的落点，但它是个「死胡同」：只能看 6 个同类卡，回不到任何精选榜单。
 *
 * 这里做两件事：
 *   ① `buildRankingIndex()` 把 RANKINGS[].groups[].names 反查成 产品名 → 命中榜单
 *   ② `rankingLinksFor()` 生成首屏 chips：命中榜单就写「入选榜单」（精确、有权威感），
 *      没命中就按主分类退到「同类精选」（诚实措辞，不编造入选关系）
 *
 * ⚠️ 榜单的 names 是人工维护的中英同名清单，产品名改了就会失配 → 失配只会退化成
 *    「同类精选」，不会渲染出错误链接，属于安全降级。
 */

// 英文榜单标签（与 EN_RANKINGS[slug].navLabel 保持一致；en-pages.mjs 里有一份数据源，
// 这里只做 slug→短标签 的展示映射，改文案时两处一起看）
export const EN_RANKING_LABELS = {
  "best-ai-tools": "AI Tools",
  "best-free-tools": "Free Tools",
  "best-dev-tools": "Dev Tools",
  "best-productivity-tools": "Productivity",
  "best-browser-extensions": "Extensions",
  "best-indie-games": "Indie Games"
};

// 主分类 → 兜底榜单（产品没进任何人工精选清单时用）
// 取舍原则：宁可少给，也不要给一条「点进去发现跟它无关」的榜。
export const CATEGORY_RANKINGS = {
  "AI 工具": ["best-ai-tools", "best-free-tools"],
  "音视频": ["best-free-tools", "best-ai-tools"],
  "生活服务": ["best-free-tools", "best-productivity-tools"],
  "游戏娱乐": ["best-indie-games"],
  "免费工具": ["best-free-tools"],
  "效率工具": ["best-productivity-tools", "best-free-tools"],
  "浏览器扩展": ["best-browser-extensions"],
  "社交社区": ["best-productivity-tools", "best-free-tools"],
  "开发工具": ["best-dev-tools"],
  "教育学习": ["best-productivity-tools", "best-ai-tools"],
  "文档办公": ["best-free-tools", "best-productivity-tools"],
  "图片工具": ["best-free-tools", "best-ai-tools"],
  "未分类": ["best-ai-tools", "best-free-tools"]
};

/**
 * @param {Array<{slug:string,navLabel:string,groups:Array<{group:string,items:Array<object>}>}>} rankings
 *        注意：build.mjs 里的 RANKINGS 的 groups[].names 是名字，榜单页渲染时才解析成 items；
 *        en-pages.mjs 拿到的 rankings 已经是 groups[].items。两种形态都兼容。
 */
export function buildRankingIndex(rankings) {
  const index = new Map();
  for (const r of rankings || []) {
    for (const g of r.groups || []) {
      const names = g.names || (g.items || []).map((p) => p.name);
      for (const name of names) {
        if (!name) continue;
        const list = index.get(name) || [];
        if (!list.some((x) => x.slug === r.slug)) list.push({ slug: r.slug, label: r.navLabel, group: g.group });
        index.set(name, list);
      }
    }
  }
  return index;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/**
 * 生成首屏「榜单」区块 HTML。
 * @param {object} project 产品对象（只用 name / categories）
 * @param {Map} index buildRankingIndex() 的结果
 * @param {object} opts { lang: "zh"|"en", rankLabels?: Record<slug,label>, max?: number }
 * @returns {string} 空串表示不渲染（无任何可用榜单时）
 */
export function rankingLinksFor(project, index, opts = {}) {
  const { lang = "zh", rankLabels = {}, max = 3 } = opts;
  const isEn = lang === "en";
  const inRanks = (index && index.get(project?.name)) || [];
  const primary = (project?.categories || [])[0] || "未分类";

  let picks = inRanks.length ? inRanks.slice(0, max) : [];
  const fallbackSlugs = inRanks.length ? [] : (CATEGORY_RANKINGS[primary] || []).slice(0, 2);
  if (!picks.length && !fallbackSlugs.length) return "";

  const href = (slug) => (isEn ? `/en/${slug}.html` : `/${slug}.html`);
  // 标签解析优先级：英文用内置英文短标签，中文用调用方传入的 navLabel，
  // 都取不到才退到 slug（只是兜底，正常情况下不该出现裸 slug）。
  const labelOf = (slug, fallback) =>
    (isEn ? EN_RANKING_LABELS[slug] || rankLabels[slug] : rankLabels[slug]) || fallback;

  const chips = picks.length
    ? picks.map((r) => `<a class="dr-chip" href="${href(r.slug)}">${esc(labelOf(r.slug, r.label))}</a>`).join("")
    : fallbackSlugs.map((s) => `<a class="dr-chip" href="${href(s)}">${esc(labelOf(s, s))}</a>`).join("");

  const heading = picks.length
    ? isEn
      ? `Featured in ${picks.length} list${picks.length > 1 ? "s" : ""}`
      : `入选 ${picks.length} 个精选榜单`
    : isEn
      ? "More curated lists"
      : "同类精选榜单";

  return `<div class="detail-rankings">
        <span class="dr-label">${esc(heading)}</span>
        <span class="dr-chips">${chips}</span>
      </div>`;
}
