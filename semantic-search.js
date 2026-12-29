// ── 前端语义搜索（零后端）────────────────────────────────────────────
// 目标：让「去掉图片背景」「写论文」「把视频转文字」这类大白话也能命中对应产品，
//       而不是只能搜到名字里恰好含这些字的结果。
//
// 原理：不引 LLM、不调接口。用一个「场景词 → 同义词组」词典把用户查询扩展，
//       匹配时「组内任一命中即可（OR），组间都要命中（AND）」。
//       例：输入「去背景」→ 扩展为 [抠图, remove bg, 背景移除, 去背] 组 →
//       任一出现在产品文本里即命中该组。
//
// 与 app.js 的关系：
//   · expandQuery(q)   → 返回词组数组，供 app.js 的 filteredProjects 做 OR/AND 匹配
//   · suggest(q, data) → 返回联想词（产品名/标签前缀匹配），供下拉框
//   · 本文件不碰 DOM、不碰渲染，只做纯计算，app.js 负责交互。

// 场景/同义词词典。key 是「触发词」（用户可能输入的），value 是命中该意图的一组词。
// 覆盖：图片、视频、文档、写作、效率、开发、翻译、AI 等高频意图。
// 每个词组里的词都应是「出现在产品 name/description/categories 里的实际词」，
// 否则扩展了也匹配不到。
export const SYNONYMS = {
  // —— 图片处理 ——
  "抠图": ["抠图", "去背景", "去背", "remove bg", "remove background", "背景移除", "背景去除", "cutout"],
  "去背景": ["抠图", "去背景", "去背", "remove bg", "remove background", "背景移除", "背景去除", "cutout"],
  "去背": ["抠图", "去背景", "去背", "remove bg", "背景移除", "cutout"],
  "修图": ["修图", "图片编辑", "photo editor", "图像编辑", "ps", "照片编辑"],
  "压缩图片": ["压缩", "图片压缩", "compress", "image compress", "缩小图片"],
  "图片压缩": ["压缩", "图片压缩", "compress", "image compress", "缩小图片"],
  "识图": ["识图", "ocr", "图片识别", "以图搜图", "image recognition", "图像识别"],
  "以图搜图": ["以图搜图", "识图", "图片搜索", "image search", "reverse image"],
  "生成图片": ["生成图片", "ai 绘画", "文生图", "image generation", "ai image", "画图", "绘图"],
  "画图": ["生成图片", "ai 绘画", "文生图", "image generation", "ai image", "画图", "绘图"],
  "头像": ["头像", "avatar", "卡通头像", "头像生成"],

  // —— 视频 ——
  "视频转文字": ["视频转文字", "字幕", "转录", "transcript", "speech to text", "语音转文字", "video to text"],
  "字幕": ["字幕", "subtitle", "字幕生成", "自动字幕", "transcript"],
  "去水印": ["去水印", "watermark", "移除水印", "remove watermark"],
  "视频剪辑": ["视频剪辑", "video editor", "剪辑", "视频编辑", "剪视频"],
  "数字人": ["数字人", "virtual human", "avatar video", "ai 主播", "口播"],
  "短剧": ["短剧", "short drama", "短剧生成", "ai 短剧"],

  // —— 文档 / PDF ——
  "pdf": ["pdf", "pdf 编辑", "pdf editor", "pdf 转换", "pdf 合并", "pdf 压缩"],
  "pdf转word": ["pdf 转 word", "pdf to word", "pdf 转换", "格式转换"],
  "文档": ["文档", "document", "docx", "文档处理", "文档办公"],
  "表格": ["表格", "excel", "csv", "电子表格", "spreadsheet"],
  "简历": ["简历", "resume", "cv", "求职", "简历生成"],
  "论文": ["论文", "paper", "学术", "academic", "写作", "essay"],

  // —— 写作 / 文本 ——
  "写作": ["写作", "write", "文案", "写作助手", "ai 写作", "content"],
  "改写": ["改写", "rewriter", "重写", "润色", "paraphrase", "去 ai 味", "humanize"],
  "去ai味": ["去 ai 味", "humanize", "ai 检测", "降 ai", "改写", "润色"],
  "翻译": ["翻译", "translate", "translation", " translator", "多语言"],
  "校对": ["校对", "grammar", "拼写", "检查", "proofread"],

  // —— 效率 / 办公 ——
  "待办": ["待办", "todo", "任务", "task", "清单", "to-do"],
  "笔记": ["笔记", "note", "知识库", "笔记管理", "second brain"],
  "番茄钟": ["番茄钟", "pomodoro", "专注", "focus", "计时"],
  "日历": ["日历", "calendar", "日程", "排期"],
  "思维导图": ["思维导图", "mind map", "脑图", "流程图", "白板"],
  "会议": ["会议", "meeting", "会议纪要", "转写", "录音"],
  "邮箱": ["邮箱", "email", "邮件", "mail"],

  // —— 开发 ——
  "代码": ["代码", "code", "编程", "coding", "开发工具", "ide"],
  "github": ["github", "git", "仓库", "repo", "star"],
  "数据库": ["数据库", "database", "sql", "sqlite", "db"],
  "api": ["api", "接口", "postman", "调试"],
  "agent": ["agent", "智能体", "智能体", "multi-agent", "代理"],

  // —— AI / 综合 ——
  "ai": ["ai", "人工智能", "大模型", "llm", "gpt", "chatgpt"],
  "聊天": ["聊天", "chat", "对话", "chatbot", "客服"],
  "语音": ["语音", "voice", "tts", "语音合成", "配音", "朗读"],
  "数字人直播": ["数字人", "直播", "virtual human", "avatar"],

  // 英文触发词（英文界面用）
  "remove background": ["抠图", "去背景", "去背", "remove bg", "remove background", "背景移除", "cutout"],
  "pomodoro": ["番茄钟", "pomodoro", "专注", "focus", "计时"],
  "transcribe": ["视频转文字", "字幕", "转录", "transcript", "speech to text", "语音转文字"],
  "rewrite": ["改写", "rewriter", "润色", "paraphrase", "humanize", "去 ai 味"],
  "pdf editor": ["pdf", "pdf 编辑", "pdf editor", "pdf 转换"],
  "image generation": ["生成图片", "ai 绘画", "文生图", "image generation", "ai image"],
};

// 中英双语的热门"场景搜索"词（下拉框展示，点击后填入搜索框）
export const HOT_SCENES = {
  zh: [
    { label: "抠图去背景", q: "抠图" },
    { label: "视频转文字", q: "字幕" },
    { label: "PDF 处理", q: "pdf" },
    { label: "去 AI 味", q: "去ai味" },
    { label: "写简历", q: "简历" },
    { label: "AI 画图", q: "画图" },
    { label: "知识笔记", q: "笔记" },
    { label: "论文写作", q: "论文" }
  ],
  en: [
    { label: "Remove background", q: "抠图" },
    { label: "Video to text", q: "字幕" },
    { label: "PDF tools", q: "pdf" },
    { label: "Humanize AI text", q: "去ai味" },
    { label: "Write a resume", q: "简历" },
    { label: "Generate images", q: "画图" },
    { label: "Notes & PKM", q: "笔记" },
    { label: "Academic writing", q: "论文" }
  ]
};

/**
 * 把用户查询扩展为「词组数组」。每个词组内部 OR，组间 AND。
 * 未在词典里的词原样成组（退化为精确包含匹配）。
 * @param {string} query 用户输入
 * @param {string} locale 'zh' | 'en'
 * @returns {string[][]} 词组数组，空数组表示无查询
 */
export function expandQuery(query, locale = "zh") {
  const raw = String(query || "").toLowerCase().normalize("NFKC").trim();
  if (!raw) return [];
  // 按空格切词；中文没空格，整串作为一个候选（词典按整串触发）
  const tokens = raw.split(/\s+/).filter(Boolean);
  const groups = [];
  for (const token of tokens) {
    const hit = SYNONYMS[token];
    groups.push(hit ? [...hit] : [token]);
  }
  return groups;
}

/**
 * 判断一个产品文本是否命中扩展后的查询。
 * 组内 OR、组间 AND。
 * @param {string[][]} groups expandQuery 的结果
 * @param {string} haystack 产品检索文本（已 normalize）
 * @returns {boolean}
 */
export function matchesGroups(groups, haystack, raw = "") {
  if (!groups.length) return true;
  const h = String(haystack || "").toLowerCase().normalize("NFKC");
  // 整串兜底：点联想词填入的是完整产品名（常含空格，如 "PDF 转 Word"），
  // 分词后逐组 AND 可能落空；若原串本身就在文本里，直接命中。
  if (raw && h.includes(String(raw).toLowerCase().normalize("NFKC"))) return true;
  return groups.every((group) => group.some((word) => h.includes(word)));
}

/**
 * 生成联想词：从产品名与分类里找「以输入开头」或「包含输入」的候选。
 * @param {string} query 输入
 * @param {object[]} projects 产品数组
 * @param {number} limit 最多返回数
 * @returns {string[]} 去重后的联想词
 */
export function suggest(query, projects, limit = 6) {
  const q = String(query || "").toLowerCase().normalize("NFKC").trim();
  if (q.length < 1) return [];
  const pool = new Set();
  for (const p of projects || []) {
    if (p.name && String(p.name).toLowerCase().includes(q)) pool.add(p.name);
    for (const c of p.categories || []) if (String(c).toLowerCase().includes(q)) pool.add(c);
    if (pool.size > 60) break;
  }
  const arr = [...pool];
  // 前缀匹配优先
  arr.sort((a, b) => {
    const ap = String(a).toLowerCase().startsWith(q) ? 0 : 1;
    const bp = String(b).toLowerCase().startsWith(q) ? 0 : 1;
    return ap - bp || a.length - b.length;
  });
  return arr.slice(0, limit);
}
