/**
 * 英文版页面构建（/en/*）
 *
 * ── 设计前提（2026-09-20 实测确认）──────────────────────────
 * 上游数据源 1c7/chinese-independent-developer **只有中文**：
 * README-en.md / README-EN.md / README.en.md / .github/pages/README-En.md 均 404，
 * 仓库里只有 4 个中文文件。站内 2949 个产品的名称与描述也都是中文。
 *
 * ── 因此英文版是「英文原创目录层」+「目录镜像」（2026-10-05 路线升级）──────
 * 做：英文界面 + 英文编辑内容（站点定义 / 榜单说明 / FAQ / 数据报告解读）
 *     + 英文深层页 en/p/ en/c/（用户 2026-10-05 拍板，替代早期「不翻数据」路线）：
 *   描述用 data/descriptions-en.json（scripts/translate.mjs 机翻，中文原文一字不动）；
 *   缺翻译条目 fallback 中文原文 + 明确标注；产品名保留原文（66% 本身就是英文）。
 *   每页带「原文折叠块」保证透明与内容增量，缓解近似重复内容问题。
 * 早期不翻数据的三个理由（①篡改上游 ②重复内容 ③英文搜索缺的是入口）中：
 *   ①已由「中文版零改动」消除；③入口已有但海外访客 20% 落在深层中文页才是真痛点；
 *   ②由原文折叠块 + 英文界面 + 英文导航缓解。
 *
 * ── 为什么必须有独立 URL ─────────────────────────────────
 * 原英文版只在浏览器里（localStorage + JS 切换同一 URL），Google 抓到的永远是
 * 中文静态 HTML → **英文版无法被索引**。而站内海外访客已占 20%（US/HK/SG/JP），
 * 有机搜索却只有 1%。这两个数字放在一起就是：需求在，入口是关着的。
 *
 * ── 实现约定 ────────────────────────────────────────────
 * - 复用与中文页完全相同的 CSS 类（styles.css / detail.css），视觉保持一致
 * - 英文首页复用 Discover 的搜索运行时并固定英文；英文内页保持纯静态。
 * - hreflang 三向声明：en(自指) / zh-CN(中文对应页) / x-default(中文页)
 * - 分组与产品清单由 build.mjs 解析后传入，保证中英两版内容完全一致
 */

import { FIRST_PAGE, homeCategoryLinks, projectCardMarkup, projectVisitUrl, cardMediaMarkup } from "../discover-ui.js";
// hash8 与中文 build.mjs / app.js 同源，保证「同一产品在中英文页的色块 seed 完全相同」。
import { hash8 } from "./slug-map.mjs";
// 与中文站同源：封面图地址走 jsDelivr（图片不进部署包），保证中英文引用同一张图
import { shotUrl } from "./shot-url.mjs";
import { localeText } from "../i18n.js";
import { renderAffiliates } from "./affiliates.mjs";
import { NAV_ITEMS, renderHeaderNav } from "./nav-items.mjs";
import { BRAND_MARK } from "./brand.mjs";
import { rankingLinksFor } from "./rankings-index.mjs";
import { renderRankingExperience, renderRankingLinks, rankingTags, RANKING_ICONS } from "./ranking-ui.mjs";
import { renderEnglishScenarioPage } from "./scenario-ui-en.mjs";

// 详情页首屏「精选榜单」chips 的反查索引（build.mjs 传入；未传入时该区块不渲染）
let RANKING_INDEX = null;

// ── 分类名中 → 英（与 i18n.js 的 CATEGORY_I18N 保持一致）──
export const EN_CATEGORY = {
  "AI 工具": "AI Tools",
  "音视频": "Audio & Video",
  "生活服务": "Lifestyle",
  "游戏娱乐": "Games",
  "免费工具": "Free Tools",
  "效率工具": "Productivity",
  "浏览器扩展": "Browser Extensions",
  "社交社区": "Social",
  "开发工具": "Dev Tools",
  "教育学习": "Education",
  "文档办公": "Docs & Office",
  "图片工具": "Image Tools",
  "未分类": "Uncategorized"
};

// [SEO] English visible long-tail intros for category pages (first page only). {n} = product count.
const EN_CATEGORY_INTROS = {
  "AI 工具": "A collection of {n} AI tools built by indie developers and OPCs worldwide — AI writing, AI image generation, AI video, background removal, AI coding and more. Most are free and run online with no download required. Looking for the best AI tools or handy online AI apps? Browse by need right here.",
  "图片工具": "{n} online image tools made by indie developers — free background removal, image compression, image-to-text, watermark removal, format conversion and more. Upload and go, no software to install. Looking for a good online photo editor? They're all organised by use case below.",
  "音视频": "{n} audio and video tools from indie developers — online video compression, subtitle generation, video-to-GIF, audio extraction and format conversion. Most are free and run right in your browser. Looking for reliable online media tools? Browse the list here.",
  "开发工具": "{n} online tools for developers — JSON formatting, regex testing, API debugging, code formatters and encryption utilities. Free to use, no sign-up. Practical programming tools built by indie developers, grouped by function so you can find what you need fast.",
  "免费工具": "{n} completely free tools from indie developers, covering images, documents, audio and video, productivity and more. Most need no sign-up and run online. Looking for genuinely free, no-strings online utilities? Browse by category and try them out.",
  "效率工具": "{n} productivity tools from indie developers — to-do lists, notes, time management, pomodoro timers, habit tracking and more. Mostly free and online. Looking for a tool to manage your tasks and goals? Browse the collection here.",
  "浏览器扩展": "{n} browser extensions and plugins built by indie developers — ad blocking, translation, screenshots, downloading, privacy and more. Works with Chrome and other major browsers. Looking for a lightweight, no-bloat extension? Pick by use case below.",
  "文档办公": "{n} online office and document tools — PDF conversion, OCR text recognition, document format conversion, spreadsheet utilities and more. Free to use, no Office install needed. Looking for a handy online tool to handle documents? Browse by type here.",
  "教育学习": "{n} education and learning tools from indie developers — vocabulary memorization, online courses, flashcards, quiz practice, language learning and more. Mostly free to use. Looking for a self-study tool with a twist? Browse the list here.",
  "社交社区": "{n} social and community products from indie developers — interest communities, chat and making friends, anonymous confessions, group collaboration and more. Find your people. Looking for a niche but warm social app? Take a look here.",
  "游戏娱乐": "{n} games made by indie developers — casual games, puzzles, strategy, simulation and more. Most are playable online with no download. Looking for something fun and replayable? Pick by genre and start playing.",
  "生活服务": "{n} lifestyle service tools from indie developers — weather, budgeting and accounting, health reminders, travel calculators, handy utilities and more. Free and built for everyday life. Looking for a small tool that solves a specific daily need? Browse here.",
  "未分类": "{n} indie developer products not yet sorted into a category — all kinds of practical tools, creative apps and fresh projects. Looking to discover more indie work that hasn't been filed yet? Browse around, or use the category nav above."
};

// ── 榜单子分组名 中 → 英（34 个）──
export const EN_GROUP = {
  "AI 图片与设计": "AI Image & Design",
  "AI 视频与音频": "AI Video & Audio",
  "AI 效率与办公": "AI Productivity & Office",
  "AI 开发工具": "AI Developer Tools",
  "AI 有趣玩法": "AI Fun & Play",
  "AI 学习与专业": "AI Learning & Professional",
  "休闲摸鱼小游戏": "Casual & Idle Games",
  "脑力与专注训练": "Brain & Focus Training",
  "派对与联机": "Party & Multiplayer",
  "音乐创作游戏": "Music Creation Games",
  "沙盒与角色扮演": "Sandbox & RPG",
  "游戏工具与辅助": "Game Tools & Utilities",
  "图片与文档处理": "Image & Document Processing",
  "音视频处理": "Audio & Video Processing",
  "格式转换与分享": "Format Conversion & Sharing",
  "效率与省钱": "Productivity & Saving Money",
  "设备检测": "Device Diagnostics",
  "AI 编程与 Agent 平台": "AI Coding & Agent Platforms",
  "模型 API 与路由": "Model APIs & Gateways",
  "市场调研与曝光": "Market Research & Visibility",
  "安全与取证": "Security & Forensics",
  "开发资源与插件": "Dev Resources & Plugins",
  "AI 会话与用量管理": "AI Session & Usage Management",
  "专注与习惯养成": "Focus & Habits",
  "笔记与知识管理": "Notes & Knowledge Management",
  "社媒与翻译": "Social Media & Translation",
  "学习与语言": "Learning & Language",
  "内容创作": "Content Creation",
  "其他实用工具": "Other Utilities",
  "书签与标签管理": "Bookmarks & Tab Management",
  "网页媒体与下载": "Web Media & Downloads",
  "阅读与理解": "Reading & Comprehension",
  "创意与娱乐": "Creative & Entertainment",
  "格式转换与开发辅助": "Conversion & Dev Helpers",
  // 场景页的子分组
  "PDF 格式转换": "Convert to PDF",
  "PDF 批量生成（证书 / 合同 / 发票）": "Batch generation (certificates, contracts, invoices)",
  "PDF 编辑、合并与压缩": "Edit, merge & compress",
  "PDF 识别、对比与解析": "OCR, compare & parse",
  "更多相关工具": "More related tools",
  "字幕与视频翻译": "Subtitles & video translation",
  "文档、论文与 PDF 翻译": "Documents, papers & PDF translation",
  "浏览器划词与双语网页": "Select-to-translate & bilingual pages",
  "实时语音与对话翻译": "Live speech & conversation translation",
  "通用文本与图片翻译": "General text & image translation",
  "翻译 API 与开发工具": "Translation APIs & dev tools"
};

const esc = (v = "") =>
  String(v).replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[c]);

// ═══════════════════════════════════════════════════════════
// 各页面的英文文案
// ═══════════════════════════════════════════════════════════

const SITE_NAME = "AI 独立制造所";
const BRAND_EN = "Indie Maker";
// 对外英文品牌全名（页脚 / <title> / og:site_name 统一用它；中文品牌名只出现在语言切换的中文侧）
const BRAND_EN_FULL = "AI Indie Maker";

// 英文页统一的「描述为机翻」声明（2026-10-05 起英文深层页上线，替代旧「不翻数据」声明）
const ORIGINAL_LANG_NOTE =
  "Product descriptions are machine-translated from the developers' original Chinese (the original text stays untouched on every product's Chinese page). Every listing links to our English product page, which in turn links to the product's official site.";

export const EN_RANKINGS = {
  "best-ai-tools": {
    navLabel: "AI Tools",
    title: "Best free AI tools from indie developers and OPCs worldwide (2026)",
    desc: "A hand-picked list of {n} free AI tools built by indie developers and OPCs worldwide — image and design, video and audio, productivity, developer tools, learning and more. Many run in the browser with no signup.",
    intro: "indie developers and OPCs worldwide ship a lot of AI tools, but most of them never get covered in English. This page collects <b>{n} of them</b>, grouped by what you actually want to do — generate images, edit video, speed up office work, code faster, or just play. Every entry is free or has a free tier, and links to its own page on this directory.",
    faq: [
      { q: "What are the best free AI tools made by indie developers and OPCs worldwide?", a: "This list covers image and design, video and audio, productivity and office, developer tools, learning, and playful experiments. Each entry is free or offers a free tier, and can be used online without installing anything." },
      { q: "Do I need to read Chinese to use these tools?", a: "Most of them have an English interface or work with English prompts, but a few are Chinese-only. We keep every product's original description in Chinese so you can see exactly what the developer wrote, and each listing links to the product's official site where you can check the interface before signing up." },
      { q: "Are these tools really free?", a: "Most are free or have a generous free tier. A few use a free-plus-paid model — that pricing belongs to the individual product, not to this directory. This directory itself is completely free, with no membership and no paid ranking." },
      { q: "Why are these tools grouped by category instead of ranked 1 to N?", a: "Because 'best' depends on your task. A tool that wins at image generation tells you nothing about subtitle translation. We group by use case and list everything inside each group, so you can scan the category that matches your job." },
      { q: "How often is this list updated?", a: "The underlying directory syncs from an open-source repository every day, so new products appear automatically. The curated selection on this page is reviewed periodically." }
    ]
  },
  "best-free-tools": {
    navLabel: "Free Tools",
    title: "Free online tools you can use without installing anything (2026)",
    desc: "A hand-picked list of {n} free browser-based tools by indie developers and OPCs worldwide — image and document processing, audio and video, format conversion, device diagnostics. No install, often no signup.",
    intro: "Sometimes you just need to crop an image, convert a file or check a device — and you don't want to install another app for it. These <b>{n} tools</b> all run in a browser tab. Many of them process your files locally, so the file never leaves your machine.",
    faq: [
      { q: "What can I do without installing software?", a: "Image and document processing, audio and video conversion, file format conversion, QR codes and sharing, device and network diagnostics, and a long tail of small utilities. All of them open in a browser tab." },
      { q: "Do these online tools upload my files?", a: "Not always — it depends on the tool. We mark and favour tools that state they process files locally in the browser. If you're handling contracts, ID photos or anything sensitive, prefer those, and verify by opening your browser's Network panel while processing a file." },
      { q: "Do I need to create an account?", a: "Most don't require it. Several are explicitly 'no signup, no login' — you open the page and start working." },
      { q: "Are browser-based tools slower than desktop apps?", a: "For small files they're usually instant. For big files the limit is your machine's memory rather than the network, since nothing is uploaded. Very large batch jobs are still better done with a desktop tool." },
      { q: "Is this list free?", a: "Yes — the directory itself is free, with no membership and no paid ranking. Individual tools may have their own pricing, which is their business model, not ours." }
    ]
  },
  "best-dev-tools": {
    navLabel: "Dev Tools",
    title: "AI coding and developer tools by indie developers and OPCs worldwide (2026)",
    desc: "A hand-picked list of {n} developer tools from indie developers and OPCs worldwide — AI coding agents, model API gateways, research and visibility, security and forensics, dev resources and plugins.",
    intro: "These are tools built by developers, for developers: <b>{n} of them</b>, covering AI coding and agent platforms, model API gateways, market research and visibility, security and forensics, and everyday dev resources. Most are open source or have a free developer tier.",
    faq: [
      { q: "What developer tools are on this list?", a: "AI coding and agent platforms, model API gateways and routers, research and visibility tooling, security and forensics utilities, plus plugins and resources that speed up day-to-day development." },
      { q: "Are these tools open source?", a: "Many are. Where a project is open source the product page links to its repository. Others are free-to-use hosted services, sometimes with a paid tier for heavier usage." },
      { q: "Can I self-host any of these?", a: "Several are designed to be self-hosted — particularly API gateways and agent frameworks. Check the individual product page for deployment details." },
      { q: "Do these tools send my code or data to a third party?", a: "It varies, and it matters. Tools that route your traffic through their own servers necessarily see that traffic. We flag tools that run locally or let you plug in your own model keys, but always verify before pointing them at private code." },
      { q: "How do I get my own tool listed?", a: "Submit a pull request to the upstream open-source repository, chinese-independent-developer. The directory syncs from it daily." }
    ]
  },
  "best-productivity-tools": {
    navLabel: "Productivity",
    title: "AI productivity tools for notes, focus and knowledge (2026)",
    desc: "A hand-picked list of {n} AI productivity tools by indie developers and OPCs worldwide — session and usage management, focus and habits, notes and knowledge, social media and translation, learning and creation.",
    intro: "Tools for people who juggle several threads at once: <b>{n} of them</b>, covering AI session and usage management, focus and habit building, notes and knowledge bases, social media and translation, and learning and content creation.",
    faq: [
      { q: "What counts as an AI productivity tool here?", a: "Anything that helps you manage attention, information or output: usage tracking for AI subscriptions, focus timers and habit trackers, note-taking and knowledge bases, translation and social publishing, and learning tools." },
      { q: "Can these tools manage my AI subscription usage?", a: "Yes — a few track spend and quota across AI providers, which is genuinely useful if you pay for more than one model. They surface where your budget is actually going." },
      { q: "Do I need an account?", a: "Some work entirely locally with no account. Others sync across devices, which requires one. Each product page says which." },
      { q: "Are note-taking tools here cloud or local?", a: "Both kinds exist. Local-first note tools store everything on your own machine; cloud ones sync across devices. We list both, and the product description indicates which." },
      { q: "Are these tools free?", a: "Many are free or open source, some use a free-plus-paid model. This directory is free, with no membership and no paid ranking." }
    ]
  },
  "best-browser-extensions": {
    navLabel: "Extensions",
    title: "Browser extensions and in-browser tools by indie developers and OPCs worldwide (2026)",
    desc: "A hand-picked list of {n} browser extensions and in-browser tools from indie developers and OPCs worldwide — bookmarks and tabs, web media and downloads, reading and translation, creative fun, format conversion.",
    intro: "Extensions and browser-native tools: <b>{n} of them</b>, covering bookmark and tab management, downloading web media, reading and translation, creative experiments, and in-browser format conversion. All from indie developers and OPCs worldwide, mostly free.",
    faq: [
      { q: "Which browsers do these extensions support?", a: "Mostly Chrome and Edge, and many also work in Firefox or other Chromium browsers. The individual product page says which stores it's published in." },
      { q: "Are these extensions safe to install?", a: "We list the developer's own description without rewriting it, and every entry links to the product's official page and store listing. Extensions request browser permissions — check those in the store listing before installing, as you would with any extension." },
      { q: "What can a new-tab or bookmark extension actually do?", a: "Typically: replace the new-tab page with something useful, manage large numbers of bookmarks and tabs, switch between search engines, and sync settings without an account." },
      { q: "Are there extensions that keep data local?", a: "Yes — several explicitly state they collect no personal data and store settings locally. Those are marked in the product description." },
      { q: "Do I have to pay for these?", a: "Most are free. A few have a paid tier for extra features, which is the product's own model. The directory itself is free." }
    ]
  },
  "best-indie-games": {
    navLabel: "Indie Games",
    title: "Free indie games you can play in your browser (2026)",
    desc: "A hand-picked list of {n} free games by indie developers and OPCs worldwide — casual and idle games, brain and focus training, party and multiplayer, music creation, sandbox and RPG, plus game tools.",
    intro: "Small games from indie developers and OPCs worldwide, playable in a browser tab: <b>{n} of them</b>, from casual idle games and brain training to party games, music toys, sandbox experiments and RPGs. No download, and most need no account.",
    faq: [
      { q: "Do I need to download or install these games?", a: "No. They run in a browser tab — open the page and play. A few also ship as desktop builds, but the browser version works first." },
      { q: "Are they really free?", a: "Yes, these are free to play. Some are open source. There's no purchase step on our side — this directory never charges anything." },
      { q: "What kinds of games are here?", a: "Casual and idle games, brain and focus training (memory, attention, Schulte tables), party and multiplayer games, music creation toys, sandbox and role-playing experiments, and utilities that help with games." },
      { q: "Can I play them on a phone?", a: "Most work on mobile browsers, and many are designed mobile-first. A few that need a keyboard are desktop-only — check the product page." },
      { q: "My studio made a game — how do I get listed?", a: "Submit a pull request to the upstream open-source repository, chinese-independent-developer. The directory syncs from it every day." }
    ]
  }
};

export const EN_SCENARIOS = {
  pdf: {
    navLabel: "PDF tools",
    h1: "Online PDF tools",
    title: "Free online PDF tools: convert, merge, compress and OCR (2026)",
    desc: "A curated set of {n} free online PDF tools by indie developers and OPCs worldwide — convert to and from PDF, batch-generate certificates and invoices, merge, split, compress, compare and OCR. Many process files in your browser.",
    intro: "You shouldn't have to install Adobe to deal with a PDF. This page groups <b>{n online PDF tools}</b> by what you actually need to do — convert formats, batch-generate certificates and contracts, merge and split, compress, compare two versions, or OCR a scanned document. Many run entirely in the browser and never upload your file.",
    faq: [
      { q: "Are there free online PDF tools that don't upload my file?", a: "Yes, and this page favours them. Tools listed under browser-based processing state that the file stays on your device — useful for contracts, invoices and anything confidential. You can verify by opening your browser's Network panel while processing a file: no large outbound request means it's local." },
      { q: "How do I convert Excel or images to PDF?", a: "Several tools on this page do exactly that. One converts spreadsheet data to PDF with a page-preview before export and can merge multiple workbooks; others handle images. All work in the browser without installing Excel or Acrobat." },
      { q: "Can I batch-generate certificates or payslips?", a: "Yes. One tool comes with ready-made templates for certificates, contracts, payslips and invoices — import an Excel or CSV list, map the fields, and it generates a personalised PDF per recipient. Another focuses purely on certificates at scale." },
      { q: "How do I compare two versions of a PDF?", a: "Use the PDF comparison tools listed here. They highlight what changed between two documents, which is far faster than reading both side by side — common for contracts and versioned specs." },
      { q: "Can I turn a scanned PDF back into editable text?", a: "Yes, with the OCR tools on this page. They recognise text in scanned documents and export to an editable format such as Word or plain text. Accuracy depends on scan quality." }
    ]
  },
  translate: {
    navLabel: "Translation",
    h1: "Online translation tools",
    title: "Free online translation tools: documents, subtitles and live speech (2026)",
    desc: "A curated set of {n} online translation tools by indie developers and OPCs worldwide — document and paper translation, subtitle and video translation, select-to-translate browser extensions, live speech translation and translation APIs.",
    intro: "Translation split by what you're translating: <b>{n tools}</b>, covering documents and academic papers, subtitles and video, browser select-to-translate and bilingual reading, live speech and conversation, plus APIs for building your own. Some accept your own model key so the text never passes through a third party.",
    faq: [
      { q: "How do I translate a whole document or academic paper?", a: "Use the document translation tools listed here. They accept a file, translate it while preserving layout, and give you back a readable document — better than pasting text paragraph by paragraph, especially for papers with figures and references." },
      { q: "Can I translate video subtitles automatically?", a: "Yes. The subtitle tools take an audio or video file, transcribe it and produce translated subtitles. Several also let you edit the transcript before exporting, which matters if accuracy is important." },
      { q: "Is there a tool that translates as I browse?", a: "Several browser extensions do select-to-translate and bilingual page rendering — you keep the original text visible alongside the translation, which is far better for learning than a full replacement." },
      { q: "Do these tools send my text to a server?", a: "Usually yes for machine translation, since a model has to run somewhere. Some tools let you supply your own API key, so the request goes to the model provider rather than through an unknown intermediary. Check each product's description." },
      { q: "Can I use these for live conversation?", a: "A few handle real-time speech and conversation translation. Quality depends heavily on audio conditions — they work best with a clear microphone and one speaker at a time." }
    ]
  }
};

export const EN_LOCAL_FIRST = {
  navLabel: "Local-first tools",
  h1: "Online tools that never upload your files",
  title: "Online tools that don't upload your files (browser-based, 2026)",
  desc: "A curated set of local-first online tools by indie developers and OPCs worldwide — the processing happens inside your browser, so your file never reaches a server. Useful for contracts, ID photos and anything confidential.",
  intro: "Most online tools quietly upload your file to a server. These don't: the work happens <b>inside your browser tab</b>, using your own machine's CPU and memory. That makes them a reasonable choice for contracts, ID photos, medical documents and anything else you'd rather not hand to a third party.",
  faq: [
    { q: "How can I tell whether an online tool uploads my file?", a: "Three checks that actually work. First, read the description: a genuinely local tool says so plainly ('runs locally', 'file never leaves your device', 'no upload'). Second, load the page, disconnect from the internet, and use it — if it still works, the processing is local. Third, open your browser's Network panel and watch while you process a file: a local tool produces no large outbound request." },
    { q: "What kinds of tools work without uploading files?", a: "Image processing (background removal, watermark removal, resizing, compression), PDF handling (compare, merge, convert), audio and video conversion, and a large set of small utilities. Modern browsers can do far more locally than most people assume." },
    { q: "Is browser-local processing as capable as a server?", a: "For files up to a few hundred megabytes it's usually indistinguishable and often faster, since there's no upload and no queue. The constraint is your device's memory, not the network. Very large jobs are still better served by a desktop application." },
    { q: "Can I use these for ID photos, contracts or medical records?", a: "That's exactly the use case this page is built for. Prefer tools that state they process locally and collect no data, and verify with the Network-panel check above. No upload means no third party can retain a copy." },
    { q: "Do these tools work offline?", a: "Once the page has loaded, many do — which is also the simplest way to verify the claim. Those that need a first network request for the app itself will still usually keep your file local afterwards." }
  ]
};

export const EN_REPORT = {
  navLabel: "Data report",
  h1: "indie developer & OPC products: a survival report",
  title: "indie developer & OPC report: {inactive}% of products are no longer maintained",
  desc: "An original data report built from {total} products by indie developers and OPCs worldwide, synced daily from an open-source repository. See how many shipped each year, what share is still maintained, and how the picture changes with age.",
  intro: "This report is generated from our own database of <b>{total} products</b> by indie developers and OPCs worldwide, synced every day from an open-source repository. Nothing here is estimated or sampled — it's a census of everything the directory has ever collected, counted by the year we first saw it and by whether the product is still active today.",
  faq: [
    { q: "What share of indie developer & OPC products are still maintained?", a: "Across the whole database, roughly {onlinePct}% of products are still live and {inactivePct}% are no longer maintained. The figure moves with age: products first listed in the current year are almost all still active, while older cohorts have naturally lost more of their number." },
    { q: "Why do older products stop being maintained?", a: "The same reasons anywhere: the developer moved on, the project merged into something else, the market didn't materialise, or it was a learning project that served its purpose. A non-maintained product isn't a failure — many were deliberately finished rather than abandoned." },
    { q: "Where does this data come from?", a: "The open-source repository chinese-independent-developer, which indie developers and OPCs worldwide submit their work to. Our directory syncs it daily. We count only what appears there — we don't scrape stores or estimate market size." },
    { q: "Can I reuse this report or its numbers?", a: "Yes, with attribution. Citing 'AI Indie Maker (indiemaker.cn) — indie developer & OPC survival report' and linking back is enough. The underlying data is open source." },
    { q: "How current is this data?", a: "The dataset is re-synced daily, and the counts on this page are regenerated on every build, so they reflect the latest sync rather than a frozen snapshot." }
  ]
};

export const EN_HOME = {
  title: "indie developer & OPC directory: AI tools, websites, apps and games",
  desc: "A directory of AI tools, websites, apps and games created by indie developers and OPCs worldwide. {total} products, updated daily from an open-source repository. No membership, no paid ranking, entirely free.",
  lead: "A directory of AI tools, websites, apps and games created by indie developers and OPCs worldwide. We don't build, host or resell any product — we only index and navigate. Entirely free, with no paid ranking.",
  faq: [
    { q: "What is this site?", a: "AI Indie Maker is a directory of works by indie developers and OPCs worldwide — AI tools, websites, apps and games. We sync from an open-source repository every day, organise everything by category and use case, and make it searchable. We don't build, host or resell any of the products listed; every listing links to the product's own site." },
    { q: "Is it free? Is there a membership?", a: "Completely free. There is no membership, no subscription, no paid feature, and no paid ranking. Sorting is by date added or name, and nothing on the site can be bought." },
    { q: "Why is the site in Chinese if it's for a global audience?", a: "The products are made by Chinese-speaking developers and the upstream data source is Chinese. Product descriptions are machine-translated into English for browsing (the original Chinese stays untouched on each product's Chinese page), and product names are kept as the developers wrote them. The interface, categories and all editorial pages are available in English." },
    { q: "I saw a product description mention a membership or a paid plan — is that yours?", a: "No. Any pricing, membership or paid tier mentioned in a product's description belongs to that product itself. This directory is entirely free and has no membership of any kind." },
    { q: "How do I get my product listed?", a: "Submit a pull request to the open-source repository chinese-independent-developer. The directory syncs from it daily, so once your entry is merged it appears here automatically." }
  ]
};

// ═══════════════════════════════════════════════════════════
// 页面外壳
// ═══════════════════════════════════════════════════════════

function shell({ siteUrl, umamiScript, organizationLd, title, desc, canonical, zhUrl, jsonLd = [], body, footer, discoverHome = null, mainClass = "detail-main", robots = "index, follow", bodyClass = "", pageContent = null }) {
  const ldTags = [...jsonLd, organizationLd].map((s) => `<script type="application/ld+json">${s}</script>`).join("\n  ");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="robots" content="${robots}">
  <link rel="canonical" href="${canonical}">
  <link rel="alternate" hreflang="en" href="${canonical}">
  <link rel="alternate" hreflang="zh-CN" href="${zhUrl}">
  <link rel="alternate" hreflang="x-default" href="${zhUrl}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${BRAND_EN_FULL}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:image" content="${siteUrl}/og-en.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:locale" content="en_US">
  <meta property="og:locale:alternate" content="zh_CN">
  <meta name="twitter:card" content="summary_large_image">
  ${discoverHome ? `<link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/discover.css">` : `  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/detail.css">`}
  ${ldTags}
  ${umamiScript}
</head>
${discoverHome ? discoverHome(footer) : `<body${bodyClass ? ' class="' + esc(bodyClass) + '"' : ""}>
  <div class="paper-noise" aria-hidden="true"></div>
  <header class="site-header">
    <a class="brand" href="/en/" aria-label="${BRAND_EN_FULL} — English home">
      ${BRAND_MARK}
      <!-- strong 是移动端唯一显示的（.brand small 在窄屏隐藏），且 .brand strong 为 nowrap
           ——英文品牌名必须短，否则在 390px 下会文本溢出（实测踩过）。 -->
      <span><strong>${BRAND_EN}</strong><small>${BRAND_EN_FULL} · indie developer & OPC directory</small></span>
    </a>
    ${renderHeaderNav("en", "/en/", zhUrl)}
  </header>
  ${pageContent ?? `<main class="${mainClass}">
${body}
  </main>`}
  ${footer ?? `<footer class="detail-footer">
    <p>${BRAND_EN_FULL} · making sure good work gets seen</p>
    <p class="footer-support"><a href="/en/about.html#support"><span class="support-heart" aria-hidden="true">♥</span> Support this site</a></p>
    <p class="footer-links"><a href="/en/">Home</a> · <a href="/en/local-first.html">Local-first tools</a> · <a href="/en/indie-report.html">Data report</a> · <a href="/en/about.html">About</a> · <a href="${siteUrl}/privacy.html" hreflang="zh-CN" lang="zh-CN">Privacy Policy</a> · <a href="${siteUrl}/contact.html" hreflang="zh-CN" lang="zh-CN">Contact</a> · <a href="mailto:kolbyzhu5@gmail.com">Feedback</a></p>
  </footer>`}
</body>`}
</html>
`;
}

// 产品列表项（复用中文页完全相同的 CSS 类，保证视觉一致）
// 链接指向英文详情页（en/p/）；描述优先用机翻英文（descEnMap 由 build.mjs 传入）
function itemHTML(p, slugMap, groupNameEn, descEnMap) {
  const city = enCityOf(p.city) ? ` · ${esc(enCityOf(p.city))}` : "";
  const d = (descEnMap && descEnMap[p.id]?.descEn) || p.description;
  return `<li>
        <a class="best-name" href="/en/p/${slugMap.get(p.id)}.html">${esc(enNameOf(p))}</a>
        <span class="best-desc">${esc(d)}</span>
        <span class="best-meta">By ${esc(enMakerOf(p))}${city}${groupNameEn ? "" : ""}</span>
      </li>`;
}

function groupsHTML(groups, slugMap, descEnMap) {
  return groups
    .map(
      ({ name, items }) => `<section class="best-group">
      <h2>${esc(EN_GROUP[name] || EN_CATEGORY[name] || name)} <small>${items.length}</small></h2>
      <ol class="best-list">${items.map((p) => itemHTML(p, slugMap, "", descEnMap)).join("")}</ol>
    </section>`
    );
}

function faqHTML(faq) {
  return faq.map(({ q, a }) => `<details class="faq-item"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("");
}

const listLD = (name, desc, items, slugMap, siteUrl) =>
  JSON.stringify({
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    description: desc,
    numberOfItems: items.length,
    itemListElement: items.map((p, i) => ({ "@type": "ListItem", position: i + 1, name: enNameOf(p), url: `${siteUrl}/en/p/${slugMap.get(p.id)}.html` }))
  });

const faqLD = (faq) =>
  JSON.stringify({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } }))
  });

// Reuse the Discover markup for both indexable homes. Keep the English shell,
// metadata and editorial material independent from the browser's locale decision.
function renderDiscoverEnglish(ctx, footer) {
  const { homeTemplate, projects, descEnMap, slugMap, categoryCounts, categorySlugs, generatedAt, affiliates, shots } = ctx;
  const active = projects.filter((p) => p.status === "online" || p.status === "developing");
  const homes = active.slice(0, FIRST_PAGE).map((p, i) => {
    const slug = slugMap.get(p.id);
    const label = { main: "Main edition", programmer: "Programmer edition", game: "Indie games" }[p.edition] || "Main edition";
    const desc = descEnMap?.[p.id]?.descEn || p.description;
    return projectCardMarkup({
      href: `/en/p/${slug}.html`,
      name: enNameOf(p),
      maker: enMakerOf(p),
      description: desc,
      addedAt: p.addedAt,
      edition: label,
      statusLabel: p.status === "online" ? "" : (p.status === "inactive" ? "Discontinued" : "In development"),
      categories: (p.categories || []).map((c) => EN_CATEGORY[c] || c),
      detailLabel: "Details",
      visitLabel: "Visit ↗",
      visitHref: projectVisitUrl(p, "en", descEnMap),
      outbound: ` data-umami-event="outbound" data-umami-event-placement="card" data-umami-event-target="${esc(slug)}"`,
      seed: i,
      shot: shotUrl(shots?.[slug]?.f)
    });
  }).join("\n");
  const body = homeTemplate.match(/<body class="discover-home">[\s\S]*<\/body>/)?.[0];
  if (!body) throw new Error("Discover home markup missing");
  const block = (html, name, content) => html.replace(new RegExp(`<!--SSG_${name}_START-->[\\s\\S]*?<!--SSG_${name}_END-->`), () => content);
  let html = block(body, "QUICKTAGS", homeCategoryLinks(categoryCounts, categorySlugs, (c) => EN_CATEGORY[c], "en"));
  html = block(html, "AFFILIATES", renderAffiliates(affiliates, "en"));
  html = block(html, "PROJECTS", homes);
  html = html
    .replace(/<footer class="imd-footer">[\s\S]*?<\/footer>/, () => footer)
    .replace(/<button id="langToggle"[^>]*>[^<]*<\/button>/, '<a class="lang-toggle" href="/?lang=zh" hreflang="zh-CN" lang="zh-CN">中文</a>')
    .replace('class="discover-brand" href="/"', 'class="discover-brand" href="/en/"')
    .replace('action="/#directory"', 'action="/en/#directory"')
    .replace(/\s*<script src="i18n\.js" type="module"><\/script>/, "")
    .replace(/<a\b[^>]*>/g, (tag) => {
      const item = NAV_ITEMS.find(({ i18n }) => tag.includes(`data-i18n="${i18n}"`));
      return item ? tag.replace(/\bhref="[^"]*"/, `href="${item.enUrl}"`) : tag;
    })
    .replace(/href="\/submit\.html"/g, 'href="/submit.html?lang=en"')
    .replace('<script src="app.js"', '<script src="../app.js"')
    .replace(/<a [^>]*data-zh-only[^>]*>[\s\S]*?<\/a>/g, "")
    .replace(/href="[^"]*" data-en-href="([^"]*)"/g, 'href="$1" data-en-href="$1"')
    .replace(/(<([a-z][\w-]*)\b[^>]*\bdata-i18n="([^"]+)"[^>]*>)([^<]*)(<\/\2>)/g, (full, open, _tag, key, _text, close) => open.includes("data-i18n-attr=") ? full : `${open}${esc(localeText("en", key))}${close}`)
    .replace(/(<[a-z][\w-]*\b[^>]*\bdata-i18n-attr="([\w-]+)"[^>]*\bdata-i18n="([^"]+)"[^>]*>)/g, (tag, _all, attr, key) => tag.replace(new RegExp(`\\b${attr}="[^"]*"`), () => `${attr}="${esc(localeText("en", key))}"`))
    .replace(/(<span data-i18n-cat="([^"]+)">)[^<]*/g, (_, open, label) => `${open}${esc(EN_CATEGORY[label] || ({ "AI 工具精选": "AI Tools Picks", "独立游戏精选": "Indie Games", "免费工具精选": "Free Tools", "开发者工具精选": "Dev Tools", "效率工具精选": "Productivity", "浏览器扩展精选": "Browser Extensions" })[label] || label)}`)
    .replace(/(<time id="syncTime"[^>]*>)[^<]*/, `$1Updated ${new Date(generatedAt).toLocaleDateString("en", { timeZone: "Asia/Shanghai" })}`)
    .replace(/(<span[^>]*\bid="resultCount"[^>]*>)[^<]*/, (_, open) => `${open}${active.length.toLocaleString("en")} works found`);
  // 当前没有英文推广条目时 renderAffiliates 返回空串，导航里的锚点会变成死链
  if (!html.includes('id="recommendations"')) {
    html = html.replace(/\s*<a href="#recommendations"[^>]*>[^<]*<\/a>/, "");
  }
  return html.replace(/^[\t ]+$/gm, "").replace('    <section class="discover-friends"', `    <section class="discover-faq" aria-labelledby="homeFaqTitle">
      <h2>What Indie Maker is</h2>
      <p>${esc(EN_HOME.lead)}</p>
      <h2 id="homeFaqTitle">Frequently asked questions</h2>${faqHTML(EN_HOME.faq)}
      <p>${esc(ORIGINAL_LANG_NOTE)}</p>
    </section>\n    <section class="discover-friends"`);
}

// ═══════════════════════════════════════════════════════════
// 主入口
// ═══════════════════════════════════════════════════════════

export function buildEnglishPages(ctx) {
  if (ctx.nameEnMap) nameEnMap = ctx.nameEnMap;
  if (ctx.makerEnMap) makerEnMap = ctx.makerEnMap;
  const { siteUrl, umamiScript, organizationLd, projects, slugMap, counts, categoryCounts, categorySlugs, localFirstSignals, rankings, scenarios, descEnMap } = ctx;
  const pages = [];
  const total = counts.total;
  const today = new Date().toISOString().slice(0, 10);
  const base = { siteUrl, umamiScript, organizationLd };

  // ── 1. 英文首页 ──
  // 仅首页采用极简页脚。12 个分类完整、常显；其他英文内页保持原外壳。
  const homeCategoryOrder = ["AI 工具", "开发工具", "图片工具", "免费工具", "音视频", "效率工具", "浏览器扩展", "文档办公", "游戏娱乐", "教育学习", "社交社区", "生活服务"];
  const homeCategoryLinks = homeCategoryOrder
    .map((name) => `<a href="/en/c/${esc(categorySlugs[name])}.html">${esc(EN_CATEGORY[name])}</a>`)
    .join("");
  const homeFooter = `<footer class="imd-footer">
    <p class="footer-brand"><a href="/en/">AI Indie Maker</a><span>Making sure good work gets seen</span></p>
    <nav class="footer-navigation" aria-label="Footer navigation">
      <a href="/en/about.html">About</a>
      <a href="#friends">Friends of Indie Maker</a>
      <a href="${siteUrl}/privacy.html" hreflang="zh-CN" lang="zh-CN">Privacy Policy</a>
      <a href="${siteUrl}/contact.html" hreflang="zh-CN" lang="zh-CN">Contact &amp; Feedback</a>
      <a href="/?lang=zh" hreflang="zh-CN" lang="zh-CN">中文</a>
      <a class="footer-support-link" href="/en/about.html#support"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg><span>Support this site</span></a>
    </nav>
    <nav class="footer-cats" aria-label="Browse by category"><span>Categories</span>${homeCategoryLinks}</nav>
  </footer>`;
  const homeDesc = EN_HOME.desc.replace("{total}", total.toLocaleString("en"));

  pages.push([
    "en/index.html",
    shell({
      ...base,
      title: `${BRAND_EN_FULL} — ${EN_HOME.title}`,
      desc: homeDesc,
      // [SEO P1] /en/ 在 edgeone.json 里 301 → /en/index.html，canonical 与
      // hreflang="en" 必须指向 200 终态，否则中英首页的 hreflang 集群不一致
      // （中文首页指 /en/index.html、英文首页指 /en/），且 canonical 落在跳转 URL 上。
      canonical: `${siteUrl}/en/index.html`,
      zhUrl: `${siteUrl}/`,
      footer: homeFooter,
      jsonLd: [faqLD(EN_HOME.faq)],
      discoverHome: (footer) => renderDiscoverEnglish(ctx, footer)
    })
  ]);

  // ── 2. 6 个榜单页 ──
  for (const r of rankings) {
    const cfg = EN_RANKINGS[r.slug];
    if (!cfg) continue;
    const items = r.groups.flatMap((g) => g.items);
    const n = items.length;
    const desc = cfg.desc.replace("{n}", n);
    const groups = r.groups.map((g) => ({ name: g.group, items: g.items }));
    const zhUrl = `${siteUrl}/${r.slug}.html`;
    const relatedRankings = Object.entries(EN_RANKINGS).map(([slug, c]) => ({slug, navLabel: c.navLabel, title: c.title}));
    const otherRankings = renderRankingLinks(relatedRankings.filter(x => x.slug !== r.slug), esc, "en");
    const translatedGroups = r.groups.map(g => ({group: EN_GROUP[g.group] || EN_CATEGORY[g.group] || g.group, items: g.items.map(p => ({...p, name: enNameOf(p), description: descEnMap?.[p.id]?.descEn || p.description, maker: enMakerOf(p), city: enCityOf(p.city), translationMissing: !descEnMap?.[p.id]?.descEn, _rankingTags: rankingTags(p)}))}));
    const rankingThumb = (p, slug) => {
      const shot = ctx.shots?.[slug]?.f;
      if (shot) return `<div class="tp-thumb"><img src="${shotUrl(shot)}" alt="" loading="lazy" decoding="async"></div>`;
      const ch = esc(([...String(p.name).trim()][0] || "·").toUpperCase());
      return `<div class="tp-thumb tp-mono tp-m${parseInt(hash8(p.id).slice(-4), 16) % 5}" aria-hidden="true"><span>${ch}</span></div>`;
    };
    const upgraded = renderRankingExperience({cfg: {...cfg, slug: r.slug, intro: cfg.intro.replaceAll("{n}", n), sourceNote: ORIGINAL_LANG_NOTE}, groups: translatedGroups, total: n, today, rankings: relatedRankings, slugMap, escapeHTML: esc, thumb: rankingThumb, tags: p => p._rankingTags, ...RANKING_ICONS, faqHTML: faqHTML(cfg.faq), lang: "en"});

    pages.push([
      `en/${r.slug}.html`,
      shell({
        ...base,
        title: `${cfg.title} — ${n} picks | ${BRAND_EN_FULL}`,
        desc,
        canonical: `${siteUrl}/en/${r.slug}.html`,
        zhUrl,
        bodyClass: upgraded ? "topic-v2 rank-v2" : "",
        pageContent: upgraded || null,
        jsonLd: [listLD(cfg.title, desc, items, slugMap, siteUrl), faqLD(cfg.faq)],
        body: `    <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/en/">Directory</a><span class="sep">›</span><span class="current">${esc(cfg.navLabel)}</span></nav>
    <div class="category-head">
      <h1>${esc(cfg.title)}</h1>
      <p class="category-count">Hand-picked <b>${n}</b> products · updated ${today}</p>
    </div>
    <p class="best-intro">${cfg.intro.replace("{n}", n)}</p>
    <p class="u-note">${esc(ORIGINAL_LANG_NOTE)}</p>
    ${groupsHTML(groups, slugMap, descEnMap).join("")}
    <section class="faq-list">
      <h2 class="faq-title">Frequently asked questions</h2>
      ${faqHTML(cfg.faq)}
    </section>
    <section class="more-rankings">
      <h2>More lists</h2>
      ${otherRankings}
    </section>`
      })
    ]);
  }

  // ── 3. local-first ──
  {
    const hit = (p) => {
      const s = `${enNameOf(p)} ${p.name} ${p.description || ""}`;
      return localFirstSignals.some((k) => s.includes(k));
    };
    const picked = projects.filter(hit);
    const n = picked.length;
    const byGroup = new Map();
    for (const p of picked) {
      const cat = (p.categories || [])[0] || "未分类";
      if (!byGroup.has(cat)) byGroup.set(cat, []);
      byGroup.get(cat).push(p);
    }
    const groups = [...byGroup.entries()]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([cat, items]) => ({ name: cat, items }));
    const cfg = EN_LOCAL_FIRST;
    const desc = cfg.desc.replace("{n}", n);

    pages.push([
      "en/local-first.html",
      shell({
        ...base,
        title: `${cfg.title} — ${n} tools | ${BRAND_EN_FULL}`,
        desc,
        canonical: `${siteUrl}/en/local-first.html`,
        zhUrl: `${siteUrl}/local-first.html`,
        jsonLd: [listLD(cfg.h1, desc, picked, slugMap, siteUrl), faqLD(cfg.faq)],
        body: `    <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/en/">Directory</a><span class="sep">›</span><span class="current">${esc(cfg.navLabel)}</span></nav>
    <div class="category-head">
      <h1>${esc(cfg.h1)}</h1>
      <p class="category-count">Curated <b>${n}</b> browser-local tools · updated ${today}</p>
    </div>
    <p class="best-intro">${cfg.intro}</p>
    <p class="u-note">Selection criteria: the tool states that it processes files locally or collects no data; it works without an account; and it solves a real task. ${esc(ORIGINAL_LANG_NOTE)}</p>
    ${groupsHTML(groups, slugMap, descEnMap).join("")}
    <section class="faq-list">
      <h2 class="faq-title">Frequently asked questions</h2>
      ${faqHTML(cfg.faq)}
    </section>`
      })
    ]);
  }

  // ── 4. 数据报告 ──
  {
    const byYear = {};
    for (const p of projects) {
      const y = (p.addedAt || "").slice(0, 4);
      if (!/^\d{4}$/.test(y)) continue;
      byYear[y] = byYear[y] || { t: 0, o: 0, i: 0 };
      byYear[y].t++;
      if (p.status === "online") byYear[y].o++;
      if (p.status === "inactive") byYear[y].i++;
    }
    const years = Object.keys(byYear).sort();
    const online = projects.filter((p) => p.status === "online").length;
    const inactive = projects.filter((p) => p.status === "inactive").length;
    const onlinePct = ((online / total) * 100).toFixed(1);
    const inactivePct = ((inactive / total) * 100).toFixed(1);
    const cfg = EN_REPORT;
    const desc = cfg.desc.replace("{inactive}", inactivePct).replace("{total}", total.toLocaleString("en"));
    const maxT = Math.max(...years.map((y) => byYear[y].t));

    const barW = 640, barH = 220, pad = 26;
    const barGap = 10;
    const barWidth = Math.floor((barW - pad * 2 - barGap * (years.length - 1)) / years.length);
    const bars = years
      .map((y, i) => {
        const v = byYear[y];
        const h = Math.round(((barH - pad * 2) * v.t) / maxT);
        const x = pad + i * (barWidth + barGap);
        const y0 = barH - pad - h;
        return `<rect x="${x}" y="${y0}" width="${barWidth}" height="${h}" fill="#b3292e" opacity=".82" />
      <text x="${x + barWidth / 2}" y="${y0 - 5}" font-size="10" text-anchor="middle" fill="#756f63">${v.t}</text>
      <text x="${x + barWidth / 2}" y="${barH - pad + 13}" font-size="10" text-anchor="middle" fill="#756f63">${y}</text>`;
      })
      .join("");

    const yearRows = years
      .slice()
      .reverse()
      .map((y) => {
        const v = byYear[y];
        const ip = ((v.i / v.t) * 100).toFixed(0);
        return `<tr><td>${y}</td><td>${v.t}</td><td>${v.o}</td><td>${v.i}</td><td>${ip}%</td></tr>`;
      })
      .join("");

    const catRows2 = Object.entries(categoryCounts)
      .filter(([c]) => EN_CATEGORY[c])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 13)
      .map(([c, n]) => `<tr><td>${EN_CATEGORY[c]}</td><td>${n}</td><td>${((n / total) * 100).toFixed(1)}%</td></tr>`)
      .join("");

    pages.push([
      "en/indie-report.html",
      shell({
        ...base,
        title: `${cfg.title.replace("{inactive}", inactivePct)} | ${BRAND_EN_FULL}`,
        desc,
        canonical: `${siteUrl}/en/indie-report.html`,
        zhUrl: `${siteUrl}/indie-report.html`,
        jsonLd: [faqLD(cfg.faq)],
        body: `    <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/en/">Directory</a><span class="sep">›</span><span class="current">${esc(cfg.navLabel)}</span></nav>
    <div class="category-head">
      <h1>${esc(cfg.h1)}</h1>
      <p class="category-count">Built from <b>${total.toLocaleString("en")}</b> products · regenerated ${today}</p>
    </div>
    <p class="best-intro">${cfg.intro.replace("{total}", total.toLocaleString("en"))}</p>

    <div class="rw-stats">
      <div class="rw-stat"><b>${total.toLocaleString("en")}</b><span>products collected</span></div>
      <div class="rw-stat"><b>${onlinePct}%</b><span>still live</span></div>
      <div class="rw-stat"><b>${inactivePct}%</b><span>no longer maintained</span></div>
      <div class="rw-stat"><b>${(byYear[years[years.length - 1]] || {}).t || 0}</b><span>added this year</span></div>
    </div>

    <section class="unique-block">
      <h2>Products added per year</h2>
      <svg viewBox="0 0 ${barW} ${barH}" width="100%" height="auto" role="img" aria-label="Bar chart of products added per year">${bars}</svg>
    </section>

    <section class="unique-block">
      <h2>Maintenance by cohort</h2>
      <div class="rw-table-wrap"><table class="rw-table">
        <thead><tr><th>Year</th><th>Products</th><th>Live</th><th>Inactive</th><th>Inactive %</th></tr></thead>
        <tbody>${yearRows}</tbody>
      </table></div>
      <p class="u-note">The newer the cohort, the higher the share that is still active — a product listed this year has had little time to be abandoned. Read the numbers by row, not across rows.</p>
    </section>

    <section class="unique-block">
      <h2>What gets built</h2>
      <div class="rw-table-wrap"><table class="rw-table">
        <thead><tr><th>Category</th><th>Products</th><th>Share</th></tr></thead>
        <tbody>${catRows2}</tbody>
      </table></div>
    </section>

    <section class="faq-list">
      <h2 class="faq-title">Frequently asked questions</h2>
      ${faqHTML(cfg.faq.map((f) => ({ q: f.q, a: f.a.replace("{onlinePct}", onlinePct).replace("{inactivePct}", inactivePct) })))}
    </section>`
      })
    ]);
  }

  // ── 5. 两个场景页 ──
  for (const s of scenarios) {
    const cfg = EN_SCENARIOS[s.slug];
    if (!cfg) continue;
    const items = s.groups.flatMap((g) => g.items);
    const n = items.length;
    const desc = cfg.desc.replace("{n}", n);
    const zhUrl = `${siteUrl}/topic/${s.slug}.html`;
    // [2026-12-13 全站统一] 与中文专题页共用 tp-* 卡片组件，替换旧版编号列表。
    const scenarioGroups = s.groups.map((g) => ({
      group: EN_GROUP[g.group ?? g.name] || g.group || g.name,
      items: g.items.map((p) => ({ ...p, name: enNameOf(p), description: descEnMap?.[p.id]?.descEn || p.description, maker: enMakerOf(p), city: enCityOf(p.city), _tags: rankingTags(p) }))
    }));
    const scenarioThumb = (p, slug) => {
      const shot = ctx.shots?.[slug]?.f;
      if (shot) return '<div class="tp-thumb"><img src="' + shotUrl(shot) + '" alt="" loading="lazy" decoding="async"></div>';
      const ch = esc(([...String(p.name).trim()][0] || "·").toUpperCase());
      return '<div class="tp-thumb tp-mono tp-m' + (parseInt(hash8(p.id).slice(-4), 16) % 5) + '" aria-hidden="true"><span>' + ch + '</span></div>';
    };
    const scenarioContent = renderEnglishScenarioPage({
      cfg, slug: s.slug, groups: scenarioGroups, total: n, today, slugMap, escapeHTML: esc,
      thumb: scenarioThumb, tags: (p) => p._tags, ...RANKING_ICONS, faqHTML: faqHTML(cfg.faq),
      sourceNote: ORIGINAL_LANG_NOTE,
      otherScenarios: Object.entries(EN_SCENARIOS).filter(([k]) => k !== s.slug).map(([k, c]) => ({ slug: k, navLabel: c.navLabel, title: c.h1 }))
    });
    pages.push([
      `en/topic/${s.slug}.html`,
      shell({
        ...base,
        title: `${cfg.title} — ${n} tools | ${BRAND_EN_FULL}`,
        desc,
        canonical: `${siteUrl}/en/topic/${s.slug}.html`,
        zhUrl,
        jsonLd: [listLD(cfg.h1, desc, items, slugMap, siteUrl), faqLD(cfg.faq)],
        bodyClass: "topic-v2",
        pageContent: scenarioContent,
      })
    ]);
  }

  pages.push(["en/about.html", renderEnAboutPage(base)]);
  return pages;
}

// 英文页的 URL 列表（供 sitemap 使用）
export function englishUrls(siteUrl) {
  return [
    `${siteUrl}/en/`,
    `${siteUrl}/en/about.html`,
    ...Object.keys(EN_RANKINGS).map((s) => `${siteUrl}/en/${s}.html`),
    `${siteUrl}/en/local-first.html`,
    `${siteUrl}/en/indie-report.html`,
    ...Object.keys(EN_SCENARIOS).map((s) => `${siteUrl}/en/topic/${s}.html`)
  ];
}

// 英文 About 页（/en/about.html）：英文原创内容 + ICP/公安备案（法定标识原样保留）。
// 与中文 /about.html 是 hreflang 对：中文页对英文访客会自动跳转到这里。
function renderEnAboutPage({ siteUrl, umamiScript, organizationLd }) {
  const aboutUpdated = new Date().toISOString().slice(0, 10);
  const title = `About — ${BRAND_EN_FULL} | indie developer & OPC directory`;
  const desc = `${BRAND_EN_FULL} (indiemaker.cn) is an entirely free directory of AI tools, websites, apps and games created by indie developers and OPCs worldwide. Daily sync from an open-source repository; no membership, no paid ranking.`;
  const faq = [
    {
      q: `What is ${BRAND_EN_FULL}?`,
      a: "A directory (not a tool site) of AI tools, websites, apps and games created by indie developers and OPCs worldwide. We organise works scattered across GitHub READMEs into a directory that is genuinely easy to browse, search and discover. Indexing and navigation only: we don't build, host or resell any product — entirely free, no membership, no paid ranking."
    },
    {
      q: "Where does the data come from?",
      a: "Synced daily from the open-source repository chinese-independent-developer. Product names, descriptions, makers and statuses follow the upstream repository as-is — nothing invented, nothing rewritten."
    },
    {
      q: "How do I submit my product?",
      a: "Open a pull request against the data-source repository chinese-independent-developer; your product will be included in the next daily sync. You can also contact me via the Feedback link in the homepage footer to have your product manually added."
    },
    {
      q: "Is there paid ranking?",
      a: "No. This is a pure directory — no paid placement and no ad slots. Only the work itself."
    },
    {
      q: "Do you provide these tools? Do you charge for them?",
      a: `No, and no. ${BRAND_EN_FULL} only indexes and navigates: every card links to the product's own site. The site itself is entirely free — no membership, no subscription, no paid features, nothing to pay here.`
    },
    {
      q: 'Why do some descriptions mention "membership", "payment" or "premium features"?',
      a: "That's the product's own business model, not ours. Names and descriptions come from the upstream open-source repository and are synced as-is (Markdown syntax cleaned only). If a product says \"unlimited downloads for members\" or \"pay as you go\", that's how that product charges — not this site. This site itself is completely free."
    },
    {
      q: "Does this site go by other names?",
      a: `No. This site has one name: ${BRAND_EN_FULL} (Chinese: AI 独立制造所), domain indiemaker.cn. It is not a maker community, does not sell SaaS templates, does not offer site-building services, and has no AI tools of its own — it only lists publicly released works by independent developers. Descriptions elsewhere that use other names or positioning are inaccurate retellings.`
    }
  ];
  const faqLD = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } }))
  });
  const body = `    <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/en/">Directory</a><span class="sep">›</span><span class="current">About</span></nav>
    <section class="site-def" aria-labelledby="siteDefTitle">
      <h2 id="siteDefTitle">What is ${BRAND_EN_FULL}?</h2>
      <p class="site-def-lead">A <b>directory</b> of works by indie developers and OPCs worldwide — not a tool site. We don't build, host or resell any product; we only index and navigate.</p>
      <p class="site-def-meta">
        <span><b>Entirely free</b> — no membership, no paid features</span>
        <span><b>No paid ranking</b> — browse by date added, search by relevance</span>
        <span>Pricing &amp; membership in a description belong to <b>the product itself</b>, not to us</span>
      </p>
    </section>
    <article class="detail-card">
      <div class="detail-head"><span class="edition-badge">About</span></div>
      <h1>${BRAND_EN_FULL}</h1>
      <p class="detail-desc">Great products shouldn't be buried in thousands of lines of README. We do one small thing: turn what independent developers have built into a directory that's genuinely easy to browse, search and discover.</p>
      <div class="detail-meta">
        <span><b>Curated from</b><a href="https://github.com/1c7/chinese-independent-developer" target="_blank" rel="noreferrer">chinese-independent-developer open source community ↗</a></span>
        <span><b>Source code</b><a href="https://github.com/kolbyzhu5/indie-maker-directory" target="_blank" rel="noreferrer">indie-maker-directory ↗</a></span>
        <span><b>Feedback</b><a href="mailto:kolbyzhu5@gmail.com">kolbyzhu5@gmail.com</a></span>
        <span><b>Filings</b><a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">湘ICP备2026036319号</a> · <a href="https://beian.mps.gov.cn/#/query/webSearch?code=43010402003127" target="_blank" rel="noreferrer" class="mps-beian"><img src="/mps-beian.png" alt="" width="16" height="16" decoding="async">湘公网安备43010402003127号</a></span>
      </div>
    </article>
    <section class="author-note" id="about-author" aria-labelledby="authorTitle">
      <h2 id="authorTitle">About the author</h2>
      <p class="author-lead">I'm <b>kolbyzhu</b>, operator of ${BRAND_EN_FULL}, an AI indie developer.</p>
      <p>I built ${BRAND_EN_FULL} because too many great products are buried in GitHub READMEs, unseen — they deserve to be properly organised, found and discovered.</p>
      <ul class="author-creds">
        <li><b>OPC practitioner</b> (one-person company / solo operator)</li>
        <li><b>WorkBuddy Applied Specialist</b></li>
        <li><b>CodeBuddy Architect</b></li>
      </ul>
      <p class="author-meta">Maintained by kolbyzhu, last updated ${aboutUpdated}. Reach me at <a href="mailto:kolbyzhu5@gmail.com">kolbyzhu5@gmail.com</a> or <a href="https://github.com/kolbyzhu5" target="_blank" rel="noreferrer">GitHub @kolbyzhu5 ↗</a>.</p>
    </section>
    <section class="support-note" id="support" aria-labelledby="supportTitle">
      <h2 id="supportTitle">Support this site</h2>
      <p>AI Indie Maker is free to browse, with no membership or paid ranking. Any affiliate recommendations are separate from the directory and do not affect search rankings. We mark affiliate links and may earn a commission from qualifying purchases.</p>
      <p>Hosting, domains, and maintenance cost money. If the site helps you, you can support it with an optional contribution. This never affects access to any feature.</p>
      <div class="support-cards">
        <div class="support-card support-card--primary">
          <div class="support-card-head">
            <span class="support-card-badge">Recommended · CN</span>
            <h3 class="support-card-title">WeChat Tip</h3>
          </div>
          <div class="support-qr">
            <img src="/assets/wechat-reward.jpg" alt="WeChat reward QR · indiemaker" width="160" height="160" loading="lazy">
          </div>
          <p class="support-card-tip">Scan with WeChat to tip directly — no login, no verification code, just a few seconds.</p>
        </div>
        <div class="support-card">
          <div class="support-card-head">
            <span class="support-card-badge support-card-badge--alt">Global · Direct</span>
            <h3 class="support-card-title">PayPal</h3>
          </div>
          <div class="support-card-body">
            <p class="support-card-desc">Best for friends overseas: PayPal balance or international cards — open the link, enter any amount, done.</p>
            <a class="support-btn" href="https://paypal.me/kolbyzhu5" target="_blank" rel="noopener noreferrer">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.2 21.2h-3l2.3-14.4c.1-.5.5-.9 1-.9h6.6c2.9 0 4.8 1.5 4.4 4.3-.4 3-2.5 4.5-5.5 4.5h-2.4c-.5 0-.9.3-1 .8l-.9 5.7z"/></svg>
              <span>Support via PayPal</span>
            </a>
          </div>
        </div>
      </div>
      <p class="support-contact">Want to support us, or just share feedback? Reach us by email: <a href="mailto:kolbyzhu5@gmail.com">kolbyzhu5@gmail.com</a></p>
    </section>
    <section class="friends-note" id="friends" aria-labelledby="friendsTitle">
      <h2 id="friendsTitle">Friends of Indie Maker</h2>
      <p>Our links have moved to the home page. <a href="/en/#friends">Browse friends of Indie Maker</a>.</p>
    </section>
    <section class="faq-list">
      <h2 class="faq-title">Frequently asked questions</h2>
      ${faq.map(({ q, a }) => `<div class="faq-item"><h2 class="faq-q">${esc(q)}</h2><p class="faq-a">${esc(a)}</p></div>`).join("\n    ")}
    </section>`;
  return shell({
    siteUrl,
    umamiScript,
    organizationLd,
    title,
    desc,
    canonical: `${siteUrl}/en/about.html`,
    zhUrl: `${siteUrl}/about.html`,
    jsonLd: [
      faqLD,
      JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Person",
        "name": "kolbyzhu",
        "jobTitle": ["Operator of AI Indie Maker", "AI Indie Developer", "OPC Practitioner", "WorkBuddy Applied Specialist", "CodeBuddy Architect"],
        "email": "kolbyzhu5@gmail.com",
        "url": "https://github.com/kolbyzhu5",
        "description": "Creator and maintainer of AI Indie Maker (indiemaker.cn), an AI indie developer."
      })
    ],
    body
  });
}

// ═══════════════════════════════════════════════════════════
// 英文深层页：en/p/{slug}.html（每产品）+ en/c/{slug}.html（每分类，含分页）
// ── 设计（2026-10-05，替代早期「不翻数据」路线）──────────────────
// 海外访客已占约 20%，但英文用户从 Google 落到 /p/ /c/ 深层页看到的是中文。
// 本生成器把整个目录镜像成英文静态页：
//   · 描述用 data/descriptions-en.json 的机翻（中文原文一字不动，只用于英文展示层）
//   · 缺翻译的条目 fallback 显示中文原文并明确标注
//   · 产品名保留原文（66% 本身就是英文；中文名是专有名词）
//   · 每页附「原文折叠块」（details）——透明 + 内容增量，缓解「近似重复内容」顾虑
// ═══════════════════════════════════════════════════════════

const EN_EDITION = { main: "Indie product", programmer: "Developer tool", game: "Indie game" };
const EN_STATUS = { online: "Online", developing: "In development", inactive: "Discontinued" };
const CATEGORY_PAGE_SIZE = 60;
const RELATED_COUNT = 6;

const MT_NOTE = "Description translated from the developer's original Chinese by machine translation.";

// 产品名英文映射（data/names-en.json，scripts/translate-names.mjs 机翻）。
// ⚠️ 只改英文展示名（卡片/标题/JSON-LD）；slug 与 URL 仍由原始 name 派生，一律不动。
let nameEnMap = {};
function enNameOf(p) {
  return (nameEnMap[p.id] && nameEnMap[p.id].nameEn) || p.name;
}

// 作者名英文映射（data/makers-en.json）：英文静态页里 "By {maker}" 的中文作者名转写。
// key 是 maker 字符串（非 id），因为同一作者可能对应多个产品。缺失时保留原文（兜底）。
let makerEnMap = {};
function enMakerOf(p) {
  return (p.maker && makerEnMap[p.maker]?.makerEn) || p.maker;
}

// 城市/地区英文化映射（data 里 city 字段极脏：142 种，含 URL、人名、单字符、大小写混乱的英文、省市混合）。
// 规则：已知中国城市→拼音、省份→英文、海外地名→英文、已英文的规范化；URL/人名/单字符/无意义值 → 返回 ""（隐藏，不显示脏数据）。
const CITY_EN = {
  // 直辖市
  "北京":"Beijing","beijing":"Beijing","BeiJing":"Beijing","上海":"Shanghai","shanghai":"Shanghai","ShangHai":"Shanghai","上海/无锡":"Shanghai & Wuxi","天津":"Tianjin","重庆":"Chongqing","重庆市":"Chongqing",
  // 一线/新一线
  "深圳":"Shenzhen","Shenzhen":"Shenzhen","ShenZhen":"Shenzhen","sz":"Shenzhen","广州":"Guangzhou","guangzhou":"Guangzhou","广州市":"Guangzhou","杭州":"Hangzhou","Hangzhou":"Hangzhou","HangZhou":"Hangzhou","成都":"Chengdu","成都/无锡":"Chengdu & Wuxi","武汉":"Wuhan","Wuhan":"Wuhan","wh":"Wuhan","WH":"Wuhan","南京":"Nanjing","苏州":"Suzhou","西安":"Xi'an","长沙":"Changsha","郑州":"Zhengzhou","健哥/郑州":"Zhengzhou",
  // 省会/地级市
  "厦门":"Xiamen","福州":"Fuzhou","FuZhou":"Fuzhou","合肥":"Hefei","青岛":"Qingdao","济南":"Jinan","济南市":"Jinan","佛山":"Foshan","佛山市":"Foshan","顺德":"Shunde","东莞":"Dongguan","珠海":"Zhuhai","中山":"Zhongshan","泉州":"Quanzhou","泉州市":"Quanzhou","温州":"Wenzhou","宁波":"Ningbo","台州":"Taizhou","徐州":"Xuzhou","扬州":"Yangzhou","南通":"Nantong","无锡":"Wuxi","常州":"Changzhou","嘉兴":"Jiaxing","金华":"Jinhua","浙江金华":"Jinhua","绍兴":"Shaoxing","湖州":"Huzhou","HuZhou University&上海":"Huzhou & Shanghai","石家庄":"Shijiazhuang","保定":"Baoding","邯郸":"Handan","唐山":"Tangshan","太原":"Taiyuan","大同":"Datong","沈阳":"Shenyang","大连":"Dalian","哈尔滨":"Harbin","长春":"Changchun","吉林":"Jilin","鞍山":"Anshan","南昌":"Nanchang","赣州":"Ganzhou","九江":"Jiujiang","武汉":"Wuhan","襄阳":"Xiangyang","宜昌":"Yichang","荆州":"Jingzhou","衡阳":"Hengyang","岳阳":"Yueyang","常德":"Changde","郴州":"Chenzhou","永州":"Yongzhou","怀化":"Huaihua","娄底":"Loudi","邵阳":"Shaoyang","益阳":"Yiyang","湘潭":"Xiangtan","株洲":"Zhuzhou","绵阳":"Mianyang","德阳":"Deyang","宜宾":"Yibin","南充":"Nanchong","泸州":"Luzhou","乐山":"Leshan","自贡":"Zigong","内江":"Neijiang","广安":"Guang'an","遂宁":"Suining","广元":"Guangyuan","巴中":"Bazhong","达州":"Dazhou","雅安":"Ya'an","眉山":"Meishan","资阳":"Ziyang","攀枝花":"Panzhihua","西昌":"Xichang","昆明":"Kunming","大理":"Dali","丽江":"Lijiang","曲靖":"Qujing","玉溪":"Yuxi","保山":"Baoshan","昭通":"Zhaotong","临沧":"Lincang","云南德宏":"Dehong, Yunnan","贵阳":"Guiyang","遵义":"Zunyi","六盘水":"Liupanshui","安顺":"Anshun","毕节":"Bijie","铜仁":"Tongren","西安":"Xi'an","咸阳":"Xianyang","宝鸡":"Baoji","渭南":"Weinan","延安":"Yan'an","榆林":"Yulin","汉中":"Hanzhong","安康":"Ankang","商洛":"Shangluo","铜川":"Tongchuan","兰州":"Lanzhou","天水":"Tianshui","酒泉":"Jiuquan","张掖":"Zhangye","武威":"Wuwei","庆阳":"Qingyang","平凉":"Pingliang","定西":"Dingxi","陇南":"Longnan","西宁":"Xining","海东":"Haidong","银川":"Yinchuan","石嘴山":"Shizuishan","吴忠":"Wuzhong","固原":"Guyuan","中卫":"Zhongwei","乌鲁木齐":"Urumqi","克拉玛依":"Karamay","吐鲁番":"Turpan","哈密":"Hami","阿克苏":"Aksu","喀什":"Kashgar","和田":"Hotan","伊宁":"Yining","塔城":"Tacheng","阿勒泰":"Altay","库尔勒":"Korla","昌吉":"Changji","博乐":"Bole","阿拉山口":"Alashankou","霍尔果斯":"Khorgos","海口":"Haikou","三亚":"Sanya","三沙":"Sansha","儋州":"Danzhou","南宁":"Nanning","柳州":"Liuzhou","桂林":"Guilin","梧州":"Wuzhou","北海":"Beihai","防城港":"Fangchenggang","钦州":"Qinzhou","贵港":"Guigang","玉林":"Yulin","百色":"Baise","贺州":"Hezhou","河池":"Hechi","来宾":"Laibin","崇左":"Chongzuo","呼和浩特":"Hohhot","包头":"Baotou","乌海":"Wuhai","赤峰":"Chifeng","通辽":"Tongliao","鄂尔多斯":"Ordos","呼伦贝尔":"Hulunbuir","巴彦淖尔":"Bayannur","乌兰察布":"Ulanqab","兴安":"Hinggan","锡林郭勒":"Xilingol","阿拉善":"Alxa","拉萨":"Lhasa","日喀则":"Shigatse","昌都":"Qamdo","林芝":"Nyingchi","山南":"Lhoka","那曲":"Nagqu","阿里":"Ngari","香港":"Hong Kong, China","澳门":"Macao, China","台湾":"Taiwan, China","台北":"Taipei","高雄":"Kaohsiung","台中":"Taichung","台南":"Tainan","新北":"New Taipei","桃园":"Taoyuan","基隆":"Keelung","嘉义":"Chiayi","彰化":"Changhua","南投":"Nantou","云林":"Yunlin","苗栗":"Miaoli","新竹":"Hsinchu","宜兰":"Yilan","花莲":"Hualien","台东":"Taitung","澎湖":"Penghu","金门":"Kinmen","马祖":"Matsu","连江":"Lienchiang",
  // 省份（开发者常只写省）
  "广东":"Guangdong","浙江":"Zhejiang","福建":"Fujian","山东":"Shandong","江苏":"Jiangsu","河南":"Henan","河北":"Hebei","湖南":"Hunan","湖北":"Hubei","四川":"Sichuan","安徽":"Anhui","江西":"Jiangxi","辽宁":"Liaoning","山西":"Shanxi","陕西":"Shaanxi","甘肃":"Gansu","青海":"Qinghai","云南":"Yunnan","贵州":"Guizhou","海南":"Hainan","吉林":"Jilin","黑龙江":"Heilongjiang","台湾省":"Taiwan, China","内蒙":"Inner Mongolia","内蒙古":"Inner Mongolia","广西":"Guangxi","宁夏":"Ningxia","新疆":"Xinjiang","西藏":"Tibet",
  // 海外/港澳台
  "美国":"United States","纽约":"New York","西雅图":"Seattle","Seattle&上海":"Seattle & Shanghai","柏林":"Berlin","Berlin":"Berlin","新加坡":"Singapore","Singapore":"Singapore","温哥华":"Vancouver","温尼伯":"Winnipeg","Winnipeg":"Winnipeg","墨尔本":"Melbourne","悉尼":"Sydney","澳洲布里斯班":"Brisbane, Australia","澳大利亚":"Australia","德国":"Germany","法國·南特":"Nantes, France","法国":"France","日本":"Japan","东京":"Tokyo","大阪":"Osaka","首尔":"Seoul","韩国":"South Korea","英国":"United Kingdom","伦敦":"London","曼彻斯特":"Manchester","爱丁堡":"Edinburgh","加拿大":"Canada","多伦多":"Toronto","蒙特利尔":"Montreal","渥太华":"Ottawa","马来西亚":"Malaysia","吉隆坡":"Kuala Lumpur","泰国":"Thailand","普吉岛":"Phuket","曼谷":"Bangkok","越南":"Vietnam","胡志明市":"Ho Chi Minh City","河内":"Hanoi","印尼":"Indonesia","雅加达":"Jakarta","巴厘岛":"Bali","菲律宾":"Philippines","马尼拉":"Manila","印度":"India","班加罗尔":"Bengaluru","孟买":"Mumbai","新德里":"New Delhi","迪拜":"Dubai","阿联酋":"United Arab Emirates","沙特":"Saudi Arabia","利雅得":"Riyadh","南非":"South Africa","开普敦":"Cape Town","约翰内斯堡":"Johannesburg","埃及":"Egypt","开罗":"Cairo","肯尼亚":"Kenya","内罗毕":"Nairobi","尼日利亚":"Nigeria","拉各斯":"Lagos","巴西":"Brazil","圣保罗":"São Paulo","里约":"Rio de Janeiro","墨西哥":"Mexico","墨西哥城":"Mexico City","阿根廷":"Argentina","布宜诺斯艾利斯":"Buenos Aires","智利":"Chile","圣地亚哥":"Santiago","哥伦比亚":"Colombia","波哥大":"Bogotá","秘鲁":"Peru","利马":"Lima","新西兰":"New Zealand","奥克兰":"Auckland","惠灵顿":"Wellington","俄罗斯":"Russia","莫斯科":"Moscow","圣彼得堡":"Saint Petersburg","乌克兰":"Ukraine","基辅":"Kyiv","波兰":"Poland","华沙":"Warsaw","捷克":"Czechia","布拉格":"Prague","匈牙利":"Hungary","布达佩斯":"Budapest","罗马尼亚":"Romania","布加勒斯特":"Bucharest","保加利亚":"Bulgaria","索非亚":"Sofia","塞尔维亚":"Serbia","贝尔格莱德":"Belgrade","希腊":"Greece","雅典":"Athens","土耳其":"Turkey","伊斯坦布尔":"Istanbul","安卡拉":"Ankara","以色列":"Israel","特拉维夫":"Tel Aviv","耶路撒冷":"Jerusalem","伊朗":"Iran","德黑兰":"Tehran","伊拉克":"Iraq","巴格达":"Baghdad","巴基斯坦":"Pakistan","卡拉奇":"Karachi","伊斯兰堡":"Islamabad","哈萨克斯坦":"Kazakhstan","阿斯塔纳":"Astana","乌兹别克斯坦":"Uzbekistan","塔什干":"Tashkent","蒙古":"Mongolia","乌兰巴托":"Ulaanbaatar","尼泊尔":"Nepal","加德满都":"Kathmandu","斯里兰卡":"Sri Lanka","科伦坡":"Colombo","孟加拉国":"Bangladesh","达卡":"Dhaka","缅甸":"Myanmar","仰光":"Yangon","柬埔寨":"Cambodia","金边":"Phnom Penh","老挝":"Laos","万象":"Vientiane","文莱":"Brunei","马尔代夫":"Maldives","马累":"Malé","不丹":"Bhutan","廷布":"Thimphu","东帝汶":"Timor-Leste","葡萄牙":"Portugal","里斯本":"Lisbon","波尔图":"Porto","西班牙":"Spain","马德里":"Madrid","巴塞罗那":"Barcelona","瓦伦西亚":"Valencia","意大利":"Italy","罗马":"Rome","米兰":"Milan","那不勒斯":"Naples","都灵":"Turin","佛罗伦萨":"Florence","威尼斯":"Venice","博洛尼亚":"Bologna","荷兰":"Netherlands","阿姆斯特丹":"Amsterdam","鹿特丹":"Rotterdam","海牙":"The Hague","比利时":"Belgium","布鲁塞尔":"Brussels","安特卫普":"Antwerp","卢森堡":"Luxembourg","瑞士":"Switzerland","苏黎世":"Zurich","日内瓦":"Geneva","伯尔尼":"Bern","巴塞尔":"Basel","奥地利":"Austria","维也纳":"Vienna","萨尔茨堡":"Salzburg","因斯布鲁克":"Innsbruck","瑞典":"Sweden","斯德哥尔摩":"Stockholm","哥德堡":"Gothenburg","马尔默":"Malmö","挪威":"Norway","奥斯陆":"Oslo","卑尔根":"Bergen","丹麦":"Denmark","哥本哈根":"Copenhagen","奥胡斯":"Aarhus","芬兰":"Finland","赫尔辛基":"Helsinki","埃斯波":"Espoo","坦佩雷":"Tampere","冰岛":"Iceland","雷克雅未克":"Reykjavík","爱尔兰":"Ireland","都柏林":"Dublin","科克":"Cork","苏格兰":"Scotland","格拉斯哥":"Glasgow","爱丁堡":"Edinburgh","英格兰":"England","利物浦":"Liverpool","伯明翰":"Birmingham","利兹":"Leeds","谢菲尔德":"Sheffield","布里斯托":"Bristol","巴斯":"Bath","牛津":"Oxford","剑桥":"Cambridge","曼彻斯特":"Manchester","纽卡斯尔":"Newcastle","卡迪夫":"Cardiff","威尔士":"Wales","北爱尔兰":"Northern Ireland","贝尔法斯特":"Belfast","马耳他":"Malta","瓦莱塔":"Valletta","塞浦路斯":"Cyprus","尼科西亚":"Nicosia","克里特":"Crete","伊拉克利翁":"Heraklion","罗德岛":"Rhodes","帕特雷":"Patras","塞萨洛尼基":"Thessaloniki","科孚":"Corfu","扎金索斯":"Zakynthos","米科诺斯":"Mykonos","圣托里尼":"Santorini","雅典":"Athens",
  // 特殊/无意义值 → 隐藏（不显示脏数据）
  "海外":"Overseas","旅居中":"Nomadic","湾区":"Bay Area","github":"GitHub",
};
// 人名/单字符等误填到城市字段的垃圾值 → 隐藏（返回空串，不显示破折号）
const _HIDDEN_CITY_VALUES = new Set(["潘少","茂茂","健哥","s","S"]);
// 纯 URL / 邮箱 / 单字符 / 明显非地名的脏值一律隐藏
const _isGarbageCity = (v) => /^(https?:|mailto:|www\.|github\.com|twitter\.com|xiaoyuzhoufm|okjk\.co)/i.test(String(v).trim()) || /^[@.#]/.test(v) || (v.length <= 1 && !CITY_EN[v]);
function enCityOf(raw) {
  if (!raw) return "";
  const v = String(raw).trim();
  if (!v) return "";
  if (_isGarbageCity(v)) return "";
  if (_HIDDEN_CITY_VALUES.has(v)) return "";
  if (CITY_EN[v]) return CITY_EN[v];
  // 已是纯英文/数字/空格/逗号/连字符的组合，规范化首字母大写后返回
  if (!/[\u4e00-\u9fff]/.test(v) && /^[A-Za-z0-9 .,·&\-']+$/.test(v)) {
    return v.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  }
  // 含中文但不在映射表 → 隐藏（避免英文页露出中文城市名）
  return "";
}

// ── 封面图（与中文站完全同源）────────────────────────────────────────
// 中文 p/ 和英文 en/p/ 共用同一个 slug（如 xyutil），所以 SHOTS 直接按 slug 命中，
// 不需要第二份图片索引。buildEnglishDeepPages() 从 ctx.shots 注入。
let SHOTS = {};

function shotOf(slug) {
  return slug && SHOTS[slug]?.f ? shotUrl(SHOTS[slug].f) : "";
}

// seed 取 id 的 hash 末 4 位（不是数组下标）——与 build.mjs 的 listCardMedia 同一算法。
// 必须一致：否则同一产品在 /c/ 第 1 页是蓝块、在 /en/c/ 第 3 页变成粉块，
// 中英文两个站看起来像两个不同的产品。首字母取各自语言的名字（中「小工」/ 英「XY」）。
function listCardMediaEn(p, slug) {
  return cardMediaMarkup(enNameOf(p), shotOf(slug), parseInt(hash8(p.id).slice(-4), 16));
}

function enItem(p, slugMap, descEnMap, categorySlugs = {}) {
  const city = enCityOf(p.city) ? ` · ${esc(enCityOf(p.city))}` : "";
  const d = descEnMap[p.id]?.descEn || p.description;
  const slug = slugMap.get(p.id);
  // 标签与中文分类页同构（.card-tags），指向英文分类页
  const tags = (p.categories || [])
    .slice(0, 3)
    .map((t) => `<a href="/en/c/${categorySlugs[t] || "uncategorized"}.html">${esc(EN_CATEGORY[t] || t)}</a>`)
    .join("");
  return `<article class="project-card">
      ${listCardMediaEn(p, slug)}
      <div class="card-body">
      <div class="card-top"><span class="edition-badge">${EN_EDITION[p.edition] || "Indie product"}</span><time class="card-date">${p.addedAt}</time></div>
      <h2><a href="/en/p/${slug}.html">${esc(enNameOf(p))}</a></h2>
      <p>${esc(d)}</p>
      <div class="card-tags">${tags}</div>
      <div class="card-footer"><span class="maker">${esc(enMakerOf(p))}${city}</span><span class="card-links"><a class="detail" href="/en/p/${slug}.html">Details</a><a class="visit" href="${esc(projectVisitUrl(p, "en", descEnMap))}" target="_blank" rel="noreferrer">Visit ↗</a></span></div>
      </div>
    </article>`;
}

function enStatusChip(p) {
  return `<span class="u-chip s-${p.status}">${EN_STATUS[p.status] || esc(p.status)}</span>`;
}

function renderEnProductPage(p, slug, slugMap, related, descEnMap, ctx) {
  const { siteUrl, umamiScript, organizationLd, categorySlugs } = ctx;
  const name = esc(enNameOf(p));
  // 出血主图：与中文详情页同一位置（卡片最后一个子元素）、同一 CSS 类，
  // 无图时整块不渲染（不留空框）。
  const shot = shotOf(slug);
  const englishCopy = descEnMap[p.id];
  const visitUrl = projectVisitUrl(p, "en", descEnMap);
  const descEn = englishCopy?.descEn || "";
  const hasEn = Boolean(descEn);
  const shownDesc = hasEn ? descEn : p.description;
  const shownDescE = esc(shownDesc);
  const categories = p.categories || [];
  const primaryCategory = categories[0] || "未分类";
  const catSlug = categorySlugs[primaryCategory] || "uncategorized";
  const catEn = EN_CATEGORY[primaryCategory] || "Uncategorized";
  const outbound = ` data-umami-event="outbound" data-umami-event-placement="en-detail" data-umami-event-target="${slug}"`;

  const breadcrumb = `<a href="/en/">Directory</a><span class="sep">›</span><a href="/en/c/${catSlug}.html">${esc(catEn)}</a><span class="sep">›</span><span class="current">${name}</span>`;
  const tagLinks = categories
    .map((c) => `<a href="/en/c/${categorySlugs[c] || "uncategorized"}.html">${esc(EN_CATEGORY[c] || c)}</a>`)
    .join("");
  const extraLinks = (p.makerLinks || [])
    .map((l) => `<a class="btn-ghost" href="${esc(l.url)}" target="_blank" rel="noreferrer"${outbound}>${esc(l.label)}</a>`)
    .join("");

  const relatedCards = related
    .map((x) => {
      const xs = slugMap.get(x.id);
      const xd = esc(descEnMap[x.id]?.descEn || x.description);
      return `<article class="project-card">
      ${listCardMediaEn(x, xs)}
      <div class="card-body">
      <div class="card-top"><span class="edition-badge">${EN_EDITION[x.edition] || "Indie product"}</span><time class="card-date">${x.addedAt}</time></div>
      <h2><a href="/en/p/${xs}.html">${esc(enNameOf(x))}</a></h2>
      <p>${xd}</p>
      <div class="card-footer"><span class="maker">${esc(enMakerOf(x))}</span><span class="card-links"><a class="visit" href="/en/p/${xs}.html">Details ↗</a></span></div>
      </div>
    </article>`;
    })
    .join("");

  const softwareApp = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: enNameOf(p),
    description: hasEn ? descEn : `${enNameOf(p)} — a tool by ${enMakerOf(p)}${enCityOf(p.city) ? `, based in ${enCityOf(p.city)}` : ""}. English translation pending.`,
    url: visitUrl,
    applicationCategory: catEn,
    operatingSystem: "Web",
    offers: { "@type": "Offer", price: "0", priceCurrency: "CNY" },
    author: { "@type": "Person", name: enMakerOf(p) },
    datePublished: p.addedAt,
    inLanguage: "en"
  });
  const breadcrumbLD = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Directory", item: `${siteUrl}/en/` },
      { "@type": "ListItem", position: 2, name: catEn, item: `${siteUrl}/en/c/${catSlug}.html` },
      { "@type": "ListItem", position: 3, name: enNameOf(p) }
    ]
  });

  // 原文折叠块（透明 + 每页真实增量）
  const originalBlock = /[\u4e00-\u9fff]/.test(p.description)
    ? `<details class="faq-item"><summary>Original description (Chinese, by the developer)</summary><p>${esc(p.description)}</p></details>`
    : "";

  const descriptionNote = hasEn
    ? (englishCopy?.source === "developer" ? "English description provided by the developer." : MT_NOTE)
    : "This entry's English translation is not ready yet — the original Chinese description is shown.";
  const mtNote = `<p class="u-note">${descriptionNote} <a href="${siteUrl}/p/${slug}.html" hreflang="zh-CN" lang="zh-CN">中文原页 ↗</a></p>`;

  // [SEO P0] title 已是 `${name} — ${catEn} by indie developers | Indie Maker`
  // （英文 50-70 字符，已达 SERP 口径），保持不动以免影响既有英文排名。
  // 但原 metaDesc 直接落上游译文，短描述页只有 40-80 字符、且 300 字符上限
  // 远超摘要截断线；这里补齐站点真实口径并把上限收到 160 字符。
  const title = `${enNameOf(p)} — ${catEn} by indie developers | Indie Maker`;
  // 预算分配：Category 与站点口径尾巴是完整语义单元，先扣掉，剩余给上游译文；
  // 截断收在单词边界，避免「…open-source...」这类破损摘要。
  const enCatPart = ` Category: ${catEn}.`;
  const enDescTail = " Listed in AI Indie Maker, synced daily from an open-source repository.";
  const enBudget = 160 - enCatPart.length - enDescTail.length;
  let enDescBody = hasEn
    ? descEn
    : `${enNameOf(p)} is a ${catEn.toLowerCase()} project by ${enMakerOf(p)}. English translation pending.`;
  if (enDescBody.length > enBudget) {
    const cut = enDescBody.slice(0, Math.max(0, enBudget - 3));
    const stop = cut.lastIndexOf(" ");
    enDescBody = `${(stop > 30 ? cut.slice(0, stop) : cut).replace(/[\s,.;:]+$/, "")}...`;
  }
  const customMetaDesc = englishCopy?.metaDescEn?.trim();
  const metaDesc = customMetaDesc && customMetaDesc.length <= 160
    ? customMetaDesc
    : `${enDescBody}${enCatPart}${enDescTail}`;

  return shell({
    siteUrl,
    umamiScript,
    organizationLd,
    title,
    desc: metaDesc,
    canonical: `${siteUrl}/en/p/${slug}.html`,
    zhUrl: `${siteUrl}/p/${slug}.html`,
    jsonLd: [softwareApp, breadcrumbLD],
    body: `    <nav class="breadcrumb" aria-label="Breadcrumb">${breadcrumb}</nav>
    <article class="detail-card">
      <div class="detail-head"><span class="edition-badge">${EN_EDITION[p.edition] || "Indie product"}</span></div>
      <h1>${name}</h1>
      <p class="detail-desc">${shownDescE}</p>
      ${mtNote}
      <div class="detail-meta">
        <span><b>Developer</b>${esc(enMakerOf(p))}${enCityOf(p.city) ? ` · ${esc(enCityOf(p.city))}` : ""}</span>
        <span><b>Status</b>${enStatusChip(p)}</span>
        <span><b>Added</b><time>${p.addedAt}</time></span>
        <span><b>Tags</b>${tagLinks}</span>
      </div>
      <p class="detail-actions"><a class="btn-primary" href="${esc(visitUrl)}" target="_blank" rel="noreferrer"${outbound}>Visit official site ↗</a>${extraLinks}</p>
      ${rankingLinksFor(p, RANKING_INDEX, { lang: "en" })}
      ${shot ? `<figure class="detail-shot"><img src="${shot}" alt="${name} — official site preview" loading="lazy" decoding="async"></figure>` : ""}
    </article>
    ${originalBlock}
    ${relatedCards ? `<section class="related" id="related"><h2>Related products</h2><div class="related-grid has-media">${relatedCards}</div></section>` : ""}
    <section class="unique-block">
      <h2>About this listing</h2>
      <p>This page is part of <a href="/en/">Indie Maker</a>, a directory of works by indie developers and OPCs worldwide. We sync daily from the open-source repository <a href="https://github.com/1c7/chinese-independent-developer" target="_blank" rel="noreferrer">chinese-independent-developer</a>; this product was added on <b>${p.addedAt}</b>.</p>
      <p class="u-boundary"><b>About pricing</b><span>Any pricing, membership, plans or premium features mentioned in a product's description belong to that product itself, not to this directory. We don't build, host or resell any product — the directory is entirely free.</span></p>
    </section>`
  });
}

function renderEnCategoryPage(cat, catSlug, productsInCat, slugMap, descEnMap, allCats, page, ctx) {
  const { siteUrl, umamiScript, organizationLd, categorySlugs } = ctx;
  const catEn = EN_CATEGORY[cat] || "Uncategorized";
  const totalPages = Math.max(1, Math.ceil(productsInCat.length / CATEGORY_PAGE_SIZE));
  const slice = productsInCat.slice((page - 1) * CATEGORY_PAGE_SIZE, page * CATEGORY_PAGE_SIZE);
  const today = new Date().toISOString().slice(0, 10);
  const zhUrl = page === 1 ? `${siteUrl}/c/${catSlug}.html` : `${siteUrl}/c/${catSlug}/${page}.html`;
  const canonical = page === 1 ? `${siteUrl}/en/c/${catSlug}.html` : `${siteUrl}/en/c/${catSlug}/${page}.html`;

  // 分类导航（同中文分类页结构：<a> 直接做 flex item）
  const catNav = allCats
    .map(([c, n]) => `<a href="/en/c/${categorySlugs[c] || "uncategorized"}.html"><span class="best-name" style="display:inline;border:0">${esc(EN_CATEGORY[c] || c)}</span> <small>${n}</small></a>`)
    .join("");

  // 分页导航：与中文分类页同一套 class（page-nums / page-num / page-gap），
  // 首末页 + 当前页 ±2 + 省略号，避免 24 个数字全列出来挤成一行。
  const pageLink = (n) => (n === 1 ? "/en/c/" + catSlug + ".html" : `/en/c/${catSlug}/${n}.html`);
  let pagination = "";
  if (totalPages > 1) {
    const picked = totalPages <= 7
      ? Array.from({ length: totalPages }, (_, i) => i + 1)
      : (() => {
          const set = new Set([1, totalPages]);
          for (let i = Math.max(2, page - 2); i <= Math.min(totalPages - 1, page + 2); i++) set.add(i);
          return [...set].sort((a, b) => a - b);
        })();
    const nums = picked.map((n, i) => {
      const gap = i > 0 && n - picked[i - 1] > 1 ? '<span class="page-gap" aria-hidden="true">…</span>' : "";
      return n === page
        ? `${gap}<span class="page-num is-current" aria-current="page">${n}</span>`
        : `${gap}<a class="page-num" href="${pageLink(n)}">${n}</a>`;
    }).join("");
    pagination = `<nav class="pagination" aria-label="Pages">${page > 1 ? `<a class="page-btn" href="${pageLink(page - 1)}" rel="prev">‹ Prev</a>` : `<span class="page-btn is-disabled">‹ Prev</span>`}<span class="page-nums">${nums}</span>${page < totalPages ? `<a class="page-btn" href="${pageLink(page + 1)}" rel="next">Next ›</a>` : `<span class="page-btn is-disabled">Next ›</span>`}<span class="page-info">Page <b>${page}</b> / ${totalPages}</span></nav>`;
  }

  // 卡片网格：与中文分类页同一套标记（project-card + card-body + 图位），
  // 不再是竖排 best-list —— 否则同一分类页中英文观感完全不同。
  const cards = slice.map((p) => enItem(p, slugMap, descEnMap, categorySlugs)).join("");
  const listLD = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `${catEn} — indie developer & OPC products`,
    numberOfItems: productsInCat.length,
    itemListElement: slice.map((p, i) => ({ "@type": "ListItem", position: (page - 1) * CATEGORY_PAGE_SIZE + i + 1, name: enNameOf(p), url: `${siteUrl}/en/p/${slugMap.get(p.id)}.html` }))
  });

  return shell({
    siteUrl,
    umamiScript,
    organizationLd,
    title: `${catEn} by indie developers (${productsInCat.length})${page > 1 ? ` — page ${page}` : ""} | Indie Maker`,
    desc: `Browse ${productsInCat.length} ${catEn.toLowerCase()} built by indie developers, with English descriptions, updated daily. Entirely free directory, no paid ranking.${page > 1 ? ` Page ${page} of ${totalPages}.` : ""}`,
    canonical,
    zhUrl,
    // [SEO P1-2] 分类分页与第 1 页内容高度重复，不进索引但保留内链传递
    robots: page > 1 ? "noindex, follow" : "index, follow",
    jsonLd: [listLD],
    // 分类页是「列表页」不是「阅读页」：需要 1160px 才排得下 4 列，
    // 沿用 detail-main 的 880px 会退回 3 列、页高翻倍（与中文分类页同一处理）。
    mainClass: "detail-main category-main",
    body: `    <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/en/">Directory</a><span class="sep">›</span><span class="current">${esc(catEn)}</span></nav>
    <div class="category-head">
      <h1>${esc(catEn)}</h1>
      <p class="category-count"><b>${productsInCat.length}</b> products${page > 1 ? ` · page ${page} of ${totalPages}` : ""} · updated ${today}</p>
      <nav class="category-nav" aria-label="Categories">${catNav}</nav>
    </div>
    ${page === 1 && EN_CATEGORY_INTROS[cat] ? `<p class="category-intro">${esc(EN_CATEGORY_INTROS[cat].replace("{n}", productsInCat.length))}</p>` : ""}
    <div class="category-grid has-media">${cards}</div>
    ${pagination}`
  });
}

/**
 * 英文深层页主入口。ctx 额外需要：
 *   descEnMap: Map/object  id → { descEn, at }
 *   relatedMap: Map<id, Product[]>（同中文详情页的「同分类推荐」，复用同一份计算）
 *   primaryCatMap: Map<id, 主分类>（供分类页归组）
 *   allCats: [分类名, 数量][]（含未分类，降序）
 * 返回 targets 数组：["en/p/xxx.html", html] + ["en/c/xxx.html" | "en/c/xxx/N.html", html]
 */
export function buildEnglishDeepPages(ctx) {
  if (ctx.nameEnMap) nameEnMap = ctx.nameEnMap;
  if (ctx.makerEnMap) makerEnMap = ctx.makerEnMap;
  // 封面图索引由 build.mjs 传入（它已经读过一次 data/shots.json，不重复读盘）
  SHOTS = ctx.shots || {};
  // 2026-12-11：榜单反查索引由 build.mjs 传入（与中文页共用同一份 RANKINGS 反查结果）
  RANKING_INDEX = ctx.rankingIndex || null;
  const { siteUrl, umamiScript, organizationLd, projects, slugMap, categorySlugs, descEnMap, relatedMap, primaryCatMap, allCats } = ctx;
  const base = { siteUrl, umamiScript, organizationLd, categorySlugs, total: projects.length };
  const pages = [];

  for (const p of projects) {
    const slug = slugMap.get(p.id);
    pages.push([`en/p/${slug}.html`, renderEnProductPage(p, slug, slugMap, relatedMap.get(p.id) || [], descEnMap, base)]);
  }

  // 分类页（含「未分类」）——⚠️ 归组逻辑必须与中文版 categoryEntries 一致：
  // 按 p.categories.includes(cat) 多归属（一个产品出现在它属于的每个分类），
  // 不能用 primaryCatMap 单归属——否则分页数比中文版/sitemap 少一半，产生 sitemap 404。
  for (const [cat, catSlug] of Object.entries(categorySlugs)) {
    const productsInCat = cat === "未分类"
      ? projects.filter((p) => !p.categories || p.categories.length === 0)
      : projects.filter((p) => (p.categories || []).includes(cat));
    const totalPages = Math.max(1, Math.ceil(productsInCat.length / CATEGORY_PAGE_SIZE));
    for (let page = 1; page <= totalPages; page++) {
      pages.push([
        page === 1 ? `en/c/${catSlug}.html` : `en/c/${catSlug}/${page}.html`,
        renderEnCategoryPage(cat, catSlug, productsInCat, slugMap, descEnMap, allCats, page, base)
      ]);
    }
  }

  return pages;
}
