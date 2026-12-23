import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prefixRootPaths } from "../scripts/pages-mirror.mjs";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("Pages 镜像只给根绝对路径加项目前缀，绝对 URL 与协议相对 URL 不动", () => {
  const input = [
    '<link rel="stylesheet" href="/styles.css">',
    '<a href="/">首页</a>',
    '<a href="/c/">分类</a>',
    '<a href="/#directory">逛全部</a>',
    '<a href="/submit.html?lang=en">收录</a>',
    'import { t } from "/i18n.js";',
    'fetch("/api/task-search", {});',
    'url(/favicon.svg)',
    '<link rel="canonical" href="https://indiemaker.cn/">',
    '<a href="//cdn.example.com/x">CDN</a>',
    '<link rel="stylesheet" href="/indie-maker-directory/detail.css">'
  ].join("\n");
  const out = prefixRootPaths(input);
  for (const expect of [
    'href="/indie-maker-directory/styles.css"',
    'href="/indie-maker-directory/"',
    'href="/indie-maker-directory/c/"',
    'href="/indie-maker-directory/#directory"',
    'href="/indie-maker-directory/submit.html?lang=en"',
    'from "/indie-maker-directory/i18n.js"',
    'fetch("/indie-maker-directory/api/task-search"',
    'url(/indie-maker-directory/favicon.svg)'
  ]) assert.ok(out.includes(expect), `缺少前缀：${expect}`);
  assert.ok(out.includes('href="https://indiemaker.cn/"'), "绝对 URL 被误改");
  assert.ok(out.includes('href="//cdn.example.com/x"'), "协议相对 URL 被误改");
  assert.ok(out.includes('href="/indie-maker-directory/detail.css"'), "已带前缀的链接不应再加一层");
});

test("Pages 镜像不破坏内联脚本的正则字面量", () => {
  const input = 'if (/^\\/best-[a-z0-9-]+\\.html/.test(href)) return "/en" + href;';
  const out = prefixRootPaths(input);
  assert.ok(out.includes('/^\\/best-[a-z0-9-]+\\.html/'), "正则字面量被当成根路径误改");
  assert.ok(out.includes('"/indie-maker-directory/en"'), "字符串根路径仍应加前缀");
  assert.ok(prefixRootPaths('a { background: url(/favicon.svg) }').includes("url(/indie-maker-directory/favicon.svg)"));
});

test("Pages 镜像改写是幂等的", () => {
  const once = prefixRootPaths('<link href="/styles.css"><a href="/c/ai-tools.html">AI</a>');
  assert.equal(prefixRootPaths(once), once);
});

test("edgeone.json 的尾斜杠规范化规则齐全且未超平台上限", () => {
  const config = JSON.parse(read("edgeone.json"));
  const redirects = config.redirects || [];
  assert.ok(redirects.length <= 100, `redirects ${redirects.length} 条超过平台上限 100`);
  const bySource = new Map(redirects.map((r) => [r.source, r.destination]));
  const required = [
    ["/p/:slug/", "/p/:slug.html"],
    ["/c/:slug/", "/c/:slug.html"],
    ["/topic/:slug/", "/topic/:slug.html"],
    ["/en/p/:slug/", "/en/p/:slug.html"],
    ["/en/c/:slug/", "/en/c/:slug.html"],
    ["/en/topic/:slug/", "/en/topic/:slug.html"],
    ["/best/:slug", "/best-:slug.html"],
    ["/github/repo/", "/github/"]
  ];
  for (const [source, destination] of required) {
    assert.equal(bySource.get(source), destination, `缺少/写错规则：${source}`);
  }
  for (const r of redirects) {
    assert.ok([301, 302].includes(r.statusCode), `${r.source} 的 statusCode 不合法`);
    assert.ok(r.source.startsWith("/") || r.source.startsWith("$"), `${r.source} 必须以 / 开头`);
    assert.ok((r.source.match(/\*/g) || []).length <= 1, `${r.source} 最多允许一个 *`);
  }
});

test("404 页在英文路径下强制英文界面与英文站内入口", () => {
  const html = read("404.html");
  // 2026-12-23：i18n 运行时外抽到共享 /inner-i18n.js（部署包 -24 MiB），
  // 断言改为「404 引用了运行时」+「运行时仍含完整英文路径适配逻辑」。
  assert.ok(html.includes('src="/inner-i18n.js"'), "404 未引用 i18n 运行时");
  const runtime = read("inner-i18n.js");
  assert.ok(runtime.includes(String.raw`const en404 = /(?:^|\/)en(?:\/|$)/.test(location.pathname)`), "缺少英文路径判定");
  assert.match(runtime, /document\.title = "Page not found \| Indie Maker"/);
  assert.match(runtime, /pill\.textContent = "中文"/);
  assert.match(runtime, /const enLink = /);
  assert.match(runtime, /if \(!saved && !en404\)/, "英文 404 不应再被 IP 检测改回中文");
});
