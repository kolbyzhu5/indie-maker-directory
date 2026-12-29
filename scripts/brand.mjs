// The homepage keeps its tiny inline logo; generated pages share the exact same drawing.
import { readFileSync } from "node:fs";

const brandSvg = readFileSync(new URL("../assets/brand-mark.svg", import.meta.url), "utf8").trim();
export const INLINE_BRAND_MARK = brandSvg.replace(
  /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 36 36">/,
  '<svg class="brand-mark" viewBox="0 0 36 36" aria-hidden="true">'
);
export const BRAND_MARK = '<img class="brand-mark" src="/assets/brand-mark.svg" width="36" height="36" alt="" aria-hidden="true">';

/** 匹配历史 <span class="brand-seal">独立</span> / >AI</span> / >IM</span>。 */
export const BRAND_SEAL_RE = /<span class="brand-seal"[^>]*>[^<]*<\/span>/;

/** 品牌区完整 HTML：图形共用，只有文案按语言变。 */
export function renderBrand(locale = "zh") {
  return locale === "en"
    ? `<a class="brand" href="/en/" aria-label="Indie Maker home">${BRAND_MARK}<span><strong>Indie Maker</strong><small>Indie developer &amp; OPC directory</small></span></a>`
    : `<a class="brand" href="/" aria-label="AI 独立制造所首页">${BRAND_MARK}<span><strong>AI 独立制造所</strong><small>独立开发者 · AI 工具导航</small></span></a>`;
}
