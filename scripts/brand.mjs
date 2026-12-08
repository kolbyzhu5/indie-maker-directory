// brand.mjs — 全站唯一的 LOGO 图形定义（单一图形源）
//
// 背景：首页 discover 用 <svg class="brand-mark">（四角星 + 4 个小圆点 + 中心环），
// 二级页用 <span class="brand-seal">（detail.css 里的背景 SVG，只有一颗四角星），
// 两套图案在浏览器里明显不一致。这里把首页图案抽成常量，所有生成脚本共用，
// align-generated.mjs 用它推平历史页面，check-nav.mjs 用它做字节级门禁。
//
// 约定：
//   · BRAND_MARK 是完整 <svg>，不含换行，便于与静态 HTML 做 includes() 比对
//   · 尺寸由 CSS 决定（.brand-mark 统一 34px / 窄屏 30px），SVG 只带 viewBox
//   · 颜色写死在图形里：深绿 #103832 + 薄荷 #dbf0ab，与首页一致，不随 --red-dark 漂移

export const BRAND_MARK = `<svg class="brand-mark" viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="10" fill="#103832"/><path d="M18 4.2 C18.9 12 24 17.1 31.8 18 C24 18.9 18.9 24 18 31.8 C17.1 24 12 18.9 4.2 18 C12 17.1 17.1 12 18 4.2 Z" fill="#dbf0ab"/><circle cx="22.2" cy="13.8" r="1.08" fill="#103832"/><circle cx="22.2" cy="22.2" r="1.08" fill="#103832"/><circle cx="13.8" cy="22.2" r="1.08" fill="#103832"/><circle cx="13.8" cy="13.8" r="1.08" fill="#103832"/><circle cx="18" cy="18" r="3.6" fill="#103832"/><circle cx="18" cy="18" r="1.35" fill="#dbf0ab"/></svg>`;

/** 匹配历史 <span class="brand-seal">独立</span> / >AI</span> / >IM</span>。 */
export const BRAND_SEAL_RE = /<span class="brand-seal"[^>]*>[^<]*<\/span>/;

/** 品牌区完整 HTML：图形共用，只有文案按语言变。 */
export function renderBrand(locale = "zh") {
  return locale === "en"
    ? `<a class="brand" href="/en/" aria-label="Indie Maker home">${BRAND_MARK}<span><strong>Indie Maker</strong><small>Indie developer &amp; OPC directory</small></span></a>`
    : `<a class="brand" href="/" aria-label="AI 独立制造所首页">${BRAND_MARK}<span><strong>AI 独立制造所</strong><small>独立开发者 · AI 工具导航</small></span></a>`;
}
