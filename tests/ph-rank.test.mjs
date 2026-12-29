import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { latestSettledDay, pacificWindow, fetchRankDay, syncRank } from "../scripts/ph-rank.mjs";

const now = new Date("2026-12-29T13:13:00Z");
const entry = (date, rank, extras = {}) => ({
  id: `${date}-${rank}`, dailyRank: rank, name: `Product ${rank}`,
  featuredAt: `${date}T08:01:00Z`, votesCount: rank === 1 ? 81 : 100,
  url: `https://www.producthunt.com/products/product-${rank}?utm_source=test`,
  topics: { nodes: [{ name: "Artificial Intelligence", slug: "artificial-intelligence" }] },
  ...extras,
});
const response = (nodes, cursor = null, totalCount = nodes.length) => new Response(JSON.stringify({
  data: { posts: { nodes, totalCount, pageInfo: { hasNextPage: cursor !== null, endCursor: cursor } } },
}), { status: 200 });

test("Pacific day boundaries honor DST and wait until 04:00 PT for the prior day", () => {
  assert.deepEqual(pacificWindow("2026-03-08"), ["2026-03-08T08:00:00.000Z", "2026-03-09T07:00:00.000Z"]);
  assert.deepEqual(pacificWindow("2026-11-01"), ["2026-11-01T07:00:00.000Z", "2026-11-02T08:00:00.000Z"]);
  assert.equal(latestSettledDay(new Date("2026-12-29T11:59:00Z")), "2026-12-27");
  assert.equal(latestSettledDay(new Date("2026-12-29T12:00:00Z")), "2026-12-28");
});

test("uses official rank across pages, not votes, and keeps only allowlisted public fields", async () => {
  const date = "2026-12-28";
  const calls = [];
  const fetcher = async (url, req) => {
    calls.push([url, req.headers.authorization, JSON.parse(req.body).variables]);
    return calls.length === 1 ? response([entry(date, 2), entry("2026-12-29", 1)], "next", 3)
      : response([entry(date, 1, { id: 123, extraField: "not public" })], null, 3);
  };
  const day = await fetchRankDay(date, { token: "test-token", now, fetcher });
  assert.equal(day.asOf, now.toISOString());
  assert.deepEqual(day.products.map((p) => [p.rank, p.votes]), [[1, 81], [2, 100]]);
  assert.deepEqual(day.products[0], { rank: 1, name: "Product 1", votes: 81, url: "https://www.producthunt.com/products/product-1", tags: ["人工智能"], ai: true });
  assert.equal(calls[0][0], "https://api.producthunt.com/v2/api/graphql");
  assert.equal(calls[0][1], "Bearer test-token");
  assert.deepEqual(calls.map((call) => call[2].after), [null, "next"]);
});

test("refuses incomplete ranks, malformed responses and non-Product-Hunt links", async () => {
  const date = "2026-12-28";
  const options = { token: "test-token", now };
  await assert.rejects(fetchRankDay(date, { ...options, fetcher: async () => response([entry(date, 1), entry(date, 3)]) }), /排名不连续/);
  await assert.rejects(fetchRankDay(date, { ...options, fetcher: async () => response([entry(date, 1, { url: "https://evil.example/products/1" })]) }), /产品链接/);
  await assert.rejects(fetchRankDay(date, { ...options, fetcher: async () => new Response("{}", { status: 429 }) }), /HTTP 429/);
  await assert.rejects(fetchRankDay(date, { ...options, fetcher: async () => new Response('{"errors":[{"message":"private"}]}') }), /GraphQL 返回错误/);
  await assert.rejects(fetchRankDay(date, { ...options, fetcher: async () => response([], "same", 2) }), /分页/);
});

test("disabled, same-day and failed API calls never erase the last good snapshot", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ph-rank-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const target = join(dir, "rank.json");
  let requests = 0;
  const fetcher = async () => { requests++; return response([entry("2026-12-28", 1)]); };
  const config = { token: "test-token", now, fetcher, target };
  assert.equal(await syncRank(config), false);
  assert.equal(requests, 0);
  assert.equal(await syncRank({ ...config, enabled: true, token: "" }), false);
  assert.equal(requests, 0);
  assert.equal(await syncRank({ ...config, enabled: true }), true);
  const old = await readFile(target, "utf8");
  assert.equal(await syncRank({ ...config, enabled: true }), false);
  assert.equal(requests, 1);
  await assert.rejects(syncRank({ ...config, enabled: true, now: new Date("2026-12-30T13:13:00Z"), fetcher: async () => new Response("{}", { status: 503 }) }), /HTTP 503/);
  assert.equal(await readFile(target, "utf8"), old);
  const recovered = await syncRank({ ...config, enabled: true, now: new Date("2026-12-31T13:13:00Z"),
    fetcher: async (_url, req) => {
      const { end } = JSON.parse(req.body).variables;
      return response([entry(end.startsWith("2026-12-31") ? "2026-12-30" : "2026-12-29", 1)]);
    },
  });
  assert.equal(recovered, true);
  assert.deepEqual(JSON.parse(await readFile(target, "utf8")).days.map((day) => day.date), ["2026-12-30", "2026-12-29", "2026-12-28"]);
});
