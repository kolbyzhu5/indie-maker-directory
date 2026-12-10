// view.mjs — 开源专区的展示规则（纯函数，无 IO，可单测）
// 日榜、周报、子榜、详情页共用同一个条目组件 item()，差别只在信息深度，不在样式。

export const esc = (s) => s == null ? "" : String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const fmt = (n) => n == null ? "—" : Number(n).toLocaleString("en-US");
export const repoSlug = (repo) => String(repo).replace("/", "-").replace(/[^A-Za-z0-9._-]/g, "-").toLowerCase();
export const periodLabel = (p) => p === "monthly" ? "月榜" : p === "daily" ? "日榜" : "周榜";
// 周报里的日榜数据是采集那天的，不是「今天」；只有首页今日热榜会传入「今日新增」
const GAIN_UNIT = { daily: "当日新增", weekly: "当周新增", monthly: "当月新增" };
/** 中英文、中文与数字之间补空格：各期文案来源不同，排版在这里统一。 */
export const space = (s) => String(s || "").replace(/([\u4e00-\u9fff])([A-Za-z0-9+])/g, "$1 $2").replace(/([A-Za-z0-9+%])([\u4e00-\u9fff])/g, "$1 $2");
const hasZh = (s) => /[\u4e00-\u9fff]/.test(s || "");

// GitHub linguist 配色；没登记的语言用中性灰
export const LANG_COLOR = {
  TypeScript: "#3178c6", JavaScript: "#d9b913", Python: "#3572a5", Rust: "#b7410e", Go: "#00a0c6", "C++": "#f34b7d", C: "#555555",
  Shell: "#5fa82c", HTML: "#e34c26", CSS: "#663399", Java: "#b07219", Kotlin: "#a97bff", Ruby: "#701516", Zig: "#ec915c", Dart: "#00b4ab", Lean: "#6b5b95"
};

/** 往期人工周报里写过的中文定位，按仓库名（小写）建索引；weeks 为倒序，先到先得即取最新。 */
export function editorialIndex(weeks) {
  const map = new Map();
  for (const w of weeks || []) {
    if (w.generatedFrom) continue;
    for (const i of w.items || []) {
      const k = i.repo.toLowerCase();
      if (!map.has(k) && hasZh(i.oneLiner)) map.set(k, i.oneLiner);
    }
  }
  return map;
}

/**
 * 一句话定位的取值顺序：自身中文 → 往期人工周报 → data/github-zh.json → GitHub 原文。
 * 自动汇总周报与日榜的 oneLiner 是 GitHub 原始简介，可能中英混排、长达 300 字，
 * 所以 raw=true 时先查人工文案，最后才用原文。
 */
export function pitch(it, { editorial = new Map(), zh = {}, raw = false } = {}) {
  const k = it.repo.toLowerCase();
  if (!raw && hasZh(it.oneLiner)) return { text: it.oneLiner, lang: "zh", by: "editor" };
  if (editorial.has(k)) return { text: editorial.get(k), lang: "zh", by: "editor" };
  if (zh[k]?.zh) return { text: zh[k].zh, lang: "zh", by: zh[k].by || "mt" };
  if (it.oneLiner) return { text: it.oneLiner, lang: hasZh(it.oneLiner) ? "zh" : "en", by: "source" };
  return null;
}

/** 早期模板把「数据源 / 统计区间」写进了 theme 字段，那不是主题句。 */
export const themeOf = (w) => w.theme && !/数据源|统计区间|统计周期|快照汇总/.test(w.theme) ? w.theme : null;

/** 展示用日期区间：从 range 或误入 theme 的文本里取，取不到就用报告日期。 */
export function rangeOf(w) {
  const m = [w.range, w.theme].filter(Boolean).join(" ").match(/(?:\d{4}[.-])?(\d{2})[.-](\d{2})\s*[–-]\s*(?:\d{4}[.-])?(\d{2})[.-](\d{2})/);
  return m ? `${+m[1]} 月 ${+m[2]} 日至 ${+m[3]} 月 ${+m[4]} 日` : dayLabel(w.date);
}
export const dayLabel = (d) => { const [, m, day] = String(d).split("-"); return `${+m} 月 ${+day} 日`; };

/**
 * 三个榜单的「新增」时间窗不同，不能混排比大小：按口径分组，组内按新增降序。
 * mixed=true 表示该期声明过混合采集、但逐条口径没有留存，此时不标具体时间窗。
 */
export function groupByPeriod(w) {
  const periods = new Set((w.items || []).map((i) => i.period));
  const mixed = periods.size === 1 && /日榜|月榜/.test(w.theme || "");
  return {
    mixed,
    groups: ["weekly", "daily", "monthly"].map((period) => ({
      period,
      items: (w.items || []).filter((i) => i.period === period).sort((a, b) => (b.gain || 0) - (a.gain || 0) || (a.rank || 99) - (b.rank || 99))
    })).filter((g) => g.items.length)
  };
}

/** 趋势洞察的第一句是小标题，其余是正文。 */
export function splitInsight(s) {
  const m = String(s).match(/^(.{4,28}?)。(.+)$/s);
  return m ? { head: m[1], body: m[2] } : { head: null, body: String(s) };
}

const stripEmoji = (s) => String(s || "").replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "").replace(/\s*·\s*/g, " / ").replace(/\s+/g, " ").trim();
const cleanPrompt = (s) => String(s || "").replace(/^\s*(?:💬\s*)?示范\s*Prompt\s*[｜:：]\s*/, "").trim();
const langColor = (l) => LANG_COLOR[l] || "#8a9a91";
const modelTone = (m) => /^商业/.test(m) ? "is-paid" : "is-free";
const toneOf = (p) => GAIN_UNIT[p] ? p : "weekly";

/**
 * 榜单条目（全专区唯一的项目组件）。
 * depth: "brief" 日榜行（定位 + 语言 + 热度条），"full" 周报卡片（再加形态 / 费用 / Prompt / 场景 / 按钮）。
 * 颜色只编码榜单口径：t-weekly 绿、t-daily 橙、t-monthly 蓝，作用于涨幅数字、热度条和 Prompt 底色。
 * max 是同组最大新增星数：热度条宽度 = 本条新增 ÷ max。
 */
export function item(it, { n = null, max = 0, depth = "full", open = false, p = null, unit = null, week = null, actions = true, promptFold = false } = {}) {
  const [owner, name] = it.repo.split("/");
  const period = toneOf(it.period);
  const full = depth === "full";
  const slug = repoSlug(it.repo);
  const share = it.gain && max ? Math.max(2, it.gain / max * 100).toFixed(1) : 0;
  const tags = [];
  if (it.language && it.language !== "—") tags.push(`<li class="gh-tag-lang" style="--lang:${langColor(it.language)}">${esc(it.language)}</li>`);
  if (full) {
    const launch = stripEmoji(it.launch);
    if (launch) tags.push(`<li>${esc(launch)}</li>`);
    if (it.model) tags.push(`<li class="${modelTone(it.model)}">${it.model === "不需要" ? "不需要模型" : esc(it.model)}</li>`);
  }
  if (week) tags.push(`<li><a href="/github/weekly/${esc(week)}.html">${esc(week)}</a></li>`);
  // 总星数是数据、不是标签：与热度条同行右对齐，避免标签行因它换行造成并列卡片错位
  const total = it.stars ? `<span class="gh-total" title="GitHub 总星数">${fmt(it.stars)} 星</span>` : "";
  const track = share || total ? `<div class="gh-track">${share ? '<span class="gh-meter" aria-hidden="true"><i></i></span>' : ""}${total}</div>` : "";
  const prompt = full ? space(cleanPrompt(it.demoPrompt)) : "";
  // 紧凑卡只留一行折叠入口：展开后才显示 Prompt 全文与复制按钮，不占版面高度
  const foldText = !full && promptFold ? space(cleanPrompt(it.demoPrompt)) : "";
  const fold = foldText ? `<details class="gh-prompt-fold"><summary>示范 Prompt</summary><div class="gh-prompt-fold-body"><q>${esc(foldText)}</q><button type="button" class="gh-copy" data-copy="${esc(foldText)}">复制</button></div></details>` : "";
  const uses = full ? it.scenarios || [] : [];
  const list = uses.length ? `<ul class="gh-uses">${uses.map((s) => `<li>${esc(space(s))}</li>`).join("")}</ul>` : "";
  const top = n && n <= 3 ? ` is-r${n}` : "";
  const body = [
    track,
    tags.length ? `<ul class="gh-tags">${tags.join("")}</ul>` : "",
    fold,
    prompt ? `<div class="gh-prompt"><span>示范 Prompt</span><q>${esc(prompt)}</q><button type="button" class="gh-copy" data-copy="${esc(prompt)}">复制</button></div>` : "",
    list ? (open ? list : `<details class="gh-more"><summary>${uses.length} 个落地场景</summary>${list}</details>`) : "",
    full && actions ? `<p class="gh-btns"><a class="gh-btn" href="/github/repo/${slug}.html">查看详情</a><a class="gh-btn is-ghost" href="${esc(it.url)}" target="_blank" rel="noopener">GitHub 仓库</a></p>` : ""
  ].filter(Boolean);
  return `<li class="gh-item t-${period}${top}" style="--share:${share}%">
  <div class="gh-head">${n ? `<span class="gh-no${top}">${n}</span>` : ""}<div class="gh-title"><h3 class="gh-name"><a href="/github/repo/${slug}.html"><span>${esc(owner)}/</span><wbr>${esc(name)}</a></h3>${p ? `<p class="gh-pitch"${p.lang === "en" ? ' lang="en"' : ""}>${esc(space(p.text))}</p>` : ""}</div>${it.gain ? `<p class="gh-gain"><b>+${fmt(it.gain)}</b><span>${unit || GAIN_UNIT[period]}</span></p>` : ""}</div>${body.length ? `
  <div class="gh-body">
    ${body.join("\n    ")}
  </div>` : ""}
</li>`;
}

export function bars(rows) {
  const list = (rows || []).filter((r) => r.label && r.label !== "—" && r.value);
  if (!list.length) return "";
  const max = Math.max(...list.map((r) => r.value));
  return `<ul class="gh-bars">${list.map((r) => `<li style="--lang:${r.color || langColor(r.label)}"><span title="${esc(r.label)}">${esc(r.label)}</span><i style="--share:${Math.round(r.value / max * 100)}%"></i><b>${r.value}</b></li>`).join("")}</ul>`;
}

/** 费用口径着色：绿色阶 = 免费，橙 = 商业绑定，灰 = 不需要模型；不复用榜单口径色。 */
const COST_COLOR = (label) => /商业|付费|需 /.test(label) ? "#a8470c"
  : /不需要/.test(label) ? "#8a9a92"
  : /本地/.test(label) ? "#145747"
  : /自备|自带/.test(label) ? "#3f8f6b" : "#7cc69f";
const FORM_COLOR = "#5d7267";
const tally = (items, get, color) => {
  const m = new Map();
  for (const i of items || []) {
    const k = get(i);
    if (k) m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m].map(([label, value]) => ({ label, value, color: color(label) })).sort((a, b) => b.value - a.value);
};

/** 替代语言分布的两个决策维度：要不要花钱 / 是什么形态。字段缺失就不计入，不编造。 */
export function compositionRows(w) {
  return {
    cost: tally(w.items, (i) => i.model, COST_COLOR),
    form: tally(w.items, (i) => stripEmoji(i.launch), () => FORM_COLOR)
  };
}

/** 跨期趋势：本期新面孔数、以及全站累计上榜期数最多的项目（同一期只算一次）。 */
export function evergreenStats(w, weeks) {
  const all = (weeks || []).flatMap((x) => (x.items || []).map((i) => ({ repo: i.repo.toLowerCase(), week: x.week })));
  const hits = new Map();
  for (const h of all) {
    if (!hits.has(h.repo)) hits.set(h.repo, { repo: h.repo, weeks: new Set() });
    hits.get(h.repo).weeks.add(h.week);
  }
  const cur = new Set((w.items || []).map((i) => i.repo.toLowerCase()));
  // 只比较本期之前的周报：历史期不能把后来才出现的项目当成「已上榜」
  const before = new Set(all.filter((h) => h.week < w.week).map((h) => h.repo));
  const fresh = [...cur].filter((r) => !before.has(r)).length;
  const streak = [...hits.values()].map((h) => ({ repo: h.repo, n: h.weeks.size }))
    .filter((h) => h.n >= 2).sort((a, b) => b.n - a.n || a.repo.localeCompare(b.repo)).slice(0, 5);
  return { fresh, total: cur.size, weeks: new Set(all.map((h) => h.week)).size, streak };
}