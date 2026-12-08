import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../edge-functions/api/admin.js";
import { makeIssueBody } from "../submit-fields.js";

const base = "https://indiemaker.cn";
const env = {
  ADMIN_ENABLED: "true",
  ADMIN_PASSCODE: "unit-passcode",
  ADMIN_SESSION_SECRET: "unit-session-secret",
  ADMIN_REPO: "kolbyzhu5/indie-maker-directory",
  GITHUB_SUBMIT_TOKEN: "unit-fake-pat"
};
const dryEnv = { ...env, ADMIN_DRY_RUN: "true", GITHUB_SUBMIT_TOKEN: "" };
const noFetch = () => assert.fail("must not contact GitHub");

const request = (data, headers = {}, method = "POST") => new Request(`${base}/api/admin`, {
  method,
  headers: { "Content-Type": "application/json", Origin: base, ...headers },
  body: method === "POST" ? JSON.stringify(data) : undefined
});
const call = (data, headers = {}, upstream = noFetch, e = env) =>
  onRequest({ request: request(data, headers), env: e }, upstream);

async function login(e = env) {
  const res = await call({ action: "login", passcode: env.ADMIN_PASSCODE }, {}, noFetch, e);
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /Max-Age=604800/);
  return cookie.match(/imd_admin=([^;]+)/)[1];
}

const sample = {
  name: "HappyWanGen", url: "https://example.com/happy", maker: "独立开发者",
  description: "一个用于审核后台单元测试的示例产品，描述长度足够通过校验。",
  categories: ["开发工具"]
};
const issue = (over = {}) => ({
  number: 12, title: "[收录申请] HappyWanGen", state: "open",
  html_url: "https://github.com/kolbyzhu5/indie-maker-directory/issues/12",
  created_at: "2026-12-08T15:44:51Z", labels: [{ name: "submission" }],
  body: makeIssueBody(sample), ...over
});
const jsonResponse = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

test("admin is off by default and rejects missing or cross-site Origin", async () => {
  assert.equal((await call({ action: "login", passcode: "x" }, {}, noFetch, {})).status, 503);
  assert.equal((await call({ action: "login", passcode: "x" }, { Origin: "" })).status, 403);
  assert.equal((await call({ action: "login", passcode: "x" }, { "Sec-Fetch-Site": "cross-site" })).status, 403);
  assert.equal((await onRequest({ request: request({}, {}, "GET"), env })).status, 405);
});

test("login issues an HMAC session cookie and never echoes credentials", async () => {
  const res = await call({ action: "login", passcode: env.ADMIN_PASSCODE });
  assert.equal(res.status, 200);
  const text = await res.text();
  for (const secret of [env.ADMIN_PASSCODE, env.ADMIN_SESSION_SECRET, env.GITHUB_SUBMIT_TOKEN]) {
    assert.ok(!text.includes(secret), "响应体不得包含任何凭据");
  }
  assert.match(res.headers.get("set-cookie"), /imd_admin=v1\.\d+\.[0-9a-f]{64}/);
  assert.equal((await call({ action: "login", passcode: "wrong" })).status, 401);
});

test("submissions requires a valid session and parses the IMD-SUBMISSION block", async () => {
  const cookie = await login();
  assert.equal((await call({ action: "submissions" })).status, 401);
  assert.equal((await call({ action: "submissions" }, { Cookie: "imd_admin=v1.9999999999.deadbeef" })).status, 401);

  const items = [
    issue(),
    issue({ number: 13, labels: [{ name: "submission" }, { name: "approved" }] }),
    issue({ number: 14, body: "no structured payload here" })
  ];
  const res = await call({ action: "submissions", state: "open" }, { Cookie: `imd_admin=${cookie}` }, async (url) => {
    assert.match(url, /\/issues\?labels=submission&state=open/);
    return jsonResponse(items);
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.items.length, 3);
  assert.equal(body.items[0].data.name, "HappyWanGen");
  assert.deepEqual(body.items[0].data.categories, ["开发工具"]);
  assert.equal(body.items[1].approved, true);
  assert.equal(body.items[2].data, null);
  assert.equal(body.items[2].parseError, "parse");
});

test("review validates input, appends only the decision label, and keeps submission", async () => {
  const cookie = await login();
  const headers = { Cookie: `imd_admin=${cookie}` };
  assert.equal((await call({ action: "review", number: 12, decision: "published" }, headers)).status, 422);
  assert.equal((await call({ action: "review", number: -1, decision: "approved" }, headers)).status, 422);

  let seen = null;
  const res = await call({ action: "review", number: 12, decision: "approved" }, headers, async (url, init) => {
    seen = { url, init };
    return jsonResponse([]);
  });
  assert.equal(res.status, 200);
  assert.match(seen.url, /\/issues\/12\/labels$/);
  assert.equal(seen.init.method, "POST");
  assert.deepEqual(JSON.parse(seen.init.body), { labels: ["approved"] });
  assert.equal(seen.init.headers.Authorization, `Bearer ${env.GITHUB_SUBMIT_TOKEN}`);
  assert.equal((await res.json()).url, "https://github.com/kolbyzhu5/indie-maker-directory/issues/12");
});

test("dry-run covers login, queue and review without any upstream call", async () => {
  const res = await call({ action: "login", passcode: env.ADMIN_PASSCODE }, {}, noFetch, dryEnv);
  assert.match(res.headers.get("set-cookie"), /HttpOnly/);
  assert.ok(!res.headers.get("set-cookie").includes("Secure"), "本地 http 不能带 Secure");
  const cookie = res.headers.get("set-cookie").match(/imd_admin=([^;]+)/)[1];
  const headers = { Cookie: `imd_admin=${cookie}` };
  const queue = await call({ action: "submissions" }, headers, noFetch, dryEnv);
  assert.equal((await queue.json()).dryRun, true);
  const review = await call({ action: "review", number: 900001, decision: "approved" }, headers, noFetch, dryEnv);
  assert.equal((await review.json()).dryRun, true);
  const out = await call({ action: "logout" }, headers, noFetch, dryEnv);
  assert.match(out.headers.get("set-cookie"), /Max-Age=0/);
});
