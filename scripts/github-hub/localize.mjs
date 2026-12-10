// localize.mjs — 给日榜 / 自动汇总周报补中文一句话定位 → data/github-zh.json
// 只处理「往期人工周报没写过、github-zh.json 里也没有」的仓库；by:"editor" 的条目永不覆盖。
// 引擎与 scripts/translate.mjs 相同（谷歌翻译公开接口，无 key）。
//
// 限流对策（2026-12-10 实测：本机代理出口全部 429；CI 海外 runner 大多成功、偶发 429）：
//   1. 批量接口 clients5 /translate_a/t，429 / 5xx / 网络错误 / 被重定向到人机验证页时退避重试
//   2. 批量仍失败 → 逐条走 /translate_a/single，依次换 clients5、translate.googleapis.com 两个主机
//   3. 熔断：某个接口重试用尽仍被限流，本轮不再请求它，最坏耗时有上限
// 全部失败也不阻断流水线：页面显示 GitHub 原文，下一轮 CI 再补。

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { editorialIndex, pitch } from "./view.mjs";

const SITE = process.env.INDIEMAKER_SITE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(SITE, "data/github-zh.json");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const SINGLE_HOSTS = ["clients5.google.com", "translate.googleapis.com"];
const BATCH = 15;

// 只翻第一句：榜单里放的是定位，不是整段简介
export const firstSentence = (s) => (String(s).replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "").trim().match(/^.{12,}?[.!?](?=\s|$)/s)?.[0] || String(s)).slice(0, 160).trim();
const clean = (s) => String(s ?? "").trim().replace(/[。.]$/, "");
const isZh = (s) => /[\u4e00-\u9fff]/.test(s || "");
const fail = (msg, retry) => Object.assign(new Error(msg), { retry });

async function getJson(url, fetchImpl) {
  let res;
  try { res = await fetchImpl(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12000) }); }
  catch (e) { throw fail("网络错误：" + (e.message || e), true); }
  if (!res.ok) throw fail("HTTP " + res.status, res.status === 429 || res.status >= 500);
  // 被限流时谷歌会 302 到 /sorry 人机验证页，fetch 跟随后拿到的是 HTML
  try { return await res.json(); } catch { throw fail("返回不是 JSON（多半被重定向到人机验证页）", true); }
}

/** 只对可恢复错误（限流 / 5xx / 网络）退避重试；条数不匹配这类错误直接抛出。 */
export async function withRetry(fn, { attempts = 3, base = 1500, sleep }) {
  for (let i = 1; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (!e.retry || i >= attempts) throw e;
      await sleep(base * i + Math.floor(Math.random() * 500));
    }
  }
}

/** 返回与 texts 等长的数组，翻译失败的位置为 null。 */
export async function translateAll(texts, { fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), attempts = 3, log = console.log } = {}) {
  const out = texts.map(() => null);
  const dead = new Set();
  const attempt = async (name, fn) => {
    if (dead.has(name)) return null;
    try { return await withRetry(fn, { attempts, sleep }); }
    catch (e) {
      if (e.retry) { dead.add(name); log("[localize] " + name + " 重试 " + attempts + " 次仍失败（" + e.message + "），本轮不再使用"); }
      return null;
    }
  };
  for (let i = 0; i < texts.length; i += BATCH) {
    const part = texts.slice(i, i + BATCH);
    const batch = await attempt("批量接口", async () => {
      const qs = part.map((t) => "q=" + encodeURIComponent(t)).join("&");
      const data = await getJson("https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=zh-CN&" + qs, fetchImpl);
      if (!Array.isArray(data) || data.length !== part.length) throw fail("批量返回条数不匹配", false);
      return data.map((x) => clean(Array.isArray(x) ? x[0] : x));
    });
    for (const [n, text] of part.entries()) {
      if (isZh(batch?.[n])) { out[i + n] = batch[n]; continue; }
      for (const host of SINGLE_HOSTS) {
        const one = await attempt(host, async () => {
          const d = await getJson("https://" + host + "/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=" + encodeURIComponent(text), fetchImpl);
          const s = clean((d?.[0] || []).map((seg) => seg?.[0] || "").join(""));
          if (!s) throw fail("空结果", false);
          return s;
        });
        if (isZh(one)) { out[i + n] = one; break; }
      }
    }
  }
  return out;
}

async function main() {
  const data = JSON.parse(await readFile(path.join(SITE, "data/github-trending.json"), "utf8"));
  let zh = {};
  try { zh = JSON.parse(await readFile(OUT, "utf8")); }
  catch (e) { if (e.code !== "ENOENT") throw e; } // 文件损坏时报错，不能用空对象覆盖人工文案
  const editorial = editorialIndex(data.weeks);
  const rows = [...(data.daily || []), ...(data.weeks || []).filter((w) => w.generatedFrom).flatMap((w) => w.items)];
  const todo = new Map();
  for (const it of rows) if (it.oneLiner && pitch(it, { editorial, zh, raw: true })?.by === "source") todo.set(it.repo.toLowerCase(), firstSentence(it.oneLiner));
  if (!todo.size) return console.log("[localize] 中文定位已齐全");
  const keys = [...todo.keys()];
  const t0 = Date.now();
  const result = await translateAll(keys.map((k) => todo.get(k)));
  let ok = 0;
  result.forEach((text, n) => { if (text) { zh[keys[n]] = { zh: text, by: "mt" }; ok++; } });
  if (ok) await writeFile(OUT, JSON.stringify(zh, null, 2) + "\n", "utf8");
  console.log("[localize] 待补 " + keys.length + " 个，已补 " + ok + " 个，用时 " + Math.round((Date.now() - t0) / 1000) + "s" + (ok < keys.length ? "；未补的先显示原文，下一轮 CI 再试" : ""));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error("[localize] 失败：", e.message); process.exitCode = 1; });
}
