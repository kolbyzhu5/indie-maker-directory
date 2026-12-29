// embed-index.mjs — 为 AI 搜索生成产品向量（增量、可断点）
//
// 产物（随站点一起部署，由 edge-functions/api/ai-search.js 在运行时拉取）：
//   data/search-vectors.json  { model, dims, generatedAt, items:[{ id, h, n, d, c }] }
//   data/search-vectors.bin   int8 行优先矩阵，行序与 items 一致（每行 dims 字节）
//
// 增量：每个产品按「向量文本」算哈希 h；h 没变就复用旧向量，只给新增 / 改过描述的产品调接口。
// 无 ZHIPU_API_KEY 时直接跳过（exit 0）：AI 搜索会退化成「浏览器候选 + 精排」，功能不受影响。
//
//   node --env-file-if-exists=.env scripts/embed-index.mjs [--full] [--limit=N]
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { embeddingText, quantize } from "../ai-search-core.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const META = path.join(ROOT, "data", "search-vectors.json");
const BIN = path.join(ROOT, "data", "search-vectors.bin");
const MODEL = "embedding-3";
const DIMS = 256;
const BATCH = 64;
const args = new Set(process.argv.slice(2));
const LIMIT = Number([...args].find((a) => a.startsWith("--limit="))?.split("=")[1] || Infinity);

export const textHash = (text) => createHash("sha1").update(MODEL + "|" + DIMS + "|" + text).digest("hex").slice(0, 16);

export function planEmbedding(projects, previous) {
  const old = new Map();
  if (previous?.meta?.model === MODEL && previous.meta.dims === DIMS) {
    previous.meta.items.forEach((item, row) => old.set(item.id, { item, row }));
  }
  const items = [];
  const todo = [];
  for (const p of projects) {
    if (p.status === "inactive") continue;
    const text = embeddingText(p);
    const h = textHash(text);
    const reuse = old.get(p.id);
    const item = { id: p.id, h, n: String(p.name).slice(0, 60), d: [...String(p.description || "")].slice(0, 90).join(""), c: (p.categories || []).slice(0, 4) };
    if (reuse && reuse.item.h === h) items.push({ item, row: reuse.row });
    else { items.push({ item, row: -1 }); todo.push({ index: items.length - 1, text }); }
  }
  return { items, todo };
}

async function embedBatch(texts, key) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const response = await fetch("https://open.bigmodel.cn/api/paas/v4/embeddings", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, input: texts, dimensions: DIMS })
    }).catch((error) => ({ ok: false, status: 0, text: async () => String(error) }));
    if (response.ok) {
      const payload = await response.json();
      const data = [...(payload?.data || [])].sort((a, b) => a.index - b.index);
      if (data.length === texts.length && data.every((d) => d.embedding?.length === DIMS)) return data.map((d) => d.embedding);
      throw new Error("embedding 返回条数或维度不符");
    }
    const detail = (await response.text()).slice(0, 200);
    if (attempt === 3 || ![0, 429, 500, 502, 503, 504].includes(response.status)) throw new Error("embedding HTTP " + response.status + " " + detail);
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
}

async function main() {
  const key = process.env.ZHIPU_API_KEY;
  if (!key) { console.log("[embed] 未配置 ZHIPU_API_KEY，跳过向量构建（AI 搜索仍可用，只是少了向量召回）"); return; }
  const projects = JSON.parse(await readFile(path.join(ROOT, "data", "projects.json"), "utf8")).projects;
  let previous = null;
  if (!args.has("--full")) {
    try {
      const meta = JSON.parse(await readFile(META, "utf8"));
      const matrix = new Int8Array(await readFile(BIN));
      if (matrix.length === meta.dims * meta.items.length) previous = { meta, matrix };
    } catch { /* 首次构建 */ }
  }
  const { items, todo } = planEmbedding(projects, previous);
  const work = todo.slice(0, LIMIT);
  console.log("[embed] 共 " + items.length + " 个产品，复用 " + (items.length - todo.length) + "，需新算 " + todo.length + (work.length < todo.length ? "（本次限 " + work.length + "）" : ""));
  const fresh = new Map();
  for (let i = 0; i < work.length; i += BATCH) {
    const chunk = work.slice(i, i + BATCH);
    const vecs = await embedBatch(chunk.map((t) => t.text), key);
    chunk.forEach((t, j) => fresh.set(t.index, quantize(vecs[j])));
    process.stdout.write("[embed] " + Math.min(i + BATCH, work.length) + "/" + work.length + "\r");
  }
  // 没算到的新产品（--limit 截断）不进索引，下次再补
  const kept = items.filter((entry, index) => entry.row >= 0 || fresh.has(index));
  const matrix = new Int8Array(kept.length * DIMS);
  let row = 0;
  items.forEach((entry, index) => {
    if (entry.row >= 0) matrix.set(previous.matrix.subarray(entry.row * DIMS, (entry.row + 1) * DIMS), row * DIMS);
    else if (fresh.has(index)) matrix.set(fresh.get(index), row * DIMS);
    else return;
    row++;
  });
  // 没有任何变化时不写盘：generatedAt 一变就会改动 dist 指纹，触发无意义的重新部署
  const sameAsBefore = previous && !fresh.size && kept.length === previous.meta.items.length
    && kept.every((e, i) => e.row === i && JSON.stringify(e.item) === JSON.stringify(previous.meta.items[i]));
  if (sameAsBefore) { console.log("[embed] 向量无变化，不写盘"); return; }
  const meta = { model: MODEL, dims: DIMS, generatedAt: new Date().toISOString(), items: kept.map((e) => e.item) };
  await writeFile(META, JSON.stringify(meta));
  await writeFile(BIN, Buffer.from(matrix.buffer));
  console.log("\n[embed] 写入 " + kept.length + " 行，" + (matrix.byteLength / 1024).toFixed(0) + " KB");
}

if (import.meta.url === "file://" + process.argv[1]) {
  main().catch((error) => { console.error("[embed] 失败：" + error.message); process.exit(1); });
}
