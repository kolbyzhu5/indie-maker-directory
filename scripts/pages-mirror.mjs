#!/usr/bin/env node
// GitHub Pages 是项目站点（kolbyzhu5.github.io/indie-maker-directory/），而站点产物
// 全站用根绝对路径引用资源与站内链接（href="/styles.css"、from "/i18n.js"、href="/c/"…）。
// 在主域 indiemaker.cn 上这些完全正确，但到了 Pages 项目子路径下会全部落到
// kolbyzhu5.github.io 根：CSS 变成一份 HTML 占位页、导航点进去 404。
//
// 这里在「上传 Pages artifact 之前」从 dist/ 复制一份 dist-pages/，只把根绝对路径
// 加上项目前缀。主域 EdgeOne 的部署包仍是原样 dist/，两边互不干扰。
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(ROOT, "dist");
const TARGET = path.join(ROOT, "dist-pages");

export const PAGES_PREFIX = "/indie-maker-directory";
const TEXT_EXT = new Set([".html", ".js", ".mjs", ".css", ".xml"]);

// 只匹配「引号后紧跟 /」的根绝对路径：属性 href/src、ESM 的 from "/x"、
// fetch("/api/x")，以及 JS 字符串里的 "/data/..."。
// 排除：协议相对 //、已带项目前缀的、绝对 URL（前导不是引号）、
// 以及 HTML 标签里 <loc>https://... 这类没有引号紧邻 / 的文本。
// ⚠️ 不能把左括号也当前导：内联脚本里的正则字面量 if (/^\/best-.../.test(href))
// 会被改成 /indie-maker-directory/^\/best-...，直接语法错误，整段 module 静默不执行。
const ROOT_PATH = /(["'])\/(?!\/|indie-maker-directory\/)([^"'\s]*)/g;
const CSS_URL_PATH = /(\burl\()\s*\/(?!\/|indie-maker-directory\/)/g;

export function prefixRootPaths(text) {
  return text
    .replace(ROOT_PATH, (_m, quote, rest) => `${quote}${PAGES_PREFIX}/${rest}`)
    .replace(CSS_URL_PATH, (_m, open) => `${open}${PAGES_PREFIX}/`);
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

// 改写发生在字符串层面，误伤正则字面量会让内联 module 语法错误、整段脚本静默失效。
// 对几类代表页的内联脚本做一次 node --check，把这类回归挡在上传 artifact 之前。
export function checkInlineModules(target = TARGET) {
  const probe = mkdtempSync(path.join(tmpdir(), "imd-pages-check-"));
  let checked = 0;
  try {
    for (const rel of ["index.html", "en/index.html", "404.html", "p/kubedesk.html", "en/p/kubedesk.html"]) {
      const file = path.join(target, rel);
      if (!existsSync(file)) continue;
      const html = readFileSync(file, "utf8");
      for (const m of html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)) {
        const temp = path.join(probe, `inline-${checked}.mjs`);
        writeFileSync(temp, m[1], "utf8");
        execFileSync(process.execPath, ["--check", temp], { stdio: "pipe" });
        checked++;
      }
    }
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
  return checked;
}

export function buildPagesMirror({ source = SOURCE, target = TARGET } = {}) {
  rmSync(target, { recursive: true, force: true });
  cpSync(source, target, { recursive: true });
  let changed = 0;
  let scanned = 0;
  for (const file of walk(target)) {
    if (!TEXT_EXT.has(path.extname(file))) continue;
    scanned++;
    const before = readFileSync(file, "utf8");
    const after = prefixRootPaths(before);
    if (after === before) continue;
    writeFileSync(file, after, "utf8");
    changed++;
  }
  return { scanned, changed, target };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const { scanned, changed } = buildPagesMirror();
  console.log(`[pages-mirror] 扫描 ${scanned} 个文本文件，改写 ${changed} 个 → dist-pages/`);
  if (!changed) throw new Error("镜像改写 0 个文件，请检查 dist/ 或匹配规则");
  const sample = readFileSync(path.join(TARGET, "index.html"), "utf8");
  if (!sample.includes(`${PAGES_PREFIX}/styles.css`)) throw new Error("首页样式前缀未生效");
  console.log("[pages-mirror] 首页样式前缀校验通过");
  console.log(`[pages-mirror] 内联 module 语法校验 ${checkInlineModules()} 段通过`);
}
