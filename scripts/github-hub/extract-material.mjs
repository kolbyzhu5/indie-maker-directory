// extract-material.mjs — 把抓取缓存压成「深度写作素材包」，供逐仓库精写档案时读取
// 用法：
//   node extract-material.mjs                          列出所有 slug
//   node extract-material.mjs <slug>                   输出单个仓库的精炼素材（README 关键段落 + 元数据）
//   node extract-material.mjs <slug1> <slug2> ...      一次输出多个仓库素材（大小写不敏感匹配）
//   node extract-material.mjs --limit=9000 <slug...>   指定 README 截取长度（默认 14000）
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SITE = process.env.INDIEMAKER_SITE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = path.join(SITE, "data/github-dossier-cache");
const argv = process.argv.slice(2);

// --limit=N
let limit = 14000;
const limitArg = argv.find((a) => a.startsWith("--limit="));
if (limitArg) { limit = parseInt(limitArg.split("=")[1], 10) || 14000; }
const slugs = argv.filter((a) => !a.startsWith("--"));
const slugArg = slugs[0];

if (!slugArg) {
  const files = (await readdir(CACHE)).filter((f) => f.endsWith(".json")).sort();
  console.log(files.map((f) => f.replace(/\.json$/, "")).join("\n"));
  process.exit(0);
}

// 建立小写文件名 -> 真实文件名映射（缓存文件大小写与 key 不完全一致）
const allFiles = (await readdir(CACHE)).filter((f) => f.endsWith(".json"));
const lowerMap = {};
for (const f of allFiles) lowerMap[f.toLowerCase()] = f;

function resolveSlug(s) {
  // 支持传入 key（owner/repo）或 slug（owner-repo），统一转成文件名 slug
  const base = s.replace(/\.json$/, "").replace(/\//g, "-");
  if (lowerMap[`${base}.json`.toLowerCase()]) {
    return lowerMap[`${base}.json`.toLowerCase()].replace(/\.json$/, "");
  }
  return base; // 交给 readFile 报错
}

// README：去掉 badge / 图片 / HTML 噪声，保留标题 + 正文段落，限长
function cleanReadme(md) {
  const out = [];
  let buf = [];
  const flush = () => { const s = buf.join(" ").replace(/\s+/g, " ").trim(); if (s.length > 40) out.push(s); buf = []; };
  for (const ln of (md || "").split("\n")) {
    const t = ln.trim();
    if (/^#{1,4}\s/.test(t)) { flush(); out.push(`\n### ${t.replace(/^#+\s*/, "")}`); continue; }
    if (!t || /^(\[!\[|!\[|<img|<p|<a\b|<sub|<div|<\/|>)/i.test(t)) { flush(); continue; }
    if (/^\|.*\|$/.test(t)) continue; // 表格
    buf.push(t.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*_~]/g, ""));
  }
  flush();
  return out.join("\n").slice(0, limit);
}

const c = (n) => (n || 0).toLocaleString();

for (let idx = 0; idx < slugs.length; idx++) {
  const slug = resolveSlug(slugs[idx]);
  let raw;
  try {
    raw = JSON.parse(await readFile(path.join(CACHE, `${slug}.json`), "utf8"));
  } catch (e) {
    console.log(`\n########## [${idx + 1}/${slugs.length}] ${slugs[idx]} —— 缓存未找到：${slug}.json ##########\n`);
    continue;
  }
  const { meta, contributors, root, readme } = raw;
  console.log(`\n########## [${idx + 1}/${slugs.length}] 素材包 ##########`);
  console.log(`KEY: ${meta.full_name || slugs[idx]}`);
  console.log(`# ${meta.full_name}`);
  console.log(`DESC: ${meta.description || "(none)"}`);
  console.log(`META: ${meta.language || "?"} | ${meta.license?.spdx_id || "no-license"} | ★${c(meta.stargazers_count)} | fork ${c(meta.forks_count)} | issues ${c(meta.open_issues_count)} | created ${(meta.created_at||"").slice(0,10)} | pushed ${(meta.pushed_at||"").slice(0,10)}`);
  console.log(`OWNER: ${meta.owner?.login} (${meta.owner?.type}) ${meta.owner?.html_url || ""} | homepage ${meta.homepage || "-"}`);
  console.log(`TOPICS: ${(meta.topics || []).join(", ")}`);
  console.log(`\nCONTRIBUTORS (top 12):`);
  for (const x of (contributors || []).slice(0, 12)) console.log(`  ${x.login}: ${c(x.contributions)}`);
  console.log(`\nROOT: ${(root || []).map((x) => x.name + (x.type === "dir" ? "/" : "")).join("  ")}`);
  console.log(`\n===== README (cleaned, ≤${limit} chars) =====`);
  console.log(cleanReadme(readme));
}
