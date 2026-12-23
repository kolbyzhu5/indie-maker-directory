#!/usr/bin/env node
// QA P3：把这次体检发现的「静默退化」变成离线门禁，跑在部署前的 Build 步骤末尾。
// 只检查产物与配置，不依赖网络，因此不会因第三方抖动把整条发布标红。
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(ROOT, file), "utf8");
const pass = (msg) => console.log(`  ✓ ${msg}`);

try {
  // 1. 尾斜杠规范化规则：防止 edgeone.json 被误删或被 SPA fallback 通配替换。
  const config = JSON.parse(read("edgeone.json"));
  const redirects = config.redirects || [];
  assert.ok(redirects.length <= 100, `redirects ${redirects.length} 条超过平台上限 100`);
  const bySource = new Map(redirects.map((r) => [r.source, r.destination]));
  for (const [source, destination] of [
    ["/p/:slug/", "/p/:slug.html"], ["/c/:slug/", "/c/:slug.html"],
    ["/topic/:slug/", "/topic/:slug.html"], ["/en/p/:slug/", "/en/p/:slug.html"],
    ["/en/c/:slug/", "/en/c/:slug.html"], ["/en/topic/:slug/", "/en/topic/:slug.html"]
  ]) assert.equal(bySource.get(source), destination, `缺少尾斜杠规则 ${source}`);
  assert.ok(!(config.rewrites || []).some((r) => r.source === "/*"), "出现 SPA fallback 通配重写");
  pass(`${redirects.length} 条重定向规则，6 条尾斜杠规范化齐全`);

  // 2. 双语 404：i18n 运行时已于 2026-12-23 外抽到 /inner-i18n.js（部署包瘦身 ~21 MiB），
  // 因此要同时校验「404 页引用了该运行时」与「运行时仍含英文路径适配」，不能只看页面内联字符串。
  const source404 = read("404.html");
  const dist404 = read("dist/404.html");
  assert.ok(read("inner-i18n.js").includes("const en404"), "inner-i18n.js 缺少英文路径适配");
  assert.ok(source404.includes('src="/inner-i18n.js"') && dist404.includes('src="/inner-i18n.js"'), "404 缺少 i18n 运行时引用");
  assert.equal(dist404, source404, "dist/404.html 与源 404.html 不一致，请跑 sync:dist");
  pass("404 页英文路径适配（外抽运行时）在源码与产物中一致");

  // 3. 关键入口与双语首页导航前缀。
  for (const file of ["dist/index.html", "dist/en/index.html", "dist/404.html", "dist/i18n.js", "dist/inner-i18n.js", "dist/app.js", "dist/styles.css"]) {
    assert.ok(existsSync(path.join(ROOT, file)), `部署包缺少 ${file}`);
  }
  const enHome = read("dist/en/index.html");
  for (const href of ['href="/c/"', 'href="/best/"', 'href="/topic/pdf.html"']) {
    assert.ok(!enHome.includes(href), `英文首页出现中文导航 ${href}`);
  }
  pass("6 个关键入口存在，英文首页无中文导航");

  // 4. 全站品牌图形唯一（check-nav 做全量逐页校验，这里守住入口）。
  assert.ok(!source404.includes("brand-seal") && !read("dist/index.html").includes("brand-seal"), "仍残留旧 LOGO");
  assert.ok(source404.includes('class="brand-mark"'), "404 页缺少统一 LOGO");
  pass("品牌图形唯一");

  // 5. 审核后台：部署包必须有入口、不得被抓取，且前端绝不能带 PAT / 会话密钥。
  const admin = read("dist/admin.html");
  assert.equal(admin, read("admin.html"), "dist/admin.html 与源 admin.html 不一致，请跑 sync:dist");
  assert.ok(admin.includes('name="robots" content="noindex, nofollow"'), "审核后台缺少 noindex");
  const sourceRobots = read("robots.txt");
  const distRobots = read("dist/robots.txt");
  assert.equal(distRobots, sourceRobots, "dist/robots.txt 与源不一致，请跑 sync:dist");
  // robots.txt 由 build.mjs 程序化生成，只手改产物会在 CI 重建时被覆盖；生成器也必须带屏蔽规则。
  assert.ok(read("scripts/build.mjs").includes("Disallow: /admin.html"), "robots.txt 生成器未屏蔽审核后台，CI 重建会覆盖规则");
  const groups = (sourceRobots.match(/^User-agent:/gm) || []).length;
  assert.equal((sourceRobots.match(/^Disallow: \/admin\.html$/gm) || []).length, groups,
    "robots.txt 分组独立，必须每组都屏蔽 /admin.html");
  for (const secret of ["GITHUB_SUBMIT_TOKEN", "ADMIN_SESSION_SECRET", "github_pat_", "ghp_"]) {
    assert.ok(!admin.includes(secret), `审核后台前端泄露了 ${secret}`);
  }
  assert.ok(admin.includes('id="dashView"') && admin.includes('call("analytics"'),
    "审核后台缺少运营看板视图或 analytics 接口调用");
  assert.ok(!/<script[^>]+src=/iu.test(admin), "审核后台不得引入外部脚本");
  pass("审核后台入口在部署包内，未被索引且不含凭据，运营看板视图齐全");
  console.log("[check:smoke] 全部通过");
} catch (error) {
  console.error(`::error::[check:smoke] ${error.message}`);
  process.exit(1);
}
