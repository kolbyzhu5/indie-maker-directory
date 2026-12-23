// sync-dist.mjs — 把根目录产物完整镜像到 dist/（EdgeOne Pages 部署源）
//
// 为什么需要它：CI 里的 `node scripts/build.mjs --sync-dist` 会全量重建，但本地
// 全量构建在受限环境下常因文件写入配额中途失败。build.mjs 的同步段是
// 「先 rm(dist/p) 再 copyDir(root/p → dist/p)」，一旦复制中途被打断，dist 就留下
// 残缺快照（实测曾只剩 1922/4071 个详情页，dist/c 整个消失，静态资源还是旧版）。
//
// 本脚本不重新生成任何内容，只做镜像：根目录的 targets 产物与 dist 产物走的是
// build.mjs 里同一个 postProcess，p/ c/ 也是 copyDir 直接复制，所以两者本应字节一致。
// 用哈希比对决定要不要写，避免无谓的 15000 次写入。
//
// 用法：npm run sync:dist        （幂等，可重复跑；CI 无需调用，它跑完整 build）

import { readdir, readFile, writeFile, mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");

// 需要递归镜像的目录（与 build.mjs --sync-dist 段的 copyDir / targets 一致）
// 封面与索引一起进入部署包，不依赖第三方 CDN 的仓库限额。
const DIRS = ["data", "assets", "shots", "p", "c", "best", "github", "en", "topic", "weekly", "ph"];
// 根目录下的开发态文件，不属于部署产物
const SKIP_FILES = new Set([
  ".env", ".env.example", ".gitignore", ".git", "package.json", "README.md",
  "DESIGN.md", "edge-functions", "scripts", "tests", "docs", "node_modules",
  ".github", ".edgeone", "indie-maker-directory.zip"
]);

const md5 = (buf) => createHash("md5").update(buf).digest("hex");
const stats = { added: 0, updated: 0, removed: 0, same: 0 };

async function mirrorFile(src, dest) {
  const buf = await readFile(src);
  let current;
  try { current = await readFile(dest); } catch { current = null; }
  if (current && md5(current) === md5(buf)) { stats.same++; return; }
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, buf);
  if (current === null) stats.added++; else stats.updated++;
}

async function mirrorDir(rel) {
  const src = path.join(ROOT, rel);
  const dest = path.join(DIST, rel);
  let srcEntries;
  try { srcEntries = await readdir(src); } catch { return; } // 源目录不存在 → 跳过
  await mkdir(dest, { recursive: true });
  const wanted = new Set();
  for (const name of srcEntries) {
    const s = path.join(src, name);
    const d = path.join(dest, name);
    const info = await stat(s);
    if (info.isDirectory()) { await mirrorDir(path.join(rel, name)); wanted.add(name); }
    else { await mirrorFile(s, d); wanted.add(name); }
  }
  // 清掉源里已不存在的孤儿（产品下架 / slug 改名后不能留旧页继续被索引）
  let destEntries;
  try { destEntries = await readdir(dest); } catch { return; }
  for (const name of destEntries) {
    if (wanted.has(name)) continue;
    await rm(path.join(dest, name), { recursive: true, force: true });
    stats.removed++;
  }
}

async function main() {
  await mkdir(DIST, { recursive: true });
  // 根目录顶层文件：跳过开发态文件与所有子目录
  for (const name of await readdir(ROOT)) {
    if (SKIP_FILES.has(name) || name === "dist") continue;
    const src = path.join(ROOT, name);
    if (!(await stat(src)).isFile()) continue;
    if (/\.(zip|mjs|py|log)$/.test(name)) continue;
    await mirrorFile(src, path.join(DIST, name));
  }
  for (const dir of DIRS) await mirrorDir(dir);
  console.log(`dist 镜像完成：新增 ${stats.added} · 更新 ${stats.updated} · 删除孤儿 ${stats.removed} · 已一致 ${stats.same}`);
}

main().catch((e) => { console.error("[sync-dist] 失败：", e); process.exitCode = 1; });
