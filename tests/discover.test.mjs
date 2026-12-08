import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FIRST_PAGE, NEXT_PAGE, HOME_CATEGORIES, homeCategoryLinks } from "../discover-ui.js";
import { localeText } from "../i18n.js";
import { validateAffiliates, renderAffiliates } from "../scripts/affiliates.mjs";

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
  assert.match(official, /不产生联盟佣金/);
  assert.match(official, /A &lt;strong&gt;/);
  assert.match(official, /recommendation-click\|sample\|official/);
  assert.doesNotMatch(official, /\bsponsored\b/);
  const commissioned = renderAffiliates(validateAffiliates([{ ...item, affiliateUrl: "https://example.test/?id=abc&market=zh" }]), "zh");
  assert.match(commissioned, /class="ad-badge">广告/);
  assert.match(commissioned, /可能获得佣金/);
  assert.match(commissioned, /id=abc&amp;market=zh/);
  assert.match(commissioned, /rel="sponsored noopener"/);
  assert.match(commissioned, /recommendation-click\|sample\|affiliate/);
  assert.equal(renderAffiliates([{ ...item, enabled: false }], "zh"), "");
  assert.match(renderAffiliates([{ ...item, locale: "en", affiliateUrl: "https://example.test/" }], "en"), /Advertisement/);
});

test("affiliate config rejects duplicates and unsafe link schemes", () => {
  assert.throws(() => validateAffiliates([item, item]), /unique/);
  assert.throws(() => validateAffiliates([{ ...item, affiliateUrl: "javascript:alert(1)" }]), /HTTPS/);
  assert.throws(() => validateAffiliates([{ ...item, officialUrl: "https://user:pass@example.test" }]), /credentials/);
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
