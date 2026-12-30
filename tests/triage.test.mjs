import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { buildPrompt, decrypt, encrypt, extractPage, fetchPage, judge, parseNumbers, parseVerdict } from "../scripts/triage-submissions.mjs";

const page = { readable: true, code: 200, final: "https://a.com/", title: "A", summary: "", text: "x", clues: [] };
const answer = (content) => new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 9 } }));

test("triage: 编号只接受数字", () => {
  assert.deepEqual(parseNumbers("12, 7，12"), [12, 7]);
  for (const bad of ["", "1;rm", "abc"]) assert.throws(() => parseNumbers(bad));
});

test("triage: 没抓到网页时不允许建议通过，非法输出作废", () => {
  assert.equal(parseVerdict('{"verdict":"pass","reason":"好"}', page).verdict, "pass");
  assert.equal(parseVerdict('```json\n{"verdict":"pass","reason":"好"}\n```', { ...page, readable: false }).verdict, "unsure");
  assert.equal(parseVerdict('{"verdict":"approve","reason":"好"}', page), null);
  assert.equal(parseVerdict("not json", page), null);
});

test("triage: 页脚的非官方声明不会因正文截断而丢失", () => {
  const out = extractPage(`<title>T &amp; U</title><script>secret()</script><p>${"正文 ".repeat(2000)}</p><footer>Unofficial fan site</footer>`);
  assert.equal(out.title, "T & U");
  assert.ok(!out.text.includes("secret") && out.clues.some((c) => c.includes("Unofficial")));
});

test("triage: 抓取失败有明确标记", async () => {
  const out = await fetchPage("https://a.com", async () => { throw new Error("x"); });
  assert.equal(out.readable, false);
  const wall = await fetchPage("https://a.com", async () => new Response(`<title>WPX Security Challenge</title>${"Checking your browser ".repeat(8)}`));
  assert.equal(wall.readable, false);
  assert.match(buildPrompt({ categories: [] }, out, []), /没有抓到内容/);
});

test("triage: 限流会重试，鉴权失败立即停止", async () => {
  let calls = 0;
  const opts = (post) => ({ key: "k", wait: async () => {}, post });
  const ok = await judge("glm-4.7-flash", "p", page, opts(async () => ++calls < 3 ? new Response("", { status: 429 }) : answer('{"verdict":"reject","reason":"攻略站"}')));
  assert.equal(ok.verdict, "reject"); assert.equal(ok.attempts, 3);
  calls = 0;
  const bad = await judge("glm-4.7-flash", "p", page, opts(async () => { calls++; return new Response("", { status: 401 }); }));
  assert.equal(bad.verdict, "error"); assert.equal(calls, 1);
});

test("triage: 结果加密后只有私钥能还原，工作流只读", async () => {
  const k = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const sealed = encrypt("疑似仿冒", k.publicKey);
  assert.ok(!sealed.includes("仿冒")); assert.equal(decrypt(sealed, k.privateKey), "疑似仿冒");
  const yml = await readFile(new URL("../.github/workflows/triage-submissions.yml", import.meta.url), "utf8");
  assert.ok(!/:\s*write/u.test(yml));
});
