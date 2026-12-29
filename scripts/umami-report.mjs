#!/usr/bin/env node
/**
 * Umami 流量取数 + 分析报告（三通道，按优先级自动选择）
 *
 * 通道 1（本项默认，免费版可用）：会话 Cookie 直连仪表盘内部接口
 *   仪表盘的 `/api/websites/<id>/*` 是同域 cookie 鉴权的，返回结构与付费版 API 一致。
 *   从 Node 带 Cookie 请求即可 —— 不需要浏览器、不受 CORS / CSP 限制。
 *   Cookie 存于 ~/.workbuddy/umami-cookie（仓库之外，仓库是 public）
 *   过期时用 scripts/umami-cookie.js 重新提取（有效期约 1 个月）
 *
 * 通道 2：--from <file>  读取离线采集的 JSON（任一通道采集后留档复盘用）
 *
 * 通道 3：官方 API（需 Pro 版 API Key）
 *   Key 来源：env UMAMI_API_KEY 或 ~/.workbuddy/umami-api-key
 *
 * 用法：
 *   node scripts/umami-report.mjs                      # 自动选通道，最近 24 小时
 *   node scripts/umami-report.mjs --hours 168           # 最近 7 天
 *   node scripts/umami-report.mjs --from x.json --json  # 离线分析，只输出 JSON
 *   node scripts/umami-report.mjs --until 2026-10-01T10:00  # 补断档：窗口结束时间钉在指定时刻
 *
 * ⚠️ `--hours N` 的窗口「结束时间」是当前时刻 → 直接跑会覆盖当日日报。
 *    补历史断档必须用 `--until`（文件名按窗口结束日推导），或加 `--json` 只吐 JSON 不写文件。
 */

import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";

const WEBSITE_ID = "6febe922-9c29-4dfc-a426-81d6d8bcdb69";
const BASE = "https://api.umami.is/v1/us"; // 仪表盘在 /us/ 区域，API 必须带区域前缀
const ROOT = path.resolve(import.meta.dirname, "..");
const KEY_FILE = path.join(os.homedir(), ".workbuddy", "umami-api-key");
const COOKIE_FILE = path.join(os.homedir(), ".workbuddy", "umami-cookie");
const TZ = "Asia/Shanghai";

const argv = process.argv.slice(2);
const hasFlag = (f) => argv.includes(f);
const valOf = (f, d) => {
  const i = argv.indexOf(f);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d;
};
const JSON_ONLY = hasFlag("--json");
const FROM = valOf("--from", null);
const HOURS = Number(valOf("--hours", 24));
// --until <ISO>：把窗口「结束时间」钉在指定时刻，用于补发生断档的历史日报。
// 默认 null = 用当前时间（不传时行为与旧版完全一致）。报告文件名按 window.endAt 推导，
// 所以 `--until 2026-10-01T10:00` 会生成 docs/umami/2026-10-01.md，且环比自动对齐上一份日报。
const UNTIL_RAW = valOf("--until", null);
const WINDOW_END = (() => {
  if (!UNTIL_RAW) return null;
  const t = new Date(UNTIL_RAW).getTime();
  if (!Number.isFinite(t)) {
    console.error(`⚠️  --until 无法解析（${UNTIL_RAW}），已回退为当前时间`);
    return null;
  }
  if (t > Date.now()) {
    console.error("⚠️  --until 晚于当前时间，已回退为当前时间");
    return null;
  }
  return t;
})();
const METRIC_TYPES = ["path", "entry", "exit", "referrer", "domain", "channel", "country", "browser", "device", "os", "title"];
// 事件/会话通道：用来回答「outbound 比率」与「是否有单会话刷量」，两个问题此前只能靠人工翻接口。
// 注意 /events 有服务端分页上限（实测 pageSize=2000 会被截断），截断时报告里会标注。
const EVENT_LIMIT = 2000;

// ── 通道 A：读取页内采集的 JSON ───────────────────────────
async function payloadFromFile(file) {
  const raw = JSON.parse(await readFile(file, "utf8"));
  if (raw.error === "NEED_LOGIN") throw new Error("NEED_LOGIN");
  return {
    source: "browser-collected",
    window: raw.window,
    stats: raw.stats,
    pageviews: raw.pageviews,
    metrics: raw.metrics || {}
  };
}

// ── 通道 1：会话 Cookie 直连仪表盘内部接口（免费版首选）──
async function payloadFromCookie() {
  let cookie;
  try {
    cookie = (await readFile(COOKIE_FILE, "utf8")).trim();
  } catch {
    throw new Error("NO_COOKIE");
  }
  if (!cookie) throw new Error("NO_COOKIE");

  const endAt = WINDOW_END || Date.now();
  const startAt = endAt - HOURS * 3600 * 1000;
  const qs = `startAt=${startAt}&endAt=${endAt}`;
  const base = `https://cloud.umami.is/api/websites/${WEBSITE_ID}`;

  const get = async (p) => {
    const res = await fetch(p, {
      headers: { Accept: "application/json", Cookie: cookie }
    });
    if (res.status === 401 || res.status === 403) throw new Error("NEED_LOGIN");
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("json")) {
      // 被重定向到登录页时会返回 HTML
      throw new Error("NEED_LOGIN");
    }
    return res.json();
  };

  const [stats, pageviews, events, sessions, ...ms] = await Promise.all([
    get(`${base}/stats?${qs}&compare=prev`),
    get(`${base}/pageviews?${qs}&unit=hour`),
    get(`${base}/events?${qs}&pageSize=${EVENT_LIMIT}`),
    // 2026-12-11 修正：pageSize 原为 100，而 /sessions 返回条数 = 窗口内会话数（今天 174 条 → 只拿到 100 条，
    // 74 条直接丢失）。所有逐会话聚类（fpCluster / selfFp / pairPattern / burst）都建立在 sessList 上，
    // 截断会让「同画像簇」「sitemap 爬虫族」少算三到五成，进而把机器量误算成真人。
    get(`${base}/sessions?${qs}&pageSize=500`),
    ...METRIC_TYPES.map((t) => get(`${base}/metrics?${qs}&type=${t}&limit=30`))
  ]);
  if (!stats) throw new Error("EMPTY");

  // 出站归因（2026-12-03 新增）：outbound 事件带 placement/target 两个自定义属性，
  // 但 /events 列表接口**不返回 eventData**（只有 hasData=1），必须单独查 /event-data/values。
  // 不加这一步，「哪个位置在转化」（首页卡片 / 详情页 / 榜单）永远只能靠推断。
  const edv = (eventName, propertyName) =>
    get(`${base}/event-data/values?${qs}&eventName=${eventName}&propertyName=${propertyName}`).catch(() => null);
  const eventData = {
    outboundPlacement: await edv("outbound", "placement"),
    outboundTarget: await edv("outbound", "target")
  };

  const metrics = {};
  METRIC_TYPES.forEach((t, i) => (metrics[t] = ms[i]));
  return {
    source: "cookie",
    window: { startAt, endAt },
    stats,
    pageviews,
    metrics,
    events,
    sessions,
    eventData,
    eventLimit: EVENT_LIMIT
  };
}

// ── 通道 3：官方 API（Pro）────────────────────────────────
async function loadKey() {
  if (process.env.UMAMI_API_KEY) return process.env.UMAMI_API_KEY.trim();
  try {
    return (await readFile(KEY_FILE, "utf8")).trim();
  } catch {
    return null;
  }
}

async function request(authName, authValue, p, params = {}) {
  const u = new URL(`${BASE}${p}`);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, String(v));
  const res = await fetch(u, { headers: { Accept: "application/json", [authName]: authValue } });
  if (res.status === 401 || res.status === 403) {
    const e = new Error("UNAUTHORIZED");
    e.status = res.status;
    throw e;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} ${p}`);
  return res.json();
}

async function payloadFromApi() {
  const key = await loadKey();
  if (!key) throw new Error("NO_KEY");
  let auth = null;
  for (const [n, v] of [["Authorization", `Bearer ${key}`], ["x-umami-api-key", key]]) {
    try {
      await request(n, v, "/websites");
      auth = [n, v];
      break;
    } catch (e) {
      if (e.message !== "UNAUTHORIZED") throw e;
    }
  }
  if (!auth) throw new Error("BAD_KEY");

  const endAt = WINDOW_END || Date.now();
  const startAt = endAt - HOURS * 3600 * 1000;
  const range = { startAt, endAt, compare: "prev", timezone: TZ };

  const [stats, pageviews, events, sessions, ...ms] = await Promise.all([
    request(...auth, `/websites/${WEBSITE_ID}/stats`, range),
    request(...auth, `/websites/${WEBSITE_ID}/pageviews`, { ...range, unit: "hour" }),
    request(...auth, `/websites/${WEBSITE_ID}/events`, { ...range, pageSize: EVENT_LIMIT }).catch(() => null),
    request(...auth, `/websites/${WEBSITE_ID}/sessions`, { ...range, pageSize: 500 }).catch(() => null),
    ...METRIC_TYPES.map((t) => request(...auth, `/websites/${WEBSITE_ID}/metrics`, { ...range, type: t, limit: 30 }))
  ]);

  const metrics = {};
  METRIC_TYPES.forEach((t, i) => (metrics[t] = ms[i]));
  return { source: "api", window: { startAt, endAt }, stats, pageviews, metrics, events, sessions, eventLimit: EVENT_LIMIT };
}

// ── 分析 ────────────────────────────────────────────────
const isNoisePath = (p = "") => p.includes("/indie-maker-directory-");
const fmtDur = (s) => {
  s = Math.round(s);
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
};
const pct = (cur, prev) => (!prev ? (cur ? "new" : "0%") : `${cur >= prev ? "+" : ""}${(((cur - prev) / prev) * 100).toFixed(0)}%`);

// 内部接口返回的是原始 slug（ios / crios / edge-chromium、CN / HK…），直接展示不易读
const BROWSER_LABEL = {
  ios: "iOS（含微信等 App 内嵌）",
  chrome: "Chrome",
  crios: "Chrome (iOS)",
  "chromium-webview": "Chrome (WebView)",
  "edge-chromium": "Edge (Chromium)",
  edge: "Edge",
  firefox: "Firefox",
  safari: "Safari",
  samsung: "Samsung",
  miui: "MIUI",
  opera: "Opera"
};
const COUNTRY_LABEL = {
  CN: "中国", HK: "中国香港", MO: "中国澳门", TW: "中国台湾",
  US: "美国", SG: "新加坡", JP: "日本", KR: "韩国",
  GB: "英国", DE: "德国", FR: "法国", NL: "荷兰", RU: "俄罗斯",
  CA: "加拿大", BR: "巴西", IN: "印度", AU: "澳大利亚",
  CO: "哥伦比亚", KZ: "哈萨克斯坦", VN: "越南", TH: "泰国", MY: "马来西亚", ID: "印度尼西亚"
};
const DEVICE_LABEL = { mobile: "手机", laptop: "笔记本", desktop: "桌面", tablet: "平板" };
const labeled = (arr, map) => (arr || []).map((r) => ({ ...r, x: map[r.x] || r.x }));

// ── 与上一份日报的窗口重叠检测（2026-09-28 新增）─────────────────────────────
// 为什么加：日报是「当前时刻往前取 24h」，而运行时刻会漂移（… 9/26 10:30 → 9/27 22:27 → 9/28 11:34）
//   → 相邻两份日报的窗口必然重叠，重叠时段里的会话会被两份日报各算一次，
//   表头于是出现**假翻倍**。9/28 实测：本窗口 8 个会话里 6 个与 9/27 日报完全同一批
//   （cardnav×2 / weekly / seichigo / google 1 / chatgpt 1），表头却写着「访客 +100% / 浏览 +643%」。
// 判据：重叠 ≥2 小时即标注「环比不可比」，并给出「本窗口有多少会话在上一份日报里已计过」。
const TZ_OFFSET_HOURS = 8;
function parseLocalStamp(str) {
  const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2}):(\d{2})$/.exec(String(str).trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  return Date.UTC(y, mo - 1, d, h - TZ_OFFSET_HOURS, mi, s);
}
async function detectPrevOverlap(curWindow, sessions) {
  const dir = path.join(ROOT, "docs", "umami");
  let files = [];
  try {
    files = await readdir(dir);
  } catch {
    return null;
  }
  const reports = [];
  // 同名文件就是本次要写的这份（同一天可能跑多次）→ 必须排除，否则会拿「11:34 那次」当上一份
  const selfStamp = `${new Date(curWindow.endAt).toISOString().slice(0, 10)}.md`;
  for (const f of files) {
    if (!/^\d{4}-\d{2}-\d{2}\.md$/.test(f)) continue;
    if (f === selfStamp) continue;
    let head = "";
    try {
      head = await readFile(path.join(dir, f), "utf8");
    } catch {
      continue;
    }
    const m = /窗口：([^→]+)→([^\n]+)/.exec(head.slice(0, 1500));
    if (!m) continue;
    const start = parseLocalStamp(m[1]);
    const end = parseLocalStamp(m[2].replace(/（.*$/, ""));
    if (!start || !end) continue;
    // 只保留「早于本次运行」的报告：窗口收尾点必须明显早于本次窗口收尾点
    if (curWindow.endAt - end < 30 * 60 * 1000) continue;
    reports.push({ file: f, start, end });
  }
  if (!reports.length) return null;
  reports.sort((x, y) => y.end - x.end);
  const prev = reports[0];
  const ms = Math.min(prev.end, curWindow.endAt) - Math.max(prev.start, curWindow.startAt);
  // 内部接口有时返回裸数组、有时包一层 { data: [...] }（与 analyze() 里的 asList 同口径）
  const list = Array.isArray(sessions?.data) ? sessions.data : Array.isArray(sessions) ? sessions : [];
  // ⚠️ 坑：/sessions 的 firstAt/lastAt 是 **ISO 字符串**（"2026-09-28T03:35:29Z"），
  //    而 /events 的 createdAt 是**毫秒数** → 直接比较会静默得到 false（2026-09-28 实测：漏判成「0 个重叠」）。
  const at = (v) => (typeof v === "number" ? v : Date.parse(v));
  const covered = list.filter((s) => {
    const f = at(s.firstAt);
    return Number.isFinite(f) && f <= prev.end;
  }).length;
  if (ms <= 0) return { file: prev.file, hours: 0, material: false, sessions: 0, total: list.length };
  const hours = +(ms / 3600000).toFixed(1);
  return { file: prev.file, hours, material: hours >= 2, sessions: covered, total: list.length };
}

function analyze(p) {
  const s = p.stats || {};
  const cmp = s.comparison || {};
  const m = (t) => p.metrics?.[t] || [];

  const bounceRate = s.visits ? (s.bounces / s.visits) * 100 : 0;
  const prevBounce = cmp.visits ? (cmp.bounces / cmp.visits) * 100 : 0;
  const avgDur = s.visits ? s.totaltime / s.visits : 0;
  const prevAvgDur = cmp.visits ? cmp.totaltime / cmp.visits : 0;
  const viewsPerVisit = s.visits ? s.pageviews / s.visits : 0;
  const visitsPerVisitor = s.visitors ? s.visits / s.visitors : 0;

  const pathRows = m("path");
  const noise = pathRows.filter((r) => isNoisePath(r.x));
  const realPaths = pathRows.filter((r) => !isNoisePath(r.x));
  const homeVisitors = (realPaths.find((r) => r.x === "/") || {}).y || 0;
  const homeShare = s.visitors ? (homeVisitors / s.visitors) * 100 : 0;

  // ── 噪音统计的诚实性说明（重要）──
  // path 维度的 y 是「看过该路径的独立访客数」，**把多条路径的 y 相加会重复计数**：
  // 同一访客看了 26 个预览页，会被算成 26 人。所以合计只能当【上限】用。
  // 会话层面的噪音更接近真实：看 entry（进入页）里有多少预览路径。
  const noiseSum = noise.reduce((a, r) => a + r.y, 0);
  const noiseMax = noise.reduce((a, r) => Math.max(a, r.y), 0);
  const noiseEntrySessions = m("entry").filter((r) => isNoisePath(r.x)).reduce((a, r) => a + r.y, 0);
  const noiseShareUpper = s.visitors ? (noiseSum / s.visitors) * 100 : 0;
  const noiseSessionShare = s.visits ? (noiseEntrySessions / s.visits) * 100 : 0;
  const noiseMaterial = noiseSessionShare > 2 || noiseShareUpper > 15;

  // 坑：内部接口返回的渠道名是 camelCase（direct / referral / llm / organicSearch），
  // 若按 "organic search" 去匹配会静默漏掉自然搜索，故先归一化（只留字母）再比。

  const ch = m("channel");
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z]/g, "");
  const chOf = (n) => (ch.find((r) => norm(r.x) === n) || {}).y || 0;
  const organic = chOf("organicsearch") || chOf("organic");
  const llm = chOf("llm");
  const direct = chOf("direct");
  const referral = chOf("referral");

  const ref = m("referrer");
  const bing = ref.filter((r) => /bing\.com/i.test(r.x)).reduce((a, r) => a + r.y, 0);
  const google = ref.filter((r) => /google\./i.test(r.x)).reduce((a, r) => a + r.y, 0);

  const country = m("country");
  const total = country.reduce((a, r) => a + r.y, 0);
  const overseas = country.filter((r) => !/^(CN|China)$/i.test(r.x)).reduce((a, r) => a + r.y, 0);

  // ── 事件 / 会话口径（2026-09-23 新增）─────────────────────────
  // 为什么加：9/22 上线 outbound 埋点后，「outbound 比率是多少」和「pageview 是否被单个
  // 自测/自动化会话刷高」这两件事只能靠人工翻内部接口回答，日报里看不到。
  // 现在固化进日报：① outbound 总量 + 剔除最大会话后的干净量 ② 会话级 TOP（抓单会话刷量）
  // ③ 同会话同 URL 同秒重复上报（pageview 是否被交互重复计数）。
  const asList = (v) => (Array.isArray(v?.data) ? v.data : Array.isArray(v) ? v : []);
  const evList = asList(p.events);
  const sessList = asList(p.sessions);

  const outboundEv = evList.filter((e) => e.eventName === "outbound");
  const obBySession = {};
  outboundEv.forEach((e) => (obBySession[e.sessionId] = (obBySession[e.sessionId] || 0) + 1));
  const obRanked = Object.entries(obBySession).sort((a, b) => b[1] - a[1]);
  const obTop = obRanked[0] || null;
  const obTopN = obTop ? obTop[1] : 0;
  const obClean = outboundEv.length - obTopN;
  // 出站归因（2026-12-03 新增）：placement = card（首页/列表卡片）/ detail（详情页）/ …
  // 这是判定「哪一层在转化」的唯一硬证据，此前只能靠会话行为反推，误判过多次。
  const obPlacement = asList(p.eventData?.outboundPlacement).filter((x) => x && x.value != null);
  const obTargets = asList(p.eventData?.outboundTarget).filter((x) => x && x.value != null);
  // 干净口径的分母：剔除「最大 outbound 会话」对应的那 1 次访问
  const visitsClean = Math.max(s.visits - (obTop ? 1 : 0), 1);
  // 长窗口（如 7 天）会混入历史噪音，访问/访客 严重偏离正常时该比率没有意义，宁可不给数
  const ratioUsable = visitsPerVisitor <= 2.5;

  // ── 会话画像 + outbound 双口径（2026-10-08 新增）─────────────
  // 为什么加：10/6 发现「剔除最大会话」会误伤真实重度用户（该日美国单会话 22 分钟 / 10 浏览 /
  // 7 个路径 / 9 次 outbound，明显是真人）→ 单一「剔最大会话」口径会系统性【低估】干净比率。
  // 改为同时给【保守下界（剔除最大会话）】与【上界（不剔除）】，并附最大会话画像，让判读有据可依。
  const prof = {};
  const secSeen = {};
  evList
    .filter((ev) => String(ev.eventType) === "1")
    .forEach((ev) => {
      const k = ev.sessionId;
      if (!prof[k]) prof[k] = { pv: 0, paths: new Set(), firstAt: ev.createdAt, lastAt: ev.createdAt, dupExtra: 0 };
      const q = prof[k];
      q.pv += 1;
      q.paths.add(ev.urlPath);
      if (ev.createdAt < q.firstAt) q.firstAt = ev.createdAt;
      if (ev.createdAt > q.lastAt) q.lastAt = ev.createdAt;
      // 同会话 + 同 URL + 同秒的重复上报（口径噪声），按会话归集
      const sk = k + "|" + ev.urlPath + "|" + ev.createdAt;
      if (secSeen[sk]) q.dupExtra += 1;
      secSeen[sk] = true;
    });
  // 上界口径：不剔除任何会话
  const obAllRatio = ratioUsable ? +((outboundEv.length / Math.max(s.visits, 1)) * 100).toFixed(0) : null;
  // 最大 outbound 会话的画像 → 用于判断「该会话像真人还是像自测/自动化」
  // 2026-12-03 修正：旧判据「路径 ≤2 即自测」长期误伤真人（真人常点卡片直出站，只留 1 个 PV）。
  // 真人特征应是「自定义事件多 + 出站多 + 停留久」，所以只有三者都很低才算自测。
  const sessMeta = Object.fromEntries(sessList.map((x) => [x.id, x]));
  const topProfile = (() => {
    if (!obTop) return null;
    const q = prof[obTop[0]];
    if (!q) return null;
    const spanMin = Math.max(0, Math.round((new Date(q.lastAt) - new Date(q.firstAt)) / 60000));
    const evCount = sessMeta[obTop[0]]?.events ?? 0;
    return {
      pv: q.pv,
      distinctPaths: q.paths.size,
      spanMin,
      evCount,
      dupExtra: q.dupExtra,
      // 自测/自动化特征：只碰 1–2 个路径 + 几乎无自定义事件 + 出站 ≤1，或单会话跨度 >6 小时（挂着的自测标签页）
      selfTestSuspect: (q.paths.size <= 2 && evCount <= 1 && obTopN <= 1) || spanMin > 360
    };
  })();

  const topSessions = sessList.slice().sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 5);
  const domSession = topSessions[0] || null;
  const domShare = s.pageviews && domSession ? (domSession.views / s.pageviews) * 100 : 0;

  const secMap = {};
  evList
    .filter((e) => String(e.eventType) === "1")
    .forEach((e) => {
      const k = e.sessionId + "|" + e.urlPath + "|" + e.createdAt;
      secMap[k] = (secMap[k] || 0) + 1;
    });
  const dupValues = Object.values(secMap);
  const dupGroups = dupValues.filter((n) => n > 1).length;
  const dupExtra = dupValues.reduce((a, n) => a + (n > 1 ? n - 1 : 0), 0);

  // ── 并发会话爆发检测（2026-09-25 新增）──────────────────────
  // 为什么加：9/25 出现「单会话刷量」的镜像案例——4 秒内冒出 9 个独立会话，同质
  // （CN · iOS · 移动端）、全部落 `/`、无来源、多数无城市级地理，占当日访客 56%。
  // 机制：Umami 只认 cookie 里的 sessionId，无共享状态的并行请求每次都新建 session，
  // 于是「并发抓取 / 批量打开链接」在报表里表现为【访客数暴涨】，而不是【浏览数暴涨】。
  // 原告警只盯「单会话占 pageview >50%」，对这种反向噪音完全盲 —— 故补上。
  // 2026-10-09 升级为【多尺度】：5 秒窗口只能抓「瞬间并发」，抓不到「中速批量」——
  // 10/9 实测 22:41:23–22:42:26 共 63 秒内冒出 7 个新会话（US·Android ×5 城市各异 + FR ×2），
  // 单页落 `/`，是典型的代理池/批量打开，但 5 秒滑窗内最多只凑到 2 个 → 原检测器完全漏报。
  // 故加第二档 60 秒 / ≥6 个全新会话（本站真人基线仅 7–29 访客/天，60 秒 6 个新会话不可能是自然流量）。
  const BURST_SCALES = [
    { windowMs: 5000, minSessions: 4, label: "瞬时" },
    { windowMs: 60000, minSessions: 6, label: "中速" }
  ];
  const BURST_MIN_SESSIONS = BURST_SCALES[0].minSessions;
  const pvEvents = evList
    .filter((e) => String(e.eventType) === "1")
    .slice()
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const viewsBySession = {};
  pvEvents.forEach((e) => (viewsBySession[e.sessionId] = (viewsBySession[e.sessionId] || 0) + 1));

  const burstSessions = new Set();
  const burstClusters = [];
  for (const scale of BURST_SCALES) {
    for (let i = 0; i < pvEvents.length; i++) {
      const t0 = new Date(pvEvents[i].createdAt).getTime();
      const win = pvEvents.filter((e) => {
        const t = new Date(e.createdAt).getTime();
        return t >= t0 && t < t0 + scale.windowMs;
      });
      const ids = [...new Set(win.map((e) => e.sessionId))];
      const fresh = ids.filter((id) => !burstSessions.has(id));
      // 只在「本窗口带来了 ≥minSessions 个全新会话」时开启新簇，避免同一簇被反复计入
      if (fresh.length >= scale.minSessions) {
        const meta = fresh.map((id) => sessList.find((x) => x.id === id)).filter(Boolean);
        const freshEv = win.filter((e) => fresh.includes(e.sessionId));
        burstClusters.push({
          scale: scale.label,
          windowSeconds: scale.windowMs / 1000,
          at: pvEvents[i].createdAt,
          sessions: fresh.length,
          events: freshEv.length,
          countries: [...new Set(meta.map((x) => COUNTRY_LABEL[x.country] || x.country))],
          devices: [...new Set(meta.map((x) => DEVICE_LABEL[x.device] || x.device))],
          multiCountry: new Set(meta.map((x) => x.country)).size > 1,
          singlePageOnly: fresh.length > 0 && fresh.every((id) => (viewsBySession[id] || 0) <= 1),
          noCity: meta.filter((x) => !x.city).length,
          noCityTotal: meta.length,
          paths: [...new Set(freshEv.map((e) => e.urlPath))].slice(0, 3)
        });
        fresh.forEach((id) => burstSessions.add(id));
      }
    }
  }
  const burstVisitors = burstSessions.size;
  const burstViews = [...burstSessions].reduce((a, id) => a + (viewsBySession[id] || 0), 0);
  const burstVisits = burstVisitors; // 每个爆发簇会话在实测中均为 1 次访问
  const burstShare = s.visitors ? (burstVisitors / s.visitors) * 100 : 0;

  // 2026-10-10 新增：亚阈值「近失」扫描（只报告，不剔除、不影响 detected / clean）。
  // 实测 10/10 09:58:11–09:58:22 有 6 个 CN 会话（其中 5 个 sessionId 落在 11 秒内）全落 `/`、零停留，
  // 但 60s 滑窗内最多只凑到 5 个 < 6 → 检测器判「无爆发簇」，报表会写「守卫生效」，属**假阴性**。
  // 60s/≥4 只作提示用；**不要**直接拿它减访客（会误伤真实的短时小簇，例如同一事件的分享点击）。
  const NEAR_MISS = { windowMs: 60000, minSessions: 4 };
  let nearMiss = null;
  if (!(burstVisitors >= BURST_MIN_SESSIONS)) {
    for (let i = 0; i < pvEvents.length; i++) {
      const t0 = new Date(pvEvents[i].createdAt).getTime();
      const win = pvEvents.filter((e) => {
        const t = new Date(e.createdAt).getTime();
        return t >= t0 && t < t0 + NEAR_MISS.windowMs;
      });
      const ids = [...new Set(win.map((e) => e.sessionId))];
      if (ids.length < NEAR_MISS.minSessions) continue;
      const meta = ids.map((id) => sessList.find((x) => x.id === id)).filter(Boolean);
      const evs = win.filter((e) => ids.includes(e.sessionId));
      const cand = {
        windowSeconds: NEAR_MISS.windowMs / 1000,
        minSessions: NEAR_MISS.minSessions,
        at: pvEvents[i].createdAt,
        sessions: ids.length,
        events: evs.length,
        spanSeconds: Math.round(
          (Math.max(...win.map((e) => new Date(e.createdAt).getTime())) - t0) / 1000
        ),
        countries: [...new Set(meta.map((x) => COUNTRY_LABEL[x.country] || x.country))],
        multiCountry: new Set(meta.map((x) => x.country)).size > 1,
        singlePageOnly: ids.every((id) => (viewsBySession[id] || 0) <= 1),
        noCity: meta.filter((x) => !x.city).length,
        noCityTotal: meta.length,
        paths: [...new Set(evs.map((e) => e.urlPath))].slice(0, 3)
      };
      if (!nearMiss || cand.sessions > nearMiss.sessions) nearMiss = cand;
    }
  }

  const burst = {
    detected: burstVisitors >= BURST_MIN_SESSIONS,
    nearMiss,
    clusters: burstClusters.length,
    visitors: burstVisitors,
    visits: burstVisits,
    views: burstViews,
    share: +burstShare.toFixed(1),
    scales: BURST_SCALES.map((x) => ({ windowSeconds: x.windowMs / 1000, minSessions: x.minSessions, label: x.label })),
    windowSeconds: BURST_SCALES[0].windowMs / 1000,
    minSessions: BURST_MIN_SESSIONS,
    detail: burstClusters,
    clean: {
      visitors: Math.max(s.visitors - burstVisitors, 0),
      visits: Math.max(s.visits - burstVisits, 0),
      pageviews: Math.max(s.pageviews - burstViews, 0)
    }
  };

  // 2026-10-14 新增：第四种噪音形态 ——「低互动重复对」。
  // 实测 10/13 20:46–10/14 01:13 出现 4 组「成对」会话：每组仅 2 个会话、对内间隔恒定 12–13 秒、
  // 顺序恒定（有城市/1280x800 先 → 无城市/1280x2275 后）、都是 1 次浏览 / 0 自定义事件 / 落 `/`。
  // 单个会话只占 pageview 6% → 「单会话刷量告警」抓不到；每组只 2 个会话 → 5s/≥4 与 60s/≥6 都抓不到。
  // 但它贡献了本窗口 8/11 = 73% 的访客与 50% 的浏览 → 会直接把跳出率/停留/浏览访问全部带偏。
  // 故新增两个**描述性**指标（不参与 detected / clean 剔除，避免误伤真人双设备）：
  //   ① lowInteraction：低互动会话（≤1 次浏览且 0 个自定义事件）的量与占比
  //   ② pairPattern：同画像（国家+系统+浏览器+设备）在 30 秒内成对出现的重复次数
  const LOW_PV_MAX = 1;
  const PAIR_WINDOW_MS = 30000;
  const PAIR_MIN_REPEATS = 2;
  const customBySession = {};
  evList.filter((e) => e.eventName).forEach((e) => {
    customBySession[e.sessionId] = (customBySession[e.sessionId] || 0) + 1;
  });
  // /sessions 不返回路径，进入页需从该会话最早一条 pageview 反推
  const firstPathBySession = {};
  pvEvents.forEach((e) => {
    if (!(e.sessionId in firstPathBySession)) firstPathBySession[e.sessionId] = e.urlPath || "/";
  });
  const lowSessions = sessList
    .filter((x) => (viewsBySession[x.id] || 0) <= LOW_PV_MAX && !(customBySession[x.id] > 0))
    .slice()
    .sort((a, b) => new Date(a.firstAt) - new Date(b.firstAt));
  const lowViews = lowSessions.reduce((a, x) => a + (viewsBySession[x.id] || 0), 0);
  const lowInteraction = {
    sessions: lowSessions.length,
    share: s.visitors ? +((lowSessions.length / s.visitors) * 100).toFixed(1) : 0,
    views: lowViews,
    viewsShare: s.pageviews ? +((lowViews / s.pageviews) * 100).toFixed(1) : 0
  };

  const sig = (x) => [x.country || "?", x.os || "?", x.browser || "?", x.device || "?"].join("|");
  const pairGroups = new Map();
  for (let i = 0; i < lowSessions.length; i++) {
    const t0 = new Date(lowSessions[i].firstAt).getTime();
    const inWin = lowSessions.filter((x) => {
      const t = new Date(x.firstAt).getTime();
      return t >= t0 && t < t0 + PAIR_WINDOW_MS;
    });
    if (inWin.length < 2) continue;
    const bySig = new Map();
    for (const x of inWin) {
      const k = sig(x);
      if (!bySig.has(k)) bySig.set(k, []);
      bySig.get(k).push(x);
    }
    for (const [k, arr] of bySig) {
      if (arr.length < 2) continue;
      const g = pairGroups.get(k) || { signature: k, repeats: 0, sessions: 0, gaps: [], samples: [], paths: new Set() };
      g.repeats += 1;
      g.sessions += arr.length;
      const gaps = arr
        .slice()
        .sort((a, b) => new Date(a.firstAt) - new Date(b.firstAt))
        .map((x) => Math.round((new Date(x.firstAt) - t0) / 1000))
        .filter((v) => v > 0);
      g.gaps.push(...gaps);
      if (g.samples.length < 3) g.samples.push(new Date(arr[0].firstAt).toISOString());
      arr.forEach((x) => g.paths.add(firstPathBySession[x.id] || "/"));
      pairGroups.set(k, g);
    }
    i += inWin.length - 1; // 同一窗口内同画像只记一次
  }
  const pairList = [...pairGroups.values()].filter((g) => g.repeats >= PAIR_MIN_REPEATS).sort((a, b) => b.repeats - a.repeats);
  const pairPattern = {
    windowSeconds: PAIR_WINDOW_MS / 1000,
    minRepeats: PAIR_MIN_REPEATS,
    triggered: pairList.length > 0,
    groups: pairList.length,
    sessions: pairList.reduce((a, g) => a + g.sessions, 0),
    share: s.visitors ? +((pairList.reduce((a, g) => a + g.sessions, 0) / s.visitors) * 100).toFixed(1) : 0,
    detail: pairList.map((g) => ({
      signature: g.signature,
      repeats: g.repeats,
      sessions: g.sessions,
      gapSeconds: g.gaps.length ? [Math.min(...g.gaps), Math.max(...g.gaps)] : [],
      samples: g.samples,
      paths: [...g.paths].slice(0, 3)
    }))
  };

  // 2026-10-17 新增：第五种噪音形态 ——「同画像簇」（**不限时间窗口**，只看指纹是否逐字一致）。
  // 实测 10/17 03:50–07:09 共 16 个会话，指纹完全一致（CN·Beijing · Linux · chrome · laptop · 1080x600 · en-US），
  // 各 1 次浏览 / 0 个自定义事件，落点分散在不同 /p/ 详情页（像抓 sitemap）。
  // → 现有检测器全部漏掉大半：「低互动重复对」要求 30 秒内成对对，只抓到其中 7 个；
  //    「并发爆发」要求 5s/≥4 或 60s/≥6，而本簇横跨 3 小时 → 完全抓不到。
  // 判据：同指纹（国家+城市+系统+浏览器+设备+**屏幕分辨率**+语言）≥4 个低互动会话。
  //       屏幕分辨率完全相同是最强判据（1080x600 属非主流分辨率）——比单看滑窗稳，且不受时间跨度限制。
  // ⚠️ 只作提示，不参与 detected / clean 剔除（无法排除「同型号设备的一群人」）。
  const FP_MIN_SESSIONS = 4;
  const fpSig = (x) =>
    [x.country || "?", x.city || "-", x.os || "?", x.browser || "?", x.device || "?", x.screen || "-", x.language || "-"].join("|");
  const fpGroups = new Map();
  for (const x of lowSessions) {
    const k = fpSig(x);
    const g = fpGroups.get(k) || { signature: k, sessions: 0, firstAt: x.firstAt, lastAt: x.firstAt, paths: new Set() };
    g.sessions += 1;
    if (new Date(x.firstAt) < new Date(g.firstAt)) g.firstAt = x.firstAt;
    if (new Date(x.firstAt) > new Date(g.lastAt)) g.lastAt = x.firstAt;
    g.paths.add(firstPathBySession[x.id] || "/");
    fpGroups.set(k, g);
  }
  const fpList = [...fpGroups.values()].filter((g) => g.sessions >= FP_MIN_SESSIONS).sort((a, b) => b.sessions - a.sessions);
  const fpTotal = fpList.reduce((a, g) => a + g.sessions, 0);
  const fpCluster = {
    minSessions: FP_MIN_SESSIONS,
    triggered: fpList.length > 0,
    groups: fpList.length,
    sessions: fpTotal,
    share: s.visitors ? +((fpTotal / s.visitors) * 100).toFixed(1) : 0,
    detail: fpList.map((g) => ({
      signature: g.signature,
      sessions: g.sessions,
      spanMinutes: Math.round((new Date(g.lastAt) - new Date(g.firstAt)) / 60000),
      firstAt: g.firstAt,
      lastAt: g.lastAt,
      pathCount: g.paths.size,
      paths: [...g.paths].slice(0, 4)
    }))
  };

  // 2026-12-09 新增：站长「自测指纹族」（高互动，fpCluster 抓不到）。
  // 为什么必须单列：站长的验收会话往往**高互动**（几十个 pageview / 几十个自定义事件 / 跨数小时），
  // 被 `fpCluster` 的入口条件（只扫 ≤1 浏览且 0 自定义事件）整体排除，只能靠「单会话占 pageview ≥30%」
  // 抓到最大那一个。实测 2026-12-09：7 个会话屏幕全是 Mac 1728x1117（站长已知自测签名），
  // 合计 108/178 = 61% 的 pageview，脚本只标出最大的（60pv / 34%），另 6 个（28+13+3+2+2+1）完全隐形
  // → 浏览 +78%、平均停留 4m02s、浏览/访问 2.66 三项全被污染。
  // 判据：系统+屏幕分辨率命中已知自测签名，不限互动高低、不限时间跨度。
  // ⚠️ 只作提示，不参与 detected / clean 剔除（同分辨率真人也可能存在）。
  const SELF_SIGNATURES = [
    ["Mac OS", "1728x1117"],
    ["Mac OS", "1470x956"],
    ["Windows 10", "1536x864"]
  ];
  const isSelfSig = (x) => SELF_SIGNATURES.some(([os, sc]) => (x.os || "") === os && (x.screen || "") === sc);
  const selfSess = sessList.filter(isSelfSig);
  const selfViews = selfSess.reduce((a, x) => a + (viewsBySession[x.id] || 0), 0);
  const selfFp = {
    signatures: SELF_SIGNATURES.map(([os, sc]) => `${os} · ${sc}`),
    triggered: selfSess.length > 0,
    sessions: selfSess.length,
    share: s.visitors ? +((selfSess.length / s.visitors) * 100).toFixed(1) : 0,
    views: selfViews,
    viewsShare: s.pageviews ? +((selfViews / s.pageviews) * 100).toFixed(1) : 0,
    detail: selfSess
      .map((x) => ({
        id: x.id.slice(0, 8),
        screen: `${x.os || "?"} · ${x.screen || "-"}`,
        firstAt: x.firstAt,
        views: viewsBySession[x.id] || 0,
        events: customBySession[x.id] || 0
      }))
      .sort((a, b) => b.views - a.views)
  };

  // 2026-12-18 新增：第 13 族 ——「搜索探测机器人」（同秒 search|词 + search0|词 成对）。
  // 为什么必须单列：这一族每个会话只发一次搜索，但事件里会带完整 intent|keyword / search| / search0| / site-filter，
  // 于是既绕开 fpCluster（有事件 → 不算「低互动」），又被 humans 口径（≥1 事件即算真人）整个算进真人。
  // 实测：12/14 起出现（品牌名+域名成对查询），12/17 升级为「Linux·1364x1024·en-US 每小时 1 个会话」，
  // 12/18 达 21 个会话（每小时 1 个、全落 `/`、每次 4 事件、同一查询词），把「搜索行为」段（零结果 26/26）与
  // 「真人会话 46」两个数字一起污染（实际真人 14）。
  // 判据：同一会话内出现「同一秒」的 `search|X` 与 `search0|X` 成对 ≥1 次（真人打字不可能零毫秒确认零结果）。
  // ⚠️ 不能按 eventName 全等匹配 —— 事件名被服务端截断到 50 字符，`search|` 与 `search0|` 前缀长度差 1 位，
  //    长词（如中文 URL 编码）两侧截断结果不同（实测 `…%A0%` vs `…%A0`）→ 必须只按「会话 + 秒」配对。
  // 🔴 2026-12-19 修正（误杀真实用户）：app.js logSearch() 对「零结果」会在同一同步帧里先发 `search|词`
  //    再发 `search0|词` → **真实用户只要搜到零结果，必然同秒成对**，不是机器人特征。
  //    实证：12/19 `eb253e72`（成都 Android 364x801，34 分钟 / 6pv / 2 visits，搜「数字人」→ /p/cyberverse
  //    → /p/livetalking → 出站，再搜「实时对话」零结果 → 搜「图生视频」）被旧判据整会话踢出真人。
  //    → 加人类行为护栏：会话 pv≥2、或出现 conv|* / outbound / recommendation-click、或 ≥2 个不同搜索词
  //    的，一律**不算**搜索探针（探针全是 1pv、0 转化、单次搜索）。
  const searchProbeIds = (() => {
    const pvBy = new Map();
    const humanSig = new Set();
    const searchTerms = new Map();
    for (const e of evList) {
      const nm = e.eventName || "";
      if (e.eventType === 1) pvBy.set(e.sessionId, (pvBy.get(e.sessionId) || 0) + 1);
      if (/^conv\|/.test(nm) || nm === "outbound" || /^recommendation-click\|/.test(nm)) humanSig.add(e.sessionId);
      if (/^search\|/.test(nm)) {
        const set = searchTerms.get(e.sessionId) || new Set();
        set.add(nm.slice(0, 40));
        searchTerms.set(e.sessionId, set);
      }
    }
    const zeroKeys = new Set();
    for (const e of evList) {
      if (/^search0\|/.test(e.eventName || "")) zeroKeys.add(`${e.sessionId}@${e.createdAt}`);
    }
    const ids = new Set();
    for (const e of evList) {
      if (!/^search\|/.test(e.eventName || "")) continue;
      if (!zeroKeys.has(`${e.sessionId}@${e.createdAt}`)) continue;
      const id = e.sessionId;
      if ((pvBy.get(id) || 0) >= 2) continue;
      if (humanSig.has(id)) continue;
      if ((searchTerms.get(id)?.size || 0) >= 2) continue;
      ids.add(id);
    }
    return ids;
  })();
  const searchProbe = {
    triggered: searchProbeIds.size > 0,
    sessions: searchProbeIds.size,
    share: s.visitors ? +((searchProbeIds.size / s.visitors) * 100).toFixed(1) : 0,
    detail: [...searchProbeIds].slice(0, 8).map((id) => id.slice(0, 8))
  };

  // 2026-12-11 新增：第六种自动化形态 ——「sitemap 爬虫族」（会执行 JS，1pv/会话，落点几乎全不同）。
  // 为什么必须单列：前几代检测器全部按「时间并发」或「低互动」聚类，而这一族**不并发、跨度长达 8 小时**，
  // 每个会话恰好 1 个 pageview（所以不占 pageview 占比），落点却几乎互不相同 —— 是「读 sitemap 逐条访问」。
  // 实测血统：12/4 Miami·Linux ×10 → 12/5 CN 1920x1080 ×16 → 12/7 Linux 全球代理池 ×9 → 12/11 CN 1280x1200 ×105（占访客 60%）。
  // → 不识别它，日报的访客数 / 跳出率 / 停留 / 浏览访问 / 首页占比五项全部不可用。
  // 判据（三条件同时满足才算，避免误伤真实的小众设备人群）：
  //   ① 同指纹 ≥8 个会话（指纹含**屏幕分辨率**，非主流分辨率是最强判据）
  //   ② 该组内每个会话都 ≤1 次浏览
  //   ③ 去重落点 / 会话数 ≥ 0.9（真人几乎不可能每人落在不同页面）
  //   ④ 组内跨度 ≥60 分钟（排除并发爆发，那由 burst 族负责）
  // ⚠️ 只作提示，不参与 detected / clean 剔除（同型号设备的一群人理论上仍可能存在）。
  const SS_MIN_SESSIONS = 8;
  // 注意：sitemap 爬虫族**不能按带 city 的指纹分组** —— 城市是 IP 反查结果，代理池/机房出网会把同一台机器
  // 拆成十几个 city（实测 12/11 的 105 个会话按 city 分成了 60+ 若干组，只抓到最大那 60 个）。
  // 这里改用「国家+系统+浏览器+设备+屏幕分辨率+语言」，把 city 剔掉。
  const ssSig = (x) => [x.country || "?", x.os || "?", x.browser || "?", x.device || "?", x.screen || "-", x.language || "-"].join("|");
  // 2026-12-13 修正：唯一落点比必须再算一次「成对抓取修正比」。
  // 为什么：这一族 12/13 起升级为「中英两版各抓一次」（同一秒 `/p/X` + `/en/p/X`），
  // 于是每个**产品**占掉 2 个会话，原始比值天然≈0.5 —— 12/13 实测 65 会话 / 48 原始落点 = 0.74、
  // 归一化后 32 个产品 / 65 = 0.49，两个比都过不了 0.9 门槛，于是「爬虫 0 / 真人 14」全错
  // （真值：爬虫 65 + 真人 4–6）。修正比 = 归一化去重产品数 /（会话数 / 2），实测 32/32.5 ≈ 0.98。
  const ssNorm = (p) => String(p || "/").replace(/^\/en(?=\/)/, "").replace(/\?.*$/, "");
  const ssGroups = new Map();
  for (const x of sessList) {
    const k = ssSig(x);
    const g = ssGroups.get(k) || {
      signature: k, ids: [], firstAt: x.firstAt, lastAt: x.firstAt,
      paths: new Set(), npaths: new Set(), maxViews: 0
    };
    g.ids.push(x.id);
    if (new Date(x.firstAt) < new Date(g.firstAt)) g.firstAt = x.firstAt;
    if (new Date(x.firstAt) > new Date(g.lastAt)) g.lastAt = x.firstAt;
    const fp0 = firstPathBySession[x.id] || "/";
    g.paths.add(fp0);
    g.npaths.add(ssNorm(fp0));
    g.maxViews = Math.max(g.maxViews, viewsBySession[x.id] || 0);
    ssGroups.set(k, g);
  }
  const ssList = [...ssGroups.values()]
    .map((g) => {
      const spanMinutes = Math.round((new Date(g.lastAt) - new Date(g.firstAt)) / 60000);
      const pathRatio = g.ids.length ? g.paths.size / g.ids.length : 0;
      const nPathRatio = g.ids.length ? g.npaths.size / g.ids.length : 0;
      // 成对抓取修正：只在样本足够大时启用（≥16 会话且 ≥20 个不同产品），避免小样本误判
      const pairRatio = g.ids.length >= 16 && g.npaths.size >= 20 ? g.npaths.size / (g.ids.length / 2) : 0;
      return { ...g, spanMinutes, pathRatio, nPathRatio, pairRatio };
    })
    .filter(
      (g) =>
        g.ids.length >= SS_MIN_SESSIONS &&
        g.maxViews <= 1 &&
        (g.pathRatio >= 0.9 || g.nPathRatio >= 0.9 || g.pairRatio >= 0.9) &&
        g.spanMinutes >= 60
    )
    .sort((a, b) => b.ids.length - a.ids.length);
  const ssTotal = ssList.reduce((a, g) => a + g.ids.length, 0);
  const ssViews = ssList.reduce((a, g) => a + g.ids.reduce((b, id) => b + (viewsBySession[id] || 0), 0), 0);
  const fpSitemap = {
    minSessions: SS_MIN_SESSIONS,
    triggered: ssList.length > 0,
    groups: ssList.length,
    sessions: ssTotal,
    share: s.visitors ? +((ssTotal / s.visitors) * 100).toFixed(1) : 0,
    views: ssViews,
    viewsShare: s.pageviews ? +((ssViews / s.pageviews) * 100).toFixed(1) : 0,
    detail: ssList.slice(0, 3).map((g) => ({
      signature: g.signature,
      sessions: g.ids.length,
      spanMinutes: g.spanMinutes,
      uniquePaths: g.paths.size,
      uniqueNormPaths: g.npaths.size,
      pathRatio: +g.pathRatio.toFixed(2),
      nPathRatio: +g.nPathRatio.toFixed(2),
      pairRatio: +g.pairRatio.toFixed(2),
      firstAt: g.firstAt,
      lastAt: g.lastAt,
      paths: [...g.paths].slice(0, 4)
    }))
  };

  // 2026-10-17 新增：utm 归因口径。
  // 为什么必须单列：2026-10-17 全天 101 条事件 referrerDomain **全为空**，Umami 的 channel 指标
  // 只认 referrer → 报表里 LLM / Organic / Referral 全 0、100% 记成 Direct。
  // 但同一天有 8 条事件带 `utm_source=chatgpt.com` → **AI 引用流量真实存在，只是 channel 指标看不见**。
  // 结论：判 AI 流量必须看 urlQuery 里的 utm，不能只看 channel，否则会把「AI 渠道恢复」误报成「AI 流量归零」。
  const utmRows = evList.filter((e) => (e.urlQuery || "").includes("utm_"));
  const utmBySource = {};
  utmRows.forEach((e) => {
    const m = (e.urlQuery.match(/utm_source=([^&]+)/) || [])[1] || "(未知)";
    utmBySource[m] = (utmBySource[m] || 0) + 1;
  });
  const utm = {
    total: utmRows.length,
    sessions: new Set(utmRows.map((e) => e.sessionId)).size,
    bySource: utmBySource,
    paths: [...new Set(utmRows.map((e) => `${e.urlPath}?${e.urlQuery}`))].slice(0, 8)
  };

  // ── 真人会话口径（2026-12-12 新增，日报头号指标）─────────────────────
  // 为什么必须放头号：连续两日「报表访客 141 / 真人 11」差 13 倍（12/11 为 173 vs 3–6），
  // 头部指标长期被 sitemap 爬虫族主导，读者第一眼看到的数字与真实增长无关。
  // 判据（正向，不依赖噪音族名单，避免「新爬虫族没被识别就等于真人」）：
  //   ① 会话浏览 ≥2 或 自定义事件 ≥1（1pv/0 事件的会话全部排除）
  //   ② 再剔掉「自测签名」与「sitemap 爬虫族」两个高置信名单
  //   ③ 附带「其中产生过 outbound 的会话数」—— 这才是真正达成的转化
  // ⚠️ 这是**上界**：低互动真人（落地即走）与未被识别的新爬虫族都算在内，
  //    所以只作「真人量级参考」，不能当成精确 UV。真实值通常在此值之下（附下界写法见报告正文）。
  const crawlerIds = new Set([...selfSess.map((x) => x.id), ...ssList.flatMap((g) => g.ids), ...searchProbeIds]);
  const humanCand = sessList.filter((x) => {
    if (crawlerIds.has(x.id)) return false;
    const pv = viewsBySession[x.id] || 0;
    const evN = customBySession[x.id] || 0;
    return pv >= 2 || evN >= 1;
  });
  const humanIds = new Set(humanCand.map((x) => x.id));
  const humanOutbound = new Set(outboundEv.filter((e) => humanIds.has(e.sessionId)).map((e) => e.sessionId));
  const humans = {
    sessions: humanCand.length,
    share: s.visitors ? +((humanCand.length / s.visitors) * 100).toFixed(1) : 0,
    outboundSessions: humanOutbound.size,
    views: humanCand.reduce((a, x) => a + (viewsBySession[x.id] || 0), 0),
    events: humanCand.reduce((a, x) => a + (customBySession[x.id] || 0), 0),
    excludedSelf: selfSess.length,
    excludedCrawler: ssList.reduce((a, g) => a + g.ids.length, 0),
    excludedSearchProbe: searchProbeIds.size
  };

  // ── 搜索行为解析（2026-11-30）─────────────────────────────────────
  // 埋点把搜索词编进事件名（Umami 免费版 /events 不返回 data 字段），格式见 app.js 注释。
  // 事件名里的词是 encodeURIComponent 编码的，这里 decode 还原。
  // 兼容：新埋点上线前，搜索词只在 URL ?q= 里（site-filter 事件），一并纳入搜索词频次。
  const decodeTerm = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const pickEv = (re) => evList.filter((e) => re.test(e.eventName || ""));
  const searchEv = pickEv(/^search\|/);
  const zeroEv = pickEv(/^search0\|/);
  const sceneEv = pickEv(/^scene\|/);
  const suggestEv = pickEv(/^suggest\|/);
  const srcSceneEv = pickEv(/^src-scene\|/);
  const srcSuggestEv = pickEv(/^src-suggest\|/);
  const convDetailEv = pickEv(/^conv\|detail\|/);
  const convOutEv = pickEv(/^conv\|outbound\|/);

  const tallyTerms = (rows, prefixRe) => {
    const m = new Map();
    for (const e of rows) {
      const raw = (e.eventName || "").replace(prefixRe, "");
      const term = decodeTerm(raw) || "(空)";
      const prev = m.get(term) || { term, n: 0, sessions: new Set() };
      prev.n += 1;
      if (e.sessionId) prev.sessions.add(e.sessionId);
      m.set(term, prev);
    }
    return [...m.values()]
      .map((x) => ({ term: x.term, n: x.n, sessions: x.sessions.size }))
      .sort((a, b) => b.n - a.n || a.term.localeCompare(b.term));
  };

  // URL ?q= 兼容口径：只取 type=2 的 site-filter（type=1 的 pageview 是搜索框停顿误记的，
  // 见记忆里的坑，不算搜索行为），避免重复。
  const qUrlEv = evList.filter((e) => String(e.eventType) === "2" && /(?:^|&)q=([^&]*)/.test(e.urlQuery || ""));
  const tallyQUrl = (() => {
    const m = new Map();
    for (const e of qUrlEv) {
      const raw = decodeURIComponent((e.urlQuery.match(/(?:^|&)q=([^&]*)/) || [])[1] || "");
      const term = raw || "(空)";
      const prev = m.get(term) || { term, n: 0, sessions: new Set() };
      prev.n += 1;
      if (e.sessionId) prev.sessions.add(e.sessionId);
      m.set(term, prev);
    }
    return [...m.values()].map((x) => ({ term: x.term, n: x.n, sessions: x.sessions.size })).sort((a, b) => b.n - a.n);
  })();

  const searchLog = {
    available: searchEv.length > 0 || qUrlEv.length > 0,
    searches: searchEv.length,          // 结构化 search| 事件数
    zeroResults: zeroEv.length,
    zeroTerms: tallyTerms(zeroEv, /^search0\|/).slice(0, 12),
    sceneClicks: sceneEv.length,
    sceneTerms: tallyTerms(sceneEv, /^scene\|/).slice(0, 12),
    suggestClicks: suggestEv.length,
    suggestTerms: tallyTerms(suggestEv, /^suggest\|/).slice(0, 12),
    viaScene: srcSceneEv.length,        // 经场景词触发的搜索数
    viaSuggest: srcSuggestEv.length,    // 经联想词触发的搜索数
    convDetail: convDetailEv.length,    // 搜索后点详情
    convOutbound: convOutEv.length,     // 搜索后点外链
    // 搜索词频次：优先结构化事件；为空时回退 URL ?q= 口径（旧埋点兼容）
    topTerms: searchEv.length ? tallyTerms(searchEv, /^search\|/).slice(0, 12) : tallyQUrl.slice(0, 12),
    topTermsSource: searchEv.length ? "结构化事件 search|词" : "URL ?q=（旧埋点兼容）",
    urlQCount: qUrlEv.length,
    // AI 自然语言搜索（2026-12-29，/api/ai-search）：不记录用户原话，只记结果形态、名次与耗时分档
    ai: (() => {
      const count = (re) => pickEv(re).length;
      const byTail = (re) => tallyTerms(pickEv(re), re).map((x) => `${x.term}×${x.n}`).join("、");
      return {
        matched: count(/^ai-search\|matched/),
        empty: count(/^ai-search\|empty/),
        fallback: count(/^ai-search\|fallback/),
        prefetchHit: count(/^ai-prefetch\|hit/),
        pickResults: count(/^ai-pick\|results\|/),
        pickPanel: count(/^ai-pick\|panel\|/),
        pickOutbound: count(/^ai-pick\|outbound\|/),
        refine: count(/^ai-refine\|/),
        constraintOff: count(/^ai-constraint\|off\|/),
        latency: byTail(/^ai-latency\|/),
        pickRanks: byTail(/^ai-pick\|(?:results|panel)\|/)
      };
    })()
  };

  const events = {
    available: evList.length > 0,
    truncated: p.eventLimit ? evList.length >= p.eventLimit : false,
    total: evList.length,
    // 2026-10-16 修正：`total` 是**接口返回的全部事件**（含 pageview + 自定义事件），
    // 旧版把它标成「自定义事件：共 N 条」→ 系统性虚高（如 10/16 标 25 条、实际自定义仅 3 条）。
    // 现拆成三个口径：pageviewTotal / customTotal / customNames。
    pageviewTotal: evList.filter((e) => e.eventType === 1).length,
    customTotal: evList.filter((e) => e.eventType === 2).length,
    customNames: evList
      .filter((e) => e.eventType === 2)
      .reduce((m, e) => ((m[e.eventName] = (m[e.eventName] || 0) + 1), m), {}),
    lowInteraction,
    pairPattern,
    fpCluster,
    selfFp,
    fpSitemap,
    searchProbe,
    humans,
    utm,
    langSwitch: evList.filter((e) => e.eventName === "lang-switch").length,
    outbound: {
      count: outboundEv.length,
      sessions: obRanked.length,
      topCount: obTopN,
      topSession: obTop ? obTop[0] : null,
      clean: obClean,
      ratioUsable,
      cleanRatio: ratioUsable ? +((obClean / visitsClean) * 100).toFixed(0) : null,
      // 2026-10-08 新增：上界口径（不剔除）与最大会话画像，避免单一剔除口径系统性低估
      allRatio: obAllRatio,
      topProfile,
      // 出站归因：placement（card / detail / …）与 target（产品 slug）
      placement: obPlacement.map((x) => ({ placement: x.value, count: x.total })),
      targets: obTargets.map((x) => ({ target: x.value, count: x.total }))
    },
    dominated: domSession
      ? {
          share: +domShare.toFixed(0),
          views: domSession.views,
          visits: domSession.visits,
          country: COUNTRY_LABEL[domSession.country] || domSession.country,
          os: domSession.os,
          browser: BROWSER_LABEL[domSession.browser] || domSession.browser,
          firstAt: domSession.firstAt
        }
      : null,
    topSessions: topSessions.map((x) => ({
      views: x.views,
      visits: x.visits,
      country: COUNTRY_LABEL[x.country] || x.country,
      os: x.os,
      device: DEVICE_LABEL[x.device] || x.device
    })),
    burst,
    dup: { groups: dupGroups, extra: dupExtra }
  };

  const flags = [];
  const note = (lv, t) => flags.push({ lv, t });
  const sampleSmall = s.visitors < 20;

  if (sampleSmall) note("warn", `样本过小（访客 ${s.visitors}），百分比变化不足以判断趋势`);

  // 头号指标：真人会话数（上界口径）。放第一条，避免读者先看到被爬虫放大的访客数。
  note(
    humans.sessions > 0 ? "good" : "warn",
    `**真人会话 ${humans.sessions} 个（占访客 ${humans.share}%）**，其中产生 outbound 的 ${humans.outboundSessions} 个；` +
      `已剔除自测 ${humans.excludedSelf} + sitemap 爬虫族 ${humans.excludedCrawler} + 搜索探测机器人 ${humans.excludedSearchProbe} 个会话（上界口径：低互动真人算在内，实际可达量通常更低）`
  );

  // 噪音：会话口径（进入页）比路径求和更接近真实，优先用它说事
  if (noiseMaterial) {
    note(
      "warn",
      `预览路径噪音：${noise.length} 条路径命中排行，其中 ${noiseEntrySessions} 次会话从预览页进入（占访问 ${noiseSessionShare.toFixed(1)}%）；` +
        `各路径访客合计 ${noiseSum}（此为上限，同一访客访问多个预览页会重复计数）`
    );
    note("warn", "噪音超阈值：下列页面占比与首页占比的读数会被稀释，先看会话口径再下结论");
  } else if (noise.paths > 0) {
    note("good", `预览路径仅 ${noise.paths} 条残留（会话口径 ${noiseEntrySessions} 次），噪音已可控`);
  } else {
    note("good", "无预览路径噪音（追踪守卫生效）");
  }

  if (visitsPerVisitor > 2.5) note("warn", `访问/访客 = ${visitsPerVisitor.toFixed(2)}（正常 1–2.5）—— 提示存在自动化流量`);
  else if (visitsPerVisitor > 0) note("good", `访问/访客 = ${visitsPerVisitor.toFixed(2)} —— 正常`);

  if (viewsPerVisit && viewsPerVisit < 2) note("warn", `浏览/访问 = ${viewsPerVisit.toFixed(2)}（正常 2–4）—— 单页即走比例高`);
  else if (viewsPerVisit > 4.5) note("warn", `浏览/访问 = ${viewsPerVisit.toFixed(2)}（正常 2–4）—— 偏高`);

  if (bounceRate > 60) note("warn", `跳出率 ${bounceRate.toFixed(0)}% 偏高（>60%）`);
  else if (bounceRate > 0 && bounceRate < 50) note("good", `跳出率 ${bounceRate.toFixed(0)}% —— 健康`);

  // 首页占比：噪音偏高时不作正面结论，避免「噪音把首页占比冲低」被误读成内页有承接
  // 2026-10-17 补充：详情页落地的自动化簇（fpCluster / pairPattern）会把首页占比**人为压到 30% 以下**，
  // 与「内页动线改善」长得一模一样 → 只要这两类噪音占比 >30%，首页占比一律不给正面结论。
  const landingNoiseHeavy = (fpCluster.share > 30) || (pairPattern.share > 30) || (fpSitemap.share > 30);
  if (homeShare > 60) note("warn", `首页占 ${homeShare.toFixed(0)}% —— 流量堵在首页，内页动线是短板`);
  else if (homeShare > 0 && !noiseMaterial && !landingNoiseHeavy) note("good", `首页占 ${homeShare.toFixed(0)}% —— 内页有承接`);
  else if (homeShare > 0 && landingNoiseHeavy)
    note(
      "warn",
      `首页占 ${homeShare.toFixed(0)}% **不可采信**：${
        fpSitemap.share > 30
          ? `sitemap 爬虫族占访客 ${fpSitemap.share}%`
          : fpCluster.share > 30
            ? `同画像簇占访客 ${fpCluster.share}%`
            : `低互动重复对占访客 ${pairPattern.share}%`
      }，` + `这些会话几乎全部落在详情页 → 分母被自动化流量抬高，真实首页占比更高`
    );
  else if (homeShare > 0) note("warn", `首页占 ${homeShare.toFixed(0)}%（噪音偏高，该读数不可直接采信）`);

  if (organic > 0) note("good", `自然搜索 ${organic} 人${bing ? `，其中 Bing 系 ${bing} 人` : ""}`);
  if (llm > 0) note("good", `AI 引用（LLM 渠道）${llm} 人`);

  // 2026-12-12 新增：出站「剔最大会话」口径在最大会话本身像真人时系统性地【低估】。
  // 实测 12/12：被剔的 09aab970 是真人（Android 手机、首页搜「铁板神数」命中→点外链、7 个自定义事件），
  // 报表却把它当「最大会话」减掉，给出「干净量 2 次 ≈ 1%」，实际 3 次出站全部来自真人。
  // 判据：topProfile.selfTestSuspect === false（路径/事件/出站都不低）→ 明确提示以下界为失真方向。
  if (events.outbound.topCount > 0 && events.outbound.topProfile && events.outbound.topProfile.selfTestSuspect === false) {
    const tp = events.outbound.topProfile;
    note(
      "warn",
      `出站下界可能低估：被剔的「最大 outbound 会话」画像为 ${tp.pv} 浏览 / ${tp.distinctPaths} 个路径 / ${tp.evCount} 个自定义事件 / 跨度 ${tp.spanMin} 分钟 → 具备真人特征，` +
        `不应作为自动化会话减掉（真实值更接近不剔除口径 ${events.outbound.allRatio}%）`
    );
  }

  // 单个会话把整窗口的 pageview 抬起来 = 自测 / 自动化嫌疑，此时浏览/访问、停留时长都不可用
  if (domSession && domShare > 50) {
    note(
      "warn",
      `单会话刷量：会话 ${String(domSession.id).slice(0, 8)}…（${COUNTRY_LABEL[domSession.country] || domSession.country} · ${domSession.os}）= ${domSession.views} 次浏览，占全窗口 pageview 的 ${domShare.toFixed(0)}%` +
        `→ 浏览/访问、平均停留、浏览总量本窗口不可用`
    );
  }
  if (events.available && events.outbound.clean > 0) {
    note(
      "good",
      `外链点击（outbound）${events.outbound.count} 次，分布在 ${events.outbound.sessions} 个会话` +
        (events.outbound.topCount
          ? `；剔除最大会话（${events.outbound.topCount} 次）后干净量 ${events.outbound.clean} 次` +
            (events.outbound.ratioUsable ? ` ≈ 访问的 ${events.outbound.cleanRatio}%` : "（本窗口访问/访客偏离正常，比率不作数）")
          : "")
    );
  }

  // 并发爆发：与「单会话刷量」相反，它抬高的是访客/访问数而非浏览数
  if (events.burst.detected) {
    const scalesTxt = events.burst.scales.map((x) => `${x.windowSeconds}s/≥${x.minSessions}`).join(" + ");
    note(
      "warn",
      `并发会话爆发：${events.burst.clusters} 簇 / ${events.burst.visitors} 个会话（判据 ${scalesTxt}）` +
        `占访客 ${events.burst.share}% → 访客/访问数被自动化流量抬高；` +
        `剔除后访客 ${events.burst.clean.visitors} / 访问 ${events.burst.clean.visits} / 浏览 ${events.burst.clean.pageviews}`
    );
  }

  // sitemap 爬虫族（1pv / 会话，落点几乎全不同）—— 它不并发、不刷量，只放大访客数
  if (fpSitemap.triggered) {
    const g0 = fpSitemap.detail[0];
    note(
      "warn",
      `sitemap 爬虫族：${fpSitemap.groups} 组 / ${fpSitemap.sessions} 个会话（占访客 ${fpSitemap.share}%），` +
        `最大一组 \`${g0.signature}\` ${g0.sessions} 会话 / 跨度 ${g0.spanMinutes} 分钟 / ${g0.uniquePaths} 个不同落点 / 各 ≤1 浏览 = 逐条读 sitemap 的 JS 爬虫` +
        `→ 访客数被放大，本窗口所有比率指标不可用`
    );
  }

  // 搜索探测机器人（同秒 search|+search0| 成对）—— 污染搜索行为段与真人上界
  if (searchProbe.triggered) {
    note(
      "warn",
      `搜索探测机器人：${searchProbe.sessions} 个会话（占访客 ${searchProbe.share}%）同一秒成对发出 \`search|词\` + \`search0|词\` → ` +
        `已从真人会话上界口径剔除；「搜索行为」段的搜索次数 / 零结果词仍含它们，**不可直接当选品缺口**`
    );
  }

  return {
    source: p.source,
    window: p.window,
    totals: { ...s, bounceRate: +bounceRate.toFixed(1), avgDuration: Math.round(avgDur), prevBounce: +prevBounce.toFixed(1), prevAvgDuration: Math.round(prevAvgDur) },
    derived: { viewsPerVisit: +viewsPerVisit.toFixed(2), visitsPerVisitor: +visitsPerVisitor.toFixed(2) },
    noise: {
      paths: noise.length,
      sumUpper: noiseSum,
      maxSingle: noiseMax,
      shareUpper: +noiseShareUpper.toFixed(1),
      entrySessions: noiseEntrySessions,
      sessionShare: +noiseSessionShare.toFixed(1),
      material: noiseMaterial,
      list: noise
    },
    home: { visitors: homeVisitors, share: +homeShare.toFixed(1) },
    channels: { direct, referral, organic, llm },
    referrers: { bing, google, top: ref.slice(0, 8) },
    events,
    searchLog,
    overseas: { visitors: overseas, share: total ? +((overseas / total) * 100).toFixed(0) : 0 },
    hourly: (p.pageviews?.pageviews || []).map((r) => ({ t: r.x, v: r.y })),
    top: { paths: realPaths.slice(0, 15), entry: m("entry").slice(0, 8), exit: m("exit").slice(0, 8), country: country.slice(0, 12), browser: m("browser").slice(0, 8), device: m("device"), os: m("os").slice(0, 8) },
    flags,
    sampleSmall
  };
}

// ── 报告 ────────────────────────────────────────────────
const tbl = (arr, n = 10) => (arr && arr.length ? arr.slice(0, n).map((r) => `| ${r.x} | ${r.y} |`).join("\n") : "| （无数据） | 0 |");

function buildMarkdown(a) {
  const t = a.totals;
  const c = t.comparison || {};
  const end = new Date(a.window.endAt);
  const start = new Date(a.window.startAt);
  const local = (d) => d.toLocaleString("zh-CN", { timeZone: TZ });

  return `# Umami 流量日报 · ${end.toLocaleDateString("zh-CN", { timeZone: TZ })}

> 窗口：${local(start)} → ${local(end)}（北京时间）
> 取数方式：${a.source === "api" ? "Umami Cloud API（Pro）" : a.source === "cookie" ? "仪表盘内部接口（会话 Cookie，免费版）" : "离线采集文件"}
> 生成时间：${new Date().toLocaleString("zh-CN", { timeZone: TZ })}

## 一、总览（含环比）

${a.overlap?.material ? `> ⚠️ **环比可比性**：上一份日报（\`docs/umami/${a.overlap.file}\`）的窗口与本窗口重叠 **${a.overlap.hours} 小时**${a.overlap.total ? `，本窗口 ${a.overlap.total} 个会话里 **${a.overlap.sessions} 个**在上一份日报中已计过一次` : ""} → **下表「变化」列不可用**，只比较绝对值。\n` : ""}
| 指标 | 本窗口 | 上一窗口 | 变化 |
|---|---|---|---|
| **真人会话（上界）** | **${a.events.humans ? a.events.humans.sessions : "-"}** | ${(c.humanSessions ?? "-")} | ${a.events.humans && typeof c.humanSessions === "number" ? pct(a.events.humans.sessions, c.humanSessions) : "-"} |
| 访客 Visitors | **${t.visitors}** | ${c.visitors ?? "-"} | ${pct(t.visitors, c.visitors)} |
| 访问 Visits | **${t.visits}** | ${c.visits ?? "-"} | ${pct(t.visits, c.visits)} |
| 浏览 Pageviews | **${t.pageviews}** | ${c.pageviews ?? "-"} | ${pct(t.pageviews, c.pageviews)} |
| 跳出率 | **${t.bounceRate}%** | ${t.prevBounce}% | ${t.bounceRate >= t.prevBounce ? "↑恶化" : "↓改善"} |
| 平均停留 | **${fmtDur(t.avgDuration)}** | ${fmtDur(t.prevAvgDuration)} | ${pct(t.avgDuration, t.prevAvgDuration)} |

**派生比值**（判断数据可信度）：
- 浏览/访问 = **${a.derived.viewsPerVisit}**（正常 2–4）
- 访问/访客 = **${a.derived.visitsPerVisitor}**（正常 1–2.5）

## 二、自动判读

${a.flags.map((f) => `- ${f.lv === "good" ? "✅" : "⚠️"} ${f.t}`).join("\n") || "- （无异常）"}

## 三、流量落点

首页访客 **${a.home.visitors}** 人，占总访客 **${a.home.share}%**${a.noise.material ? "（⚠️ 本窗口噪音偏高，该占比被稀释，宜看会话口径）" : ""}${
    a.events.fpCluster && a.events.fpCluster.triggered
      ? `\n\n> ⚠️ **剔除同画像簇后的真实首页占比**：${a.home.visitors} / ${Math.max(a.totals.visitors - a.events.fpCluster.sessions, 1)} ≈ **${(
          (a.home.visitors / Math.max(a.totals.visitors - a.events.fpCluster.sessions, 1)) *
          100
        ).toFixed(0)}%**（同画像簇 ${a.events.fpCluster.sessions} 个会话几乎全部落在详情页，把分母抬高了 ${a.events.fpCluster.share}%）`
      : ""
  }

### 真实页面（已剔除预览路径）

| 路径 | 访客 |
|---|---|
${tbl(a.top.paths, 15)}

### 预览路径噪音

- 命中排行的预览路径：**${a.noise.paths} 条**
- 从预览页进入的会话：**${a.noise.entrySessions} 次**（占访问 ${a.noise.sessionShare}%）← 会话口径，更接近真实
- 各路径访客合计：${a.noise.sumUpper}（占访客 ${a.noise.shareUpper}%）← **上限值**，同一访客访问多个预览页会重复计数
- 单条路径最高：${a.noise.maxSingle} 人

${a.noise.paths ? a.noise.list.slice(0, 8).map((r) => `- \`${r.x}\` — ${r.y} 人`).join("\n") : "- 无（守卫生效）"}

## 四、来源

### 渠道

| 渠道 | 访客 |
|---|---|
| Direct | ${a.channels.direct} |
| Referral | ${a.channels.referral} |
| Organic search | ${a.channels.organic} |
| LLM | ${a.channels.llm} |

### 来源站点（Bing 系合计 ${a.referrers.bing}，Google 系 ${a.referrers.google}）

| 来源 | 访客 |
|---|---|
${tbl(a.referrers.top, 8)}

## 五、地域与设备

海外访客 **${a.overseas.visitors} 人（${a.overseas.share}%）**

| 国家/地区 | 访客 |
|---|---|
${tbl(labeled(a.top.country, COUNTRY_LABEL), 12)}

| 浏览器 | 访客 |
|---|---|
${tbl(labeled(a.top.browser, BROWSER_LABEL), 8)}

| 设备 | 访客 |
|---|---|
${tbl(labeled(a.top.device, DEVICE_LABEL), 6)}

## 六、进入页 / 离开页

| 进入页 | 访客 |
|---|---|
${tbl(a.top.entry, 8)}

| 离开页 | 访客 |
|---|---|
${tbl(a.top.exit, 8)}

## 七、事件与会话口径

${buildEventsSection(a)}

---
*由 \`scripts/umami-report.mjs\` 自动生成 · 只写本地，不入库（避免触发部署）*
`;
}

function buildEventsSection(a) {
  const e = a.events;
  if (!e || !e.available) {
    return "- （事件接口无数据：可能未埋点，或本窗口确实没有事件）";
  }
  const ob = e.outbound;
  const lines = [];
  const names = Object.entries(e.customNames || {})
    .sort((x, y) => y[1] - x[1])
    .map(([k, v]) => `${k} ${v}`)
    .join(" / ");
  lines.push(
    `**事件口径（先看 eventType，别把 pageview 当自定义事件）**：接口共返回 **${e.total}** 条事件` +
      `${e.truncated ? "（⚠️ 已达接口分页上限，实际更多）" : ""}` +
      ` = pageview **${e.pageviewTotal}** 条（type=1） + 自定义事件 **${e.customTotal}** 条（type=2）`
  );
  lines.push("");
  lines.push(
    `其中自定义事件明细：${names || "（无）"}。outbound **${ob.count}** 次、lang-switch **${e.langSwitch}** 次。`
  );
  lines.push("");
  lines.push("> ⚠️ 统计 `?q=` / `?category=` 相关事件时**必须先看 `eventType`**：type=2 的 `site-filter` 不是多记 pageview（10/14 踩过坑）。");
  lines.push("");
  lines.push("### utm 归因（channel 指标的补充口径，AI 流量必看这一栏）");
  lines.push("");
  if (e.utm && e.utm.total > 0) {
    const srcTxt = Object.entries(e.utm.bySource)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `**${k}** ${v} 条`)
      .join(" / ");
    lines.push(`- 本窗口带 utm 的 pageview：**${e.utm.total}** 条，分布在 **${e.utm.sessions}** 个会话 → ${srcTxt}`);
    e.utm.paths.slice(0, 4).forEach((p) => lines.push(`  - \`${p}\``));
    lines.push(
      "- → **有 utm 就说明这条流量是被带过来的（AI 引用 / 站外投放），不是自然直访**。" +
        "Umami 的 channel 只按 referrer 归类，AI 客户端常带 `noreferrer` → channel 会把它记成 Direct，**LLM=0 不可当「没有 AI 流量」**。"
    );
  } else {
    lines.push("- 本窗口没有带 utm 的 pageview → AI 引用 / 投放类流量确为 0（与 channel 的 LLM=0 互证，**这次是真零**）");
  }
  lines.push("");
  lines.push("### 外链点击（outbound）");
  lines.push("");
  lines.push(`- 总次数 **${ob.count}**，分布在 **${ob.sessions}** 个会话`);
  if (ob.topCount) {
    lines.push(
      `- 最大会话 ${String(ob.topSession).slice(0, 8)}… 占 **${ob.topCount}** 次` +
        ` → 剔除后干净量 **${ob.clean}** 次` +
        (ob.ratioUsable ? ` ≈ 访问的 **${ob.cleanRatio}%**` : "（本窗口访问/访客偏离正常，比率不作数）")
    );
    lines.push(
      `- 判读：干净比率 **>40% → 跳出以「达成离开」为主**（目录站正常）；**<15% → 内页动线有问题**。样本 <50 次访问时只作参考`
    );
    if (ob.topProfile) {
      const tp = ob.topProfile;
      lines.push(
        `- **双口径区间**：剔除最大会话 = **${ob.cleanRatio}%**（保守下界）↔ 不剔除 = **${ob.allRatio}%**（上界）。` +
          `真实值在两者之间，谁更接近取决于最大会话是不是真人`
      );
      lines.push(
        `- 最大会话画像：**${tp.pv}** 浏览 / **${tp.distinctPaths}** 个不同路径 / 跨度 **${tp.spanMin}** 分钟 / 自定义事件 **${tp.evCount}** / 同秒重复多出 ${tp.dupExtra} 条 → ` +
          (tp.selfTestSuspect
            ? "**具备自测特征**（路径 ≤2 + 事件 ≤1 + 出站 ≤1，或跨度 >6h）→ 取剔除口径更接近真实"
            : "**具备真人特征**（有自定义事件 / 多次出站）→ 取不剔除口径更接近真实")
      );
      lines.push(
        `- ⚠️ 若上表另有「单会话占 pageview ≥30%」告警且该会话与最大 outbound 会话**不是同一个**，浏览/停留口径仍不可用`
      );
    }
  } else {
    lines.push("- 本窗口没有 outbound 事件");
  }
  // 出站归因（2026-12-03 新增）：回答「哪一层在转化」，别再靠会话行为反推
  if (ob.placement && ob.placement.length) {
    lines.push("");
    lines.push(
      `- **出站归因（placement）**：` +
        ob.placement
          .slice()
          .sort((x, y) => y.count - x.count)
          .map((x) => `\`${x.placement}\` ${x.count} 次`)
          .join(" ｜ ")
    );
    if (ob.targets && ob.targets.length) {
      lines.push(
        `- 出站落点（target）：` +
          ob.targets
            .slice()
            .sort((x, y) => y.count - x.count)
            .slice(0, 8)
            .map((x) => `\`${x.target}\` ×${x.count}`)
            .join("、")
      );
    }
  }

  // ── 搜索行为（2026-11-30）─────────────────────────────────────────
  const sl = a.searchLog;
  if (sl && sl.available) {
    lines.push("");
    lines.push("### 搜索行为");
    lines.push("");
    lines.push(
      `- 搜索 **${sl.searches}** 次（口径：${sl.topTermsSource}）；经场景词触发 **${sl.viaScene}**、经联想词触发 **${sl.viaSuggest}**；` +
        `下拉点击：场景词 **${sl.sceneClicks}**、联想词 **${sl.suggestClicks}**`
    );
    lines.push(
      `- 搜索后转化：点详情 **${sl.convDetail}**、点外链 **${sl.convOutbound}**` +
        (sl.searches > 0 ? `（转化率 ≈ **${(((sl.convDetail + sl.convOutbound) / sl.searches) * 100).toFixed(0)}%**，样本小仅作参考）` : "")
    );
    if (sl.zeroResults > 0) {
      lines.push(`- ⚠️ **零结果搜索 ${sl.zeroResults} 次** —— 用户想要但站内没有，直接暴露选品缺口 / 词典缺失：`);
      for (const x of sl.zeroTerms) lines.push(`  - 「${x.term}」×${x.n}（${x.sessions} 会话）`);
    } else {
      lines.push("- 零结果搜索：**0**（所有搜索都命中了内容）");
    }
    if (sl.topTerms.length) {
      lines.push("- 搜索词 TOP：");
      for (const x of sl.topTerms) lines.push(`  - 「${x.term}」×${x.n}（${x.sessions} 会话）`);
    }
    if (sl.sceneTerms.length) {
      lines.push(`- 场景词点击 TOP：${sl.sceneTerms.slice(0, 8).map((x) => `「${x.term}」×${x.n}`).join("、")}`);
    }
    if (sl.suggestTerms.length) {
      lines.push(`- 联想词点击 TOP：${sl.suggestTerms.slice(0, 8).map((x) => `「${x.term}」×${x.n}`).join("、")}`);
    }
    const ai = sl.ai;
    const aiTotal = ai ? ai.matched + ai.empty + ai.fallback : 0;
    if (aiTotal > 0) {
      const clicks = ai.pickResults + ai.pickPanel + ai.pickOutbound;
      lines.push(
        `- AI 搜索 **${aiTotal}** 次：挑到推荐 **${ai.matched}**、没挑到 **${ai.empty}**、失败回退 **${ai.fallback}**；` +
          `下拉预取命中 **${ai.prefetchHit}**；推荐被点 **${clicks}** 次（结果区 ${ai.pickResults}、下拉 ${ai.pickPanel}、直达官网 ${ai.pickOutbound}）` +
          (ai.matched ? `，采纳率 ≈ **${((clicks / ai.matched) * 100).toFixed(0)}%**` : "")
      );
      lines.push(`  - 追问点击 ${ai.refine}、去掉要求 ${ai.constraintOff}${ai.latency ? `；耗时分档 ${ai.latency}` : ""}${ai.pickRanks ? `；被点名次 ${ai.pickRanks}` : ""}`);
    }
  }
  if (e.dominated && e.dominated.share >= 30) {
    lines.push("");
    lines.push("### ⚠️ 单会话刷量嫌疑");
    lines.push("");
    lines.push(
      `- 最大会话（${e.dominated.country} · ${e.dominated.browser} / ${e.dominated.os}）**${e.dominated.views}** 次浏览 / ${e.dominated.visits} 次访问，` +
        `占全窗口 pageview 的 **${e.dominated.share}%**`
    );
    lines.push(`- 开始时间：${new Date(e.dominated.firstAt).toLocaleString("zh-CN", { timeZone: TZ })}`);
    lines.push("- → 该会话为自测/自动化时，**浏览/访问、平均停留、pageview 总量本窗口均不可用**");
  }
  lines.push("");
  lines.push("### 会话 TOP5（按浏览数）");
  lines.push("");
  lines.push("| 浏览 | 访问 | 地区 | 系统 | 设备 |");
  lines.push("|---|---|---|---|---|");
  lines.push(e.topSessions.length ? e.topSessions.map((s) => `| ${s.views} | ${s.visits} | ${s.country} | ${s.os} | ${s.device} |`).join("\n") : "| （无数据） | | | | |");

  const b = e.burst;
  if (b && b.detected) {
    lines.push("");
    lines.push("### ⚠️ 并发会话爆发（访客数虚增）");
    lines.push("");
    const scalesTxt = (b.scales || []).map((x) => `${x.label} ${x.windowSeconds}s/≥${x.minSessions}`).join(" ｜ ");
    lines.push(
      `- **${b.clusters} 簇 / ${b.visitors} 个独立会话**并发出现，` +
        `占本窗口访客的 **${b.share}%**（判据：${scalesTxt}）`
    );
    for (const c of b.detail.slice(0, 6)) {
      lines.push(
        `  - [${c.scale || "瞬时"}] ${new Date(c.at).toLocaleString("zh-CN", { timeZone: TZ })} ｜ ${c.sessions} 会话 / ${c.events} 次浏览` +
          ` ｜ ${c.countries.join("/")} · ${c.devices.join("/")}` +
          (c.multiCountry ? " ｜ **跨国家/地区**" : "") +
          (c.singlePageOnly ? " ｜ **全部仅 1 次浏览**" : "") +
          ` ｜ 无城市级地理 ${c.noCity}/${c.noCityTotal}` +
          ` ｜ 落点 ${c.paths.join(" ")}`
      );
    }
    lines.push(
      `- **剔除爆发簇后**：访客 **${b.clean.visitors}** / 访问 **${b.clean.visits}** / 浏览 **${b.clean.pageviews}**`
    );
    lines.push(
      "- 机制：Umami 只认 cookie 里的 sessionId，**无共享状态的并行请求每次都会新建 session** →" +
        " 并发抓取/批量打开在报表里表现为「访客数暴涨」而非「浏览数暴涨」。（2026-09-25 新增，此前对该形态完全盲）"
    );
    lines.push("- → 本窗口的访客/访问数不可直接当真人量级；请以上面的「剔除后」三行为准");
  } else if (b && b.nearMiss) {
    const n = b.nearMiss;
    lines.push("");
    lines.push("### ⚠️ 亚阈值并发簇（近失，未达剔除门槛）");
    lines.push("");
    lines.push(
      `- ${new Date(n.at).toLocaleString("zh-CN", { timeZone: TZ })} 起 **${n.spanSeconds} 秒内出现 ${n.sessions} 个全新会话**` +
        `（判据 ${n.windowSeconds}s/≥${n.minSessions}，剔除门槛为 60s/≥6，**本窗口差 ${6 - n.sessions} 个未触发**）`
    );
    lines.push(
      `  - ${n.countries.join("/")}${n.multiCountry ? " ｜ **跨国家/地区**" : ""}` +
        (n.singlePageOnly ? " ｜ **全部仅 1 次浏览**" : "") +
        ` ｜ 无城市级地理 ${n.noCity}/${n.noCityTotal}` +
        ` ｜ 落点 ${n.paths.join(" ")}`
    );
    lines.push("- → **只作提示，未从访客数中剔除**。若连续出现，应下调剔除门槛（改 `BURST_SCALES`）。");
  }
  if (e.pairPattern && e.pairPattern.triggered) {
    const pp = e.pairPattern;
    lines.push("");
    lines.push("### ⚠️ 低互动重复对（成对出现，单会话刷量告警抓不到）");
    lines.push("");
    lines.push(
      `- **${pp.groups} 组 / ${pp.sessions} 个会话**符合「同画像 + ${pp.windowSeconds} 秒内成对出现 + 每次仅 1 次浏览 + 0 个自定义事件」，` +
        `占本窗口访客的 **${pp.share}%**（判据：重复 ≥${pp.minRepeats} 次）`
    );
    for (const g of pp.detail.slice(0, 6)) {
      lines.push(
        `  - ${g.signature.replace(/\|/g, " · ")} ｜ 重复 **${g.repeats}** 次 / ${g.sessions} 会话` +
          ` ｜ 对内间隔 ${g.gapSeconds.length ? `${g.gapSeconds[0]}–${g.gapSeconds[1]}s` : "-"}` +
          ` ｜ 落点 ${g.paths.join(" ")}`
      );
      if (g.samples.length) lines.push(`    - 样本时刻：${g.samples.map((t) => new Date(t).toLocaleString("zh-CN", { timeZone: TZ })).join(" ｜ ")}`);
    }
    lines.push(
      "- 机制：这类访问**单个会话只占少量 pageview**（躲过「单会话刷量 ≥30%」告警），" +
        `**每组只 2 个会话**（躲过 5s/≥4 与 60s/≥6 爆发门槛），但累计可占访客大头 → 会把跳出率抬到 90%+、把浏览/访问压到 1.x。`
    );
    lines.push("- → **只作提示，未从访客数中剔除**（无法排除「同一人双设备/双窗口」）。若此类占比 >50%，本窗口的**跳出率 / 平均停留 / 浏览访问 / 首页占比均不可用**。");
    lines.push("- ⚠️ 本检查与上面的「并发爆发」**可能命中同一批会话，两个数字不可相加**。");
  }
  if (e.fpCluster && e.fpCluster.triggered) {
    const fc = e.fpCluster;
    lines.push("");
    lines.push("### ⚠️ 同画像簇（指纹逐字一致，不受时间跨度限制）");
    lines.push("");
    lines.push(
      `- **${fc.groups} 组 / ${fc.sessions} 个会话**的低互动会话指纹（国家·城市·系统·浏览器·设备·**屏幕分辨率**·语言）**完全相同**，` +
        `每组 ≥${fc.minSessions} 个，合计占本窗口访客的 **${fc.share}%**`
    );
    for (const g of fc.detail.slice(0, 6)) {
      lines.push(
        `  - ${g.signature.replace(/\|/g, " · ")} ｜ **${g.sessions}** 会话` +
          ` ｜ 跨度 ${g.spanMinutes} 分钟（${new Date(g.firstAt).toLocaleString("zh-CN", { timeZone: TZ })} → ` +
          `${new Date(g.lastAt).toLocaleString("zh-CN", { timeZone: TZ })}）` +
          ` ｜ ${g.pathCount} 个不同落点：${g.paths.join(" ")}`
      );
    }
    lines.push(
      "- 判读：非主流分辨率 + 同语言同系统 + 各仅 1 次浏览 0 个自定义事件 + 落点分散在不同详情页（像在读 sitemap）" +
        " = 典型「会执行 JS 的爬虫 / 代理池批量抓取」，但**单个会话只贡献 1 次浏览**，所以躲过所有基于 pageview 占比的告警。"
    );
    lines.push(
      "- → **只作提示，未从访客数中剔除**（无法排除「同型号设备的一群人」）。若占比 >50%：**首页占比会被这类详情页落地会话人为压低**，" +
        "此时**不能用首页占比判断内页动线**，要按「剔除本簇后」重算；跳出率 / 平均停留 / 浏览访问同样不可用。"
    );
    lines.push("- ⚠️ 与「并发爆发」「低互动重复对」可能命中同一批会话，**三个数字不可相加**。");
  }
  if (e.fpSitemap && e.fpSitemap.triggered) {
    const ss = e.fpSitemap;
    lines.push("");
    lines.push("### ⚠️ sitemap 爬虫族（1pv/会话 + 落点几乎全不同，前几代检测器都抓不到）");
    lines.push("");
    lines.push(
      `- **${ss.groups} 组 / ${ss.sessions} 个会话**（占访客 **${ss.share}%**，仅贡献 ${ss.views} 次浏览 = pageview 的 ${ss.viewsShare}%）：` +
        `同指纹、每个会话 ≤1 次浏览、去重落点/会话数 ≥0.9（或归一化落点比 ≥0.9，用于识别中英成对抓取）、跨度 ≥60 分钟`
    );
    for (const g of ss.detail) {
      lines.push(
        `  - \`${g.signature}\` ｜ **${g.sessions}** 会话 ｜ 跨度 ${g.spanMinutes} 分钟 ｜ ${g.uniquePaths} 个不同落点（比值 ${g.pathRatio}；归一化 ${g.uniqueNormPaths} 个产品 / 成对修正比 ${g.pairRatio}）` +
          ` ｜ ${new Date(g.firstAt).toLocaleString("zh-CN", { timeZone: TZ })} → ${new Date(g.lastAt).toLocaleString("zh-CN", { timeZone: TZ })}`
      );
      lines.push(`    · 落点样本：${g.paths.join(" ")}`);
    }
    lines.push(
      "- 判读：**不并发、不刷量、每会话恰好 1 个 pageview**，所以躲过「单会话刷量」「并发爆发」「低互动重复对」全部判据；" +
        "但落点逐条几乎互不相同 + 跨度数小时 = 按 sitemap 顺序遍历的 JS 爬虫。"
    );
    lines.push(
      "- → **只作提示，未从访客数中剔除**（理论上同型号设备的一群人仍可能命中）。若占比 >30%：" +
        "**访客数、跳出率、平均停留、浏览/访问、首页占比五项全部不可用**，判真人量级请逐会话还原（真人通常 ≥2pv 或有自定义事件）。"
    );
    lines.push("- ⚠️ 与「并发爆发」「低互动重复对」「同画像簇」可能命中同一批会话，**四个数字不可相加**。");
  }
  if (e.searchProbe && e.searchProbe.triggered) {
    const sp = e.searchProbe;
    lines.push("");
    lines.push("### ⚠️ 搜索探测机器人（同一秒 `search\\|词` + `search0\\|词` 成对）");
    lines.push("");
    lines.push(
      `- **${sp.sessions} 个会话**（占访客 **${sp.share}%**）在同一秒内成对发出 \`search|词\` 与 \`search0|词\`，` +
        `并附带 \`intent|keyword\` + \`site-filter\` → 真人打字不可能零毫秒确认「零结果」`
    );
    lines.push(`  - 样本会话：${sp.detail.map((x) => `\`${x}\``).join(" ")}`);
    lines.push(
      "- 判读：这类会话**不并发、不刷量、每个只占 1 个 pageview**，却因带完整搜索事件而绕开「低互动」类判据 → " +
        "「搜索行为」段的搜索次数 / 零结果词、以及「真人会话（上界）」都被它整族抬高。"
    );
    lines.push("- → 已从「真人会话」上界口径中剔除；**搜索行为段仍为原始口径，定选品缺口前必须按会话剔掉这一类**。");
  }
  if (e.selfFp && e.selfFp.triggered) {
    const sf = e.selfFp;
    lines.push("");
    lines.push("### ⚠️ 站长自测指纹族（高互动，同画像簇抓不到）");
    lines.push("");
    lines.push(
      `- **${sf.sessions} 个会话**的系统·屏幕分辨率命中已知自测签名（${sf.signatures.join(" ／ ")}），` +
        `占访客 **${sf.share}%**，却贡献 **${sf.views}** 次浏览 = 本窗口 pageview 的 **${sf.viewsShare}%**`
    );
    for (const g of sf.detail.slice(0, 8)) {
      lines.push(
        `  - \`${g.id}\` ｜ ${g.screen} ｜ ${g.views} 浏览 / ${g.events} 自定义事件 ｜ ` +
          `${new Date(g.firstAt).toLocaleString("zh-CN", { timeZone: TZ })}`
      );
    }
    lines.push(
      "- 判读：这类会话**高互动**（几十 pv / 多个事件 / 跨数小时），被「同画像簇」的入口条件（≤1 浏览且 0 事件）整体排除，" +
        "只靠「单会话占 pageview ≥30%」能抓到最大那一个 → 其余会话隐形。"
    );
    lines.push(
      "- → 若占比 >30%：**浏览/访问、平均停留、pageview 总量、跳出率本窗口均不可用**；" +
        "判真人量级请用「会话数 − 自测 − 机器族」，不要看访客数。"
    );
  }
  if (e.lowInteraction && e.lowInteraction.sessions > 0) {
    const li = e.lowInteraction;
    lines.push("");
    lines.push("### 低互动会话占比（本窗口比率类指标的「含水分母」）");
    lines.push("");
    lines.push(
      `- 全窗口 **${li.sessions} 个会话**（占访客 **${li.share}%**）为「≤1 次浏览且 0 个自定义事件」（典型：落地即走），` +
        `贡献浏览 **${li.views}** 次（占 pageview **${li.viewsShare}%**）`
    );
    lines.push("- 判读：占比越高，跳出率越被这一类会话主导；**样本 <50 访客时不要据此下趋势结论**。");
  }
  if (e.dup.extra > 0) {
    lines.push("");
    lines.push("### 同秒重复上报");
    lines.push("");
    lines.push(`- 同会话 + 同 URL + 同秒出现多次 pageview：**${e.dup.groups} 组，多出 ${e.dup.extra} 条**`);
    lines.push("- 历史成因：`app.js` 的 `syncURL()` 每次筛选/搜索都会 `history.replaceState()`，");
    lines.push("  而 Umami 官方脚本对 `pushState`/`replaceState` 挂钩并上报 pageview（URL 变化即记 1 次）");
    lines.push("- **已于 2026-10-11 修复**：`syncURL()` 改为调用 `History.prototype.replaceState`（绕过被挂钩的");
    lines.push("  实例方法），URL 照常更新但不再触发 pageview；筛选行为改由自定义事件 `site-filter` 上报。");
    lines.push("- → 若此后仍出现同秒重复，属**新成因**，需要重新排查而非归因于筛选");
  }
  return lines.join("\n");
}

// ── 主流程 ───────────────────────────────────────────────
let payload;
try {
  if (FROM) {
    payload = await payloadFromFile(FROM);
  } else {
    // 优先级：会话 Cookie（免费版）→ 官方 API（Pro）
    try {
      payload = await payloadFromCookie();
    } catch (e) {
      if (e.message !== "NO_COOKIE") throw e;
      payload = await payloadFromApi();
    }
  }
} catch (e) {
  if (e.message === "NEED_LOGIN") {
    console.error(
      [
        "Umami 登录态已失效（cookie 过期或被登出）。",
        "",
        "恢复方式：",
        "  1) 用采集时那个浏览器 profile 打开 https://cloud.umami.is 并登录",
        "  2) 执行 scripts/umami-cookie.js 的内容，拿到新的 cookieHeader",
        "  3) printf '%s' '<cookieHeader>' > ~/.workbuddy/umami-cookie && chmod 600 ~/.workbuddy/umami-cookie"
      ].join("\n")
    );
    process.exit(4);
  }
  if (e.message === "EMPTY") {
    console.error("接口返回空数据：确认账号对该站点有权限，或窗口内确实没有访问。");
    process.exit(5);
  }
  if (e.message === "NO_KEY") {
    console.error(
      [
        "既没有会话 Cookie（~/.workbuddy/umami-cookie），也没有 API Key。",
        "",
        "· 免费版：用 scripts/umami-cookie.js 提取一次会话 cookie（有效期约 1 个月）",
        "· Pro 版：把 API Key 写入 ~/.workbuddy/umami-api-key"
      ].join("\n")
    );
    process.exit(2);
  }
  console.error("取数失败：" + e.message);
  process.exit(3);
}

const a = analyze(payload);
a.overlap = await detectPrevOverlap(a.window, payload.sessions);
if (a.overlap?.material) {
  a.flags.unshift({
    lv: "warn",
    t:
      `环比不可比：上一份日报 \`docs/umami/${a.overlap.file}\` 的窗口与本窗口重叠 **${a.overlap.hours} 小时**` +
      (a.overlap.total
        ? `；本窗口 ${a.overlap.total} 个会话里有 **${a.overlap.sessions} 个**在上一份日报中已经计过`
        : "") +
      ` → 「访客 / 浏览」的百分比变化是**重叠伪影**，只看绝对值，不看环比`
  });
}

if (JSON_ONLY) {
  console.log(JSON.stringify(a, null, 2));
  process.exit(0);
}

const outDir = path.join(ROOT, "docs", "umami");
await mkdir(outDir, { recursive: true });
const stamp = new Date(a.window.endAt).toISOString().slice(0, 10);
const outFile = path.join(outDir, `${stamp}.md`);
await writeFile(outFile, buildMarkdown(a), "utf8");

console.log(`✅ 报告已生成：${outFile}`);
console.log(`窗口：${new Date(a.window.startAt).toLocaleString("zh-CN", { timeZone: TZ })} → ${new Date(a.window.endAt).toLocaleString("zh-CN", { timeZone: TZ })}`);
if (a.events && a.events.humans) {
  const h = a.events.humans;
  console.log(`真人会话 ${h.sessions}（占访客 ${h.share}%，含 outbound ${h.outboundSessions}）｜已剔自测 ${h.excludedSelf} + 爬虫 ${h.excludedCrawler} + 搜索探测 ${h.excludedSearchProbe || 0}`);
}
console.log(`访客 ${a.totals.visitors}（${pct(a.totals.visitors, (a.totals.comparison || {}).visitors)}）｜访问 ${a.totals.visits}｜浏览 ${a.totals.pageviews}`);
console.log(`跳出率 ${a.totals.bounceRate}%｜平均停留 ${fmtDur(a.totals.avgDuration)}｜浏览/访问 ${a.derived.viewsPerVisit}｜访问/访客 ${a.derived.visitsPerVisitor}`);
console.log(`首页占比 ${a.home.share}%｜预览噪音：${a.noise.paths} 条路径 / 会话口径 ${a.noise.entrySessions} 次（${a.noise.sessionShare}%）${a.noise.material ? " ⚠️ 超阈值" : ""}`);
console.log(`渠道：Direct ${a.channels.direct} / Referral ${a.channels.referral} / Organic ${a.channels.organic} / LLM ${a.channels.llm}`);
console.log(`Bing 系 ${a.referrers.bing}｜海外 ${a.overseas.visitors} 人（${a.overseas.share}%）`);
if (a.overlap?.material) {
  console.log(
    `⚠️ 环比不可比：与上一份日报（${a.overlap.file}）窗口重叠 ${a.overlap.hours}h` +
      (a.overlap.total ? `，本窗口 ${a.overlap.total} 个会话里 ${a.overlap.sessions} 个已在前一份计过` : "") +
      ` → 不看百分比，只看绝对值`
  );
}
if (a.events?.available) {
  const ob = a.events.outbound;
  console.log(
    `outbound ${ob.count} 次 / ${ob.sessions} 会话（剔除最大会话后 ${ob.clean} 次${ob.ratioUsable ? ` ≈ 访问 ${ob.cleanRatio}%` : "，比率不可用"}；不剔除 ${ob.allRatio}%）｜lang-switch ${a.events.langSwitch}`
  );
  if (ob.placement && ob.placement.length) {
    console.log(
      `出站归因：${ob.placement
        .slice()
        .sort((x, y) => y.count - x.count)
        .map((x) => `${x.placement} ${x.count}`)
        .join(" / ")}`
    );
  }
  if (a.events.dominated && a.events.dominated.share >= 30) {
    console.log(
      `⚠️ 单会话占 pageview ${a.events.dominated.share}%（${a.events.dominated.country} · ${a.events.dominated.os}）→ 浏览/停留口径不可用`
    );
  }
  const b = a.events.burst;
  if (b && b.detected) {
    const scalesTxt = (b.scales || []).map((x) => `${x.label}${x.windowSeconds}s/≥${x.minSessions}`).join("+");
    console.log(
      `⚠️ 并发爆发：${b.clusters} 簇 / ${b.visitors} 会话（判据 ${scalesTxt}，占访客 ${b.share}%）→ ` +
        `剔除后 访客 ${b.clean.visitors} / 访问 ${b.clean.visits} / 浏览 ${b.clean.pageviews}`
    );
  } else if (b && b.nearMiss) {
    const n = b.nearMiss;
    console.log(
      `⚠️ 亚阈值簇：${n.spanSeconds}s 内 ${n.sessions} 个新会话（${n.countries.join("/")}，` +
        `判据 ${n.windowSeconds}s/≥${n.minSessions} 未达剔除门槛 60s/≥6）→ 只提示，未剔除`
    );
  }
  const pp = a.events.pairPattern;
  if (pp && pp.triggered) {
    console.log(
      `⚠️ 低互动重复对：${pp.groups} 组 / ${pp.sessions} 会话（同画像 + ${pp.windowSeconds}s 内成对，占访客 ${pp.share}%）→ ` +
        `跳出率/停留/浏览访问/首页占比本窗口不可用`
    );
    for (const g of pp.detail.slice(0, 3)) {
      console.log(
        `    · ${g.signature.replace(/\|/g, " · ")} 重复 ${g.repeats} 次 / ${g.sessions} 会话` +
          `${g.gapSeconds.length ? `，对内间隔 ${g.gapSeconds[0]}–${g.gapSeconds[1]}s` : ""} ｜ 落点 ${g.paths.join(" ")}`
      );
    }
  }
  const li = a.events.lowInteraction;
  if (li && li.sessions > 0) {
    console.log(`低互动会话（≤1 浏览 + 0 自定义事件）：${li.sessions} 个（占访客 ${li.share}%）／浏览 ${li.views} 次（占 ${li.viewsShare}%）`);
  }
  if (a.searchLog && a.searchLog.available) {
    const sl = a.searchLog;
    console.log(
      `搜索行为：${sl.searches} 次搜索（场景词触发 ${sl.viaScene} / 联想词触发 ${sl.viaSuggest}）` +
        `、零结果 ${sl.zeroResults}、下拉点击 场景${sl.sceneClicks}/联想${sl.suggestClicks}` +
        `、搜索后转化 详情${sl.convDetail}/出站${sl.convOutbound}`
    );
    if (sl.topTerms.length) console.log(`  搜索词 TOP：${sl.topTerms.slice(0, 8).map((x) => `${x.term}×${x.n}`).join("、")}`);
    if (sl.zeroTerms.length) console.log(`  ⚠️ 零结果词：${sl.zeroTerms.map((x) => `${x.term}×${x.n}`).join("、")}`);
  }
  const fc = a.events.fpCluster;
  if (fc && fc.triggered) {
    console.log(
      `⚠️ 同画像簇：${fc.groups} 组 / ${fc.sessions} 会话指纹完全一致（含屏幕分辨率，每组 ≥${fc.minSessions}），占访客 ${fc.share}% → ` +
        `首页占比会被详情页落地会话人为压低，不可用`
    );
    for (const g of fc.detail.slice(0, 3)) {
      console.log(
        `    · ${g.signature.replace(/\|/g, " · ")} ${g.sessions} 会话 / 跨度 ${g.spanMinutes}m / ${g.pathCount} 个落点`
      );
    }
  }
  const sf = a.events.selfFp;
  if (sf && sf.triggered) {
    console.log(
      `⚠️ 自测指纹族：${sf.sessions} 会话命中站长自测签名（${sf.signatures.join(" / ")}），占访客 ${sf.share}%，` +
        `却占 pageview ${sf.viewsShare}%（${sf.views} 次）→ 浏览/停留/浏览访问不可用`
    );
  }
  const ss = a.events.fpSitemap;
  if (ss && ss.triggered) {
    console.log(
      `⚠️ sitemap 爬虫族：${ss.groups} 组 / ${ss.sessions} 会话占访客 ${ss.share}%（各 ≤1 浏览、落点几乎全不同）` +
        `→ 访客数与全部比率指标不可用，判真人须逐会话还原`
    );
    for (const g of ss.detail) {
      console.log(`    · ${g.signature.replace(/\|/g, " · ")} ${g.sessions} 会话 / 跨度 ${g.spanMinutes}m / ${g.uniquePaths} 个不同落点`);
    }
  }
  const spb = a.events.searchProbe;
  if (spb && spb.triggered) {
    console.log(
      `⚠️ 搜索探测机器人：${spb.sessions} 会话（占访客 ${spb.share}%）同秒 search|+search0| 成对 → 已剔出真人上界；搜索行为段仍含它们`
    );
  }
}
