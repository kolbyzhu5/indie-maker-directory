import test from "node:test";
import assert from "node:assert/strict";
import { onRequest, shapeIssue, __analyticsCacheForTests as dashCache } from "../edge-functions/api/admin.js";
import { makeIssueBody, parseIssueBody } from "../submit-fields.js";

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
  assert.match(res.headers.get("set-cookie"), /imd_admin=v2\.\d+\.[0-9a-f]{16}\.[0-9a-f]{64}/);
  assert.equal((await call({ action: "login", passcode: "wrong" })).status, 401);
});

test("submissions requires a valid session and parses the IMD-SUBMISSION block", async () => {
  const cookie = await login();
  assert.equal((await call({ action: "submissions" })).status, 401);
  assert.equal((await call({ action: "submissions" }, { Cookie: "imd_admin=v1.9999999999.deadbeef" })).status, 401);

  const items = [
    issue({ body: makeIssueBody({ ...sample, maker: "HappyWanGen Team" }, { risk: ["team-name"] }),
      labels: [{ name: "submission" }, { name: "auto-flagged" }] }),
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
  assert.equal(body.items[0].data.maker, "HappyWanGen Team");
  assert.deepEqual(body.items[0].risk, [], "legacy Team flag is not an active risk");
  assert.equal(body.items[1].approved, true);
  assert.equal(body.items[2].data, null);
  assert.equal(body.items[2].parseError, "parse");
});

test("review validates input, appends only the decision label, and keeps submission", async () => {
  const cookie = await login();
  const headers = { Cookie: `imd_admin=${cookie}` };
  assert.equal((await call({ action: "review", number: 12, decision: "published" }, headers)).status, 422);
  assert.equal((await call({ action: "review", number: -1, decision: "approved" }, headers)).status, 422);

  const seen = [];
  const res = await call({ action: "review", number: 12, decision: "approved" }, headers, async (url, init) => {
    seen.push({ url, init });
    if (/\/issues\/12$/.test(url)) return jsonResponse(issue({
      body: makeIssueBody({ ...sample, maker: "HappyWanGen Team" }, { risk: ["team-name"] }),
      labels: [{ name: "submission" }, { name: "auto-flagged" }]
    })); // 归属校验先 GET
    return jsonResponse([]);
  });
  assert.equal(res.status, 200);
  assert.equal(seen.length, 2);
  assert.match(seen[0].url, /\/issues\/12$/);
  assert.equal(seen[0].init.method, "GET");
  const post = seen[1];
  assert.match(post.url, /\/issues\/12\/labels$/);
  assert.equal(post.init.method, "POST");
  assert.deepEqual(JSON.parse(post.init.body), { labels: ["approved"] });
  assert.equal(post.init.headers.Authorization, `Bearer ${env.GITHUB_SUBMIT_TOKEN}`);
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
  assert.equal((await call({ action: "review", number: 900002, decision: "approved" }, headers, noFetch, dryEnv)).status, 404);
  const out = await call({ action: "logout" }, headers, noFetch, dryEnv);
  assert.match(out.headers.get("set-cookie"), /Max-Age=0/);
});

test("DEF-001 契约：dry-run 队列样例与 shapeIssue() 输出字段集合、类型一致", async () => {
  const res = await call({ action: "login", passcode: env.ADMIN_PASSCODE }, {}, noFetch, dryEnv);
  const cookie = res.headers.get("set-cookie").match(/imd_admin=([^;]+)/)[1];
  const queue = await call({ action: "submissions", state: "all" },
    { Cookie: `imd_admin=${cookie}` }, noFetch, dryEnv);
  assert.equal(queue.status, 200);
  const dev = (await queue.json()).items[0];
  const real = shapeIssue(issue({ user: { login: "kolbyzhu5" } }));
  assert.deepEqual(Object.keys(dev).sort(), Object.keys(real).sort(), "dry-run 与真实链路字段集合漂移");
  for (const key of Object.keys(real)) {
    assert.equal(typeof dev[key], typeof real[key], `${key} 的类型与真实链路不一致`);
  }
  assert.equal(dev.parseError, null, "可解析样例的 parseError 必须是显式 null");
  assert.equal(dev.approved, false);
  assert.equal(dev.rejected, false);
  assert.equal(typeof dev.account, "string");
  assert.ok(Array.isArray(dev.labels) && dev.labels.includes("submission"));
});

test("v2 会话绑定口令指纹：改口令后旧 Cookie 立即失效，无需轮换密钥", async () => {
  const cookie = await login();
  const changed = { ...env, ADMIN_PASSCODE: "a-brand-new-passcode" };
  assert.equal((await call({ action: "submissions" }, { Cookie: `imd_admin=${cookie}` }, noFetch, changed)).status, 401);
  const res = await call({ action: "login", passcode: changed.ADMIN_PASSCODE },
    { "X-Forwarded-For": "203.0.113.10" }, noFetch, changed);
  assert.equal(res.status, 200);
  const fresh = res.headers.get("set-cookie").match(/imd_admin=([^;]+)/)[1];
  assert.equal((await call({ action: "submissions" }, { Cookie: `imd_admin=${fresh}` },
    async () => jsonResponse([]), changed)).status, 200);
});

test("登录失败 5 次锁定 10 分钟，成功登录后计数清零", async () => {
  const ip = { "X-Forwarded-For": "203.0.113.77" };
  for (let i = 0; i < 5; i++) assert.equal((await call({ action: "login", passcode: "bad" }, ip)).status, 401);
  const locked = await call({ action: "login", passcode: env.ADMIN_PASSCODE }, ip);
  assert.equal(locked.status, 429);
  assert.equal((await locked.json()).error, "locked");
  assert.ok(Number(locked.headers.get("retry-after")) > 0);

  const ip2 = { "X-Forwarded-For": "203.0.113.78" };
  for (let i = 0; i < 3; i++) assert.equal((await call({ action: "login", passcode: "bad" }, ip2)).status, 401);
  assert.equal((await call({ action: "login", passcode: env.ADMIN_PASSCODE }, ip2)).status, 200);
  for (let i = 0; i < 3; i++) assert.equal((await call({ action: "login", passcode: "bad" }, ip2)).status, 401);
  assert.equal((await call({ action: "login", passcode: env.ADMIN_PASSCODE }, ip2)).status, 200);
});

test("绑定 ADMIN_RATE_KV 时失败计数写入 KV，可在 isolate 之外共享", async () => {
  const store = new Map();
  const kv = {
    get: async (k) => store.get(k) ?? null,
    put: async (k, v, opts) => { assert.ok(opts?.expirationTtl > 0); store.set(k, v); },
    delete: async (k) => store.delete(k)
  };
  const kvEnv = { ...env, ADMIN_RATE_KV: kv };
  const ip = { "X-Forwarded-For": "203.0.113.99" };
  for (let i = 0; i < 5; i++) assert.equal((await call({ action: "login", passcode: "bad" }, ip, noFetch, kvEnv)).status, 401);
  assert.equal((await call({ action: "login", passcode: env.ADMIN_PASSCODE }, ip, noFetch, kvEnv)).status, 429);
  assert.equal([...store.keys()].filter((k) => k.startsWith("admin-login:")).length, 1);
  assert.equal(JSON.parse([...store.values()][0]).count, 5);
});

// ——— 运营看板 action ———
const freshIssue = (over = {}) => issue({ created_at: new Date().toISOString(), user: { login: "kolbyzhu5" }, ...over });

test("analytics 需要会话、只拉 submission 队列且不下发 PAT", async () => {
  dashCache.reset();
  const cookie = await login();
  assert.equal((await call({ action: "analytics" })).status, 401);
  const seen = [];
  const res = await call({ action: "analytics", range: "7d" }, { Cookie: `imd_admin=${cookie}` }, async (url, init) => {
    seen.push(url);
    assert.match(url, /\/issues\?labels=submission&state=all&per_page=100&page=1&sort=created&direction=desc/);
    assert.equal(init.method, "GET");
    assert.equal(init.headers.Authorization, `Bearer ${env.GITHUB_SUBMIT_TOKEN}`);
    return jsonResponse([freshIssue(), freshIssue({ number: 13, labels: [{ name: "submission" }, { name: "approved" }] })]);
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.analytics.meta.range, "7d");
  assert.equal(body.analytics.kpi.applications, 2);
  assert.equal(body.analytics.kpi.accounts, 1); // issue.user.login 去重
  assert.equal(body.analytics.outcomes.approved, 1);
  assert.equal(seen.length, 1);
  assert.ok(!JSON.stringify(body).includes(env.GITHUB_SUBMIT_TOKEN), "看板响应不得包含凭据");
  assert.ok(!JSON.stringify(body).includes(env.ADMIN_PASSCODE));
  // 非法 range 回退到 30d；冷启动时上游报错，不返回空看板伪装成功。
  dashCache.reset();
  const bad = await call({ action: "analytics", range: "bogus" }, { Cookie: `imd_admin=${cookie}` }, async (url) => {
    assert.match(url, /page=1/);
    return jsonResponse({}, 500);
  });
  assert.equal(bad.status, 502);
  assert.equal((await bad.json()).error, "upstream");
});

test("analytics 分页拉全量并在短页停止", async () => {
  const cookie = await login();
  const headers = { Cookie: `imd_admin=${cookie}` };
  const seen = [];
  dashCache.reset();
  const paged = await call({ action: "analytics", range: "30d" }, headers, async (url) => {
    seen.push(url);
    const page = Number(url.match(/[?&]page=(\d+)/)[1]);
    return jsonResponse(page === 1 ? Array.from({ length: 100 }, (_, i) => freshIssue({ number: i + 1 })) : [freshIssue({ number: 200 + page })]);
  });
  assert.equal(paged.status, 200);
  // 首页单独拉；满页后第 2~4 页并发一批，第 2 页即为短页，之后的页结果不计入
  assert.equal(seen.length, 4);
  assert.match(seen[0], /page=1&/);
  assert.match(seen[1], /page=2&/);
  const pagedBody = await paged.json();
  assert.equal(pagedBody.analytics.meta.scanned, 101);
  assert.equal(pagedBody.analytics.meta.truncated, false);

});

test("analytics 60s 缓存与 review 后失效", async () => {
  const cookie = await login();
  const headers = { Cookie: `imd_admin=${cookie}` };
  dashCache.reset();
  let hits = 0;
  const urls = [];
  const upstream = async (url) => { hits++; urls.push(url); return jsonResponse([freshIssue()]); };
  const first = await call({ action: "analytics", range: "90d" }, headers, upstream);
  assert.equal((await first.json()).analytics.kpi.applications, 1);
  const second = await call({ action: "analytics", range: "90d" }, headers, upstream);
  assert.equal((await second.json()).cached, true);
  // 切换区间共用同一份明细缓存，不再重拉 GitHub
  const otherRange = await call({ action: "analytics", range: "7d" }, headers, upstream);
  assert.equal((await otherRange.json()).cached, true);
  assert.equal(hits, 1);
  // 审核动作清空缓存，下一次聚合必须重新拉 GitHub
  const reviewed = await call({ action: "review", number: 12, decision: "approved" }, headers, async (url) => {
    if (/\/issues\/12$/.test(url)) return jsonResponse(issue());
    return jsonResponse([]);
  });
  assert.equal(reviewed.status, 200);
  const third = await call({ action: "analytics", range: "90d" }, headers, upstream);
  assert.equal(third.status, 200);
  assert.equal((await third.json()).cached, undefined);
  assert.equal(hits, 2);
  // review 后走增量同步（since=上次同步时间），而不是整份全量重拉
  assert.match(urls[1], /since=/);
  assert.match(urls[1], /sort=updated/);
});

test("analytics 增量同步按 number 合并：新提交加入、已审核单据结果更新", async () => {
  dashCache.reset();
  const cookie = await login();
  const headers = { Cookie: `imd_admin=${cookie}` };
  const full = await call({ action: "analytics", range: "30d" }, headers,
    async () => jsonResponse([freshIssue({ number: 1 }), freshIssue({ number: 2 })]));
  assert.equal((await full.json()).analytics.outcomes.pending, 2);
  dashCache.expire();
  const seen = [];
  const delta = await call({ action: "analytics", range: "30d" }, headers, async (url) => {
    seen.push(url);
    return jsonResponse([
      freshIssue({ number: 2, labels: [{ name: "submission" }, { name: "approved" }] }),
      freshIssue({ number: 3 })
    ]);
  });
  const body = await delta.json();
  assert.equal(seen.length, 1);
  assert.match(seen[0], /since=/);
  assert.equal(body.analytics.kpi.applications, 3);
  assert.equal(body.analytics.outcomes.approved, 1);
  assert.equal(body.analytics.outcomes.pending, 2);
  // 增量失败时报错，不拿半份数据伪装成功
  dashCache.expire();
  const failed = await call({ action: "analytics", range: "30d" }, headers, async () => jsonResponse({}, 500));
  assert.equal(failed.status, 502);
});

test("analytics 绑定 KV 时明细快照跨 isolate 共享：冷启动只做增量，不全量重拉", async () => {
  dashCache.reset();
  const store = new Map();
  const kv = { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async (k) => { store.delete(k); } };
  const kvEnv = { ...env, ADMIN_CACHE_KV: kv };
  const cookie = await login(kvEnv);
  const headers = { Cookie: `imd_admin=${cookie}` };
  await call({ action: "analytics", range: "30d" }, headers,
    async () => jsonResponse([freshIssue({ number: 1 })]), kvEnv);
  assert.equal(store.size, 1);
  assert.ok(!store.values().next().value.includes(env.GITHUB_SUBMIT_TOKEN), "KV 快照不得包含凭据");
  dashCache.reset(); // 模拟另一个 isolate 冷启动
  const seen = [];
  const res = await call({ action: "analytics", range: "30d" }, headers, async (url) => {
    seen.push(url); return jsonResponse([freshIssue({ number: 5 })]);
  }, kvEnv);
  assert.equal(res.status, 200);
  assert.equal(seen.length, 1);
  assert.match(seen[0], /since=/);
  assert.equal((await res.json()).analytics.kpi.applications, 2);
});

test("dry-run 看板不发外联，且能给出多天、多结果的可演练样例", async () => {
  const res = await call({ action: "login", passcode: env.ADMIN_PASSCODE }, {}, noFetch, dryEnv);
  const cookie = res.headers.get("set-cookie").match(/imd_admin=([^;]+)/)[1];
  const headers = { Cookie: `imd_admin=${cookie}` };
  const dash = await call({ action: "analytics", range: "30d" }, headers, noFetch, dryEnv);
  assert.equal(dash.status, 200);
  const body = await dash.json();
  assert.equal(body.dryRun, true);
  assert.ok(body.analytics.kpi.applications >= 10);
  assert.ok(body.analytics.outcomes.approved > 0);
  assert.ok(body.analytics.outcomes.rejected > 0);
  assert.ok(body.analytics.outcomes.pending > 0);
  assert.ok(body.analytics.topics.length > 0);
  assert.ok(body.analytics.people.accounts > 0);
  assert.ok(body.analytics.recent.length <= 10);
  assert.equal(body.analytics.meta.truncated, false);
  const all = await call({ action: "analytics", range: "all" }, headers, noFetch, dryEnv);
  assert.equal((await all.json()).analytics.meta.range, "all");
});

test("review 只接受队列内的未审核单据，越权编号不打标签", async () => {
  const cookie = await login();
  const headers = { Cookie: `imd_admin=${cookie}` };
  const cases = [
    [issue({ labels: [] }), "not-submission"],
    [issue({ state: "closed" }), "not-open"],
    [issue({ labels: [{ name: "submission" }, { name: "approved" }] }), "already-reviewed"],
    [issue({ body: "no structured payload here" }), "unparsable"]
  ];
  for (const [fake, reason] of cases) {
    let labeled = false;
    const res = await call({ action: "review", number: 12, decision: "approved" }, headers, async (url) => {
      if (/\/labels$/.test(url)) { labeled = true; return jsonResponse([]); }
      return jsonResponse(fake);
    });
    assert.equal(res.status, 409, reason);
    assert.equal((await res.json()).error, reason);
    assert.equal(labeled, false, `${reason} 不应触发打标签`);
  }
  let labeled = false;
  const missing = await call({ action: "review", number: 999999, decision: "approved" }, headers, async (url) => {
    if (/\/labels$/.test(url)) { labeled = true; return jsonResponse([]); }
    return jsonResponse({}, 404);
  });
  assert.equal(missing.status, 404);
  assert.equal(labeled, false);
});

test("通过时纠正分类：PATCH 正文 JSON 块后再打标签，下游解析到新分类", async () => {
  const cookie = await login();
  const headers = { Cookie: `imd_admin=${cookie}` };
  const seen = [];
  const res = await call({ action: "review", number: 12, decision: "approved", categories: ["游戏娱乐", "免费工具"] }, headers, async (url, init) => {
    seen.push({ url, init });
    if (/\/issues\/12$/.test(url) && init.method === "GET") return jsonResponse(issue());
    if (/\/issues\/12$/.test(url) && init.method === "PATCH") return jsonResponse(issue());
    return jsonResponse([]);
  });
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.equal(out.categoriesUpdated, true);

  assert.equal(seen.length, 3, "纠错路径：GET → PATCH → 打标签");
  const patch = seen[1];
  assert.equal(patch.init.method, "PATCH");
  const patched = JSON.parse(patch.init.body);
  const reparsed = parseIssueBody(patched.body);
  assert.equal(reparsed.ok, true);
  assert.deepEqual(reparsed.value.categories, ["游戏娱乐", "免费工具"]);
  assert.match(patched.body, /分类：游戏娱乐、免费工具/); // 人可读区同步更新
  assert.match(seen[2].url, /\/issues\/12\/labels$/);
  assert.deepEqual(JSON.parse(seen[2].init.body), { labels: ["approved"] });
});

test("分类无变化时不 PATCH，保持基础审核两次调用", async () => {
  const cookie = await login();
  const seen = [];
  const res = await call({ action: "review", number: 12, decision: "approved", categories: ["开发工具"] },
    { Cookie: `imd_admin=${cookie}` }, async (url, init) => {
      seen.push({ url, init });
      if (/\/issues\/12$/.test(url)) return jsonResponse(issue());
      return jsonResponse([]);
    });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).categoriesUpdated, false);
  assert.equal(seen.length, 2);
  assert.ok(!seen.some((s) => s.init.method === "PATCH"));
});

test("驳回写原因评论后再打标签；原因缺失/非法被 422 拒绝", async () => {
  const cookie = await login();
  const headers = { Cookie: `imd_admin=${cookie}` };
  const seen = [];
  const ok = await call({ action: "review", number: 12, decision: "rejected", reason: "  分类错了，请改选游戏娱乐后重提  " }, headers, async (url, init) => {
    seen.push({ url, init });
    if (/\/issues\/12$/.test(url)) return jsonResponse(issue());
    return jsonResponse([]);
  });
  assert.equal(ok.status, 200);
  const out = await ok.json();
  assert.equal(out.reasonPosted, true);
  assert.equal(seen.length, 3, "驳回路径：GET → comment → 标签");
  const comment = seen[1];
  assert.match(comment.url, /\/issues\/12\/comments$/);
  const commentBody = JSON.parse(comment.init.body).body;
  assert.match(commentBody, /分类错了，请改选游戏娱乐后重提/);
  assert.match(commentBody, /审核反馈（驳回原因）/);
  assert.ok(!commentBody.includes("  分类错了"), "原因应被 trim");
  assert.match(seen[2].url, /\/labels$/);

  const noFetch = (u, i) => assert.fail(`校验失败不应外联：${i?.method} ${u}`);
  assert.deepEqual(
    [(await call({ action: "review", number: 12, decision: "rejected" }, headers, noFetch)).status,
     (await call({ action: "review", number: 12, decision: "rejected", reason: "   " }, headers, noFetch)).status,
     (await call({ action: "review", number: 12, decision: "rejected", reason: 123 }, headers, noFetch)).status,
     (await call({ action: "review", number: 12, decision: "rejected", reason: "x".repeat(501) }, headers, noFetch)).status],
    [422, 422, 422, 422]
  );
});

test("修正字段校验：非法分类对在任何外联前被 422 拒绝", async () => {
  const cookie = await login();
  const headers = { Cookie: `imd_admin=${cookie}` };
  const noFetch = (u, i) => assert.fail(`校验失败不应外联：${i?.method} ${u}`);
  const bad = [
    { categories: "游戏娱乐" },
    { categories: [] },
    { categories: ["不存在的分类"] },
    { categories: ["AI 工具", "开发工具", "图片工具", "免费工具"] },
    { categories: ["AI 工具", "开发工具", "图片工具", "免费工具", "免费工具"] },
    { reason: "这是一段理由" } // 通过时忽略 reason 字段，不应报错
  ];
  for (const extra of bad.slice(0, 5)) {
    assert.equal((await call(Object.assign({ action: "review", number: 12, decision: "approved" }, extra), headers, noFetch)).status, 422);
  }
  const dup = await call({ action: "review", number: 12, decision: "approved", categories: ["AI 工具", "AI 工具"] },
    headers, async (url, init) => {
      if (/\/issues\/12$/.test(url)) return jsonResponse(issue());
      return jsonResponse([]);
    });
  assert.equal(dup.status, 200, "去重后 1 个合法分类应通过");
  assert.equal((await dup.json()).categoriesUpdated, true);
});

test("dry-run 回显分类纠错与驳回原因动作标记，不产生外联", async () => {
  const res = await call({ action: "login", passcode: env.ADMIN_PASSCODE }, {}, noFetch, dryEnv);
  const cookie = res.headers.get("set-cookie").match(/imd_admin=([^;]+)/)[1];
  const headers = { Cookie: `imd_admin=${cookie}` };
  const approved = await call({ action: "review", number: 900001, decision: "approved", categories: ["游戏娱乐"] }, headers, noFetch, dryEnv);
  assert.equal(approved.status, 200);
  const a = await approved.json();
  assert.equal(a.dryRun, true);
  assert.equal(a.categoriesUpdated, true);
  const rejected = await call({ action: "review", number: 900001, decision: "rejected", reason: "分类不符" }, headers, noFetch, dryEnv);
  const r = await rejected.json();
  assert.equal(rejected.status, 200);
  assert.equal(r.reasonPosted, true);
});

test("analytics 达到分页上限时如实标记 truncated，不假装数据完整", async () => {
  dashCache.reset();
  const cookie = await login();
  let pages = 0;
  const res = await call({ action: "analytics", range: "all" }, { Cookie: `imd_admin=${cookie}` },
    async (url) => {
      pages++;
      const page = Number(url.match(/[?&]page=(\d+)/)[1]);
      return jsonResponse(Array.from({ length: 100 }, (_, i) => freshIssue({ number: page * 1000 + i })));
    });
  assert.equal(res.status, 200);
  assert.equal(pages, 10);
  const body = await res.json();
  assert.equal(body.analytics.meta.scanned, 1000);
  assert.equal(body.analytics.meta.truncated, true);
});