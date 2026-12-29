// dev-server.mjs — 本地端到端预览服务器
//
// 静态 http.server 没有 Edge Function，本地只能看到「半个站」。
// 这里把两个 Edge Function 原样挂上：
//   /api/submit       → 强制 SUBMIT_DRY_RUN=true，校验/限流全走通但不发外部请求、不写文件
//   /api/task-search  → 用 .env 里的智谱 key 真实调用（默认免费 glm-4-flash）
//
//   npm run dev        → http://127.0.0.1:4174/
//
// 上线前把 SUBMIT_DRY_RUN 从生产环境变量里去掉、配好 GITHUB_SUBMIT_TOKEN 即可，
// 代码路径与线上完全一致（同一个 onRequestPost 实现）。

import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { onRequestPost } from "../edge-functions/api/submit.js";
import { onRequestPost as taskSearchPost } from "../edge-functions/api/task-search.js";
import { onRequestPost as aiSearchPost } from "../edge-functions/api/ai-search.js";
import { onRequest as adminHandler } from "../edge-functions/api/admin.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.DEV_PORT || 4174);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8", ".ico": "image/x-icon"
};

const ROUTES = {
  "/api/submit": {
    handler: onRequestPost,
    env: { SUBMIT_ENABLED: "true", SUBMIT_DRY_RUN: "true", SUBMIT_ORIGIN: ORIGIN }
  },
  "/api/task-search": {
    handler: taskSearchPost,
    env: {
      AI_SEARCH_ENABLED: process.env.AI_SEARCH_ENABLED === "true" ? "true" : "false",
      ZHIPU_API_KEY: process.env.ZHIPU_API_KEY || "",
      ZHIPU_MODEL: process.env.ZHIPU_MODEL || "glm-4-flash",
      ZHIPU_EFFORT: process.env.ZHIPU_EFFORT || "low",
      AI_SEARCH_ORIGIN: ORIGIN
    }
  },
  // 自然语言找产品。.env 有智谱 key 时真实调用；AI_SEARCH_MOCK=1 时用假模型走通整条前端链路（无需 key）。
  "/api/ai-search": {
    handler: process.env.AI_SEARCH_MOCK === "1" ? mockAiSearch : aiSearchPost,
    env: {
      AI_SEARCH_ENABLED: process.env.AI_SEARCH_ENABLED === "true" || process.env.AI_SEARCH_MOCK === "1" ? "true" : "false",
      ZHIPU_API_KEY: process.env.ZHIPU_API_KEY || (process.env.AI_SEARCH_MOCK === "1" ? "mock" : ""),
      ZHIPU_MODEL: process.env.ZHIPU_MODEL || "glm-4-flash",
      AI_SEARCH_ORIGIN: ORIGIN,
      // 本地默认从线上拉向量；设 AI_SEARCH_VECTORS=off 可关闭
      AI_SEARCH_VECTORS: process.env.AI_SEARCH_VECTORS || "on"
    }
  },
  // 审核后台本地走 dry-run：不发外联、不动真实 Issue，口令只用于本地端到端验收。
  "/api/admin": {
    handler: adminHandler,
    env: {
      ADMIN_ENABLED: "true",
      ADMIN_DRY_RUN: "true",
      ADMIN_PASSCODE: process.env.ADMIN_PASSCODE || "dev-only-passcode",
      ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET || "dev-only-session-secret",
      ADMIN_ORIGIN: ORIGIN
    }
  }
};

// 假模型：挑前 4 个候选，理由取简介开头。只用于本地验收 UI，不进生产。
function mockAiSearch(context) {
  const fake = async (url, init) => {
    if (String(url).includes("/embeddings") || String(url).includes("search-vectors")) return new Response("{}", { status: 404 });
    const body = JSON.parse(init.body);
    const lines = body.messages[1].content.split("\n").filter((line) => /^\d+\. /.test(line));
    const picks = lines.slice(0, 4).map((line, i) => ({ i: i + 1, why: line.split(" | ")[2]?.slice(0, 26) || "" }));
    const content = JSON.stringify({ task: "（模拟）" + body.messages[1].content.match(/<query>\n([^\n]{0,10})/)?.[1], constraints: ["free"], picks, refine: ["要能批量处理", "手机也能用"], terms: [] });
    await new Promise((resolve) => setTimeout(resolve, 900));
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
  };
  return aiSearchPost(context, fake);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", ORIGIN);
  const route = ROUTES[url.pathname];
  if (route) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = new Request(url.href, {
      method: req.method,
      headers: {
        "Content-Type": req.headers["content-type"] || "",
        Origin: req.headers.origin || "",
        Cookie: req.headers.cookie || "",
        // 登录限流按客户端 IP 分桶，本地也要能透传，否则所有请求都落到 "unknown" 同一个桶。
        "X-Forwarded-For": req.headers["x-forwarded-for"] || "",
        "X-Real-IP": req.headers["x-real-ip"] || "",
        "Sec-Fetch-Site": req.headers["sec-fetch-site"] || "same-origin",
        "Content-Length": String(Buffer.concat(chunks).byteLength)
      },
      body: req.method === "POST" ? Buffer.concat(chunks) : undefined
    });
    const response = await route.handler({ request, env: route.env });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
    return;
  }
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  if (!rel || rel.endsWith("/")) rel += "index.html";
  const file = path.join(ROOT, rel);
  // 目录穿越防护
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end("forbidden"); return; }
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error("not a file");
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("404");
  }
});

server.listen(PORT, "127.0.0.1", () => {
  const ai = ROUTES["/api/task-search"].env.AI_SEARCH_ENABLED === "true" && ROUTES["/api/task-search"].env.ZHIPU_API_KEY;
  console.log(`[dev] ${ORIGIN}/  ·  首页 / 详情页 / 分类页 / 收录页 / 英文页`);
  console.log(`[dev] /api/submit 走 dry-run（不发外部请求）；/api/task-search ${ai ? "已接真实 glm-4-flash" : "未开，前端自动回退站内匹配"}`);
  console.log(`[dev] 审核后台 http://127.0.0.1:${PORT}/admin.html 走 dry-run，口令 ${ROUTES["/api/admin"].env.ADMIN_PASSCODE}`);
});
