// nav-items.mjs — 跨页导航的「单一栏目定义源」
//
// 首页、中文二级页、英文二级页、align 推平脚本、CI 一致性门禁共用这一份定义，
// 避免历史上「首页是 # 锚点、二级页是 3 个固定 href、英文页又是另一套」的分裂。
//
// 约定：
//   · path 一律是「站点根相对路径」，如 /p/foo.html、/en/c/ai-tools.html、/
//   · dist/ 镜像里的文件由调用方先剥掉 dist/ 前缀再传进来
//   · aria-current 在生成期按 path 前缀判定，纯模板，不依赖运行时 JS 读 DOM
//
// 栏目映射（与 Ardot 方案稿 755524832728446 的「02 信息架构映射」一致）：
//   分类 /c/            榜单 /best/        专题 /topic/pdf.html      周报 /weekly.html
//   免费收录 /submit.html（按钮态，不参与高亮）

export const NAV_ITEMS = Object.freeze([
  { id: "categories", zh: "分类", en: "Categories", zhUrl: "/c/", enUrl: "/en/c/", i18n: "navCategories", prefix: ["/c/"] },
  { id: "rankings",   zh: "榜单", en: "Rankings",  zhUrl: "/best/", enUrl: "/en/best/", i18n: "navRankings", prefix: ["/best-", "/best/"] },
  { id: "topics",     zh: "专题", en: "Topics",    zhUrl: "/topic/pdf.html", enUrl: "/en/topic/pdf.html", i18n: "navTopics", prefix: ["/topic/"] },
  { id: "weekly",     zh: "周报", en: "Weekly",    zhUrl: "/weekly.html", enUrl: "/en/weekly.html", i18n: "navWeekly", prefix: ["/weekly"] },
  // 开源热门专区：英文站暂共用中文专区首页（内容以英文仓库名为主），后续可补 /en/github/
  { id: "github",     zh: "开源", en: "Open source", zhUrl: "/github/", enUrl: "/github/", i18n: "navGithub", prefix: ["/github"] }
]);

export const NAV_HREFS_ZH = Object.freeze(NAV_ITEMS.map((i) => i.zhUrl));
export const NAV_HREFS_EN = Object.freeze(NAV_ITEMS.map((i) => i.enUrl));

/** 英文二级页用 /en/ 前缀，其余一律中文。 */
export function navLocale(path) {
  return path === "/en/" || path.startsWith("/en/") ? "en" : "zh";
}

/** 去掉 /en 前缀后的中文路径视图，用来套同一套 prefix 规则。 */
function localPath(path) {
  if (path === "/en/") return "/";
  return path.startsWith("/en/") ? path.slice(3) : path;
}

/** 按 path 前缀判定当前栏目；首页与不匹配项返回 null。 */
export function currentNavId(path) {
  const p = localPath(path);
  if (p === "/" || p === "/index.html") return null;
  for (const item of NAV_ITEMS) {
    if (item.prefix.some((x) => p.startsWith(x))) return item.id;
  }
  return null;
}

export function navHref(item, locale) {
  return locale === "en" ? item.enUrl : item.zhUrl;
}

/** 四个栏目链接（含 aria-current）；首页与二级页、桌面与横滑条共用。 */
export function renderNavLinks(locale, path) {
  const cur = currentNavId(path);
  return NAV_ITEMS.map((item) => {
    const label = locale === "en" ? item.en : item.zh;
    const active = cur === item.id ? ' aria-current="page"' : "";
    return `<a href="${navHref(item, locale)}" data-i18n="${item.i18n}"${active}>${label}</a>`;
  }).join("");
}

/** 桌面顶栏 nav；aria-label 中英各一套，与历史模板一致。 */
export function renderDetailNav(locale, path) {
  const label = locale === "en" ? "Main navigation" : "主要导航";
  return `<nav class="top-nav" aria-label="${label}">${renderNavLinks(locale, path)}</nav>`;
}

function submitCta(locale, short = false) {
  const href = locale === "en" ? "/submit.html?lang=en" : "/submit.html";
  const full = locale === "en" ? "Get listed" : "免费收录";
  const brief = locale === "en" ? "Submit" : "收录";
  const aria = locale === "en" ? "Submit your product for free" : "免费提交产品收录申请";
  const cls = short ? "nav-cta nav-cta-strip" : "nav-cta";
  return `<a class="${cls}" href="${href}" data-i18n-attr="aria-label" data-i18n="navSubmitAria" aria-label="${aria}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg><span class="nav-cta-full" data-i18n="navSubmit">${full}</span><span class="nav-cta-short" data-i18n="navSubmitShort">${brief}</span></a>`;
}

/** 桌面右侧动作区：唯一薄荷实底按钮 + 语言切换胶囊。 */
export function renderDetailUtility(locale, path, langHref = null) {
  const zh = langHref || (locale === "en" ? "/" : "/en/");
  const lang = locale === "en"
    ? `<a class="detail-lang" href="${zh}" hreflang="zh-CN" lang="zh-CN">中文</a>`
    : `<a class="detail-lang" href="/en/" hreflang="en" lang="en">EN</a>`;
  return `<div class="utility">${submitCta(locale)}${lang}</div>`;
}

/** 760px 以下的 44px 横滑栏目条：四栏目 + 收录，零 JS、不做汉堡抽屉。 */
export function renderNavStrip(locale, path) {
  const label = locale === "en" ? "Section navigation" : "栏目导航";
  return `<nav class="nav-strip" aria-label="${label}">${renderNavLinks(locale, path)}${submitCta(locale, true)}</nav>`;
}

/**
 * 生成「nav + utility + nav-strip」三段，align 脚本用它整段替换历史顶栏。
 * langHref 只在英文页需要（逐页对应中文页），由调用方从旧 nav 里捕获后传入。
 */
export function renderHeaderNav(locale, path, langHref = null) {
  return `${renderDetailNav(locale, path)}\n    ${renderDetailUtility(locale, path, langHref)}\n  ${renderNavStrip(locale, path)}`;
}
