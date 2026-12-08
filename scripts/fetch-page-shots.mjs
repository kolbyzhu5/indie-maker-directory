// fetch-page-shots.mjs — 抓不到 og:image 时的兜底：真开浏览器截产品首页首屏。
//
// 为什么不全部用截图：
//   浏览器截图比起 og:image 慢约 5 倍、更重、还可能截到 Cookie 弹窗；
//   但覆盖率接近 100%，而且看到的是「产品真实长相」，说服力最强。
//   所以策略是：og:image 优先，没有的才用这条路。
//
// 用法：
//   node scripts/fetch-page-shots.mjs --limit=24      给最新 24 个里「还没有图」的截首屏
//   node scripts/fetch-page-shots.mjs --only=a,b      指定 slug
//
// 产物写入同一份 data/shots.json（src 标为 "page"），与 fetch-shots.mjs 共用。

import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { chromium } from "/Users/kolbyzhu/.workbuddy/binaries/node/workspace/node_modules/playwright/index.mjs";
import { buildSlugMap } from "./slug-map.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOT_DIR = path.join(ROOT, "shots");
const INDEX_FILE = path.join(ROOT, "data/shots.json");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const VIEW = { width: 1280, height: 800 };
const OUT_WIDTH = 720;
const WEBP_QUALITY = 72;
const NAV_TIMEOUT = 18000;
const SETTLE = 2200;        // 首屏渲染 + 常见入场动画；SPA 站点 1.4s 经常还是一张白纸

const args = process.argv.slice(2);
const arg = (k) => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : null;
};
// 全量兜底要跑几千个站，3 并发是两小时级；每个站点都是独立域名，
// 提到 14 并发对谁都不构成压力（实测失败多半是站点本身打不开，不是被限流）。
const CONCURRENCY = Math.max(1, Number(arg("concurrency") || process.env.SHOT_CONCURRENCY || 3));
const SETTLE_MS = Number(arg("settle") || SETTLE);
// 导航超时：18s 是给「慢但活着」的站留的余量，但全量跑时它决定了吞吐下限
// —— 一个站卡满 18s 就白白占掉一个并发位。实测 12s 已能覆盖绝大多数可截到图的站。
const NAV_TIMEOUT_MS = Number(arg("timeout") || NAV_TIMEOUT);
const LIMIT = arg("limit") ? Number(arg("limit")) : null;
const ONLY = arg("only") ? arg("only").split(",").map((s) => s.trim()).filter(Boolean) : null;

const raw = JSON.parse(await readFile(path.join(ROOT, "data/projects.json"), "utf8"));
const projects = Array.isArray(raw) ? raw : raw.projects;
const slugMap = buildSlugMap(projects);
const sorted = [...projects].sort((a, b) => String(b.addedAt || "").localeCompare(String(a.addedAt || "")));

let index = {};
try { index = JSON.parse(await readFile(INDEX_FILE, "utf8")); } catch { index = {}; }

// 失败清单：站点打不开是长期状态（域名过期、站已下线），记下来避免每轮重试；
// 也让「为什么这个产品没图」有据可查，而不是只能猜。
const FAIL_FILE = path.join(ROOT, "data/shots-failed.json");
let failed = {};
try { failed = JSON.parse(await readFile(FAIL_FILE, "utf8")); } catch { failed = {}; }
const RETRY_FAILED = args.includes("--retry-failed");

let queue = sorted;
if (ONLY) queue = sorted.filter((p) => ONLY.includes(slugMap.get(p.id)));
else if (LIMIT) queue = sorted.slice(0, LIMIT);

const pending = queue
  .map((p) => ({ p, slug: slugMap.get(p.id) }))
  .filter(({ slug }) => slug && !index[slug]?.f)
  // 上一轮已确认打不开的站点不再重试（--retry-failed 可强制覆盖）
  .filter(({ slug }) => RETRY_FAILED || !failed[slug]);

const skippedDead = queue.filter((p) => { const s = slugMap.get(p.id); return s && !index[s]?.f && failed[s] && !RETRY_FAILED; }).length;
if (skippedDead) console.log(`跳过 ${skippedDead} 个上轮确认打不开的站点（--retry-failed 可重试）`);

console.log(`待截图 ${pending.length} 个（队列 ${queue.length}，已有图 ${queue.length - pending.length} 个）`);
if (!pending.length) {
  console.log("没有需要截图的条目");
  process.exit(0);
}

await mkdir(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars", "--force-device-scale-factor=1"]
});

const today = new Date().toISOString().slice(0, 10);
let ok = 0, fail = 0;
const reasons = {};
const t0 = Date.now();

// 截图 → 三重守卫 → 压缩落盘。超时路径也复用这段：
// 很多站是「静态资源没加载完但首屏已经画出来了」，一律判死太浪费，
// 截完仍要过白屏/密度守卫，不合格的自然会被拦下。
async function keepShot(buf, slug) {
  // 白屏守卫：SPA 站点常常等够了时间还是空白（或只剩一条页头）。
  // 用像素标准差判断「几乎是纯色」——这种图放进卡片比没有图更糟，直接放弃、退回首字母。
  const stats = await sharp(buf, { failOn: "none" }).stats();
  if (stats.channels.every((c) => c.stdev < 10)) {
    return { slug, ok: false, reason: "首屏近空白（可能是 SPA 或懒加载）" };
  }

  // 内容密度守卫：极简留白型落地页（一整屏只有一个居中的标题）标准差不算低，
  // 但缩略图里等于一片空白。统计深色像素占比，过低说明这屏没什么可看的。
  const small = await sharp(buf, { failOn: "none" }).resize(96, 60, { fit: "inside" }).greyscale().raw().toBuffer();
  let darkPixels = 0;
  for (const v of small) if (v < 140) darkPixels++;
  const darkRatio = darkPixels / small.length;
  if (darkRatio < 0.03) return { slug, ok: false, reason: `内容过少（深色像素 ${(darkRatio * 100).toFixed(1)}%）` };

  const out = await sharp(buf, { failOn: "none" })
    .resize({ width: OUT_WIDTH, withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY, effort: 4 })
    .toBuffer();

  const file = `${slug}.webp`;
  for (const e of ["png", "jpg", "jpeg", "webp", "gif", "avif"]) {
    await rm(path.join(SHOT_DIR, `${slug}.${e}`), { force: true });
  }
  await writeFile(path.join(SHOT_DIR, file), out);
  return { slug, ok: true, file: `shots/${file}`, bytes: out.length };
}

async function shootOne({ p, slug }) {
  const ctx = await browser.newContext({
    viewport: VIEW,
    deviceScaleFactor: 1,
    locale: "zh-CN",
    // 常见 Cookie 同意框、订阅弹层靠语言和 UA 判断，这里给一个正常的桌面 UA
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
  });
  const page = await ctx.newPage();
  // 图片字体要留，广告/统计脚本可以拦（不影响首屏长相，还能快不少）
  await page.route("**/*", (route) => {
    const t = route.request().resourceType();
    const u = route.request().url();
    if (t === "font" || t === "media") return route.abort();
    if (/google-analytics|googletagmanager|doubleclick|hotjar|clarity|sentry|facebook\.net|umami/i.test(u)) return route.abort();
    return route.continue();
  });

  try {
    await page.goto(p.url, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS });
    // 首屏布局稳定：等字体与主图，但不强求 networkidle（很多站长轮询接口，永远不 idle）
    await page.waitForTimeout(SETTLE_MS);
    return await keepShot(await page.screenshot({ type: "png", fullPage: false }), slug);
  } catch (e) {
    if (e.name === "TimeoutError") {
      try {
        return await keepShot(await page.screenshot({ type: "png", fullPage: false, timeout: 8000 }), slug);
      } catch {
        return { slug, ok: false, reason: "打开超时且截不到画面" };
      }
    }
    return { slug, ok: false, reason: `失败 ${String(e.message).slice(0, 40)}` };
  } finally {
    await ctx.close().catch(() => {});
  }
}

for (let i = 0; i < pending.length; i += CONCURRENCY) {
  const batch = pending.slice(i, i + CONCURRENCY);
  const results = await Promise.all(batch.map(shootOne));
  for (const r of results) {
    if (r.ok) {
      ok++;
      index[r.slug] = { f: r.file, src: "page", at: today };
      delete failed[r.slug];
    } else {
      fail++;
      reasons[r.reason] = (reasons[r.reason] || 0) + 1;
      failed[r.slug] = r.reason;
    }
  }
  const done = Math.min(i + CONCURRENCY, pending.length);
  process.stdout.write(`\r进度 ${done}/${pending.length}  成功 ${ok}  失败 ${fail}    `);
  await writeFile(INDEX_FILE, JSON.stringify(index, null, 0), "utf8");
  await writeFile(FAIL_FILE, JSON.stringify(failed, null, 0), "utf8");
}

await browser.close();
const sec = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`\n\n完成：成功 ${ok} / ${pending.length}，耗时 ${sec}s`);
console.log(`索引共 ${Object.keys(index).length} 张 → ${path.relative(ROOT, INDEX_FILE)}`);
if (fail) {
  console.log("失败原因：");
  for (const [k, v] of Object.entries(reasons).sort((a, b) => b[1] - a[1])) console.log(`  ${v}  ${k}`);
}
