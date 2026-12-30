// ── 本地相关度排序（浏览器 / 边缘函数 / 测试 / 评测脚本共用，纯计算，不碰 DOM）──
// 为什么需要它：旧逻辑只做「命中 / 不命中」过滤，命中后按收录时间倒序。
//   搜「抠图」会把顺手提了一句抠图的电子印章工具排在专做抠图的产品前面。
// 做法：把查询拆成词项（拉丁词 + 中文二元组 + 同义词短语），按字段加权（名称 > 分类 > 简介），
//   乘以 IDF（越少见的词越有区分度），再叠加「覆盖率」与用户约束（免费 / 免注册 / 本地处理…）。
// 成本：5k 产品 × 十几个词项的 includes，浏览器里个位数毫秒。
import { SYNONYMS } from "./semantic-search.js";

const norm = (value = "") => String(value).toLowerCase().normalize("NFKC").replace(/\s+/g, " ").trim();

// 用户约束：键名与 AI 接口共用（ai-search-core.js 会校验同一组键）。
// ask = 用户话里出现就算提出了这个要求；has = 产品文本里出现就算满足。
export const CONSTRAINTS = Object.freeze({
  free: {
    zh: "免费", en: "Free",
    ask: /免费|不要钱|不花钱|不想花钱|不用花钱|白嫖|零成本|\bfree\b/iu,
    has: /免费|\bfree\b/iu, cat: "免费工具"
  },
  noLogin: {
    zh: "免注册", en: "No sign-up",
    ask: /免注册|不用注册|无需注册|不注册|免登录|不用登录|无需登录|不登录|no (?:sign.?up|login|account)|without (?:an )?account/iu,
    has: /免注册|无需注册|不用注册|不需要注册|免登录|无需登录|不用登录|no (?:sign.?up|login|account)|without (?:an )?account/iu
  },
  local: {
    zh: "本地处理", en: "Runs locally",
    ask: /本地处理|本地|离线|(?:不必|不用|无需|不要|不)(?:再)?上传|隐私|端侧|offline|(?:runs?\s+)?locally|on.?device|privacy|without uploading|no uploads?/iu,
    has: /本地|离线|不上传|浏览器内|浏览器本地|端侧|offline|locally|on.?device|in.?browser/iu
  },
  extension: {
    zh: "浏览器扩展", en: "Browser extension",
    ask: /插件|扩展|extension|add.?on|chrome/iu,
    has: /插件|扩展|extension|add.?on/iu, cat: "浏览器扩展"
  },
  mobile: {
    zh: "手机可用", en: "Mobile",
    ask: /手机|移动端|安卓|苹果手机|iphone|ios|android|小程序|\b(?:app|mobile)\b/iu,
    has: /手机|移动端|安卓|iphone|ios|android|小程序|app store/iu
  },
  openSource: {
    zh: "开源", en: "Open source",
    ask: /开源|github|open.?source|self.?host|自部署|私有化/iu,
    has: /开源|github|open.?source|self.?host|自部署|私有化/iu
  }
});
export const CONSTRAINT_KEYS = Object.freeze(Object.keys(CONSTRAINTS));

export function constraintLabel(key, locale = "zh") {
  return CONSTRAINTS[key]?.[locale === "en" ? "en" : "zh"] || "";
}

export function detectConstraints(query) {
  const text = norm(query);
  return CONSTRAINT_KEYS.filter((key) => CONSTRAINTS[key].ask.test(text));
}

// 口水词 / 需求句的骨架词：先切掉再分词，否则「我想」「最好」这类二元组会污染打分。
const ZH_STOP = /我想要|我想|我要|我需要|需要|帮我|帮忙|麻烦|请问|请|一下|一个|一款|一些|几个|几张|这些|这几|那个|这个|有没有|有什么|什么|哪些|哪个|推荐|找个|找一个|找一款|找|能不能|能否|可不可以|可以|怎么|如何|怎样|最好|比较|好用的|好用|靠谱的|靠谱|的话|的|了|吗|呢|吧|把|给|将|用来|用于|使用|在线|网页版|网站|软件|应用|工具|产品|东西|免费|不要钱|不用|无需|免注册|免登录|注册|登录|并且|而且|还有|然后|和|或者|以及/gu;
// 过于宽泛的触发词：「去 AI 味」「AI 画图」里的 ai 不该把 ChatGPT 一类产品全拉进来
const GENERIC_TRIGGERS = new Set(["ai"]);
const EN_STOP = new Set("i me my we our you want need wanna to a an the for of in on at by with without and or but is are be can could would should do does how what which where who that this these those some any something tool tools app apps website site online free best good please help find looking look me get make let lets just also really".split(" "));

function latinTokens(text) {
  return (text.match(/[a-z0-9][a-z0-9+#.\-]*/g) || [])
    .map((w) => w.replace(/[.\-]+$/, ""))
    .filter((w) => w.length >= 2 && !EN_STOP.has(w));
}

// 中文：按非汉字切段，每段出二元组；单字段落保留单字（如「图」）。
function hanTokens(text) {
  const out = [];
  for (const run of text.match(/\p{Script=Han}+/gu) || []) {
    if (run.length === 1) { out.push(run); continue; }
    for (let i = 0; i < run.length - 1; i++) out.push(run.slice(i, i + 2));
  }
  return out;
}

/**
 * 把用户输入拆成带权词项。
 * @returns {{raw:string, terms:{t:string,w:number}[], constraints:string[]}}
 */
export function analyzeQuery(query, { extraTerms = [] } = {}) {
  const raw = norm(query);
  const terms = new Map();
  const add = (t, w) => {
    const key = norm(t);
    if (!key || key.length < 1) return;
    terms.set(key, Math.max(terms.get(key) || 0, w));
  };
  if (!raw) return { raw, terms: [], constraints: [] };
  const constraints = detectConstraints(raw);

  // 1) 整串（短输入时最有用：产品名、分类名、场景词）；需求句不加，整句不可能出现在产品文本里
  if (raw.length <= 24 && raw.replace(ZH_STOP, "") === raw) add(raw, 1.6);
  // 2) 同义词：输入里包含词典触发词，就把整组同义词当短语加进来
  for (const [trigger, group] of Object.entries(SYNONYMS)) {
    if (trigger.length >= 2 && !GENERIC_TRIGGERS.has(trigger) && raw.includes(trigger)) group.forEach((word) => add(word, 0.9));
  }
  // 3) 去口水词后分词
  const stripped = raw.replace(ZH_STOP, " ").replace(/[，。、！？；：,.!?;:()（）【】\[\]"'“”‘’/\\|]+/g, " ");
  for (const word of latinTokens(stripped)) add(word, 1);
  for (const gram of hanTokens(stripped)) add(gram, gram.length === 1 ? 0.35 : 1);
  // 4) 外部词项（AI 提取的关键词、本地任务模板词）
  for (const term of extraTerms) {
    const t = norm(term);
    if (t.length >= 2) add(t, 1.1);
    for (const [trigger, group] of Object.entries(SYNONYMS)) if (t === trigger) group.forEach((word) => add(word, 0.8));
  }
  return { raw, terms: [...terms].map(([t, w]) => ({ t, w })), constraints };
}

/**
 * 建索引：每个产品预先拼好归一化后的字段文本。
 * @param {object[]} projects
 * @param {{text?:(p)=>string}} options text 用于英文界面追加机翻描述
 */
export function createSearchIndex(projects, { text } = {}) {
  const docs = (projects || []).map((p) => {
    const cats = (p.categories || []).join(" ");
    return {
      p,
      name: norm(p.name),
      cats: norm(cats),
      desc: norm([p.description, text ? text(p) : ""].join(" ")),
      catList: p.categories || []
    };
  });
  return { docs, size: docs.length };
}

const FIELD_W = { name: 3, cats: 1.4, desc: 1 };

/**
 * 给索引里的产品打相关度分。只返回 score > 0 的。
 * @returns {{p:object, score:number, coverage:number}[]} 按分数降序
 */
export function rankProjects(index, query, { extraTerms = [], constraints = null, filter = null, analysis = null } = {}) {
  const a = analysis || analyzeQuery(query, { extraTerms });
  const docs = filter ? index.docs.filter((d) => filter(d.p)) : index.docs;
  if (!a.terms.length || !docs.length) return [];
  const N = Math.max(index.size, 1);
  const wanted = constraints || a.constraints;
  const hits = new Float64Array(docs.length);
  const covered = new Float64Array(docs.length);
  let totalWeight = 0;
  for (const { t, w } of a.terms) {
    const fields = new Uint8Array(docs.length);
    let df = 0;
    for (let i = 0; i < docs.length; i++) {
      const d = docs[i];
      let f = 0;
      if (d.name.includes(t)) f |= 1;
      if (d.cats.includes(t)) f |= 2;
      if (d.desc.includes(t)) f |= 4;
      if (f) { fields[i] = f; df++; }
    }
    if (!df) continue;
    // BM25 风格 IDF，过于常见（> 1/3 的产品都有）的词几乎不计分
    const idf = Math.max(0.05, Math.log(1 + (N - df + 0.5) / (df + 0.5)));
    totalWeight += w;
    for (let i = 0; i < docs.length; i++) {
      const f = fields[i];
      if (!f) continue;
      const fw = (f & 1 ? FIELD_W.name : 0) + (f & 2 ? FIELD_W.cats : 0) + (f & 4 ? FIELD_W.desc : 0);
      hits[i] += w * idf * fw;
      covered[i] += w;
    }
  }
  const out = [];
  for (let i = 0; i < docs.length; i++) {
    if (!hits[i]) continue;
    const d = docs[i];
    const coverage = totalWeight ? covered[i] / totalWeight : 0;
    let score = hits[i] * (0.55 + coverage);
    if (d.name === a.raw) score *= 4;
    else if (a.raw.length >= 2 && d.name.startsWith(a.raw)) score *= 2;
    for (const key of wanted) {
      const c = CONSTRAINTS[key];
      if (!c) continue;
      if (c.has.test(d.desc) || c.has.test(d.name) || (c.cat && d.catList.includes(c.cat))) score *= 1.3;
    }
    if (d.p.status === "inactive") score *= 0.4;
    out.push({ p: d.p, score, coverage });
  }
  return out.sort((x, y) => y.score - x.score || String(y.p.addedAt || "").localeCompare(String(x.p.addedAt || "")));
}

/** 只保留「足够相关」的结果：相对头部分数的阈值，避免长尾噪声。 */
export function relevantSlice(ranked, { ratio = 0.16, max = 240 } = {}) {
  if (!ranked.length) return [];
  const floor = ranked[0].score * ratio;
  return ranked.filter((r) => r.score >= floor).slice(0, max);
}