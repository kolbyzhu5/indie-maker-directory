// build-dossiers.mjs — 为 /github/ 全部仓库批量生成深度解剖档案
//
// 数据源：GitHub REST API（repo / contributors / contents / README）
// 产物：data/github-dossiers.json
// 原则：
//   1. 所有内容来自真实 GitHub 数据，不虚构；抓不到的字段明确写「未在仓库公开信息中找到」。
//   2. 已有手工档案（如 stablyai/orca）绝不覆盖——用 --keep-existing（默认开启）。
//   3. 单仓库失败不中断整批，记录到 stderr，其余照常产出。
//   4. 带本地缓存 data/github-dossier-cache/<slug>.json，重跑只补缺、不重复烧 API。
//   5. 用 gh auth token（调用方环境的 keyring），无硬编码密钥。
//
// 用法：
//   gh auth login 后：node scripts/github-hub/build-dossiers.mjs
//   强制刷新某仓库：node scripts/github-hub/build-dossiers.mjs --refresh=owner-repo
//   仅重建档案不重新抓取：node scripts/github-hub/build-dossiers.mjs --from-cache

import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SITE = process.env.INDIEMAKER_SITE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DATA = path.join(SITE, "data");
const CACHE = path.join(DATA, "github-dossier-cache");
const OUT = path.join(DATA, "github-dossiers.json");
const argv = process.argv.slice(2);
const fromCache = argv.includes("--from-cache");
const rebuild = argv.includes("--rebuild"); // 用缓存重造所有「生成档案」，仍保留手工档案
const refresh = argv.find((a) => a.startsWith("--refresh="))?.split("=")[1] || "";
const only = argv.find((a) => a.startsWith("--only="))?.split("=")[1] || "";
const dryRun = argv.includes("--dry-run");

// ── 仓库清单：与 render.mjs 完全一致的口径 ─────────────────────
const trending = JSON.parse(await readFile(path.join(DATA, "github-trending.json"), "utf8"));
const repoSet = new Set();
for (const w of trending.weeks || []) for (const i of w.items || []) if (i.repo) repoSet.add(i.repo);
for (const i of trending.daily || []) if (i.repo) repoSet.add(i.repo);
let repos = [...repoSet].sort();

// 手工档案：只读保留，绝不覆盖
let existing = {};
try { existing = JSON.parse(await readFile(OUT, "utf8")); } catch {}

// 已有的「周报中文定位」可补进 verdict
let zh = {};
try { zh = JSON.parse(await readFile(path.join(DATA, "github-zh.json"), "utf8")); } catch {}

// ── GitHub REST 客户端（走 gh 的 token）────────────────────────
const token = (spawnSync("gh", ["auth", "token"], { encoding: "utf8" }).stdout || "").trim();
if (!token && !fromCache) { console.error("需要 gh auth token，先跑 gh auth login"); process.exit(1); }
const API = "https://api.github.com";
async function api(url) {
  const r = await fetch(`${API}${url}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "indiemaker-dossier-builder",
    },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`API ${r.status} ${url}: ${(await r.text()).slice(0, 120)}`);
  return r.json();
}

const slugOf = (repo) => repo.replace("/", "-").replace(/[^A-Za-z0-9._-]/g, "-").toLowerCase();
const esc = (s) => String(s ?? "");
if (only) repos = repos.filter((r) => r === only || slugOf(r) === only);

// ── README 智能分段：抽标题、安装、用法、特性 ──────────────────
// 目标是把一份 README 变成「做什么 / 怎么用 / 目录结构」三个可信板块。
function parseReadme(md) {
  const lines = md.split("\n");
  const headings = [];
  const sections = new Map();
  let cur = null;
  for (const ln of lines) {
    const m = ln.match(/^(#{1,4})\s+(.+?)\s*#*$/);
    if (m) {
      cur = m[2].replace(/<[^>]+>/g, "").trim();
      headings.push(cur);
      sections.set(cur, []);
    } else if (cur) {
      sections.get(cur).push(ln);
    }
  }
  const strip = (s) => String(s).replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/`([^`]+)`/g, "$1").replace(/[*_~>]/g, "").replace(/\s+/g, " ").trim();
  const text = (sections) => strip((sections || []).filter(Boolean).join(" "));
  const find = (keys) => {
    for (const k of keys) {
      const hit = [...sections.keys()].find((h) => h.toLowerCase().includes(k));
      if (hit) return text(sections.get(hit));
    }
    return "";
  };
  // 兜底：README 没有标准标题时，从全文里找含关键词的连续段落
  const keywordFallback = (keys) => {
    const hits = lines.filter((l) => keys.some((k) => new RegExp(k, "i").test(l)) && l.trim().length > 20 && !/^\s*(#{1,6}\s|<|\[!\[)/.test(l));
    return strip(hits.slice(0, 3).join(" ")).slice(0, 700);
  };
  // 简介：最靠前的非空段落（跳过标题 / badge / 纯图片 / HTML 标签行）
  const introLines = lines.filter((l) => l.trim() && !/^\s*(#{1,6}\s|\[!\[|<img|!\[|<p|<a\b|<sub|<h[1-6]|\[.*\]\()/i.test(l));
  // 清洗残留 markdown：链接语法 [text](url) → text，行内代码 / 强调符号去掉
  const clean = (s) => String(s)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[*_~>]/g, "")
    .replace(/\s+/g, " ").trim();
  const intro = clean(introLines.slice(0, 4).join(" "));
  return {
    headings,
    intro: intro.slice(0, 600),
    install: (find(["install", "installation", "getting started", "quick start", "setup", "安装", "快速开始"]) || keywordFallback(["install", "installation", "build from source", "getting started", "安装", "编译", "下载"])).slice(0, 900),
    usage: (find(["usage", "how to", "example", "quickstart", "tutorial", "使用", "用法", "示例"]) || keywordFallback(["usage", "how to use", "run ", "example", "usage:"])).slice(0, 900),
    features: (find(["feature", "what", "about", "capabilit", "功能", "特性", "特点"]) || "").slice(0, 900),
    contributing: find(["contribut", "develop", "开发", "贡献"]).slice(0, 700),
  };
}

// ── 目录树讲解：按常见目录名给出可信职责描述 ───────────────────
const DIR_HINT = {
  src: "主源代码", lib: "核心库代码", app: "应用入口", packages: "多包工作区（monorepo 子包）",
  cli: "命令行入口", server: "服务端", client: "客户端", web: "网页前端", mobile: "移动端",
  docs: "文档", examples: "示例代码", tests: "测试", test: "测试", scripts: "构建 / 运维脚本",
  skills: "Agent 技能定义", plugins: "插件", config: "配置", components: "UI 组件",
  api: "API 层", core: "核心逻辑", public: "静态资源", assets: "素材资源",
  data: "数据文件", resources: "打包资源", ".github": "GitHub 工作流与模板",
};
function describeTree(items) {
  return items.slice(0, 22).map((it) => {
    const name = it.name;
    const hint = DIR_HINT[name] || (it.type === "file" ? "配置文件" : "源码 / 资源目录");
    return `${name}${it.type === "dir" ? "/" : ""}  — ${hint}`;
  });
}

// ── 抓取单仓库全部原始数据 ─────────────────────────────────────
async function fetchRaw(repo) {
  const [meta, contributors, root] = await Promise.all([
    api(`/repos/${repo}`),
    api(`/repos/${repo}/contributors?per_page=20`),
    api(`/repos/${repo}/contents/`),
  ]);
  if (!meta) return null;
  // README：用 contents API 拿到的 download_url，直接 fetch raw（避免 base64 截断）
  let readme = "";
  const readmeEntry = (root || []).find((f) => /^readme/i.test(f.name));
  if (readmeEntry?.download_url) {
    try { readme = (await (await fetch(readmeEntry.download_url)).text()).slice(0, 40000); } catch {}
  }
  return { meta, contributors: Array.isArray(contributors) ? contributors : [], root: Array.isArray(root) ? root : [], readme };
}

// ── 把原始数据渲染成档案（与 render.mjs 的 section.type 对齐）───
function buildDossier(repo, raw, zhEntry) {
  const { meta, contributors, root, readme } = raw;
  const rm = parseReadme(readme);
  const asOf = new Date().toISOString().slice(0, 10);
  const desc = (meta.description || "仓库未提供公开描述。").replace(/[。.]\s*$/, "");
  const humans = contributors.filter((c) => !/\[bot\]$/i.test(c.login));
  const top = humans.slice(0, 6);
  const slug = slugOf(repo);
  const name = repo.split("/")[1];
  const owner = meta.owner?.login || repo.split("/")[0];
  const zhPitch = zhEntry?.pitch || zhEntry?.oneLiner || "";

  const verdict = `${name} 是 ${owner} 开源的项目：${desc}${zhPitch ? `（中文定位：${zhPitch}）` : ""}。GitHub ${meta.stargazers_count?.toLocaleString() || 0} 星 / ${meta.forks_count?.toLocaleString() || 0} fork，${meta.language || "多语言"}，${meta.license?.spdx_id || "未标注协议"}。以下解剖基于仓库 README 与 GitHub 公开数据，截至 ${asOf}。`;

  const sections = [];

  // 1. 它到底是什么
  const introParas = [desc];
  if (rm.intro && rm.intro !== desc) introParas.push(`README 开篇：${rm.intro}`);
  if (rm.features) introParas.push(`官方列出的能力：${rm.features}`);
  if (!rm.intro && !rm.features) introParas.push("仓库 README 未提供更详细的介绍，可从下方目录结构和官方链接进一步了解。");
  sections.push({ type: "prose", title: "它到底是什么", paras: introParas });

  // 2. 产品档案
  sections.push({
    type: "facts", title: "产品档案",
    rows: [
      ["仓库", `${repo}${meta.license?.spdx_id ? `（${meta.license.spdx_id}）` : ""}`],
      ["主语言", meta.language || "未在仓库公开信息中找到"],
      ["作者 / 组织", `${owner}${meta.owner?.type === "Organization" ? "（组织）" : ""}`],
      ["官网", meta.homepage || "未填写"],
      ["创建时间", (meta.created_at || "").slice(0, 10) || "未知"],
      ["最近推送", (meta.pushed_at || "").slice(0, 10) || "未知"],
      ["Stars / Forks", `${(meta.stargazers_count || 0).toLocaleString()} / ${(meta.forks_count || 0).toLocaleString()}`],
      ["Open Issues", (meta.open_issues_count || 0).toLocaleString()],
      ["Topics", (meta.topics || []).slice(0, 8).join(" · ") || "未设置"],
      ["默认分支", meta.default_branch || "main"],
    ],
  });

  // 3. 作者 / 维护者
  if (top.length) {
    sections.push({
      type: "people", title: "谁在维护",
      note: `按 GitHub contributors API 的累计提交数排序（截至 ${asOf}），机器人账号已排除。提交数反映历史贡献，不等于当前活跃度。`,
      items: top.map((c) => ({
        name: c.login,
        role: `${c.contributions?.toLocaleString() || 0} 次提交`,
        note: c.login === owner ? "仓库所有者 / 组织账号" : "",
        url: c.html_url,
      })),
    });
  } else {
    sections.push({ type: "prose", title: "谁在维护", paras: ["GitHub contributors API 未返回贡献者数据（可能是新仓库或关闭了统计），可从贡献者页面查看最新情况。"] });
  }

  // 4. 能拿来干什么：从 headings 里挑功能项，退化为 README 简介
  const featureHeads = rm.headings.filter((h) => /feature|capabilit|what|about|功能|特性|特点|支持|use case/i.test(h)).slice(0, 8);
  const cards = featureHeads.length
    ? featureHeads.map((h) => ({ title: h, desc: `README「${h}」章节，详见官方仓库文档。` }))
    : rm.features ? [{ title: "核心能力", desc: rm.features.slice(0, 300) }] : [];
  if (cards.length) sections.push({ type: "cards", title: "能拿来干什么", items: cards });
  else sections.push({ type: "prose", title: "能拿来干什么", paras: [`README 未列出明确的功能清单。官方描述：${desc}`] });

  // 5. 怎么用起来
  const steps = [];
  if (rm.install) steps.push({ title: "安装 / 开始", desc: rm.install.slice(0, 500), code: "" });
  if (rm.usage) steps.push({ title: "基本用法", desc: rm.usage.slice(0, 500), code: "" });
  if (rm.contributing) steps.push({ title: "本地开发与贡献", desc: rm.contributing.slice(0, 400), code: "" });
  if (steps.length) sections.push({ type: "steps", title: "怎么用起来", intro: "以下内容摘自仓库 README 的安装 / 用法 / 开发章节，原始命令请以 README 为准。", items: steps });
  else sections.push({ type: "prose", title: "怎么用起来", paras: ["README 未提供清晰的安装与使用步骤，请直接查看官方仓库的 README。"] });

  // 6. 代码结构解剖
  const dirs = root.filter((x) => x.type === "dir");
  const files = root.filter((x) => x.type === "file");
  if (root.length) {
    sections.push({
      type: "code", title: "代码结构解剖",
      intro: `仓库根目录共 ${dirs.length} 个目录、${files.length} 个文件。下表按目录名给出职责提示（基于通用工程惯例，具体以源码为准）。`,
      tree: describeTree([...dirs, ...files]),
      modules: [],
      stack: [meta.language, meta.license?.spdx_id, ...(meta.topics || []).slice(0, 6)].filter(Boolean),
    });
  }

  // 7. README 解剖
  const readmeParas = [
    `README 共 ${readme.split("\n").length} 行，包含 ${rm.headings.length} 个标题章节。`,
    rm.headings.length ? `章节结构：${rm.headings.slice(0, 12).join(" → ")}${rm.headings.length > 12 ? " → …" : ""}。` : "README 未使用标准 Markdown 标题分段。",
  ];
  if (rm.intro) readmeParas.push(`开篇定位：${rm.intro.slice(0, 300)}`);
  sections.push({ type: "prose", title: "README 解剖", paras: readmeParas });

  // 8. 值不值得用（基于真实数据，不下虚构结论）
  const good = [];
  if ((meta.stargazers_count || 0) > 1000) good.push(`${meta.stargazers_count.toLocaleString()} 星，社区关注度较高`);
  if (meta.license?.spdx_id) good.push(`采用 ${meta.license.spdx_id} 协议，授权清晰`);
  if (top.length >= 3) good.push(`至少 ${top.length} 名贡献者参与，非单人项目`);
  if (meta.topics?.length) good.push(`覆盖 ${meta.topics.length} 个技术主题，定位明确`);
  if (!good.length) good.push("仓库公开信息有限，建议自行查看源码与 issue 判断");

  const watch = [];
  if ((meta.open_issues_count || 0) > 500) watch.push(`${meta.open_issues_count.toLocaleString()} 个 open issues，问题积压较多`);
  if (!meta.license) watch.push("仓库未标注开源协议，商用前需确认授权");
  if ((meta.stargazers_count || 0) < 100) watch.push("星数较少，项目仍在早期，稳定性需自行验证");
  if (top.length && top[0].contributions / (contributors.reduce((s, c) => s + c.contributions, 0) || 1) > 0.8) watch.push("贡献高度集中在单人，维护存在单点风险");
  if (!watch.length) watch.push("公开数据未见明显风险信号，仍建议实跑后再决策");

  sections.push({ type: "split", title: "值不值得用", good, watch });

  // 9. 关键链接
  sections.push({
    type: "links", title: "关键链接",
    items: [
      ["GitHub 仓库", meta.html_url || `https://github.com/${repo}`],
      ...(meta.homepage ? [["项目官网", meta.homepage]] : []),
      ["README 原文", `https://github.com/${repo}#readme`],
      ["贡献者", `https://github.com/${repo}/graphs/contributors`],
      ["Issues", `https://github.com/${repo}/issues`],
      ["Releases", `https://github.com/${repo}/releases`],
    ],
  });

  return { asOf, verdict, sections, _generated: true, _source: "github-api" };
}

// ── 主流程 ─────────────────────────────────────────────────────
await mkdir(CACHE, { recursive: true });
const result = { ...existing }; // 保留全部手工档案
let fetched = 0, cached = 0, skipped = 0, failed = 0;

for (const repo of repos) {
  const slug = slugOf(repo);
  // 手工档案（无 _generated 标记）永远保留；rebuild 模式下生成档案可被缓存重造
  if (existing[repo] && !(rebuild && existing[repo]._generated)) { skipped++; continue; }
  const cachePath = path.join(CACHE, `${slug}.json`);
  let raw = null;
  try {
    if (refresh === slug || !fromCache) {
      if (refresh !== slug) {
        try { raw = JSON.parse(await readFile(cachePath, "utf8")); cached++; } catch {}
      }
      if (!raw) { raw = await fetchRaw(repo); fetched++; if (raw) await writeFile(cachePath, JSON.stringify(raw)); }
    } else {
      raw = JSON.parse(await readFile(cachePath, "utf8")); cached++;
    }
    if (!raw) { console.error(`  ⚠ ${repo}: 仓库不存在或无权访问`); failed++; continue; }
    result[repo] = buildDossier(repo, raw, zh[slug] || zh[repo]);
  } catch (e) {
    console.error(`  ⚠ ${repo}: ${e.message}`); failed++;
  }
}

if (dryRun) {
  const preview = repos.map((r) => result[r]).filter(Boolean)[0];
  console.log("=== DRY RUN 预览 ===");
  console.log(JSON.stringify(preview, null, 2).slice(0, 6000));
} else {
  await writeFile(OUT, JSON.stringify(result, null, 2) + "\n", "utf8");
  console.log(`档案生成完成：共 ${Object.keys(result).length} 个（手工保留 ${skipped} · 新抓 ${fetched} · 用缓存 ${cached} · 失败 ${failed}）`);
  console.log(`产物：${OUT}`);
}
