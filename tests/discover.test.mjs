import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FIRST_PAGE, NEXT_PAGE, HOME_CATEGORIES, homeCategoryLinks, shotUrl } from "../discover-ui.js";
import { localeText, setLocale, t } from "../i18n.js";
import { validateAffiliates, renderAffiliates } from "../scripts/affiliates.mjs";
import { inspectNavHtml, REQUIRED_NAV_ROUTES } from "../scripts/check-nav.mjs";
import { renderHeaderNav, renderDetailUtility, langHrefFromHtml, normalizeLangHref } from "../scripts/nav-items.mjs";
import { BRAND_MARK, INLINE_BRAND_MARK } from "../scripts/brand.mjs";

const item = { id: "sample", enabled: true, locale: "zh", name: "A <strong>", category: "工具", description: "效率 & 办公", officialUrl: "https://example.test/", affiliateUrl: null };

test("the checked-in recommendation configuration is valid and renderable", () => {
  const entries = validateAffiliates(JSON.parse(readFileSync(new URL("../data/affiliates.json", import.meta.url), "utf8")));
  for (const locale of ["zh", "en"]) {
    const html = renderAffiliates(entries, locale);
    if (entries.some((p) => p.enabled && p.locale === locale)) assert.match(html, /id="recommendations"/);
    else assert.equal(html, "");
  }
});

test("recommendations distinguish official and commissioned links and escape text", () => {
  const official = renderAffiliates(validateAffiliates([item]), "zh");
  assert.doesNotMatch(official, /佣金/);
  assert.match(official, /A &lt;strong&gt;/);
  assert.match(official, /recommendation-click\|sample\|official/);
  assert.doesNotMatch(official, /\bsponsored\b/);
  const commissioned = renderAffiliates(validateAffiliates([{ ...item, affiliateUrl: "https://example.test/?id=abc&market=zh" }]), "zh");
  assert.doesNotMatch(commissioned, /ad-badge|广告|联盟链接/);
  assert.match(commissioned, />去看看 <span aria-hidden="true">↗/);
  assert.doesNotMatch(commissioned, /佣金/);
  assert.match(commissioned, /id=abc&amp;market=zh/);
  assert.match(commissioned, /rel="sponsored noopener"/);
  assert.match(commissioned, /recommendation-click\|sample\|affiliate/);
  assert.equal(renderAffiliates([{ ...item, enabled: false }], "zh"), "");
  assert.doesNotMatch(renderAffiliates([{ ...item, locale: "en", affiliateUrl: "https://example.test/" }], "en"), /Advertisement|Affiliate link/);
});

test("featured picks render every card in one carousel track with progressive controls", () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ ...item, id: `sample-${i}` }));
  const html = renderAffiliates(validateAffiliates(many), "zh");
  assert.equal((html.match(/class="sponsorlink"/g) || []).length, 8);
  assert.equal((html.match(/class="featured-track"/g) || []).length, 1);
  assert.match(html, /aria-roledescription="carousel"/);
  assert.match(html, /aria-roledescription="slide" aria-label="1 \/ 8"/);
  // 控件默认隐藏，由脚本启用；暂停 / 上一组 / 下一组都是真实按钮
  assert.match(html, /class="featured-controls" hidden/);
  assert.match(html, /<button type="button" class="featured-btn featured-toggle" aria-label="暂停自动轮播"/);
  assert.match(html, /aria-label="上一组" aria-controls="featuredTrack"/);
  assert.match(html, /aria-label="下一组" aria-controls="featuredTrack"/);
  assert.doesNotMatch(html, /<details|sponsor-more/);
  assert.doesNotMatch(renderAffiliates(validateAffiliates(many.slice(0, 1)), "zh"), /featured-controls/);
});

test("affiliate config rejects duplicates and unsafe link schemes", () => {
  assert.throws(() => validateAffiliates([item, item]), /unique/);
  assert.throws(() => validateAffiliates([{ ...item, affiliateUrl: "javascript:alert(1)" }]), /HTTPS/);
  assert.throws(() => validateAffiliates([{ ...item, officialUrl: "https://user:pass@example.test" }]), /credentials/);
  assert.throws(() => validateAffiliates([{ ...item, coverUrl: "javascript:alert(1)" }]), /HTTPS/);
});

test("featured picks reuse the directory image slot with a letter fallback", () => {
  const bare = renderAffiliates(validateAffiliates([item]), "zh");
  assert.match(bare, /精选专题/);
  assert.match(bare, /class="sponsor-shot tone-/);
  assert.match(bare, /class="shot-fallback"/);
  assert.doesNotMatch(bare, /<img/);
  const withCover = renderAffiliates(validateAffiliates([{ ...item, coverUrl: "https://oss.cakegrowth.cn/public/a.webp" }]), "zh");
  assert.match(withCover, /<img src="https:\/\/oss\.cakegrowth\.cn\/public\/a\.webp" alt="" loading="lazy"/);
});

test("official categories have local URLs, counts and translations", () => {
  assert.equal(Object.keys(HOME_CATEGORIES).length, 12);
  const html = homeCategoryLinks({ "AI 工具": 1393 }, { "AI 工具": "ai-tools" }, () => "AI Tools", "en");
  assert.match(html, /href="\/en\/c\/ai-tools\.html"/);
  assert.match(html, /data-category="AI 工具"/);
  assert.match(html, /catname discover-category-label">AI Tools<\/span><small class="catcount">1,393/);
  assert.equal(localeText("en", "discoverSearch"), "Search");
  assert.equal(localeText("zh", "discoverSearch"), "搜索");
  assert.equal(FIRST_PAGE, 9);
  assert.equal(NEXT_PAGE, 12);
});

test("load-more labels show the actual batch size in both languages", () => {
  try {
    setLocale("zh", false);
    assert.equal(t("resultsLoadMoreCount", NEXT_PAGE), "加载更多 · 12 个产品");
    assert.equal(t("resultsLoadMoreCount", 3), "加载更多 · 3 个产品");
    setLocale("en", false);
    assert.equal(t("resultsLoadMoreCount", NEXT_PAGE), "Load more · 12 products");
    assert.equal(t("resultsLoadMoreCount", 1), "Load more · 1 product");
  } finally {
    setLocale("zh", false);
  }
});

test("language switch keeps the current page in both directions", () => {
  const zh = `<link rel="alternate" hreflang="en" href="https://indiemaker.cn/en/p/kubedesk.html"></head>`;
  const en = `<link rel="alternate" hreflang="zh-CN" href="https://indiemaker.cn/p/kubedesk.html"></head>`;
  assert.equal(langHrefFromHtml(zh, "zh"), "/en/p/kubedesk.html");
  assert.equal(langHrefFromHtml(en, "en"), "/p/kubedesk.html");
  assert.equal(normalizeLangHref("zh", null), "/en/");
  assert.equal(normalizeLangHref("en", null), "/");
  assert.match(renderDetailUtility("zh", "/p/kubedesk.html", "/en/p/kubedesk.html"), /class="detail-lang" href="\/en\/p\/kubedesk\.html"/);
  assert.match(renderDetailUtility("en", "/en/p/kubedesk.html", "/p/kubedesk.html"), /class="detail-lang" href="\/p\/kubedesk\.html"/);
});

test("secondary pages reuse the exact inline homepage logo as a same-origin asset", () => {
  for (const file of ["index.html", "en/index.html"]) {
    assert.ok(readFileSync(new URL(`../${file}`, import.meta.url), "utf8").includes(INLINE_BRAND_MARK));
  }
  assert.match(BRAND_MARK, /class="brand-mark" src="\/assets\/brand-mark\.svg"/);
  assert.match(INLINE_BRAND_MARK, /#103832/);
  assert.match(INLINE_BRAND_MARK, /#dbf0ab/);
});

test("product covers resolve against the site's own origin and mirror path", () => {
  assert.equal(shotUrl("shots/xyutil.webp"), "/shots/xyutil.webp");
  assert.equal(shotUrl("shots/xyutil.webp", "https://indiemaker.cn/app.js"), "https://indiemaker.cn/shots/xyutil.webp");
  assert.equal(shotUrl("shots/xyutil.webp", "https://kolbyzhu5.github.io/indie-maker-directory/app.js"), "https://kolbyzhu5.github.io/indie-maker-directory/shots/xyutil.webp");
  for (const file of [undefined, "shots/../private.webp", "https://example.test/shots/x.webp", "shots/x.svg"]) {
    assert.equal(shotUrl(file), "");
  }
});

test("both homepage navigation bars have the correct locale and no active section", () => {
  for (const file of ["index.html", "en/index.html"]) {
    const html = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.deepEqual(inspectNavHtml(html, file), []);
    assert.match(inspectNavHtml(html.replace('class="nav-strip"', 'class="removed"'), file).join("\n"), /窄屏栏目条应有 1 个/);
  }
});

test("archive routes reject homepage copies and enforce one active item in both bars", () => {
  for (const route of ["/weekly/", "/github/weekly/", "/github/skills/"]) {
    assert.ok(REQUIRED_NAV_ROUTES.includes(route));
    const file = `${route.slice(1)}index.html`;
    const header = renderHeaderNav("zh", route);
    const canonical = `<link rel="canonical" href="https://indiemaker.cn${route}">`;
    const html = `${canonical}${BRAND_MARK}${header}`;
    assert.deepEqual(inspectNavHtml(html, file), []);
    assert.match(inspectNavHtml(html.replace(canonical, '<link rel="canonical" href="https://indiemaker.cn/">'), file).join("\n"), /canonical/);
    assert.match(inspectNavHtml(html.replace(' aria-current="page"', ""), file).join("\n"), /桌面顶栏 aria-current/);
    assert.match(inspectNavHtml(`${html}${header.slice(header.indexOf('<nav class="nav-strip"'))}`, file).join("\n"), /窄屏栏目条应有 1 个，实得 2/);
  }
});