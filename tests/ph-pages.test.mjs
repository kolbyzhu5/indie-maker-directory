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

test("the site-owned ranking keeps Product Hunt as an external reference, not a data source", () => {
  const html = pages.get("ph/rank/index.html");
  assert.match(html, /本站新品榜/);
  assert.match(html, /https:\/\/www\.producthunt\.com\/leaderboard\/daily/);
  assert.doesNotMatch(html, /Proof Inbox|模板预览|官方榜首|来源：[^<]*Product Hunt/);
  assert.match(pages.get("ph/index.html"), /模板预览/);
});

test("a day with no additions stays empty and lets visitors browse previous days", () => {
  const product = { name: "Product <1>", summary: "Notes <2>", url: "/p/product-1.html", tags: ["AI 工具"], ai: true };
  const rankDays = [{ date: "2026-12-29", products: [] }, { date: "2026-12-28", products: [product] }];
  const html = new Map(buildPhPages({ siteUrl: origin, rankDays })).get("ph/rank/index.html");
  assert.match(html, /data-directory-day="2026-12-29"/);
  assert.match(html, /该日暂无新收录的可用产品/);
  assert.match(html, /data-board="2026-12-28" hidden/);
  assert.match(html, /href="\/p\/product-1\.html">Product &lt;1&gt;/);
  assert.match(html, /Notes &lt;2&gt;/);
  assert.doesNotMatch(html, /Proof Inbox|美西榜期|票数合计|官方榜首/);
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
