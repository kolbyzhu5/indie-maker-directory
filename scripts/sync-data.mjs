import { writeFile, mkdir, readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { createHmac, createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// 站点主 URL：正式域名已备案（2026-08-29 通过），sitemap/robots 指向 indiemaker.cn
const SITE_URL = "https://indiemaker.cn";

// ── COS 上传的超时/体积配置 ───────────────────────────────────────────────
// 2026-12-02 实测：GitHub 托管 runner（境外）→ ap-guangzhou COS 跨境链路约 14KB/s，
// 2.86MB 的 projects.json 单次 PUT 约 3m20s；COS 判定客户端过慢，返回
// HTTP 400 UserNetworkTooSlow。旧实现：无 AbortSignal、无单对象重试、workflow 无
// timeout-minutes，3 次整脚本重试白耗 15 分钟，还拖慢 EdgeOne 部署。
// 对策：gzip（2.86MB → 约 0.55MB）+ 单次 90s 硬超时 + 单对象 2 次重试 +
// workflow 步骤 8 分钟上限。全部用 Node 内置模块，不引入依赖。
const COS_UPLOAD_TIMEOUT_MS = Number(process.env.COS_UPLOAD_TIMEOUT_MS || 90_000);
const COS_UPLOAD_ATTEMPTS = Math.max(1, Number(process.env.COS_UPLOAD_ATTEMPTS || 2));
const COS_GZIP_THRESHOLD = 64 * 1024;
const SOURCES = [
  { edition: "main", url: "https://raw.githubusercontent.com/1c7/chinese-independent-developer/master/README.md" },
  // 2026-09-10 上游整理：2018-2023 旧项目抽到 .github/pages/README-Archive.md（GitHub README 512KB 渲染限制）
  // 2026-10 中上游将 README-Archive.md 改名为 README-Earlier-Projects.md（10/14 后 404 导致 CI 停更 3 天）
  { edition: "main", url: "https://raw.githubusercontent.com/1c7/chinese-independent-developer/master/.github/pages/README-Earlier-Projects.md" },
  { edition: "programmer", url: "https://raw.githubusercontent.com/1c7/chinese-independent-developer/master/.github/pages/README-Programmer-Edition.md" },
  { edition: "game", url: "https://raw.githubusercontent.com/1c7/chinese-independent-developer/master/.github/pages/README-Game.md" }
];

// 腾讯云 COS 上传（主数据存储）。未配置环境变量时自动跳过（本地开发无影响）。
// 配置：COS_SECRET_ID / COS_SECRET_KEY / COS_BUCKET（不含后缀域名）/ COS_REGION（如 ap-guangzhou）
function signCOSPut(bucket, region, key, secretId, secretKey) {
  const host = `${bucket}.cos.${region}.myqcloud.com`;
  const now = Math.floor(Date.now() / 1000);
  const startTime = now - 60;
  const endTime = now + 600;
  const keyTime = `${startTime};${endTime}`;
  const signKey = createHmac("sha1", secretKey).update(keyTime).digest("hex");
  const httpMethod = "put";
  const httpUri = `/${key}`;
  const httpParameters = "";
  // COS 规范：多个待签名 header 用 "&" 连接（key 小写、value 需 URL 编码，末尾不带 \n）
  const httpHeaders = `host=${encodeURIComponent(host.toLowerCase())}`;
  // StringToSign = "sha1\n" + KeyTime + "\n" + SHA1(FormatString) + "\n"
  const formatString = `${httpMethod}\n${httpUri}\n${httpParameters}\n${httpHeaders}\n`;
  const stringToSign = `sha1\n${keyTime}\n${createHash("sha1").update(formatString).digest("hex")}\n`;
  const signature = createHmac("sha1", signKey).update(stringToSign).digest("hex");
  const authorization = [
    "q-sign-algorithm=sha1",
    `q-ak=${encodeURIComponent(secretId)}`,
    `q-sign-time=${keyTime}`,
    `q-key-time=${keyTime}`,
    "q-header-list=host",
    "q-url-param-list=",
    `q-signature=${signature}`
  ].join("&");
  return { host, authorization };
}

// 大对象用 gzip 传输：COS 保存 Content-Encoding 并在 GET 时原样返回，
// 浏览器 fetch 与 Node 20 内置 fetch 都会自动解压，消费方无需改动。
// 小对象保持明文 JSON，避免影响可能存在的外部读取方。
export function compressForCOS(content) {
  const raw = typeof content === "string" ? Buffer.from(content) : Buffer.from(content);
  if (raw.length < COS_GZIP_THRESHOLD) return { body: raw, headers: {}, compressed: false };
  const body = gzipSync(raw, { level: 9 });
  return { body, headers: { "Content-Encoding": "gzip" }, compressed: true };
}

// 只有网络类/限流类错误值得重试；403 签名错误、404 之类重试没有意义。
export function isRetryableCOSError(err) {
  if (!err) return false;
  if (err.name === "TimeoutError" || err.name === "AbortError") return true;
  return /UserNetworkTooSlow|RequestTimeout|fetch failed|ECONNRESET|ETIMEDOUT|socket hang up|HTTP 5\d\d|HTTP 429/.test(String(err.message));
}

export async function uploadToCOS(content, cosKey = "data/projects.json") {
  const { COS_SECRET_ID: secretId, COS_SECRET_KEY: secretKey, COS_BUCKET: bucket, COS_REGION: region } = process.env;
  if (!secretId || !secretKey || !bucket || !region) {
    console.log("[COS] 未配置 COS 环境变量，跳过上传");
    return { uploaded: false, reason: "not-configured" };
  }
  const { host } = signCOSPut(bucket, region, cosKey, secretId, secretKey);
  // COS_UPLOAD_BASE_URL 只用于本地单测指向 mock server，生产不设置。
  const url = new URL(`/${cosKey}`, process.env.COS_UPLOAD_BASE_URL || `https://${host}`).toString();
  const { body, headers: encodingHeaders, compressed } = compressForCOS(content);
  let lastError;
  for (let attempt = 1; attempt <= COS_UPLOAD_ATTEMPTS; attempt++) {
    try {
      // 每次重试重算签名，避免长耗时上传后签名过期。
      const { authorization } = signCOSPut(bucket, region, cosKey, secretId, secretKey);
      const response = await fetch(url, {
        method: "PUT",
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json; charset=utf-8",
          ...encodingHeaders
        },
        body,
        signal: AbortSignal.timeout(COS_UPLOAD_TIMEOUT_MS)
      });
      if (!response.ok) {
        const detail = await response.text();
        throw new Error(`COS 上传失败 HTTP ${response.status}: ${detail}`);
      }
      const readableSize = body.length < 1024 ? `${body.length}B` : `${Math.round(body.length / 1024)}KB`;
      const size = ` [${compressed ? "gzip " : ""}${readableSize}]`;
      console.log(`[COS] 已上传 ${cosKey} → ${bucket} (${region})${size}`);
      return { uploaded: true, url };
    } catch (err) {
      lastError = err;
      if (!isRetryableCOSError(err) || attempt === COS_UPLOAD_ATTEMPTS) break;
      const waitMs = 2000 * attempt;
      console.warn(`[COS] ${cosKey} 第 ${attempt} 次失败（${err.message}），${waitMs / 1000}s 后重试`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw lastError;
}

// 从 COS 读取文件（桶为公有读，无需签名）；失败返回 null
// gzip 对象由 fetch 自动解压，response.json() 拿到的是原始 JSON。
export async function fetchFromCOS(cosKey) {
  const { COS_BUCKET: bucket, COS_REGION: region } = process.env;
  if (!bucket || !region) return null;
  try {
    const url = `https://${bucket}.cos.${region}.myqcloud.com/${cosKey}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

// 北京时间的 YYYY-MM-DD（同步按"天"归档，用国内时区）
function beijingDate(offsetDays = 0) {
  const now = new Date(Date.now() + offsetDays * 86400000);
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
}

// 计算增量：新增 / 更新 / 移除
export function computeChanges(prevProjects = [], currProjects = []) {
  const prevMap = new Map(prevProjects.map((p) => [p.url.toLowerCase(), p]));
  const currMap = new Map(currProjects.map((p) => [p.url.toLowerCase(), p]));
  const added = currProjects.filter((p) => !prevMap.has(p.url.toLowerCase()));
  const removed = prevProjects.filter((p) => !currMap.has(p.url.toLowerCase()));
  const updated = currProjects.filter((p) => {
    const prev = prevMap.get(p.url.toLowerCase());
    if (!prev) return false;
    return JSON.stringify({ name: prev.name, status: prev.status, description: prev.description }) !==
           JSON.stringify({ name: p.name, status: p.status, description: p.description });
  });
  return { added, removed, updated };
}

const CATEGORY_RULES = [
  ["AI 工具", /\bAI\b|人工智能|大模型|LLM|ChatGPT|Claude|DeepSeek|智能体|Agent/i],
  ["图片工具", /图片|图像|照片|摄影|壁纸|抠图|绘图|生图|像素|OCR/i],
  ["音视频", /视频|音频|音乐|播客|字幕|语音|直播|播放器|录音/i],
  ["文档办公", /PDF|文档|Word|Excel|PPT|Markdown|笔记|简历|表格|写作/i],
  ["效率工具", /效率|待办|日历|提醒|剪贴板|时间|专注|自动化|工作流|管理/i],
  ["开发工具", /开发|代码|编程|程序员|API|GitHub|服务器|数据库|部署|终端|命令行|Docker|macOS|Windows|Linux/i],
  ["浏览器扩展", /浏览器|Chrome|Edge|Firefox|插件|扩展/i],
  ["教育学习", /学习|教育|课程|考试|单词|英语|日语|题库|阅读/i],
  ["生活服务", /生活|天气|菜谱|健康|记账|财务|旅行|地图|购物/i],
  ["社交社区", /社交|社区|聊天|交友|论坛|团队协作/i],
  ["游戏娱乐", /游戏|Minecraft|Steam|宝可梦|原神|解压|娱乐/i],
  ["免费工具", /免费|无需注册|开源|本地处理/i]
];

export function inferCategories(text) {
  return CATEGORY_RULES.filter(([, rule]) => rule.test(text)).map(([name]) => name).slice(0, 5);
}

function slugify(value) {
  const transliterations = {
    "好工具": "haogongju",
    "开发中项目": "kaifazhongxiangmu",
    "旧项目": "jiuxiangmu"
  };
  if (transliterations[value]) return transliterations[value];
  const ascii = value.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-").replace(/^-|-$/g, "");
  return ascii || "project";
}

function parseLinks(text) {
  return [...text.matchAll(/\[([^\]]+)\]\((https?:\/\/(?:[^()\s]|\([^()]*\))+?)\)/g)].map((match) => ({
    label: match[1].trim(),
    url: match[2].trim()
  }));
}

function parseMaker(line) {
  const raw = line.replace(/^####\s+/, "").trim();
  const beforeLinks = raw.split(/\s+-\s+\[/)[0].trim();
  const cityMatch = beforeLinks.match(/^(.*?)\s*[（(]([^()（）]+)[）)]$/);
  return {
    maker: (cityMatch ? cityMatch[1] : beforeLinks).trim(),
    city: cityMatch ? cityMatch[2].trim() : "",
    makerLinks: parseLinks(raw)
  };
}

function parseDate(line) {
  const match = line.match(/(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[号日]/);
  if (!match) return "";
  return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}

function cleanDescription(text) {
  return text.replace(/\s+-\s+\[[^\]]+\]\(https?:\/\/[^)]+\)\s*$/g, "").trim();
}

export function parseMarkdown(markdown, edition) {
  const projects = [];
  let addedAt = "";
  let maker = { maker: "未知开发者", city: "", makerLinks: [] };

  for (const line of markdown.split(/\r?\n/)) {
    if (/^###\s+20\d{2}/.test(line)) {
      addedAt = parseDate(line);
      continue;
    }
    if (/^####\s+/.test(line)) {
      maker = parseMaker(line);
      continue;
    }
    const item = line.match(/^\s*[*-]\s+:(white_check_mark|clock8|x):\s+\[([^\]]+)\]\((https?:\/\/(?:[^()\s]|\([^()]*\))+?)\)[：:]\s*(.+)$/);
    if (!item || !addedAt) continue;

    const status = item[1] === "white_check_mark" ? "online" : item[1] === "clock8" ? "developing" : "inactive";
    const extraLinks = parseLinks(item[4]);
    const description = cleanDescription(item[4]);
    const makerKey = maker.makerLinks.find((link) => /github/i.test(link.label))?.url.split("/").filter(Boolean).pop() || maker.maker;
    const categories = inferCategories(`${item[2]} ${description}`);
    projects.push({
      id: `${edition}-${addedAt.replaceAll("-", "")}-${slugify(makerKey)}-${slugify(item[2])}`,
      edition,
      addedAt,
      maker: maker.maker,
      city: maker.city,
      makerLinks: maker.makerLinks,
      name: item[2].trim(),
      url: item[3].trim(),
      status,
      description,
      extraLinks,
      categories
    });
  }
  return projects;
}

async function fetchText(url, localFallback) {
  try {
    const response = await fetch(url, { headers: { "User-Agent": "indie-directory-sync/1.0" } });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return await response.text();
  } catch (error) {
    if (!localFallback) throw error;
    return readFile(localFallback, "utf8");
  }
}

// 上游内容指纹：4 个 README 的 sha256 拼合。存进 projects.json 供自愈门判断
// 「上游是否变了」——比按日期判断可靠：上游更新时间横跨北京 1–22 时，单点定时必漏。
// 网络失败时抛错，调用方保守判定「需要同步」。
export async function upstreamFingerprint() {
  const hashes = [];
  for (const source of SOURCES) {
    const markdown = await fetchText(source.url, null);
    hashes.push(createHash("sha256").update(markdown).digest("hex"));
  }
  return createHash("sha256").update(hashes.join(":")).digest("hex");
}

// 读取人工收录源（custom-projects.json，独立于上游，永不被覆盖）
async function loadCustomProjects() {
  try {
    const raw = await readFile(path.join(ROOT, "data/custom-projects.json"), "utf8");
    const data = JSON.parse(raw);
    return Array.isArray(data?.projects) ? data.projects : [];
  } catch {
    return [];
  }
}

// 读取上游条目覆盖表：
//   overrides: { 上游原URL: 展示URL }          —— 作者要求加 utm 等，只改外链
//   fields:    { 上游原URL: {description,categories,maker,city,makerLinks,name} } —— 作者补全介绍/分类/署名/正式名（白名单字段；makerLinks 传 [] 可清掉上游挂错的作者链接）
// 两者 key 均按「上游原始 URL 小写」匹配；id/addedAt 永不被覆盖 → 英文翻译缓存稳定。
// ⚠️ name 覆盖会改变 slug（buildSlugMap 按 name 算），必须在 data/slug-history.json 与 edgeone.json 补 301，否则旧详情页 URL 阵亡。
const FIELD_OVERRIDE_WHITELIST = ["description", "categories", "maker", "city", "makerLinks", "name"];
async function loadUrlOverrides() {
  const empty = { urls: new Map(), fields: new Map() };
  try {
    const raw = await readFile(path.join(ROOT, "data/url-overrides.json"), "utf8");
    const data = JSON.parse(raw);
    const urls = new Map();
    for (const [from, to] of Object.entries(data?.overrides || {})) {
      if (from && to) urls.set(String(from).trim().toLowerCase(), String(to).trim());
    }
    const fields = new Map();
    for (const [from, patch] of Object.entries(data?.fields || {})) {
      if (!from || !patch || typeof patch !== "object") continue;
      const clean = {};
      for (const k of FIELD_OVERRIDE_WHITELIST) if (patch[k] !== undefined) clean[k] = patch[k];
      if (Object.keys(clean).length) fields.set(String(from).trim().toLowerCase(), clean);
    }
    return { urls, fields };
  } catch {
    return empty;
  }
}

// 归一化人工收录条目 → 统一 project 格式
function normalizeCustomProject(item, index) {
  const today = beijingDate();
  // ⚠️ id 必须用 addedAt 而非 today：id 是 slug 冲突时的 hash 来源，today 每天变会让
  // 名字撞车的产品（如 base="ai"/"project"）slug 每天漂移、旧链接天天 404。addedAt 一旦显式填写即稳定。
  return {
    id: `custom-${(item.addedAt || today).replaceAll("-", "")}-${index}`,
    edition: item.edition || "main",
    addedAt: item.addedAt || today,
    maker: item.maker || "未知开发者",
    city: item.city || "",
    makerLinks: item.makerLinks || [],
    name: String(item.name || "").trim(),
    url: String(item.url || "").trim(),
    status: ["online", "developing", "inactive"].includes(item.status) ? item.status : "online",
    description: item.description || "",
    extraLinks: item.extraLinks || [],
    categories: Array.isArray(item.categories) && item.categories.length
      ? item.categories
      : inferCategories(`${item.name || ""} ${item.description || ""}`),
    source: "custom"
  };
}

export async function syncData(skipUpload = false) {
  const fallbacks = {
    programmer: "/tmp/cid-programmer.md",
    game: "/tmp/cid-game.md"
  };
  const batches = [];
  for (const source of SOURCES) {
    const markdown = await fetchText(source.url, fallbacks[source.edition]);
    const parsed = parseMarkdown(markdown, source.edition).map((project) => ({ ...project, source: "upstream" }));
    batches.push(...parsed);
  }

  // 应用 URL 覆盖（仅对上游条目；在去重前，保证去重 key 与最终展示一致）
  const { urls: urlOverrides, fields: fieldOverrides } = await loadUrlOverrides();
  let overridden = 0, patched = 0;
  for (const project of batches) {
    // 字段覆盖先于 URL 覆盖：key 是上游原始 URL，此时 project.url 还没被改
    const patch = fieldOverrides.get(project.url.toLowerCase());
    if (patch) { Object.assign(project, patch); patched++; }
    const to = urlOverrides.get(project.url.toLowerCase());
    if (to) { project.url = to; overridden++; }
  }
  if (urlOverrides.size || fieldOverrides.size) {
    console.log(`[override] URL 覆盖 ${urlOverrides.size} 条/命中 ${overridden}；字段覆盖 ${fieldOverrides.size} 条/命中 ${patched}`);
  }

  // 合并人工收录源（独立文件，读不覆盖）
  const customItems = await loadCustomProjects();
  // delisted 条目不进站，但保留在数组里占位：id 依赖下标，删掉会让后面条目的 id / slug 漂移。
  const customProjects = customItems
    .map((item, index) => item?.delisted ? null : normalizeCustomProject(item, index))
    .filter(Boolean);
  if (customProjects.length) {
    console.log(`[custom] 读取人工收录 ${customProjects.length} 条`);
  }

  // URL 去重：先上游后 custom（custom 与上游重复时保留上游，提示跳过）
  const seen = new Set();
  const projects = [];
  for (const project of [...batches, ...customProjects]) {
    const key = project.url.toLowerCase();
    if (seen.has(key)) {
      if (project.source === "custom") console.log(`[custom] 跳过重复：${project.name}（上游已有）`);
      continue;
    }
    seen.add(key);
    projects.push(project);
  }
  projects.sort((a, b) => b.addedAt.localeCompare(a.addedAt));

  const categoryCounts = {};
  for (const project of projects) {
    for (const category of project.categories) categoryCounts[category] = (categoryCounts[category] || 0) + 1;
  }
  const editionCounts = {
    main: projects.filter((item) => item.edition === "main").length,
    programmer: projects.filter((item) => item.edition === "programmer").length,
    game: projects.filter((item) => item.edition === "game").length
  };
  if (projects.length < 500 || Object.values(editionCounts).some((count) => count < 20)) {
    throw new Error(`解析结果异常，拒绝覆盖现有数据：总数 ${projects.length}，分版 ${JSON.stringify(editionCounts)}`);
  }

  // 数据骤降保护：对比本地旧数据，骤降超过阈值则拒绝覆盖（防止上游结构变化静默丢数据）
  let prevTotal = null;
  try {
    const prevRaw = await readFile(path.join(ROOT, "data/projects.json"), "utf8");
    const prev = JSON.parse(prevRaw);
    prevTotal = prev.counts?.total ?? prev.projects?.length ?? null;
  } catch { /* 首次运行或旧文件损坏，跳过保护 */ }

  if (prevTotal != null) {
    const drop = prevTotal - projects.length;
    if (drop > 100 && drop > prevTotal * 0.05) {
      throw new Error(
        `⚠️ 数据骤降保护已拦截：本次解析 ${projects.length} 个，比上次 ${prevTotal} 个骤降 ${drop} 个（${Math.round((drop / prevTotal) * 100)}%）。` +
        `可能原因：上游 1c7 仓库结构变化（README 拆分/归档）。请检查并更新 scripts/sync-data.mjs 的 SOURCES 后重试。`
      );
    }
  }

  const payload = {
    source: "https://github.com/1c7/chinese-independent-developer",
    sources: ["upstream", ...(customProjects.length ? ["custom"] : [])],
    generatedAt: new Date().toISOString(),
    upstreamHash: await upstreamFingerprint(),
    counts: {
      total: projects.length,
      ...editionCounts,
      custom: customProjects.length
    },
    categoryCounts,
    projects
  };

  await mkdir(path.join(ROOT, "data"), { recursive: true });
  const outputPath = path.join(ROOT, "data/projects.json");
  await writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`);

  // 生成 sitemap.xml（含主页与全部项目页 URL；项目页作为锚点，后续做独立页时扩展）
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE_URL}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>
</urlset>
`;
  await writeFile(path.join(ROOT, "sitemap.xml"), sitemap);

  // 增量归档到 COS：最新全量 + 每日快照 + 变化记录（未配置密钥时静默跳过）
  const today = beijingDate();
  const yesterday = beijingDate(-1);
  const prevData = await fetchFromCOS(`history/${yesterday}.json`) || await fetchFromCOS("data/projects.json");
  const changes = computeChanges(prevData?.projects || [], projects);
  const changesPayload = {
    date: today,
    generatedAt: new Date().toISOString(),
    added: changes.added,
    removed: changes.removed,
    updated: changes.updated,
    counts: {
      added: changes.added.length,
      removed: changes.removed.length,
      updated: changes.updated.length
    }
  };
  const snapshot = JSON.stringify(payload);
  if (skipUpload) {
    // --no-upload：COS 上传延后到 build 之后（--upload-only），保证 COS 与站点部署同版本
    const pendingPath = "/tmp/indie-maker-cos-pending.json";
    await writeFile(pendingPath, JSON.stringify({ snapshot, changesPayload, customProjects: customProjects.length ? customProjects : null }));
    console.log("[sync] --no-upload：COS 上传延后，pending 已写入", pendingPath);
  } else {
    await uploadToCOS(snapshot, "data/projects.json");
    await uploadToCOS(snapshot, `history/${today}.json`);
    await uploadToCOS(JSON.stringify(changesPayload), `changes/${today}.json`);
    if (customProjects.length) {
      await uploadToCOS(JSON.stringify(customProjects, null, 2), `sources/custom/${today}.json`);
    }
  }
  console.log(`[changes] ${today}：新增 ${changes.added.length}，更新 ${changes.updated.length}，移除 ${changes.removed.length}`);
  return payload;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--upload-only")) {
    // 在 build & 部署之后调用：上传与站点同版本的快照，保证 COS 不超前于站点
    const content = await readFile(path.join(ROOT, "data/projects.json"), "utf8");
    await uploadToCOS(content, "data/projects.json");
    await uploadToCOS(content, `history/${beijingDate()}.json`);
    try {
      const pending = JSON.parse(await readFile("/tmp/indie-maker-cos-pending.json", "utf8"));
      await uploadToCOS(JSON.stringify(pending.changesPayload), `changes/${beijingDate()}.json`);
      if (pending.customProjects) {
        await uploadToCOS(JSON.stringify(pending.customProjects, null, 2), `sources/custom/${beijingDate()}.json`);
      }
    } catch { /* 无 pending（本地手动跑），跳过 changes 归档 */ }
    console.log("[upload-only] COS 已同步为站点当前版本");
  } else {
    const skipUpload = process.argv.includes("--no-upload");
    const result = await syncData(skipUpload);
    console.log(`已同步 ${result.counts.total} 个项目：主版 ${result.counts.main}，程序员版 ${result.counts.programmer}，游戏版 ${result.counts.game}`);
  }
}