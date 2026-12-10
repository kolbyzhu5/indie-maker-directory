// localize.mjs — 给日榜 / 自动汇总周报补中文一句话定位 → data/github-zh.json
// 只处理「往期人工周报没写过、github-zh.json 里也没有」的仓库；by:"editor" 的条目永不覆盖。
// 引擎与 scripts/translate.mjs 相同（clients5.google.com，无 key）。失败不阻断流水线：
// 页面回退显示 GitHub 原文，下一轮再补。

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { editorialIndex, pitch } from "./view.mjs";

const SITE = process.env.INDIEMAKER_SITE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(SITE, "data/github-zh.json");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

// 只翻第一句：榜单里放的是定位，不是整段简介
const firstSentence = (s) => (String(s).replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "").trim().match(/^.{12,}?[.!?](?=\s|$)/s)?.[0] || String(s)).slice(0, 160).trim();

async function translate(texts) {
  const url = "https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=zh-CN&" + texts.map((t) => "q=" + encodeURIComponent(t)).join("&");
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const data = await res.json();
  if (!Array.isArray(data) || data.length !== texts.length) throw new Error("返回条数不匹配");
  return data.map((x) => String(Array.isArray(x) ? x[0] : x).trim().replace(/[。.]$/, ""));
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
  let ok = 0;
  for (let i = 0; i < keys.length; i += 15) {
    const part = keys.slice(i, i + 15);
    try {
      (await translate(part.map((k) => todo.get(k)))).forEach((text, n) => {
        if (/[\u4e00-\u9fff]/.test(text)) { zh[part[n]] = { zh: text, by: "mt" }; ok++; }
      });
    } catch (e) { console.log("[localize] 本批翻译失败，页面先显示原文：" + e.message); }
  }
  if (ok) await writeFile(OUT, JSON.stringify(zh, null, 2) + "\n", "utf8");
  console.log("[localize] 待补 " + keys.length + " 个，已补 " + ok + " 个");
}

main().catch((e) => { console.error("[localize] 失败：", e.message); process.exitCode = 1; });
