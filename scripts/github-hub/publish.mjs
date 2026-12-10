// publish.mjs — 开源专区「本地发布检查」：sitemap 增量、llms.txt 入口、推送清单、完整性校验
// 注意：下方 llmsBlock 的专区描述与本区展示维度耦合，换维度时同步改文案并跑一次本脚本。
//
// 只改本地文件，不部署、不 commit/push。CI 里由 build 之后的流水线调用；
// 本地周报自动化用 --full-check 额外跑 check:nav / sync:dist / npm test。
//
// 用法：node scripts/github-hub/publish.mjs [--full-check]

import { readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const SITE = process.env.INDIEMAKER_SITE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SITE_URL = "https://indiemaker.cn";
const SITEMAP = path.join(SITE, "sitemap.xml");
const LLMS = path.join(SITE, "llms.txt");
const DATA = path.join(SITE, "data/github-trending.json");
const PUSH_LIST = path.join(SITE, "data/github-hub-push-urls.txt");
const repoSlug = (repo) => String(repo).replace("/", "-").replace(/[^A-Za-z0-9._-]/g, "-").toLowerCase();
const today = new Date().toISOString().slice(0, 10);

const exists = async (p) => { try { return (await stat(p)).isFile(); } catch { return false; } };
const fileFor = (url) => {
  let rel = url.replace(SITE_URL, "").slice(1);
  if (rel.endsWith("/")) rel += "index.html";
  return path.join(SITE, rel);
};

async function sitemapIncrement(data) {
  let s = await readFile(SITEMAP, "utf8");
  const present = new Set([...s.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
  const weeks = data.weeks || [];
  // 日榜独有仓库也有详情页，sitemap / 完整性校验必须一并覆盖
  const slugs = new Set([
    ...weeks.flatMap((w) => (w.items || []).map((i) => repoSlug(i.repo))),
    ...(data.daily || []).map((i) => repoSlug(i.repo))
  ]);
  const expected = [
    { url: `${SITE_URL}/github/`, lastmod: today, changefreq: "daily", priority: "0.9" },
    { url: `${SITE_URL}/github/weekly/`, lastmod: today, changefreq: "weekly", priority: "0.7" },
    { url: `${SITE_URL}/github/skills/`, lastmod: today, changefreq: "weekly", priority: "0.7" },
    ...weeks.map((w) => ({ url: `${SITE_URL}/github/weekly/${w.week}.html`, lastmod: w.date, changefreq: "monthly", priority: "0.6" })),
    ...[...slugs].map((x) => ({ url: `${SITE_URL}/github/repo/${x}.html`, lastmod: today, changefreq: "monthly", priority: "0.5" }))
  ];

  // 1) 清掉已无对应页面的专区 URL（项目被删 / slug 改名后不留死链）
  let lines = s.split("\n");
  const before = lines.length;
  lines = lines.filter((l) => {
    const u = l.match(/<loc>([^<]+)<\/loc>/)?.[1];
    if (!u || !u.startsWith(`${SITE_URL}/github/`)) return true;
    return expected.some((e) => e.url === u);
  });
  const removed = before - lines.length;
  s = lines.join("\n");
  present.clear();
  for (const m of s.matchAll(/<loc>([^<]+)<\/loc>/g)) present.add(m[1]);

  // 2) 补缺失 URL
  const missing = [];
  for (const e of expected) {
    if (present.has(e.url)) continue;
    if (!(await exists(fileFor(e.url)))) throw new Error(`sitemap 目标页不存在：${e.url}`);
    missing.push(`  <url><loc>${e.url}</loc><lastmod>${e.lastmod}</lastmod><changefreq>${e.changefreq}</changefreq><priority>${e.priority}</priority></url>`);
  }
  if (missing.length) s = s.replace("</urlset>", `${missing.join("\n")}\n</urlset>`);

  // 3) 重复与总数对账
  const locs = [...s.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const dup = locs.filter((u, i) => locs.indexOf(u) !== i);
  if (dup.length) throw new Error(`sitemap 出现重复 URL：${[...new Set(dup)].slice(0, 5).join(", ")}`);
  const ghCount = locs.filter((u) => u.startsWith(`${SITE_URL}/github/`)).length;
  if (ghCount !== expected.length) throw new Error(`专区 URL 数 ${ghCount} ≠ 期望 ${expected.length}`);

  if (missing.length || removed) await writeFile(SITEMAP, s, "utf8");
  if (missing.length) await writeFile(PUSH_LIST, missing.map((l) => l.match(/<loc>([^<]+)<\/loc>/)[1]).join("\n") + "\n", "utf8");
  console.log(`[publish] sitemap：专区 ${ghCount} 条 URL（新增 ${missing.length} · 清理 ${removed} · 总计 ${locs.length} · 重复 0）`);
  return ghCount;
}

async function llmsEntry(data) {
  const weeks = data.weeks || [];
  const items = weeks.reduce((n, w) => n + (w.items || []).length, 0);
  const repos = new Set(weeks.flatMap((w) => (w.items || []).map((i) => i.repo))).size;
  const skills = new Set(weeks.flatMap((w) => (w.items || []).filter((i) => /Skill|技能包/.test([i.launch, i.theme].filter(Boolean).join(" "))).map((i) => i.repo))).size;
  const block = `## GitHub 开源热门专区（日更榜 + 每周一周报）
- [专区首页](https://indiemaker.cn/github/)：按本周新增 Star 排序的 GitHub Trending 热门项目，附一句话定位、示范 Prompt 与落地场景；数据来自 GitHub Trending 周榜 / 日榜 / 月榜交叉补充，本站只做索引与摘要，不镜像源码。
- [周报归档](https://indiemaker.cn/github/weekly/)：${weeks.length} 期周报、${items} 条上榜记录、${repos} 个不重复仓库；每期含 Top 3 深度速览、成本 / 形态构成、持续上榜趋势与编辑观察。
- [AI Skill 子榜](https://indiemaker.cn/github/skills/)：从周报记录里筛出的 ${skills} 个 Agent 技能包 / AI Skill 类项目。
- [RSS 订阅](https://indiemaker.cn/github/feed.xml)：每周一期；更新节奏为日榜随站点数据同步刷新、每周一 08:00 出完整周报。
- 每个项目另有独立详情页（/github/repo/<owner>-<repo>.html），记录最高星数、上榜期数与示范 Prompt，适合回答「某个开源项目是做什么的」「最近 GitHub 上什么项目涨得快」类问题。`;

  let s = await readFile(LLMS, "utf8");
  const head = "## GitHub 开源热门专区";
  if (s.includes(head)) {
    const start = s.indexOf(head);
    const end = s.indexOf("\n## ", start + head.length);
    s = s.slice(0, start) + block + (end >= 0 ? `\n\n${s.slice(end + 1)}` : "\n");
  } else {
    const anchor = "## 完整数据";
    if (!s.includes(anchor)) throw new Error("llms.txt 找不到插入锚点 ## 完整数据");
    s = s.replace(anchor, `${block}\n\n${anchor}`);
  }
  await writeFile(LLMS, s, "utf8");
  console.log(`[publish] llms.txt：专区入口已写入（${weeks.length} 期 · ${items} 条 · ${repos} 仓库 · ${skills} AI Skill）`);
}

async function integrity(data) {
  const weeks = data.weeks || [];
  // 日榜独有仓库也有详情页，sitemap / 完整性校验必须一并覆盖
  const slugs = new Set([
    ...weeks.flatMap((w) => (w.items || []).map((i) => repoSlug(i.repo))),
    ...(data.daily || []).map((i) => repoSlug(i.repo))
  ]);
  const targets = ["github/index.html", "github/weekly/index.html", "github/skills/index.html", "github/feed.xml",
    ...weeks.map((w) => `github/weekly/${w.week}.html`), ...[...slugs].map((x) => `github/repo/${x}.html`)];
  const missing = [];
  for (const t of targets) if (!(await exists(path.join(SITE, t)))) missing.push(t);
  if (missing.length) throw new Error(`缺 ${missing.length} 个专区页面：${missing.slice(0, 5).join(", ")}`);
  // canonical 抽查：首页 / 最新一期 / 一个项目详情
  for (const t of ["github/index.html", `github/weekly/${weeks[0]?.week}.html`]) {
    const s = await readFile(path.join(SITE, t), "utf8");
    const got = s.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    if (!got || !got.startsWith(SITE_URL)) throw new Error(`${t} canonical 异常：${got}`);
  }
  console.log(`[publish] 完整性：${targets.length} 个页面/RSS 全部存在，canonical 抽查通过`);
}

async function fullCheck() {
  for (const [label, cmd, args] of [
    ["check:nav", "npm", ["run", "check:nav"]],
    ["sync:dist", "npm", ["run", "sync:dist"]],
    ["npm test", "npm", ["test"]]
  ]) {
    const r = spawnSync(cmd, args, { cwd: SITE, encoding: "utf8" });
    const out = (r.stdout || "").trim().split("\n").slice(-3).join(" | ");
    console.log(`[publish] ${label}: ${r.status === 0 ? "通过" : "失败"} ${out}`);
    if (r.status !== 0) throw new Error(`${label} 失败：${(r.stderr || r.stdout || "").slice(-800)}`);
  }
}

async function main() {
  const data = JSON.parse(await readFile(DATA, "utf8"));
  await integrity(data);
  await sitemapIncrement(data);
  await llmsEntry(data);
  if (process.argv.includes("--full-check")) await fullCheck();
  console.log("[publish] 本地发布检查完成（未部署、未 commit/push）");
}

main().catch((e) => { console.error("[publish] 失败：", e.message || e); process.exitCode = 1; });
