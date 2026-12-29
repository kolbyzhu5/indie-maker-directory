// submit-review.mjs — 审核通过后写入人工收录源（GitHub Actions 调用）
//
// 只做一件事：把审核队列里的结构化字段，安全地追加进 data/custom-projects.json。
// 上架本身仍由已有链路完成：sync-data.mjs 合并 → build.mjs 重建 → CI 部署。
// 这里不做任何语义改写，也不碰上游 4 个 README 的内容。
//
// 用法：
//   ISSUE_BODY="$(cat issue.md)" node scripts/submit-review.mjs --write
//   不带 --write 时只做预检并输出 JSON，不改文件（本地测试用）

import { readFile, writeFile, appendFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assessRisk, normalizeUrl, parseIssueBody, siteKey } from "../submit-fields.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CUSTOM = path.join(ROOT, "data", "custom-projects.json");
const PROJECTS = path.join(ROOT, "data", "projects.json");

// 与 sync-data.mjs 的 beijingDate 同口径
export function beijingDate(now = Date.now()) {
  return new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export function collectKnownUrls(projects, custom) {
  const urls = new Set();
  for (const p of [...(projects || []), ...(custom || [])]) {
    const key = normalizeUrl(p?.url);
    if (key) urls.add(key);
  }
  return urls;
}

export function collectKnownSites(projects, custom) {
  const sites = new Set();
  for (const p of [...(projects || []), ...(custom || [])]) {
    const key = siteKey(p?.url);
    if (key) sites.add(key);
  }
  return sites;
}

// 纯函数：给定 Issue 正文与两份已收录清单，决定能不能写入、写入什么。
// 收录风控 v1：同主域名已收录 → duplicate-site；命中风控规则且没有 force-approve 标签 → risk。
export function reviewSubmission(body, { projects = [], custom = [], today = beijingDate(), labels = [] } = {}) {
  const parsed = parseIssueBody(body);
  if (!parsed.ok) return { ok: false, reason: parsed.error };
  const key = normalizeUrl(parsed.value.url);
  if (!key) return { ok: false, reason: "url" };
  if (collectKnownUrls(projects, custom).has(key)) return { ok: false, reason: "duplicate" };
  const forced = labels.includes("force-approve");
  if (!forced && collectKnownSites(projects, custom).has(siteKey(parsed.value.url))) return { ok: false, reason: "duplicate-site" };
  const risk = assessRisk(parsed.value);
  if (!forced && risk.length) return { ok: false, reason: "risk", risk };
  const v = parsed.value;
  return {
    ok: true,
    entry: {
      name: v.name, url: v.url, description: v.description,
      maker: v.maker, city: "", status: "online",
      categories: v.categories, addedAt: today
    }
  };
}

async function main() {
  const body = process.env.ISSUE_BODY || "";
  const [projectData, customData] = await Promise.all([
    JSON.parse(await readFile(PROJECTS, "utf8")),
    JSON.parse(await readFile(CUSTOM, "utf8"))
  ]);
  let labels = [];
  try { labels = JSON.parse(process.env.ISSUE_LABELS || "[]"); } catch { labels = []; }
  const result = reviewSubmission(body, { projects: projectData.projects, custom: customData.projects, labels });
  console.log(JSON.stringify(result));

  // 把结论交给 workflow 的后续步骤（回帖内容、是否 commit）
  if (process.env.GITHUB_OUTPUT) {
    const lines = [`ok=${result.ok}`, `reason=${result.ok ? "approved" : result.reason}`, `risk=${(result.risk || []).join(",")}`];
    if (result.ok) lines.push(`name=${result.entry.name.replace(/[\r\n]/gu, " ")}`);
    await appendFile(process.env.GITHUB_OUTPUT, lines.join("\n") + "\n", "utf8");
  }
  // 审核校验未通过要与读写失败区分，工作流仅将前者视为待人工复核。
  if (!result.ok) { process.exitCode = 2; return; }
  if (!process.argv.includes("--write")) { console.log("[review] 预检通过，未写文件（加 --write 生效）"); return; }

  const next = { ...customData, projects: [...customData.projects, result.entry] };
  await writeFile(CUSTOM, JSON.stringify(next, null, 2) + "\n", "utf8");
  console.log(`[review] 已追加 ${result.entry.name} → custom-projects.json（共 ${next.projects.length} 条）`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error("[review] 失败：", e); process.exitCode = 1; });
}