import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPhPages } from "../scripts/ph-pages.mjs";
import { inspectNavHtml } from "../scripts/check-nav.mjs";
import { renderNavLinks } from "../scripts/nav-items.mjs";
import { CLUSTERS, DISCUSSIONS, MATCHES, RANK_DAYS, SOURCES } from "../scripts/ph-preview-data.mjs";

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

test("preview ranking distinguishes undisclosed votes and ships a switchable second date", () => {
  const html = pages.get("ph/rank/index.html");
  assert.match(html, /产品名、排名和票数均为虚构/);
  assert.match(html, />347<\/dd>/);
  assert.match(html, />60%<\/dd>/);
  assert.match(html, />未公开<\/span>/);
  assert.match(html, /data-board="2026-12-14" hidden/);
  assert.equal(new Set(RANK_DAYS.map((d) => d.date)).size, RANK_DAYS.length);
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
