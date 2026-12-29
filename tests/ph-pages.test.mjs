import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPhPages } from "../scripts/ph-pages.mjs";
import { inspectNavHtml } from "../scripts/check-nav.mjs";
import { renderNavLinks } from "../scripts/nav-items.mjs";
import { CLUSTERS, DISCUSSIONS, MATCHES, SOURCES } from "../scripts/ph-preview-data.mjs";

const origin = "https://indiemaker.cn";
const pages = new Map(buildPhPages({ siteUrl: origin }));
const routes = ["/ph/", "/ph/rank/", "/ph/community/", "/ph/insights/"];

test("four independent Chinese routes share a single active section link and opt out of indexing", () => {
  assert.equal(pages.size, routes.length);
  for (const route of routes) {
    const file = `${route.slice(1)}index.html`;
    const html = pages.get(file);
    assert.deepEqual(inspectNavHtml(html, file), []);
    assert.ok(html.includes(`<link rel="canonical" href="${origin}${route}">`));
    assert.ok(html.includes('<meta name="robots" content="noindex, follow">'));
    assert.ok(!html.includes('<link rel="alternate"'));
    const tabs = html.match(/<nav class="ph-tabs"[^>]*>(.*?)<\/nav>/s)[1];
    assert.deepEqual([...tabs.matchAll(/href="([^"]+)"/g)].map((m) => m[1]), routes);
    assert.deepEqual([...tabs.matchAll(/href="([^"]+)" aria-current="page"/g)].map((m) => m[1]), [route]);
  }
  assert.ok(!renderNavLinks("en", "/en/").includes("/ph/"));
});

test("ranking without a real snapshot links to the official source and never shows demo products", () => {
  const html = pages.get("ph/rank/index.html");
  assert.match(html, /暂无已同步的榜单/);
  assert.match(html, /https:\/\/www\.producthunt\.com\/leaderboard\/daily/);
  assert.doesNotMatch(html, /Proof Inbox|data-board|模板预览/);
  assert.match(pages.get("ph/index.html"), /模板预览/);
});

test("ranking renders a dated official snapshot and preserves ranks in a second date", () => {
  const product = { rank: 1, name: "Product <1>", url: "https://www.producthunt.com/products/product-1", tags: ["人工智能"], ai: true, votes: 32 };
  const day = { date: "2026-12-28", asOf: "2026-12-29T13:13:00.000Z", products: [product] };
  const rankDays = [day, { ...day, date: "2026-12-27", asOf: "2026-12-28T13:13:00.000Z", products: [{ ...product, votes: null }] }];
  const html = new Map(buildPhPages({ siteUrl: origin, rankDays })).get("ph/rank/index.html");
  assert.match(html, /Product &lt;1&gt;/);
  assert.match(html, /2026\.12\.29 21:13/);
  assert.match(html, /leaderboard\/daily\/2026\/12\/28/);
  assert.match(html, /data-board="2026-12-27" hidden/);
  assert.match(html, /未提供<\/span>/);
  assert.doesNotMatch(html, /Proof Inbox|样例/);
});

test("evidence references and supply-demand links resolve", () => {
  const map = pages.get("ph/index.html");
  for (const cluster of CLUSTERS) {
    assert.ok(map.includes(`id="${cluster.id}"`));
    for (const ref of cluster.refs) assert.ok(SOURCES[ref]?.url);
  }
  for (const item of MATCHES) assert.ok(CLUSTERS.some((cluster) => cluster.id === item.ref));
  assert.ok(DISCUSSIONS.every((item) => SOURCES[item.id]?.url.startsWith("https://www.producthunt.com/")));
});
