// normalize.mjs — 历史周报回填 + 当日快照增量合并 → data/github-trending.json
// 用法：
//   node normalize.mjs --history   解析 WEEKLY_SOURCE 下全部 github-weekly-*.html（幂等）
//   node normalize.mjs             合并 data/github-raw/ 下最新快照为 daily[]
//   node normalize.mjs --week      由最近 7 天快照合成一期周报，追加到 weeks[]（每周一跑）
// 字段字典见 github-hub/schema.md；缺字段不编造。

import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// CI runner 上没有本机路径，也不能依赖本机 WorkBuddy/电脑开机：
// 站点根一律按脚本位置推导，需要覆盖时才用 INDIEMAKER_SITE。
const SITE = process.env.INDIEMAKER_SITE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// 人工精编周报可选放在仓库内 data/weekly-source/（入库后 CI 才能读到）。
// 目录不存在时 safeHistory() 保留 data/github-trending.json 里已有的周报，流水线照常自闭环。
const WEEKLY_SOURCE = process.env.WEEKLY_SOURCE || path.join(SITE, "data/weekly-source");
const DATA = path.join(SITE, "data");
const OUT = path.join(DATA, "github-trending.json");

const num = (s) => s == null ? null : Number(String(s).replace(/[^\d]/g, "")) || null;
const txt = (s) => s == null ? null : String(s).replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() || null;

function isoWeek(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d - first) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function bars(block) {
  return [...block.matchAll(/<div class="bar-label">([^<]*)<\/div>[\s\S]*?<div class="bar-val">(\d+)<\/div>/g)]
    .map((m) => ({ label: txt(m[1]), value: num(m[2]) }));
}

// 历史周报有 4 套模板（card / card topN / card border-* / repo-card），
// 字段名也从 chip-lang → c-lang → lang 演进。这里只按语义抓，缺字段留 null，绝不编造。
function parseCard(block, week) {
  const m = block.match(/<a[^>]*href="(https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)"[^>]*>/);
  if (!m) return null;
  const url = m[1];
  const starsBlock = (block.match(/<div class="stars">([\s\S]*?)<\/div>/) || block.match(/<span class="stars">([\s\S]*?)<\/span>/) || [])[1] || "";
  const chips = [...block.matchAll(/<span class="chip[^"]*"[^>]*>([^<]*)<\/span>/g)].map((x) => txt(x[1]));
  const chipBy = (re) => (block.match(re) || [])[1] ? txt(block.match(re)[1]) : null;
  const scenesM = block.match(/<div class="scenes">[\s\S]*?<ul>([\s\S]*?)<\/ul>/);
  const promptM = block.match(/<div class="prompt[^"]*">([\s\S]*?)<\/div>/);
  const prompt = promptM ? txt(promptM[1])?.replace(/^(?:示范\s*Prompt|Prompt)\s*[｜:：]?\s*/, "") : null;
  const periodM = block.match(/<span class="src src-(\w+)">/);
  const themeChip = chipBy(/<span class="chip[^"]*(?:c-theme|theme)[^"]*"[^>]*>([^<]*)<\/span>/);
  return {
    rank: num(block.match(/class="(?:rank|badge)[^"]*">(\d+)</)?.[1]),
    repo: url.split("/").slice(-2).join("/"),
    url,
    period: periodM?.[1] || "weekly",
    stars: num(starsBlock.match(/⭐\s*([\d,]+)/)?.[1]),
    gain: num(starsBlock.match(/\+([\d,]+)/)?.[1]),
    oneLiner: txt((block.match(/<(?:div|p) class="(?:pos|position|oneline)">([^<]*)<\/(?:div|p)>/) || [])[1]) || null,
    language: chipBy(/<span class="chip[^"]*(?:c-lang|lang)[^"]*"[^>]*>([^<]*)<\/span>/),
    launch: chipBy(/<span class="chip[^"]*(?:c-launch|chip-launch)[^"]*"[^>]*>([^<]*)<\/span>/) || chips.find((c) => c && /Skill|客户端|命令行|网页|数据集|插件/.test(c)) || null,
    model: chipBy(/<span class="chip[^"]*(?:c-model|chip-model|model-free)[^"]*"[^>]*>([^<]*)<\/span>/),
    demoPrompt: prompt || null,
    scenarios: scenesM ? [...scenesM[1].matchAll(/<li>([^<]*)<\/li>/g)].map((x) => txt(x[1])).filter(Boolean) : [],
    theme: themeChip,
    week
  };
}

function parseWeekly(html, dateStr) {
  const week = isoWeek(dateStr);
  const big = txt((html.match(/<div class="big">([^<]*)<\/div>/) || [])[1]);
  // 以块级卡片容器为切分点；窗口取到下一个容器前，避免抓到 Top3 速览区的重复链接
  const re = /<div class="(?:repo-card|card(?:\s[^"]*)?)">/g;
  const starts = [...html.matchAll(re)].map((m) => m.index);
  const cards = starts.map((s, i) => html.slice(s, starts[i + 1] ?? html.length));
  const items = cards.map((c) => parseCard(c, week)).filter(Boolean);
  const insightsM = html.match(/<div class="insight"><ul>([\s\S]*?)<\/ul>/);
  const langBlock = html.split('class="sec">🌐 语言分布')[1]?.split('class="sec">')[0] || "";
  const themeBlock = html.split('class="sec">📊 主题分布')[1]?.split('class="stat-box">')[0] || "";
  return {
    week, date: dateStr,
    range: txt(html.match(/<div class="meta">([^<]*)<\/div>/)?.[1]),
    theme: txt(html.match(/<div class="sub">([^<]*)<\/div>/)?.[1]),
    totalGain: num(big?.match(/合计 \+([\d,]+) 星/)?.[1]),
    count: items.length,
    items,
    insights: insightsM ? [...insightsM[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => txt(m[1])).filter(Boolean) : [],
    distributions: { theme: bars(themeBlock), language: bars(langBlock) }
  };
}

async function history() {
  let files;
  try { files = (await readdir(WEEKLY_SOURCE)).filter((f) => /^github-weekly-\d{4}-\d{2}-\d{2}\.html$/.test(f)).sort(); }
  catch (e) {
    const err = new Error(`读不到历史周报目录 ${WEEKLY_SOURCE}：${e.message}`);
    err.code = e.code || "UNKNOWN";
    throw err;
  }
  const weeks = [];
  for (const f of files) {
    const html = await readFile(path.join(WEEKLY_SOURCE, f), "utf8");
    const w = parseWeekly(html, f.match(/(\d{4}-\d{2}-\d{2})\.html$/)[1]);
    if (w.items.length) weeks.push(w);
  }
  weeks.sort((a, b) => b.date.localeCompare(a.date));
  return weeks;
}

// 历史周报目录在 CI runner 上不存在；此时保留既有 weeks，绝不清空。
async function safeHistory(current) {
  try { return await history(); }
  catch (e) {
    // 默认目录不存在是 CI 的常态（人工周报是可选增强），不用每 3 小时刷一条警告
    if (e.code === "ENOENT") console.log("  （可选）人工周报目录不存在，保留既有 weeks，专区照常自闭环");
    else console.log(`  ⚠ 历史周报目录不可用，保留既有 weeks：${e.message}`);
    return current.weeks || [];
  }
}

const addDays = (dateStr, n) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// 由最近 7 份日快照合成一期周报：只对已采集字段做聚合与统计，不生成主观评语。
async function weekly(out) {
  const RAW = path.join(DATA, "github-raw");
  let files = [];
  try { files = (await readdir(RAW)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(-7); } catch {}
  if (!files.length) throw new Error("没有日快照，无法合成周报");
  const snaps = [];
  for (const f of files) {
    try { snaps.push(JSON.parse(await readFile(path.join(RAW, f), "utf8"))); } catch {}
  }
  const all = snaps.flatMap((s) => s.items || []);
  const leads = snaps.flatMap((s) => s.leads || []);
  // 去重键 repo + period；同键保留 gain 最大、stars 最新的一条
  const byKey = new Map();
  for (const it of all) {
    const k = `${it.repo}|${it.period}`;
    const prev = byKey.get(k);
    if (!prev || (it.gain || 0) > (prev.gain || 0)) byKey.set(k, { ...it });
    else if ((it.stars || 0) > (prev.stars || 0)) byKey.set(k, { ...prev, stars: it.stars });
  }
  const ranked = [...byKey.values()].sort((a, b) => (b.gain || 0) - (a.gain || 0));
  // 周报口径优先用「周榜」新增星；同一仓库再按 repo 去重，避免一页出现两次。
  // 缺周榜记录时才回落日榜/月榜，并在洞察里如实说明。
  const periodRank = { weekly: 0, daily: 1, monthly: 2 };
  const byRepo = new Map();
  for (const it of [...ranked].sort((a, b) => (periodRank[a.period] ?? 3) - (periodRank[b.period] ?? 3) || (b.gain || 0) - (a.gain || 0))) {
    if (!byRepo.has(it.repo)) byRepo.set(it.repo, { ...it });
  }
  const items = [...byRepo.values()].sort((a, b) => (b.gain || 0) - (a.gain || 0))
    .slice(0, 24).map((it, i) => ({ ...it, rank: i + 1, week: null }));

  const today = new Date().toISOString().slice(0, 10);
  // week id 与历史周报一致：按「报告日期」所在 ISO 周编号（不是刚结束那周的编号）
  const week = isoWeek(today);
  // 人工/历史周报优先：已有同周次就直接保留，绝不用机器汇总覆盖人工编辑过的内容
  const existing = (out.weeks || []).find((x) => x.week === week);
  if (existing) {
    out.daily = snaps.at(-1)?.items || [];
    out.dailyDate = snaps.at(-1)?.date || today;
    console.log(`本周已有周报 ${week}（${existing.date}），保留既有版本，仅刷新 daily`);
    return existing;
  }
  const monday = addDays(today, -7);
  for (const it of items) it.week = week;
  const lang = new Map();
  for (const it of items) if (it.language) lang.set(it.language, (lang.get(it.language) || 0) + 1);
  const cross = new Set();
  const seen = new Map();
  for (const it of ranked) seen.set(it.repo, (seen.get(it.repo) || 0) + 1);
  for (const [repo, n] of seen) if (n > 1) cross.add(repo);
  const topLang = [...lang.entries()].sort((a, b) => b[1] - a[1])[0];

  const w = {
    week, date: today, range: `${monday} – ${today}`,
    theme: `GitHub Trending 近 7 日快照汇总：${items.length} 个高增长项目`,
    totalGain: items.reduce((n, i) => n + (i.gain || 0), 0),
    count: items.length,
    items,
    insights: [
      `数据来自 ${snaps.length} 份日快照、${all.length} 条原始上榜记录；优先采用周榜口径的新增星，同仓库只保留一条，缺周榜记录时回落日榜 / 月榜。`,
      cross.size ? `其中 ${cross.size} 个仓库在日榜 / 周榜 / 月榜中跨周期出现。` : "本期未出现跨周期重复上榜的仓库。",
      topLang ? `语言分布以 ${topLang[0]} 为主（${topLang[1]} 个）；另有 ${leads.length} 条科技资讯线索，仅作背景参考、不参与排名。` : `另有 ${leads.length} 条科技资讯线索，仅作背景参考、不参与排名。`
    ],
    distributions: {
      theme: [],
      language: [...lang.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }))
    },
    generatedFrom: files
  };
  out.weeks = [w, ...(out.weeks || []).filter((x) => x.week !== week)].sort((a, b) => b.date.localeCompare(a.date));
  out.daily = snaps.at(-1)?.items || [];
  out.dailyDate = snaps.at(-1)?.date || today;
  console.log(`合成周报 ${week}：${items.length} 个项目 · 合计 +${w.totalGain} 星 · ${snaps.length} 份快照`);
  return w;
}

async function main() {
  await mkdir(DATA, { recursive: true });
  let current = { schema: "github-trending/v1", generatedAt: null, source: "", weeks: [], daily: [] };
  try { current = JSON.parse(await readFile(OUT, "utf8")); } catch {}
  const out = { ...current, generatedAt: new Date().toISOString(),
    source: "GitHub Trending（weekly / daily / monthly）· 历史周报回填 · 采集时间与来源见各页页脚" };

  if (process.argv.includes("--history")) {
    out.weeks = await history();
    console.log(`回填 ${out.weeks.length} 期周报，共 ${out.weeks.reduce((n, w) => n + w.items.length, 0)} 条项目记录`);
    const bad = out.weeks.filter((w) => !w.items.length || w.items.some((i) => !i.repo || !i.gain));
    if (bad.length) console.log(`  ⚠ 字段不全的周：${bad.map((w) => w.week).join(", ")}`);
  } else if (process.argv.includes("--week")) {
    // 人工/历史周报优先：先吸收 WEEKLY_SOURCE 里最新的周报 HTML，再判断本周是否缺
    out.weeks = await safeHistory(out);
    console.log(`历史周报吸收 ${out.weeks.length} 期，共 ${out.weeks.reduce((n, w) => n + w.items.length, 0)} 条记录`);
    await weekly(out);
  } else {
    // 日更也刷新一次历史周报：公众号周报流水线每周一 10:00 产出新 HTML，
    // 下一轮 CI（每 3 小时）就能把它吸收进 data 并替换机器汇总版。
    out.weeks = await safeHistory(out);
    let raws = [];
    try { raws = (await readdir(path.join(DATA, "github-raw"))).filter((f) => f.endsWith(".json")).sort(); } catch {}
    if (raws.length) {
      const snap = JSON.parse(await readFile(path.join(DATA, "github-raw", raws.at(-1)), "utf8"));
      out.daily = Array.isArray(snap.items) ? snap.items : [];
      out.dailyDate = snap.date || raws.at(-1).replace(".json", "");
      console.log(`合并当日快照 ${raws.at(-1)}，daily ${out.daily.length} 条`);
    } else {
      console.log("无 raw 快照，保留既有数据，仅刷新 generatedAt");
    }
  }
  // 只刷新 generatedAt 不算变化：CI 每 3 小时跑一次，绝不能因此天天提交 180KB 数据文件。
  const stable = (o) => JSON.stringify({ ...o, generatedAt: null });
  if (stable(out) === stable(current)) {
    console.log("归一化结果无变化，不写数据文件");
    return;
  }
  await writeFile(OUT, JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log(`写出 ${OUT}`);
}

main().catch((e) => { console.error("[normalize] 失败：", e); process.exitCode = 1; });
