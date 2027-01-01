// Shared by the browser and the static build.
export const FIRST_PAGE = 9;
export const NEXT_PAGE = 12;

// Only publish known image files under shots/. At runtime, resolve against app.js
// so the GitHub Pages project mirror preserves its repository subpath.
export function shotUrl(file, moduleUrl) {
  if (typeof file !== "string" || !/^shots\/[a-z0-9_-]+\.(?:webp|png|jpe?g|gif|avif)$/i.test(file)) return "";
  return moduleUrl ? new URL(file, moduleUrl).href : `/${file}`;
}

// Developer-supplied English links must stay on the original site.
// Translation data loads asynchronously, so keep the original URL as a fallback.
export function projectVisitUrl(project, locale, translations) {
  const copy = translations?.[project.id];
  if (locale !== "en" || copy?.source !== "developer" || typeof copy.urlEn !== "string") return project.url;
  try {
    const target = new URL(copy.urlEn);
    const original = new URL(project.url);
    if (original.protocol === "https:" && target.protocol === "https:" &&
        target.origin === original.origin && !target.username && !target.password) return target.href;
  } catch {
    // A malformed override must not break the page.
  }
  return project.url;
}

export const HOME_CATEGORIES = {
  "AI 工具": ["mint", '<path d="m12 3 2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3Z"/>'],
  "开发工具": ["blue", '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16"/>'],
  "文档办公": ["sand", '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>'],
  "图片工具": ["rose", '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.2"/><path d="m4 17 5-4 3 2 3-4 5 5"/>'],
  "音视频": ["violet", '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>'],
  "浏览器扩展": ["mint", '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 9h16M7 7h1m2 0h1"/>'],
  "效率工具": ["mint", '<path d="m13 3-8 11h6l-1 7 9-11h-6z"/>'],
  "游戏娱乐": ["violet", '<rect x="3" y="7" width="18" height="11" rx="4"/><path d="M8 10v5m-2.5-2.5h5m5-.5h1m2 2h1"/>'],
  "免费工具": ["mint", '<path d="M4 9h16v4H4zm2 4v7h12v-7M12 9v11m0-11c-6 0-6-5-3-5 2 0 3 5 3 5Zm0 0c6 0 6-5 3-5-2 0-3 5-3 5Z"/>'],
  "教育学习": ["blue", '<path d="m2 9 10-5 10 5-10 5Zm4 3v5c4 2 8 2 12 0v-5"/>'],
  "社交社区": ["rose", '<path d="M4 5h16v11h-8l-5 4v-4H4zM8 9h8m-8 3h5"/>'],
  "生活服务": ["sand", '<path d="M6 18C3 7 13 5 20 4c-1 9-4 16-14 14Zm0 0L16 9"/>']
};

export function escapeMarkup(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[c]);
}

// 首页分类卡：图标方块 + 名称 + 数量 + 右侧箭头（与 indiemaker-discover.html 原型一致）。
// 保留 .discover-category-label 类名：app.js 切换语言时按它定位名称节点。
const CAT_ARROW = '<path d="m9 6 6 6-6 6"/>';

// 卡片字母标配色轮换（同一产品始终同色）
const CARD_TONES = ["mint", "blue", "sand", "rose", "violet", "sea"];

// 图位是固定比例的容器：下面垫首字母色块，抓到封面图就覆盖上去。
// 这样「有图 / 没图 / 图挂了」三种情况占位一致，网格不会参差；
// 图片是纯装饰（alt=""），加载失败时露出下面的字母，不会出现破图图标。
// 首页大卡与分类页/详情页列表卡共用这一份，避免两套图位样式各自漂移。
export function cardMediaMarkup(name, shot = "", seed = 0) {
  const initials = (String(name).match(/[A-Za-z0-9\u4e00-\u9fff]/gu) || ["I", "M"]).slice(0, 2).join("").toUpperCase();
  const tone = CARD_TONES[Math.abs(Number(seed) || 0) % CARD_TONES.length];
  return `<span class="project-shot tone-${tone}" aria-hidden="true">` +
    `<span class="shot-fallback">${escapeMarkup(initials)}</span>` +
    (shot ? `<img src="${escapeMarkup(shot)}" alt="" loading="lazy" decoding="async">` : "") +
    `</span>`;
}

// 首页产品卡的唯一实现：中文 SSG 快照（build.mjs）、英文首页（en-pages.mjs）
// 与浏览器重绘（app.js）都走这里，避免三份模板各写一套、样式漂移。
export function projectCardMarkup({
  href, external = false, name, maker, description, addedAt,
  edition = "", statusLabel = "", categories = [],
  detailLabel = "", visitLabel = "", visitHref = "", outbound = "",
  catAttr = "", seed = 0, shot = ""
}) {
  const tags = categories.slice(0, 2)
    .map((c) => `<span class="tag"${catAttr ? ` ${catAttr}="${escapeMarkup(c)}"` : ""}>${escapeMarkup(c)}</span>`)
    .join("");
  const stop = statusLabel ? `<span class="stop">${escapeMarkup(statusLabel)}</span>` : "";
  const meta = `<span class="foot-meta"><time datetime="${escapeMarkup(addedAt)}">${escapeMarkup(addedAt)}</time>${edition ? `<span class="foot-edition">${escapeMarkup(edition)}</span>` : ""}</span>`;
  const links = [
    detailLabel && !external ? `<a class="detail" href="${escapeMarkup(href)}">${escapeMarkup(detailLabel)}</a>` : "",
    visitHref ? `<a class="visit" href="${escapeMarkup(visitHref)}" target="_blank" rel="noreferrer"${outbound}>${escapeMarkup(visitLabel)}</a>` : ""
  ].filter(Boolean).join("");
  // 图位是固定比例的容器：下面垫首字母色块，抓到封面图就覆盖上去。
  // 这样「有图 / 没图 / 图挂了」三种情况占位一致，网格不会参差；
  // 图片是纯装饰（alt=""），加载失败时露出下面的字母，不会出现破图图标。
  const media = cardMediaMarkup(name, shot, seed);
  return `<article class="project">\n    ${media}\n    <div class="project-body">` +
    `<div class="project-header"><div><h3><a href="${escapeMarkup(href)}"${external ? ' target="_blank" rel="noreferrer"' : ""}>${escapeMarkup(name)}</a></h3>` +
    `<p class="byline">${escapeMarkup(maker)}</p></div></div>\n      ` +
    `<p class="desc">${escapeMarkup(description)}</p>\n      ` +
    `<div class="project-tags">${tags}${stop}</div>\n      ` +
    `<div class="projectfoot">${meta}<span class="project-links">${links}</span></div>\n    </div>\n  </article>`;
}

export function homeCategoryLinks(counts, categorySlugs, label, locale = "zh") {
  return Object.entries(HOME_CATEGORIES).map(([name, [tone, icon]]) => {
    const slug = categorySlugs[name];
    if (!slug) return "";
    const href = `/c/${slug}.html`;
    return `<a class="category" href="${escapeMarkup(locale === "en" ? `/en${href}` : href)}" data-category="${escapeMarkup(name)}">` +
      `<span class="iconbox tone-${tone}" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24">${icon}</svg></span>` +
      `<span><span class="catname discover-category-label">${escapeMarkup(label(name))}</span>` +
      `<small class="catcount">${(counts[name] || 0).toLocaleString(locale === "en" ? "en" : "zh-CN")}</small></span>` +
      `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${CAT_ARROW}</svg></a>`;
  }).join("");
}
