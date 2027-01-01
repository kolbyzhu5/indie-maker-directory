import test from "node:test";
import assert from "node:assert/strict";
import { buildEnglishDeepPages } from "../scripts/en-pages.mjs";
import * as ui from "../discover-ui.js";

const url = "https://example.org/?lang=zh";
const urlEn = "https://example.org/?lang=en&utm_source=directory";
const project = Object.freeze({
  id: "sample", name: "Sample", maker: "Example", url,
  description: "An example", addedAt: "2026-01-01", edition: "main",
  categories: ["AI 工具"], status: "online",
});

const translations = { sample: { source: "developer", descEn: "An example", urlEn } };

function render(entry, descEnMap = translations) {
  return new Map(buildEnglishDeepPages({
    siteUrl: "https://directory.example", organizationLd: "{}", umamiScript: "",
    projects: [entry], slugMap: new Map([[entry.id, "sample"]]),
    categorySlugs: { "AI 工具": "ai" }, allCats: [["AI 工具", 1]],
    descEnMap, primaryCatMap: new Map(), relatedMap: new Map(),
  }));
}

test("English category, detail and structured data agree on the visit URL", () => {
  const pages = render(project);
  const detail = pages.get("en/p/sample.html");
  const category = pages.get("en/c/ai.html");
  const button = 'href="' + urlEn.replace("&", "&amp;") + '"';
  assert.ok(detail.includes(button));
  assert.ok(category.includes(button));
  const data = [...detail.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1]));
  assert.ok(data.some(item => item.url === urlEn));
  assert.equal(ui.projectVisitUrl(project, "zh", translations), url);
  assert.equal(ui.projectVisitUrl(project, "en", translations), urlEn);
});

test("reject an invalid, insecure, credentialed or different-origin alternate", () => {
  for (const alternate of [undefined, "", "./en", 123, "https://example.org:8443/",
    "http://example.org/", "https://user@example.org/", "https://other.example.org/"]) {
    const map = { sample: { ...translations.sample, urlEn: alternate } };
    assert.equal(ui.projectVisitUrl(project, "en", map), url);
  }
  assert.equal(ui.projectVisitUrl({ ...project, url: "broken" }, "en", translations), "broken");
});

test("an unconfigured or machine-translated project keeps its original links", () => {
  assert.equal(ui.projectVisitUrl(project, "en"), url);
  assert.equal(ui.projectVisitUrl(project, "en", { sample: { urlEn } }), url);
  const ordinary = { sample: { descEn: "An example" } };
  assert.deepEqual(render(project, ordinary), render(project, { sample: { ...ordinary.sample, urlEn } }));
});
