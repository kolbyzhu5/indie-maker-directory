import assert from "node:assert/strict";
import test from "node:test";
import {
  CATEGORIES, LIMITS, validateSubmission, makeIssueBody, parseIssueBody, normalizeUrl
} from "../submit-fields.js";
import { onRequest, onRequestPost } from "../edge-functions/api/submit.js";
import { collectKnownUrls, reviewSubmission, beijingDate } from "../scripts/submit-review.mjs";

const base = "https://preview.example.test";
const good = {
  name: "某 AI 字幕工具",
  url: "https://example.test/product",
  description: "浏览器里直接给视频生成双语字幕，不用上传素材文件。",
  maker: "indie-maker",
  categories: ["AI 工具", "音视频"],
  email: "maker@example.test",
  website: ""
};
const env = { SUBMIT_ENABLED: "true", GITHUB_SUBMIT_TOKEN: "test-token" };
const dryEnv = { SUBMIT_ENABLED: "true", SUBMIT_DRY_RUN: "true" };
const request = (data, headers = {}, raw = false) => new Request(`${base}/api/submit`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: base, ...headers },
  body: raw ? data : JSON.stringify(data)
});
const noFetch = () => assert.fail("must not contact GitHub");

test("field validation accepts a well-formed submission and strips private data", () => {
  const r = validateSubmission(good);
  assert.equal(r.ok, true);
  assert.equal(r.value.url, "https://example.test/product");
  assert.deepEqual(r.value.categories, ["AI 工具", "音视频"]);
  assert.equal(r.value.status, "online");
  assert.equal("email" in r.value, false, "email must never reach the public queue");
  assert.equal("addedAt" in r.value, false);
});

test("field validation rejects bad fields, private hosts, honeypot and off-list categories", () => {
  const cases = [
    [{ ...good, name: "x" }, "name"],
    [{ ...good, url: "javascript:alert(1)" }, "url"],
    [{ ...good, url: "http://127.0.0.1:8080/" }, "url"],
    [{ ...good, url: "https://a:b@example.test/" }, "url"],
    [{ ...good, description: "太短" }, "description"],
    [{ ...good, description: "x".repeat(LIMITS.description + 1) }, "description"],
    [{ ...good, maker: "" }, "maker"],
    [{ ...good, email: "not-an-email" }, "email"],
    [{ ...good, categories: [] }, "categories"],
    [{ ...good, categories: CATEGORIES.slice(0, 4) }, "categories"],
    [{ ...good, categories: ["不存在的分类"] }, "categories"],
    [{ ...good, website: "spam" }, "bot"],
    [{ ...good, description: "联系我 maker@example.test 了解更多" }, "private-input"],
    [null, "input"]
  ];
  for (const [input, code] of cases) {
    const r = validateSubmission(input);
    assert.equal(r.ok, false, JSON.stringify(input));
    assert.equal(r.error, code);
  }
});

test("issue body round-trips only whitelisted fields", () => {
  const value = validateSubmission(good).value;
  const body = makeIssueBody(value);
  assert.match(body, /<!-- IMD-SUBMISSION/);
  assert.doesNotMatch(body, /maker@example\.test/);
  const parsed = parseIssueBody(body);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.value, value);
  assert.deepEqual(parseIssueBody("random text"), { ok: false, error: "parse" });
  assert.deepEqual(parseIssueBody(null), { ok: false, error: "parse" });
});

test("url normalization matches sync-data dedup semantics", () => {
  assert.equal(normalizeUrl("https://Example.test/Path/?utm_source=x#frag"), "https://example.test/path");
  assert.equal(normalizeUrl("https://example.test/path/"), "https://example.test/path");
  assert.equal(normalizeUrl("not a url"), "");
});

test("edge route refuses bad origin, method, config and malformed input", async () => {
  const cases = [
    [request(good), {}, 503],
    [request(good, { Origin: "https://other.test" }), env, 403],
    [request(good, { "Content-Type": "text/plain" }), env, 415],
    [request("bad json", {}, true), env, 422],
    [request({ ...good, url: "http://localhost/" }), env, 422],
    [request({ ...good, website: "spam" }), env, 422]
  ];
  for (const [req, config, code] of cases) {
    const response = await onRequestPost({ request: req, env: config }, noFetch);
    assert.equal(response.status, code);
    assert.equal(response.headers.get("x-robots-tag"), "noindex");
  }
  assert.equal(onRequest().status, 405);
  assert.equal((await onRequest({ request: new Request(`${base}/api/submit`), env })).status, 405);
});

test("dry-run validates fully but never contacts GitHub (local end-to-end path)", async () => {
  const response = await onRequestPost({ request: request(good), env: dryEnv }, noFetch);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.dryRun, true);
  assert.equal(body.number, 0);
  assert.equal(body.url, "");
});

test("edge route opens a labelled GitHub issue and returns its number", async () => {
  const response = await onRequestPost({ request: request(good), env }, async (url, options) => {
    assert.equal(url, "https://api.github.com/repos/kolbyzhu5/indie-maker-directory/issues");
    assert.equal(options.headers.Authorization, "Bearer test-token");
    const body = JSON.parse(options.body);
    assert.deepEqual(body.labels, ["submission"]);
    assert.match(body.title, /\[收录申请\]/);
    assert.doesNotMatch(body.body, /maker@example\.test/);
    return Response.json({ number: 128 });
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.number, 128);
  assert.equal(body.url, "https://github.com/kolbyzhu5/indie-maker-directory/issues/128");
});

test("edge route maps upstream failures without leaking the token", async () => {
  const response = await onRequestPost({ request: request(good), env }, async () => new Response("{}", { status: 429 }));
  assert.equal(response.status, 429);
  assert.doesNotMatch(await response.text(), /test-token/);
});

test("review accepts a fresh submission and rejects duplicates or unparsable bodies", () => {
  const value = validateSubmission(good).value;
  const body = makeIssueBody(value);
  const existing = [{ url: "https://example.test/product/?utm_source=news" }];
  const r = reviewSubmission(body, { today: "2026-12-07" });
  assert.equal(r.ok, true);
  assert.equal(r.entry.addedAt, "2026-12-07");
  assert.equal(r.entry.city, "");
  assert.equal(r.entry.status, "online");
  assert.equal("email" in r.entry, false);
  assert.equal(reviewSubmission(body, { custom: existing }).reason, "duplicate");
  assert.equal(reviewSubmission("plain text").ok, false);
  assert.equal(reviewSubmission("").ok, false);
});

test("known urls span both upstream and custom sources", () => {
  const urls = collectKnownUrls([{ url: "https://a.test/" }], [{ url: "https://b.test/x" }]);
  assert.equal(urls.has("https://a.test"), true);
  assert.equal(urls.has("https://b.test/x"), true);
  assert.equal(urls.size, 2);
  assert.match(beijingDate(Date.UTC(2026, 11, 6, 18, 0)), /^2026-12-07$/);
});
