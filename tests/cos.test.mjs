import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { gunzipSync } from "node:zlib";
import {
  uploadToCOS,
  compressForCOS,
  isRetryableCOSError,
  computeChanges,
  inferCategories
} from "../scripts/sync-data.mjs";

test("COS 未配置时跳过上传（幂等）", async () => {
  delete process.env.COS_SECRET_ID;
  delete process.env.COS_SECRET_KEY;
  delete process.env.COS_BUCKET;
  delete process.env.COS_REGION;
  const result = await uploadToCOS("{}", "data/projects.json");
  assert.equal(result.uploaded, false);
  assert.equal(result.reason, "not-configured");
});

test("增量 diff：新增/更新/移除识别正确", () => {
  const prev = [
    { url: "https://a.com", name: "A", status: "online", description: "a" },
    { url: "https://b.com", name: "B", status: "online", description: "b" },
    { url: "https://c.com", name: "C", status: "online", description: "c" }
  ];
  const curr = [
    { url: "https://a.com", name: "A", status: "online", description: "a" },   // 不变
    { url: "https://b.com", name: "B-新", status: "online", description: "b" }, // 更新
    { url: "https://d.com", name: "D", status: "developing", description: "d" } // 新增
  ];
  const changes = computeChanges(prev, curr);
  assert.equal(changes.added.length, 1);
  assert.equal(changes.added[0].name, "D");
  assert.equal(changes.updated.length, 1);
  assert.equal(changes.updated[0].name, "B-新");
  assert.equal(changes.removed.length, 1);
  assert.equal(changes.removed[0].url, "https://c.com");
});

test("分类推断与人工收录格式兼容", () => {
  const categories = inferCategories("AI PDF 翻译工具 支持 macOS");
  assert.ok(categories.includes("AI 工具"));
  assert.ok(categories.includes("文档办公"));
});

test("COS 大对象自动 gzip，小对象保持明文", () => {
  const small = compressForCOS("{}");
  assert.equal(small.compressed, false);
  assert.equal(small.body.toString(), "{}");

  const big = "x".repeat(100_000);
  const gz = compressForCOS(big);
  assert.equal(gz.compressed, true);
  assert.equal(gz.headers["Content-Encoding"], "gzip");
  assert.ok(gz.body.length < big.length / 10);
  assert.equal(gunzipSync(gz.body).toString(), big);
});

test("COS 只重试网络类/限流类错误", () => {
  assert.equal(isRetryableCOSError(new Error("COS 上传失败 HTTP 400: UserNetworkTooSlow")), true);
  assert.equal(isRetryableCOSError(new Error("COS 上传失败 HTTP 403: SignatureDoesNotMatch")), false);
  const timeout = new Error("timeout");
  timeout.name = "TimeoutError";
  assert.equal(isRetryableCOSError(timeout), true);
});

test("COS 上传遇 UserNetworkTooSlow 自动重试，且请求体为 gzip", async () => {
  const payload = JSON.stringify({ items: "x".repeat(100_000) });
  const envKeys = [
    "COS_SECRET_ID", "COS_SECRET_KEY", "COS_BUCKET", "COS_REGION", "COS_UPLOAD_BASE_URL"
  ];
  const savedEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  let calls = 0;
  let captured = null;
  const server = createServer((req, res) => {
    calls += 1;
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      captured = { headers: req.headers, body: Buffer.concat(chunks) };
      if (calls === 1) {
        res.writeHead(400, { "Content-Type": "application/xml" });
        res.end("<Error><Code>UserNetworkTooSlow</Code></Error>");
      } else {
        res.writeHead(200);
        res.end("OK");
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    process.env.COS_SECRET_ID = "test-id";
    process.env.COS_SECRET_KEY = "test-key";
    process.env.COS_BUCKET = "test-bucket";
    process.env.COS_REGION = "ap-guangzhou";
    process.env.COS_UPLOAD_BASE_URL = `http://127.0.0.1:${server.address().port}`;
    const result = await uploadToCOS(payload, "data/projects.json");
    assert.equal(result.uploaded, true);
    assert.equal(calls, 2);
    assert.equal(captured.headers["content-encoding"], "gzip");
    assert.equal(gunzipSync(captured.body).toString(), payload);
  } finally {
    for (const key of envKeys) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    await new Promise((resolve) => server.close(resolve));
  }
});
