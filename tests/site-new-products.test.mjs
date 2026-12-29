import assert from "node:assert/strict";
import { test } from "node:test";
import { directoryDay, directoryRankDays } from "../scripts/site-new-products.mjs";

const row = (id, addedAt, extras = {}) => ({ id, name: id, addedAt, status: "online", categories: [], ...extras });

test("directory day changes at midnight Beijing time regardless of runner time zone", () => {
  assert.equal(directoryDay(new Date("2026-12-29T15:59:59Z")), "2026-12-29");
  assert.equal(directoryDay(new Date("2026-12-29T16:00:00Z")), "2026-12-30");
});

test("preserves empty days, ignores future, old or non-online projects, and links to site details", () => {
  const rows = [row("Gamma", "2026-12-28", { categories: ["AI 工具", "效率", "效率"], description: "试用说明" }), row("Alpha", "2026-12-28"),
    row("Inactive", "2026-12-29", { status: "inactive" }), row("Future", "2026-12-30"),
    row("Included", "2026-12-16"), row("Old", "2026-12-15")];
  const slugs = new Map(rows.map(({ id }) => [id, id.toLowerCase()]));
  const days = directoryRankDays(rows, slugs, "2026-12-29");
  assert.equal(days.length, 14);
  assert.deepEqual(days[0], { date: "2026-12-29", products: [] });
  assert.deepEqual(days[1].products.map((p) => p.name), ["Alpha", "Gamma"]);
  assert.deepEqual(days[1].products[1], { name: "Gamma", summary: "试用说明", url: "/p/gamma.html", tags: ["AI 工具", "效率"], ai: true });
  assert.deepEqual(days.at(-1).products.map((p) => p.name), ["Included"]);
  assert.throws(() => directoryRankDays(rows, slugs, "2026-02-30"), /日期/);
});
