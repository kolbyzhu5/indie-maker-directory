import assert from "node:assert/strict";
import test from "node:test";
import { localTask, taskLabel, validTaskResult, mayTrackKeyword } from "../task-search.js";
import { onRequest, onRequestPost } from "../edge-functions/api/task-search.js";
import { validateAffiliates } from "../scripts/affiliates.mjs";

const base = "https://preview.example.test";
const env = { AI_SEARCH_ENABLED: "true", ZHIPU_API_KEY: "test-key" };
function request(data, headers = {}, raw = false) {
  return new Request(`${base}/api/task-search`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base, ...headers }, body: raw ? data : JSON.stringify(data) });
}
const noFetch = () => assert.fail("must not contact Zhipu");
const task = { query: "我想制作 PPT", locale: "zh" };

test("local classification separates photo editing, compression and background removal", () => {
  for (const [query, intent] of [["我想制作 ＰＰＴ", "slides"], ["我要处理图片", "image-edit"], ["帮我做一份简历", "resume"], ["I want to make a slide deck", "slides"], ["去掉图片背景", "image-background"], ["压缩图片", "image-compress"], ["查找编辑器 VSCode", "other"]]) {
    assert.equal(localTask(query).intent, intent);
  }
  assert.equal(taskLabel("constructor", "zh"), "");
  assert.equal(mayTrackKeyword("我想制作 PPT"), false);
  assert.equal(mayTrackKeyword("test@example.test"), false);
  assert.equal(mayTrackKeyword("Paper2PPTX"), true);
});

test("untrusted model data can only provide allowed intent and terms", () => {
  assert.equal(validTaskResult({ intent: "choose-promoted-product", terms: [] }), null);
  assert.deepEqual(validTaskResult({ intent: "slides", terms: ["https://evil.test", "<script>", "幻灯片", "幻灯片", "x"], href: "https://evil.test" }), { intent: "slides", terms: ["幻灯片"] });
  const entry = { id: "sample", enabled: true, locale: "zh", name: "A", category: "A", description: "A", officialUrl: "https://example.test/", tasks: ["other"] };
  assert.throws(() => validateAffiliates([entry]), /invalid tasks/);
});

test("edge route refuses wrong origin, malformed or private input, and missing configuration", async () => {
  for (const [req, config, code] of [[request(task), {}, 503], [request(task, { Origin: "https://other.test" }), env, 403], [request(task, { "Content-Type": "text/plain" }), env, 415], [request("bad json", {}, true), env, 400], [request({ query: "x".repeat(3000), locale: "en" }), env, 400], [request({ query: "我的邮件是 test@example.test", locale: "zh" }), env, 422]]) {
    const response = await onRequestPost({ request: req, env: config }, noFetch);
    assert.equal(response.status, code);
    assert.equal(response.headers.get("x-robots-tag"), "noindex");
  }
  assert.equal(onRequest().status, 405);
  assert.equal((await onRequest({ request: request(task), env: {} })).status, 503);
  const proxyResponse = await onRequestPost({ request: request(task, { Origin: "https://indiemaker.cn" }), env }, async () => new Response(null, { status: 429 }));
  assert.equal(proxyResponse.status, 429);
});

test("edge route uses the selected free model and returns validated terms only", async () => {
  const response = await onRequestPost({ request: request(task), env }, async (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(url, "https://open.bigmodel.cn/api/paas/v4/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer test-key");
    assert.equal(body.model, "glm-4-flash");
    assert.deepEqual(body.messages[1], { role: "user", content: task.query });
    assert.equal(body.thinking.type, "disabled");
    return Response.json({ choices: [{ message: { content: '{"intent":"slides","terms":["幻灯片生成","https://evil.test"]}' } }] });
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { intent: "slides", terms: ["幻灯片生成"] });
});

// glm-5.x 是强制思考模型：传 thinking:{type:"disabled"} 会被上游以 1210 拒绝。
// 这条守住「换模型时自动切到 enabled + low」的行为。
test("glm-5.x models switch to enabled thinking with low effort", async () => {
  const response = await onRequestPost(
    { request: request(task), env: { ...env, ZHIPU_MODEL: "glm-5.3-flash" } },
    async (url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(body.model, "glm-5.3-flash");
      assert.deepEqual(body.thinking, { type: "enabled" });
      assert.equal(body.reasoning_effort, "low");
      assert.notEqual(body.thinking.type, "disabled");
      return Response.json({ choices: [{ message: { content: '{"intent":"slides","terms":["幻灯片"]}' } }] });
    }
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { intent: "slides", terms: ["幻灯片"] });
});

test("edge route handles third-party throttling and unreadable model replies", async () => {
  const call = (fetcher) => onRequestPost({ request: request(task), env }, fetcher);
  const throttled = await call(async () => new Response("upstream body", { status: 429 }));
  assert.equal(throttled.status, 429);
  assert.deepEqual(await throttled.json(), { error: "upstream" });
  const invalid = await call(async () => Response.json({ choices: [{ message: { content: '{"intent":"new-category","terms":[]}' } }] }));
  assert.equal(invalid.status, 502);
});
