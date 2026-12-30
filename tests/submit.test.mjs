import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  CATEGORIES, LIMITS, validateSubmission, makeIssueBody, parseIssueBody, normalizeUrl,
  parseIssueMeta, siteKey, assessRisk, makerKey
} from "../submit-fields.js";
import { onRequest, onRequestPost, throttleDecision, leadingZeroBits, RULES } from "../edge-functions/api/submit.js";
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
const env = { SUBMIT_ENABLED: "true", GITHUB_SUBMIT_TOKEN: "test-token", SUBMIT_POW_BITS: "4", SUBMIT_MIN_DWELL_MS: "0" };
const dryEnv = { SUBMIT_ENABLED: "true", SUBMIT_DRY_RUN: "true", SUBMIT_POW_BITS: "4", SUBMIT_MIN_DWELL_MS: "0" };
const request = (data, headers = {}, raw = false) => new Request(`${base}/api/submit`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: base, ...headers },
  body: raw ? data : JSON.stringify(data)
});
const noFetch = () => assert.fail("must not contact GitHub");
// 领题 + 暴力求解（测试里只要 4 比特）
async function solve(config) {
  const res = await onRequestPost({ request: request({ action: "challenge" }), env: config }, noFetch);
  const { token, bits } = await res.json();
  for (let n = 0; ; n++) {
    const h = createHash("sha256").update(token + ":" + n).digest("hex");
    if (leadingZeroBits(h) >= bits) return { token, nonce: String(n) };
  }
}
const withPow = async (data, config = env) => ({ ...data, pow: await solve(config) });
// GitHub mock：列近期申请返回 recent，建单返回 number
const ghMock = (recent = [], onCreate = () => Response.json({ number: 128 })) => async (url, options = {}) => {
  if ((options.method || "GET") === "GET") return Response.json(recent);
  return onCreate(url, options);
};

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
    [request({ ...good, website: "spam" }), env, 422],
    [request(good), env, 403] // 缺 PoW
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
  const response = await onRequestPost({ request: request(await withPow(good, dryEnv)), env: dryEnv }, noFetch);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.dryRun, true);
  assert.equal(body.number, 0);
  assert.equal(body.url, "");
});

test("edge route opens an ordinary submission for a Team and returns its number", async () => {
  const team = { ...good, maker: "Subtitle Team" };
  const response = await onRequestPost({ request: request(await withPow(team), { "x-forwarded-for": "1.2.3.4" }), env }, ghMock([], async (url, options) => {
    assert.equal(url, "https://api.github.com/repos/kolbyzhu5/indie-maker-directory/issues");
    assert.equal(options.headers.Authorization, "Bearer test-token");
    const body = JSON.parse(options.body);
    assert.deepEqual(body.labels, ["submission"]);
    assert.match(body.title, /\[收录申请\]/);
    assert.doesNotMatch(body.body, /maker@example\.test/);
    assert.doesNotMatch(body.body, /1\.2\.3\.4/, "raw IP must never be stored");
    const meta = parseIssueMeta(body.body);
    assert.equal(meta.site, "example.test");
    assert.equal(meta.ip.length, 16);
    assert.deepEqual(meta.risk, []);
    assert.deepEqual(parseIssueBody(body.body).value, validateSubmission(team).value, "meta must not alter public fields");
    return Response.json({ number: 128 });
  }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.number, 128);
  assert.equal(body.url, "https://github.com/kolbyzhu5/indie-maker-directory/issues/128");
});

test("edge route maps upstream failures without leaking the token", async () => {
  const response = await onRequestPost({ request: request(await withPow(good)), env }, async () => new Response("{}", { status: 429 }));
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

test("review CLI distinguishes a validation failure without writing to the catalogue", () => {
  const script = fileURLToPath(new URL("../scripts/submit-review.mjs", import.meta.url));
  const run = (body) => spawnSync(process.execPath, [script], {
    env: { ...process.env, ISSUE_BODY: body, ISSUE_LABELS: "[]", GITHUB_OUTPUT: "" }, encoding: "utf8"
  });
  const invalid = run("not a submission");
  assert.equal(invalid.status, 2);
  assert.deepEqual(JSON.parse(invalid.stdout), { ok: false, reason: "parse" });
  const valid = run(makeIssueBody(validateSubmission(good).value));
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  assert.match(valid.stdout, /预检通过，未写文件/u);
});

test("known urls span both upstream and custom sources", () => {
  const urls = collectKnownUrls([{ url: "https://a.test/" }], [{ url: "https://b.test/x" }]);
  assert.equal(urls.has("https://a.test"), true);
  assert.equal(urls.has("https://b.test/x"), true);
  assert.equal(urls.size, 2);
  assert.match(beijingDate(Date.UTC(2026, 11, 6, 18, 0)), /^2026-12-07$/);
});
test("pow: forged, reused-free and too-fast tokens are refused", async () => {
  const pow = await solve(env);
  const forged = { token: pow.token.replace(/.$/u, (c) => c === "0" ? "1" : "0"), nonce: pow.nonce };
  let r = await onRequestPost({ request: request({ ...good, pow: forged }), env }, noFetch);
  assert.equal(r.status, 403);
  const slow = { ...env, SUBMIT_MIN_DWELL_MS: "60000" };
  r = await onRequestPost({ request: request(await withPow(good, slow)), env: slow }, noFetch);
  assert.equal(r.status, 429);
  assert.equal((await r.json()).error, "too-fast");
});

test("throttle: per-IP hourly cap, per-maker daily cap, same-site dedup, pow replay", () => {
  const now = Date.now();
  const mk = (o) => ({ created: now - 60_000, rejected: false, meta: {}, site: "", maker: "", ...o });
  const base = { ipHash: "ip1", site: "a.com", maker: "bob", powFp: "fp1", now };
  assert.equal(throttleDecision([], base), null);
  assert.equal(throttleDecision([1, 2, 3].map(() => mk({ meta: { ip: "ip1" } })), base), "rate-ip");
  assert.equal(throttleDecision([1, 2].map(() => mk({ meta: { ip: "ip1" } })), base), null);
  assert.equal(throttleDecision([1, 2, 3].map(() => mk({ meta: { ip: "ip1" }, created: now - 2 * 3600_000 })), base), null);
  assert.equal(throttleDecision([mk({ maker: "bob" }), mk({ maker: "bob" })], base), null);
  assert.equal(throttleDecision([1, 2, 3].map(() => mk({ maker: "bob" })), base), "rate-maker");
  assert.equal(throttleDecision([mk({ maker: "bob", created: now - 25 * 3600_000 })], base), null);
  assert.equal(throttleDecision([mk({ site: "a.com", created: now - 3 * 86400_000 })], base), "duplicate-site");
  assert.equal(throttleDecision([mk({ site: "a.com", rejected: true })], base), null);
  assert.equal(throttleDecision([mk({ meta: { pow: "fp1" } })], base), "pow-replay");
  assert.equal(throttleDecision([1, 2, 3].map(() => mk({ meta: { ip: "" } })), { ...base, ipHash: "" }), null, "unknown IP never shares a bucket");
  assert.equal(RULES.ipPerHour, 3);
});

test("edge route enforces throttles against recent GitHub state", async () => {
  const value = validateSubmission(good).value;
  const recent = [{ created_at: new Date().toISOString(), labels: [{ name: "submission" }],
    body: makeIssueBody({ ...value, url: "https://example.test/other", maker: "someone" }, { ip: "", site: "example.test" }) }];
  const r = await onRequestPost({ request: request(await withPow({ ...good, maker: "fresh-maker" })), env }, ghMock(recent, () => assert.fail("must not create")));
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error, "duplicate-site");
});

test("here.now dedup isolates tenants in submission and review, even with legacy issue metadata", async () => {
  const existingUrl = "https://glacial-tower-cxq8.here.now/";
  const newUrl = "https://distant-salmon-7w78.here.now/";
  const sameTenantUrl = existingUrl + "demo";
  const value = validateSubmission(good).value;
  const recent = [{ created_at: new Date().toISOString(), labels: [{ name: "submission" }],
    body: makeIssueBody({ ...value, url: existingUrl, maker: "previous-maker" }, { site: "here.now" }) }];

  assert.equal(siteKey(newUrl), "distant-salmon-7w78.here.now");
  assert.equal(siteKey(sameTenantUrl), "glacial-tower-cxq8.here.now");

  const submit = async (url, upstream) => onRequestPost({
    request: request(await withPow({ ...good, url, maker: "new-maker" })), env
  }, upstream);
  const fresh = await submit(newUrl, ghMock(recent, (_url, options) => {
    assert.equal(parseIssueMeta(JSON.parse(options.body).body).site, "distant-salmon-7w78.here.now");
    return Response.json({ number: 301 });
  }));
  assert.equal(fresh.status, 200);
  assert.equal((await fresh.json()).number, 301);
  const duplicate = await submit(sameTenantUrl, ghMock(recent, () => assert.fail("must not create a duplicate")));
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).error, "duplicate-site");

  const reviewOptions = { custom: [{ url: existingUrl }] };
  assert.equal(reviewSubmission(makeIssueBody({ ...value, url: newUrl }), reviewOptions).ok, true);
  assert.equal(reviewSubmission(makeIssueBody({ ...value, url: sameTenantUrl }), reviewOptions).reason, "duplicate-site");
});

test("flagged submissions stay in the queue for manual review (not auto-rejected)", async () => {
  const calls = [];
  const flagged = { ...good, name: "Nano Banana 2", url: "https://nanobanana2.love/", maker: "Nano Banana 2 Team" };
  const r = await onRequestPost({ request: request(await withPow(flagged)), env }, ghMock([], async (url, options) => {
    calls.push([options.method, url.replace(/^.*\/issues/u, "/issues"), options.body && JSON.parse(options.body)]);
    return Response.json({ number: 300 });
  }));
  assert.equal(r.status, 200);
  assert.deepEqual(calls[0][2].labels, ["submission", "auto-flagged"]);
  assert.deepEqual(parseIssueMeta(calls[0][2].body).risk, ["hot-word-domain"]);
  assert.equal(calls.length, 1, "no auto comment / close");
});

test("siteKey groups by registrable domain with platform exceptions", () => {
  assert.equal(siteKey("https://www.a.example.com/x"), "example.com");
  assert.equal(siteKey("https://x.y.example.com.cn/"), "example.com.cn");
  assert.equal(siteKey("https://foo.deed.page/"), "foo.deed.page");
  assert.equal(siteKey("https://p.foo.vercel.app/"), "foo.vercel.app");
  assert.equal(siteKey("https://github.com/u/r/tree/main"), "github.com/u/r");
  assert.notEqual(siteKey("https://github.com/u/r1"), siteKey("https://github.com/u/r2"));
  assert.equal(siteKey("nope"), "");
});

test("siteKey tells products apart on stores and shared platforms", () => {
  const different = [
    ["https://store.steampowered.com/app/4643810", "https://store.steampowered.com/app/5450050/"],
    ["https://skillpay.alipay.com/shelf/product?productId=P1&merchantId=9", "https://skillpay.alipay.com/shelf/product?productId=P2&merchantId=9"],
    ["https://mbd.pub/o/bread/YZaakpZwZQ==", "https://mbd.pub/o/bread/YZaZm5hrbA=="],
    ["https://zhuankuai.com/o/bread/um8b3QUyn", "https://zhuankuai.com/o/bread/ucuSEL23l"],
    ["https://apps.microsoft.com/detail/9ncq91p0rmmw", "https://apps.microsoft.com/detail/9NWGDGRFKGG1?hl=zh-cn"],
    ["https://marketplace.visualstudio.com/items?itemName=a.one", "https://marketplace.visualstudio.com/items?itemName=a.two"],
    ["https://appgallery.huawei.com/app/detail?id=com.j.one", "https://appgallery.huawei.com/app/detail?id=com.j.two"],
    ["https://itunes.apple.com/cn/app/id1416483550", "https://itunes.apple.com/cn/app/id1436035479"],
    ["https://www.coolapk.com/apk/79950", "https://www.coolapk.com/apk/204800"],
    ["https://a-x.static.hf.space/", "https://b-y.static.hf.space/"],
    ["https://one.up.railway.app/", "https://two.up.railway.app/"]
  ];
  for (const [a, b] of different) assert.notEqual(siteKey(a), siteKey(b), a);
  const same = [
    ["https://apps.apple.com/cn/app/some-name/id1416483550?mt=8", "https://itunes.apple.com/us/app/id1416483550"],
    ["https://play.google.com/store/apps/details?id=com.x&hl=zh", "https://play.google.com/store/apps/details?hl=en&id=com.x"],
    ["https://store.steampowered.com/app/3475120/Name/", "https://store.steampowered.com/app/3475120"],
    ["https://apps.microsoft.com/store/detail/9PFLDTV29JFV?cid=x", "https://apps.microsoft.com/detail/9pfldtv29jfv"],
    ["https://skillpay.alipay.com/shelf/product?productId=P1&merchantId=9", "https://skillpay.alipay.com/shelf/product?productId=P1&merchantCode=z"]
  ];
  for (const [a, b] of same) assert.equal(siteKey(a), siteKey(b), a);
});

test("risk rules ignore team names but still flag hot-word domains and guide sites", () => {
  const v = (o) => ({ name: "Tool", url: "https://tool.com/", maker: "Alice", description: "一个工具", ...o });
  assert.deepEqual(assessRisk(v({})), []);
  assert.deepEqual(assessRisk(v({ maker: "Tool Team" })), []);
  assert.deepEqual(assessRisk(v({ maker: "Teamwork 工作室" })), []);
  assert.deepEqual(assessRisk(v({ url: "https://flux3maxai.com/" })), ["hot-word-domain"]);
  assert.deepEqual(assessRisk(v({ url: "https://seedance2.love/" })), ["hot-word-domain"]);
  assert.deepEqual(assessRisk(v({ url: "https://wantnote.com/" })), []);
  assert.deepEqual(assessRisk(v({ url: "https://tomodachi.wiki/" })), ["wiki-guide"]);
  assert.deepEqual(assessRisk(v({ description: "非官方漫威主题问答游戏" })), ["wiki-guide"]);
  assert.deepEqual(assessRisk(v({ url: "https://foo.chatgpt.site/" })), [], "hosting platform name is not the brand");
  assert.equal(makerKey(" Owen  Zhang "), makerKey("owen zhang"));
});

test("review refuses same-domain duplicates and flagged entries unless force-approved", () => {
  const body = makeIssueBody(validateSubmission({ ...good, url: "https://example.test/new" }).value);
  assert.equal(reviewSubmission(body, { custom: [{ url: "https://example.test/old" }] }).reason, "duplicate-site");
  assert.equal(reviewSubmission(body, { custom: [{ url: "https://example.test/old" }], labels: ["force-approve"] }).ok, true);
  const team = makeIssueBody(validateSubmission({ ...good, maker: "Some Team" }).value, { risk: ["team-name"] });
  assert.equal(reviewSubmission(team, { labels: ["submission", "auto-flagged"] }).ok, true);
  const risky = makeIssueBody(validateSubmission({ ...good, url: "https://seedance2.love/", maker: "Some Team" }).value);
  const r = reviewSubmission(risky, {});
  assert.equal(r.reason, "risk");
  assert.deepEqual(r.risk, ["hot-word-domain"]);
  assert.equal(reviewSubmission(risky, { labels: ["force-approve"] }).ok, true);
});
test("back-to-back submissions are throttled even before GitHub lists the new issue", async () => {
  const fresh = { ...env, GITHUB_SUBMIT_TOKEN: "test-token-2" };
  const pow = await solve(fresh);
  const mk = (url, maker) => request({ ...good, url, maker, pow }, { "x-forwarded-for": "9.9.9.9" });
  let n = 500;
  const first = await onRequestPost({ request: mk("https://one.test/", "m1"), env: fresh }, ghMock([], () => Response.json({ number: n++ })));
  assert.equal(first.status, 200);
  const replay = await onRequestPost({ request: mk("https://two.test/", "m2"), env: fresh }, ghMock([], () => assert.fail("must not create")));
  assert.equal(replay.status, 429);
  assert.equal((await replay.json()).error, "pow-replay");
});