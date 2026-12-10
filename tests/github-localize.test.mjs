import test from "node:test";
import assert from "node:assert/strict";
import { translateAll, withRetry, firstSentence } from "../scripts/github-hub/localize.mjs";

const json = (body) => ({ ok: true, status: 200, json: async () => body });
const status = (code) => ({ ok: false, status: code, json: async () => { throw new Error("html"); } });
const sleep = async () => {};
const quiet = () => {};

test("批量接口先 429 后成功：退避重试后拿到译文", async () => {
  let calls = 0, slept = 0;
  const fetchImpl = async () => (++calls === 1 ? status(429) : json(["独立浏览器", "容器管理平台"]));
  const out = await translateAll(["Independent browser", "Container platform"], { fetchImpl, sleep: async () => { slept++; }, log: quiet });
  assert.deepEqual(out, ["独立浏览器", "容器管理平台"]);
  assert.equal(calls, 2);
  assert.equal(slept, 1);
});

test("批量接口被限流 → 逐条换主机；被熔断的主机不再请求", async () => {
  const hits = { batch: 0, clients5: 0, googleapis: 0 };
  const fetchImpl = async (url) => {
    if (url.includes("/translate_a/t?")) { hits.batch++; return status(429); }
    if (url.includes("clients5")) { hits.clients5++; return status(429); }
    hits.googleapis++;
    return json([[["译文" + hits.googleapis]]]);
  };
  const out = await translateAll(["a", "b", "c"], { fetchImpl, sleep, log: quiet });
  assert.deepEqual(out, ["译文1", "译文2", "译文3"]);
  assert.equal(hits.batch, 3, "批量接口重试 3 次后熔断");
  assert.equal(hits.clients5, 3, "clients5 只在第一条上重试，之后熔断");
  assert.equal(hits.googleapis, 3);
});

test("全部接口被限流：返回 null 且请求次数有上限", async () => {
  let calls = 0;
  const texts = Array.from({ length: 20 }, (_, i) => "text " + i);
  const out = await translateAll(texts, { fetchImpl: async () => { calls++; return status(429); }, sleep, log: quiet });
  assert.ok(out.every((x) => x === null));
  assert.equal(calls, 9, "批量 + 两个主机各 3 次，之后全部熔断");
});

test("非限流错误不重试；译文仍是英文的不采用", async () => {
  let n = 0;
  await assert.rejects(withRetry(async () => { n++; throw Object.assign(new Error("bad"), { retry: false }); }, { sleep }));
  assert.equal(n, 1);
  const out = await translateAll(["x"], { fetchImpl: async () => json(["still english"]), sleep, log: quiet });
  assert.deepEqual(out, [null]);
});

test("只取简介第一句", () => {
  assert.equal(firstSentence("🌊 Run models anywhere. Works on Macs and PCs."), "Run models anywhere.");
  assert.equal(firstSentence("Complete container management platform"), "Complete container management platform");
});
