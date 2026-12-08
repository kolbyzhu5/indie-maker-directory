// id → slug 映射的唯一实现。
// build.mjs（页面 URL）与 fetch-shots.mjs（截图文件名）必须用同一套算法，
// 否则图片会和详情页对不上 —— 所以抽到这里，两边都 import，不再各留一份。

export function asciiSlug(name) {
  return String(name).toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function hash8(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/**
 * 生成 id -> slug 映射：name 的 ASCII slug 唯一则直接用，冲突时追加 id 的短 hash 兜底。
 * @param {Array<{id: string, name: string}>} projects
 * @returns {Map<string, string>}
 */
export function buildSlugMap(projects) {
  const baseCount = new Map();
  for (const p of projects) {
    const base = asciiSlug(p.name) || "project";
    baseCount.set(base, (baseCount.get(base) || 0) + 1);
  }
  const map = new Map();
  const used = new Set();
  for (const p of projects) {
    const base = asciiSlug(p.name) || "project";
    let slug = baseCount.get(base) === 1 ? base : `${base}-${hash8(p.id).slice(0, 6)}`;
    // 二次碰撞兜底：djb2 高 24 位对「只差末位」的相邻 id（如 custom-20261130-10/-14）会撞车，
    // 先到者保留原 slug（URL 不变），后到者改用完整 8 位 hash，再不行加序号
    if (used.has(slug)) slug = `${base}-${hash8(p.id)}`;
    for (let n = 2; used.has(slug); n++) slug = `${base}-${hash8(p.id)}-${n}`;
    used.add(slug);
    map.set(p.id, slug);
  }
  return map;
}
