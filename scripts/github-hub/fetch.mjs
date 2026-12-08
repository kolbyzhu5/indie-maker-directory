// fetch.mjs — 开源专区采集器：GitHub Trending 三榜 + REST 元数据 + 科技资讯线索
//
// 产出 <站点>/data/github-raw/<YYYY-MM-DD>.json，字段遵循 ../../../references/schema.md
// （站点内副本：scripts/github-hub/schema.md）中的 Item 形状，缺字段写 null，绝不编造。
//
// 用法：node scripts/github-hub/fetch.mjs
// 环境变量：INDIEMAKER_SITE、GITHUB_TOKEN（可选，用于 REST 补元数据）、GH_HUB_TIMEOUT_MS
//
// 设计约束：
//   · 单源 15s 超时 + 2 次重试；任一源失败只记录，不阻断其余源
//   · 全天幂等：同一天重跑，指纹没变就不重写文件（CI 每 3 小时跑一次，避免无谓 commit）
//   · 只索引仓库名 / 简介 / 星数 / 排名，不镜像源码；遵守 API 限流，缓存到当日快照

import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const SITE = process.env.INDIEMAKER_SITE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DATA = path.join(SITE, "data");
const RAW = path.join(DATA, "github-raw");
const TIMEOUT = Number(process.env.GH_HUB_TIMEOUT_MS || 15000);
const TOKEN = process.env.GITHUB_TOKEN || "";

const txt = (s) => s == null ? null : String(s)
  .replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/\s+/g, " ").trim() || null;
const num = (s) => s == null ? null : Number(String(s).replace(/[^\d]/g, "")) || null;
const sha = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);

function isoWeek(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d - first) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

async function get(url, { headers = {}, attempts = 2 } = {}) {
  let last;
  for (let i = 0; i <= attempts; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
    try {
      const r = await fetch(url, {
        signal: ctrl.signal,
        redirect: "follow",
        headers: {
          "user-agent": "IndieMaker-GitHub-Hub/1.0 (+https://indiemaker.cn/github/)",
          accept: "text/html,application/json,application/rss+xml,application/xml;q=0.9,*/*;q=0.8",
          ...headers
        }
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) {
      last = e;
      if (i < attempts) await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    } finally { clearTimeout(timer); }
  }
  throw new Error(`${last?.message || last}${last?.cause?.message ? ` (${last.cause.message})` : ""}`);
}

// ── L1 GitHub Trending（daily / weekly / monthly，无需 token）────────────
function parseTrending(html, period, week) {
  return html.split(/<article class="Box-row/).slice(1).map((b, idx) => {
    const repo = (b.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)"[^>]*>/) || [])[1];
    if (!repo) return null;
    const starsHtml = (b.match(/<a[^>]*href="\/[^"]+\/stargazers"[^>]*>[\s\S]*?<\/a>/) || [])[0] || "";
    return {
      rank: idx + 1,
      repo,
      url: `https://github.com/${repo}`,
      period,
      stars: num(starsHtml.match(/([\d,]{2,})\s*<\/a>/)?.[1]) ?? num(txt(starsHtml)),
      gain: num((b.match(/([\d,]+)\s+stars?\s+(?:today|this week|this month)/) || [])[1]),
      oneLiner: txt((b.match(/<p class="col-9[^"]*"[^>]*>([\s\S]*?)<\/p>/) || [])[1]),
      language: txt((b.match(/itemprop="programmingLanguage">([^<]*)</) || [])[1]),
      launch: null, model: null, demoPrompt: null, scenarios: [], theme: null, week
    };
  }).filter(Boolean);
}

// ── L2 GitHub REST API（有 token 才放宽额度）────────────────────────────
async function enrich(items) {
  // 限额（GitHub Docs: rate-limits-for-the-rest-api）：
  //   GITHUB_TOKEN in Actions = 1000 次/时/仓库；PAT = 5000 次/时；匿名 = 60 次/时。
  // 三榜去重后约 41 个仓库；48 上限可全覆盖，约 10 轮/天 = 410 次/天（≈17 次/时），
  // 远低于 1000/h，也低于「单端点 900 points/min」的次级限额（串行 GET，每次 1 point）。
  const cap = TOKEN ? 48 : 8; // 无 token 时保守到 8 个/轮，8 轮/天也不越 60/h
  const targets = [...new Map(items.map((i) => [i.repo, i])).values()].slice(0, cap);
  let ok = 0;
  for (const it of targets) {
    try {
      const body = await get(`https://api.github.com/repos/${it.repo}`, {
        headers: TOKEN ? { authorization: `Bearer ${TOKEN}`, "x-github-api-version": "2022-11-28" } : {},
        attempts: 1
      });
      const j = JSON.parse(body);
      if (j.full_name) {
        if (Number.isFinite(j.stargazers_count)) it.stars = j.stargazers_count;
        if (j.description) it.oneLiner = j.description;
        if (j.language) it.language = j.language;
        // topics 只做线索，不写入主榜字段（字典没有 topics）
        ok++;
      }
    } catch { /* 单库失败不影响其余库 */ }
  }
  return ok;
}

// ── L3 科技资讯线索：只写线索，不进主榜排名 ─────────────────────────────
const L3 = [
  {
    id: "hackernews", label: "Hacker News (Algolia)",
    url: "https://hn.algolia.com/api/v1/search_by_date?query=github&tags=story&hitsPerPage=20",
    parse: (s) => (JSON.parse(s).hits || []).map((h) => ({
      title: h.title || h.story_title, url: h.url || h.story_url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      publishedAt: h.created_at || null
    })).filter((x) => x.title)
  },
  {
    id: "github-blog", label: "GitHub Blog RSS", url: "https://github.blog/feed/",
    parse: (s) => [...s.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 12).map((m) => ({
      title: txt(m[1].match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/)?.[1]),
      url: txt(m[1].match(/<link>([\s\S]*?)<\/link>/)?.[1]),
      publishedAt: txt(m[1].match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1])
    })).filter((x) => x.title && x.url)
  },
  {
    id: "hackernews-ai", label: "Hacker News · AI stories",
    url: "https://hn.algolia.com/api/v1/search_by_date?query=AI%20agent&tags=story&hitsPerPage=20",
    parse: (s) => (JSON.parse(s).hits || []).map((h) => ({
      title: h.title || h.story_title, url: h.url || h.story_url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      publishedAt: h.created_at || null
    })).filter((x) => x.title)
  }
];

async function main() {
  await mkdir(RAW, { recursive: true });
  const today = new Date().toISOString().slice(0, 10);
  const week = isoWeek(today);
  const sources = [];
  const items = [];

  for (const p of ["daily", "weekly", "monthly"]) {
    try {
      const html = await get(`https://github.com/trending?since=${p}`, { attempts: 3 });
      const got = parseTrending(html, p, week);
      items.push(...got);
      sources.push({ id: `trending-${p}`, ok: true, count: got.length });
    } catch (e) { sources.push({ id: `trending-${p}`, ok: false, error: String(e.message || e) }); }
    await new Promise((r) => setTimeout(r, 350)); // 三次请求错开，避开 GitHub 边缘限流
  }
  const enriched = items.length ? await enrich(items) : 0;

  const leads = [];
  for (const s of L3) {
    try {
      const body = await get(s.url, { attempts: 1 });
      const got = s.parse(body).slice(0, 20).map((x) => ({ ...x, source: s.label }));
      leads.push(...got);
      sources.push({ id: s.id, ok: true, count: got.length });
    } catch (e) { sources.push({ id: s.id, ok: false, error: String(e.message || e) }); }
  }

  if (!items.length) {
    console.log("[fetch] Trending 三榜全部失败，保留上一次数据，不写快照");
    const prev = (await readdir(RAW)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().at(-1);
    console.log(prev ? `[fetch] 上一次快照：${prev}` : "[fetch] 无历史快照");
    return;
  }

  const snap = {
    schema: "github-trending/v1",
    date: today, week,
    generatedAt: new Date().toISOString(),
    sources,
    meta: { enriched, leads: leads.length, token: Boolean(TOKEN) },
    items,
    leads
  };
  // 指纹只取「榜单结构」：repo / 周期 / 名次 / 新增星 / 语言。
  // REST 补的 stars 与简介每次可能微变、资讯线索随时在变，都不该触发整站重渲染。
  snap.fingerprint = sha(JSON.stringify(snap.items.map((i) => [i.repo, i.period, i.rank, i.gain, i.language])));

  const dest = path.join(RAW, `${today}.json`);
  try {
    const old = JSON.parse(await readFile(dest, "utf8"));
    if (old.fingerprint === snap.fingerprint) {
      console.log(`[fetch] 指纹未变 ${snap.fingerprint}，跳过写入 ${today}.json`);
      return;
    }
  } catch { /* 当天还没有快照 */ }
  await writeFile(dest, JSON.stringify(snap, null, 2) + "\n", "utf8");
  console.log(`[fetch] 写出 ${dest}`);
  console.log(`  Trending ${items.length} 条（daily/weekly/monthly）· REST 补元数据 ${enriched} 个 · 资讯线索 ${leads.length} 条`);
  console.log(`  源状态 ${sources.map((s) => `${s.id}:${s.ok ? "ok" : "fail"}`).join(" ")} · 指纹 ${snap.fingerprint}`);
}

main().catch((e) => { console.error("[fetch] 失败：", e); process.exitCode = 1; });
