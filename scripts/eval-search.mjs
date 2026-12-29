// eval-search.mjs — 搜索质量离线评测（30 条固定说法）
//
//   node scripts/eval-search.mjs                 本地：新相关度排序 vs 旧逻辑（精确命中 + 按收录时间）
//   node scripts/eval-search.mjs --ai=https://indiemaker.cn   另测线上 /api/ai-search 的推荐精度与耗时
//   node scripts/eval-search.mjs --json          输出 JSON（供测试 / 报表用）
//
// 指标：P@5 = 前 5 个里相关的比例；Hit@3 = 前 3 个里至少一个相关；MRR = 第一个相关结果名次的倒数均值。
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createSearchIndex, rankProjects } from "../search-rank.js";
import { expandQuery, matchesGroups } from "../semantic-search.js";
import { localTask } from "../task-search.js";
import { toCandidate, AI_MAX_CANDIDATES } from "../ai-search-core.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const norm = (v = "") => String(v).toLowerCase().normalize("NFKC");

export function metrics(ids, isRelevant) {
  const top5 = ids.slice(0, 5);
  const p5 = top5.length ? top5.filter(isRelevant).length / 5 : 0;
  const hit3 = ids.slice(0, 3).some(isRelevant) ? 1 : 0;
  const first = ids.findIndex(isRelevant);
  return { p5, hit3, rr: first >= 0 ? 1 / (first + 1) : 0 };
}
const mean = (rows, key) => rows.length ? rows.reduce((s, r) => s + r[key], 0) / rows.length : 0;

export async function evaluateLocal(projects, queries) {
  const live = projects.filter((p) => p.status !== "inactive");
  const index = createSearchIndex(live);
  const byId = new Map(live.map((p) => [p.id, p]));
  const rows = [];
  for (const { q, relevant } of queries) {
    const re = new RegExp(relevant, "iu");
    const isRelevant = (id) => { const p = byId.get(id); return !!p && re.test([p.name, p.description, ...(p.categories || [])].join(" ")); };
    const task = localTask(q);
    const ranked = rankProjects(index, q, { extraTerms: task.terms }).map((r) => r.p.id);
    const groups = expandQuery(q);
    const legacy = live.filter((p) => matchesGroups(groups, norm([p.name, p.description, ...(p.categories || [])].join(" ")), norm(q)))
      .sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt))).map((p) => p.id);
    rows.push({ q, now: metrics(ranked, isRelevant), before: metrics(legacy, isRelevant), count: ranked.length, legacyCount: legacy.length });
  }
  const pick = (k) => rows.map((r) => r[k]);
  return {
    rows,
    now: { p5: mean(pick("now"), "p5"), hit3: mean(pick("now"), "hit3"), mrr: mean(pick("now"), "rr") },
    before: { p5: mean(pick("before"), "p5"), hit3: mean(pick("before"), "hit3"), mrr: mean(pick("before"), "rr") },
    zeroBefore: rows.filter((r) => !r.legacyCount).length,
    zeroNow: rows.filter((r) => !r.count).length
  };
}

async function evaluateAi(projects, queries, origin) {
  const live = projects.filter((p) => p.status !== "inactive");
  const index = createSearchIndex(live);
  const byId = new Map(live.map((p) => [p.id, p]));
  const rows = [];
  for (const { q, relevant } of queries) {
    const re = new RegExp(relevant, "iu");
    const isRelevant = (id) => { const p = byId.get(id); return !!p && re.test([p.name, p.description, ...(p.categories || [])].join(" ")); };
    const candidates = rankProjects(index, q, { extraTerms: localTask(q).terms }).slice(0, AI_MAX_CANDIDATES).map((r) => toCandidate(r.p));
    const started = Date.now();
    const response = await fetch(origin.replace(/\/+$/, "") + "/api/ai-search", {
      method: "POST", headers: { "Content-Type": "application/json", Origin: "https://indiemaker.cn" },
      body: JSON.stringify({ query: q, locale: /[\u4e00-\u9fff]/.test(q) ? "zh" : "en", candidates })
    }).catch((error) => ({ ok: false, status: String(error.message) }));
    const ms = Date.now() - started;
    if (!response.ok) { rows.push({ q, ms, error: response.status }); continue; }
    const data = await response.json();
    const ids = data.picks.map((p) => p.id);
    const relevantPicks = ids.filter(isRelevant).length;
    rows.push({ q, ms, picks: ids.length, precision: ids.length ? relevantPicks / ids.length : 0, task: data.task, vector: data.vector, why: data.picks[0]?.why || "" });
    await new Promise((r) => setTimeout(r, 400));
  }
  const ok = rows.filter((r) => !r.error);
  const sorted = ok.map((r) => r.ms).sort((a, b) => a - b);
  return {
    rows,
    precision: mean(ok, "precision"),
    errors: rows.length - ok.length,
    empty: ok.filter((r) => !r.picks).length,
    p50: sorted[Math.floor(sorted.length / 2)] || 0,
    p90: sorted[Math.floor(sorted.length * 0.9)] || 0
  };
}

async function main() {
  const args = process.argv.slice(2);
  const projects = JSON.parse(await readFile(path.join(ROOT, "data", "projects.json"), "utf8")).projects;
  const { queries } = JSON.parse(await readFile(path.join(ROOT, "tests", "fixtures", "search-eval.json"), "utf8"));
  const local = await evaluateLocal(projects, queries);
  const aiOrigin = args.find((a) => a.startsWith("--ai="))?.slice(5);
  const ai = aiOrigin ? await evaluateAi(projects, queries, aiOrigin) : null;
  if (args.includes("--json")) { console.log(JSON.stringify({ local, ai }, null, 2)); return; }
  const pct = (v) => (v * 100).toFixed(0) + "%";
  console.log("本地排序（" + queries.length + " 条）        P@5     Hit@3   MRR    零结果");
  console.log("  旧：精确命中 + 按时间    " + [pct(local.before.p5), pct(local.before.hit3), local.before.mrr.toFixed(2)].map((s) => s.padEnd(8)).join("") + local.zeroBefore);
  console.log("  新：相关度排序           " + [pct(local.now.p5), pct(local.now.hit3), local.now.mrr.toFixed(2)].map((s) => s.padEnd(8)).join("") + local.zeroNow);
  for (const r of local.rows.filter((r) => r.now.hit3 === 0 || r.now.p5 < 0.6)) console.log("  ⚠ " + r.q + "  P@5=" + pct(r.now.p5) + " Hit@3=" + r.now.hit3);
  if (ai) {
    console.log("\nAI 精排 " + aiOrigin + "：精度 " + pct(ai.precision) + " · 空结果 " + ai.empty + " · 失败 " + ai.errors + " · 耗时 P50 " + ai.p50 + "ms / P90 " + ai.p90 + "ms");
    for (const r of ai.rows) console.log("  " + (r.error ? "✗ " + r.error : pct(r.precision).padStart(4) + " " + String(r.picks) + "个 " + r.ms + "ms") + "  " + r.q + (r.task ? " → " + r.task : "") + (r.why ? "｜" + r.why : ""));
  }
}

if (import.meta.url === "file://" + process.argv[1]) main().catch((error) => { console.error(error); process.exit(1); });
