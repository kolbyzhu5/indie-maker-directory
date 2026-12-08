// fetch-shots.mjs — 给产品抓封面图。
//
// 为什么先抓 og:image 而不是直接截网页：
//   1. og:image 是产品方自己提供的封面图，构图是给人看的首图，质量远高于随机首屏；
//   2. 只需一次 HTML 请求，不需要启动浏览器，速度快 10 倍以上；
//   3. 不带第三方站点的导航栏/弹窗/ cookie 横幅，卡片里更干净。
//   抓不到 og:image 的产品留给第二阶段的 Playwright 截首屏（见 --page 参数）。
//
// 用法：
//   node scripts/fetch-shots.mjs --limit=40         抓最新收录的 40 个（跳过已有图）
//   node scripts/fetch-shots.mjs --limit=40 --refresh  已存在也重抓
//   node scripts/fetch-shots.mjs --only=a,b,c        指定 slug
//   node scripts/fetch-shots.mjs --all               全量（跳过已有，可反复增量跑）
//
// 产物：
//   shots/<slug>.<ext>   图片本体（原格式，不转码，避免引入 sharp 依赖）
//   data/shots.json      { "<slug>": { "f": "shots/x.jpg", "src": "og", "at": "2026-12-08" } }

import { readFile, writeFile, mkdir, stat, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { buildSlugMap } from "./slug-map.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOT_DIR = path.join(ROOT, "shots");
const INDEX_FILE = path.join(ROOT, "data/shots.json");

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const TIMEOUT = 9000;
const MAX_BYTES = 4 * 1024 * 1024;   // 单图上限 4MB，超过说明是原图或误抓
const MIN_BYTES = 6 * 1024;          // 小于 6KB 基本是占位像素或 1x1 追踪图
const MIN_WIDTH = 600;               // 小于 600px 宽的是 logo，放进 16:9 图位会糊
const RATIO_MIN = 1.15;              // 近方图（含 1:1）会被 cover 放大裁切，弃用
const RATIO_MAX = 3.2;               // 超宽横幅在卡片里只剩一条缝
// 并发数见文件下方 CONCURRENCY（依赖命令行解析，故在其后定义）
// 统一压到 720px 宽 webp：卡片实际显示约 378px（2x 屏要 756px），720 够清晰；
// 不压缩的话 4000 张要几百 MB，仓库和带宽都扛不住。
const OUT_WIDTH = 720;
const WEBP_QUALITY = 72;

// 本次运行内已用过的图片内容 hash：同一开发者的多个产品经常共用一张 og:image，
// 重复的直接放弃，退回首字母色块 —— 一排卡片里出现两张一样的图更糟。
const USED_HASHES = new Map();

const args = process.argv.slice(2);
const arg = (k) => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : null;
};
const hasFlag = (k) => args.includes(`--${k}`);
const LIMIT = arg("limit") ? Number(arg("limit")) : null;
const ONLY = arg("only") ? arg("only").split(",").map((s) => s.trim()).filter(Boolean) : null;
const ALL = hasFlag("all");
const REFRESH = hasFlag("refresh");
// 全量 4071 个站点里约三成是死站或慢站，6 并发时整轮要跑近 2 小时
// （实测 543 个用了 18 分钟）。抓的是几千个互不相同的域名，不存在
// 对同一站点压测的问题，所以全量跑时用 --concurrency=14 把整轮压到 30 分钟级。
const CONCURRENCY = Math.max(1, Number(arg("concurrency") || process.env.FETCH_CONCURRENCY || 6));

/** 从 HTML head 里找封面图：og:image → twitter:image → 常见 itemprop */
function pickImageUrl(html, baseUrl) {
  const patterns = [
    /<meta[^>]+(?:property|name)=["']og:image(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:image(?::secure_url|:url)?["']/i,
    /<meta[^>]+(?:property|name)=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']twitter:image(?::src)?["']/i,
    /<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (!m) continue;
    const raw = m[1].trim().replace(/&amp;/g, "&");
    if (!raw || raw.startsWith("data:")) continue;
    try {
      const abs = new URL(raw, baseUrl).href;
      if (!/^https?:/i.test(abs)) continue;
      return abs;
    } catch { /* 无效 URL，继续找下一条 */ }
  }
  return null;
}

function extFromContentType(ct, url) {
  const t = (ct || "").toLowerCase();
  if (t.includes("image/webp")) return "webp";
  if (t.includes("image/png")) return "png";
  if (t.includes("image/gif")) return "gif";
  if (t.includes("image/avif")) return "avif";
  if (t.includes("image/jpeg") || t.includes("image/jpg")) return "jpg";
  const m = String(url).match(/\.(jpe?g|png|webp|gif|avif)(?:[?#]|$)/i);
  return m ? m[1].toLowerCase().replace("jpeg", "jpg") : null;
}

/**
 * 从图片二进制里读宽高（不引第三方库）。
 * 用途：滤掉 logo 型小图和 1:1 方图 —— 它们在 16:9 图位里会被 cover 放大裁切，
 * 实际效果是「一个巨大模糊的图标」，比没有图更难看。
 * 返回 null 表示格式没识别（此时放行，交给尺寸兜底）。
 */
function imageSize(buf) {
  // PNG：IHDR 在第 16/20 字节
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  // GIF：逻辑屏幕宽高第 6/8 字节（小端）
  if (buf.length > 10 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) {
    return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  }
  // WebP：VP8X / VP8L / VP8 三种子格式
  if (buf.length > 30 && buf.slice(0, 4).toString("latin1") === "RIFF" && buf.slice(8, 12).toString("latin1") === "WEBP") {
    const kind = buf.slice(12, 16).toString("latin1");
    if (kind === "VP8X") {
      return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    }
    if (kind === "VP8 ") {
      return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    }
    if (kind === "VP8L") {
      const b = buf.readUInt32LE(21);
      return { w: 1 + (b & 0x3fff), h: 1 + ((b >> 14) & 0x3fff) };
    }
  }
  // JPEG：顺序扫 segment，找 SOFn
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
  }
  return null;
}

async function fetchWithTimeout(url, opts = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    return await fetch(url, { ...opts, signal: ctl.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
}

/** 抓单个产品：返回 { slug, ok, reason, file, bytes, ms } */
async function grab(p, slug) {
  const t0 = Date.now();
  const done = (o) => ({ slug, ms: Date.now() - t0, ...o });
  let html;
  let pageUrl = p.url;
  try {
    const res = await fetchWithTimeout(p.url, {
      headers: { "user-agent": UA, "accept": "text/html,application/xhtml+xml", "accept-language": "zh-CN,zh;q=0.9,en;q=0.8" },
    });
    if (!res.ok) return done({ ok: false, reason: `HTTP ${res.status}` });
    pageUrl = res.url || p.url;
    html = (await res.text()).slice(0, 400000);
  } catch (e) {
    return done({ ok: false, reason: e.name === "AbortError" ? "超时" : `请求失败 ${e.name}` });
  }

  const imgUrl = pickImageUrl(html, pageUrl);
  if (!imgUrl) return done({ ok: false, reason: "无 og:image" });

  let buf, ct;
  try {
    const res = await fetchWithTimeout(imgUrl, { headers: { "user-agent": UA, "accept": "image/*,*/*" } });
    if (!res.ok) return done({ ok: false, reason: `图片 HTTP ${res.status}` });
    ct = res.headers.get("content-type") || "";
    if (!ct.startsWith("image/")) return done({ ok: false, reason: `图片类型异常 ${ct.slice(0, 20)}` });
    buf = Buffer.from(await res.arrayBuffer());
  } catch (e) {
    return done({ ok: false, reason: e.name === "AbortError" ? "图片超时" : "图片下载失败" });
  }

  if (buf.length > MAX_BYTES) return done({ ok: false, reason: `图片过大 ${(buf.length / 1048576).toFixed(1)}MB` });
  if (buf.length < MIN_BYTES) return done({ ok: false, reason: `图片过小 ${buf.length}B` });

  // 尺寸校验：封面图应当是横向、有足够宽度的图。
  // logo / 1:1 图标塞进 16:9 图位会被 cover 放大裁切，看起来比没图更糟。
  const size = imageSize(buf);
  if (size) {
    if (size.w < MIN_WIDTH) return done({ ok: false, reason: `图宽不足 ${size.w}×${size.h}` });
    const ratio = size.w / size.h;
    if (ratio < RATIO_MIN) return done({ ok: false, reason: `近方图 ${size.w}×${size.h}` });
    if (ratio > RATIO_MAX) return done({ ok: false, reason: `过扁横幅 ${size.w}×${size.h}` });
  }

  // 内容去重放到整轮抓完之后做（dedupe）：并发抓取时谁先返回谁拿图太随机，
  // 会让首页第一张卡反而没图。先都落盘，最后按「最新收录优先」统一清洗。
  // 压缩：统一 720px 宽 webp，失败就放弃这张（宁可没图，也不要几百 KB 原图）
  let out;
  try {
    out = await sharp(buf, { failOn: "none", animated: false })
      .resize({ width: OUT_WIDTH, withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY, effort: 4 })
      .toBuffer();
  } catch {
    return done({ ok: false, reason: "图片解码失败" });
  }

  const file = `${slug}.webp`;
  // 重抓时清掉同 slug 的旧文件（扩展名可能变），避免磁盘上留两份
  for (const e of ["png", "jpg", "jpeg", "webp", "gif", "avif"]) {
    await rm(path.join(SHOT_DIR, `${slug}.${e}`), { force: true });
  }
  await writeFile(path.join(SHOT_DIR, file), out);
  return done({ ok: true, file: `shots/${file}`, bytes: out.length, src: "og", imgUrl, size });
}

/**
 * 内容去重：同一开发者的多个产品常指向同一张 og:image，
 * 一排卡片里出现两张一样的图比没有图更糟。
 * 按传入顺序（= 最新收录优先）保留第一个，其余删图并从索引移除。
 */
async function dedupe(sortedProjects, slugMap, index) {
  const seen = new Map();
  let removed = 0;
  for (const p of sortedProjects) {
    const slug = slugMap.get(p.id);
    const entry = slug ? index[slug] : null;
    if (!entry) continue;
    const abs = path.join(ROOT, entry.f);
    let buf;
    try { buf = await readFile(abs); } catch { delete index[slug]; continue; }
    const h = createHash("sha1").update(buf).digest("hex").slice(0, 16);
    if (seen.has(h)) {
      await rm(abs, { force: true });
      delete index[slug];
      removed++;
      console.log(`\n  去重：${slug} 与 ${seen.get(h)} 同图，已移除`);
    } else {
      seen.set(h, slug);
    }
  }
  return removed;
}

async function main() {
  await mkdir(SHOT_DIR, { recursive: true });

  const raw = JSON.parse(await readFile(path.join(ROOT, "data/projects.json"), "utf8"));
  const projects = Array.isArray(raw) ? raw : raw.projects;
  const slugMap = buildSlugMap(projects);

  // 最新收录优先：首页目录区就是按 addedAt 倒序渲染的
  const sorted = [...projects].sort((a, b) => String(b.addedAt || "").localeCompare(String(a.addedAt || "")));

  let queue = sorted;
  if (ONLY) queue = sorted.filter((p) => ONLY.includes(slugMap.get(p.id)));
  else if (LIMIT) queue = sorted.slice(0, LIMIT);

  // 已有图索引
  let index = {};
  try { index = JSON.parse(await readFile(INDEX_FILE, "utf8")); } catch { index = {}; }

  // 用已落盘的文件重建内容 hash 表，这样「跨次运行」也能去重：
  // 上一轮已经拿了某张封面图，这轮另一个产品再用同一张就会被拒。
  if (!REFRESH) {
    for (const [slug, v] of Object.entries(index)) {
      try {
        const buf = await readFile(path.join(ROOT, v.f));
        USED_HASHES.set(createHash("sha1").update(buf).digest("hex").slice(0, 16), slug);
      } catch { /* 文件缺失，跳过 */ }
    }
  }

  const pending = [];
  for (const p of queue) {
    const slug = slugMap.get(p.id);
    if (!slug) continue;
    if (!REFRESH && index[slug]?.f) {
      // 文件被删了就重抓
      try { await stat(path.join(ROOT, index[slug].f)); continue; } catch { /* fallthrough */ }
    }
    pending.push([p, slug]);
  }

  console.log(`待抓 ${pending.length} 个（队列 ${queue.length}，已跳过 ${queue.length - pending.length} 个已有图）`);
  if (!pending.length) return;

  const today = new Date().toISOString().slice(0, 10);
  let ok = 0, fail = 0;
  const reasons = {};
  const t0 = Date.now();

  for (let i = 0; i < pending.length; i += CONCURRENCY) {
    const batch = pending.slice(i, i + CONCURRENCY);
    const results = await Promise.all(batch.map(([p, slug]) => grab(p, slug)));
    for (const r of results) {
      if (r.ok) {
        ok++;
        index[r.slug] = { f: r.file, src: r.src, at: today };
      } else {
        fail++;
        reasons[r.reason] = (reasons[r.reason] || 0) + 1;
      }
    }
    const doneN = Math.min(i + CONCURRENCY, pending.length);
    const pct = Math.round((doneN / pending.length) * 100);
    process.stdout.write(`\r进度 ${doneN}/${pending.length} (${pct}%)  成功 ${ok}  失败 ${fail}    `);
    // 每批落盘一次，中断也不丢进度
    await writeFile(INDEX_FILE, JSON.stringify(index, null, 0), "utf8");
  }

  // 去重清洗：同一张图只留给「最新收录」的那个产品
  const removed = await dedupe(sorted, slugMap, index);
  await writeFile(INDEX_FILE, JSON.stringify(index, null, 0), "utf8");

  const sec = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n\n完成：成功 ${ok} / ${pending.length}（${Math.round(ok / pending.length * 100)}%），耗时 ${sec}s，平均 ${(sec / pending.length).toFixed(1)}s/个`);
  if (removed) console.log(`去重删掉 ${removed} 张与其他产品共享的封面图`);
  const total = Object.keys(index).length;
  console.log(`索引共 ${total} 张 → ${path.relative(ROOT, INDEX_FILE)}`);
  if (fail) {
    console.log("失败原因分布：");
    for (const [k, v] of Object.entries(reasons).sort((a, b) => b[1] - a[1])) console.log(`  ${v}  ${k}`);
  }
}

await main();
