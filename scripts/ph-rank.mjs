import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TARGET = fileURLToPath(new URL("../.github/ph-rank.json", import.meta.url));
const API = "https://api.producthunt.com/v2/api/graphql";
const HISTORY = 14;
const TOP = 10;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});
const localized = new Map([
  ["artificial-intelligence", "人工智能"], ["developer-tools", "开发工具"],
  ["productivity", "效率"], ["open-source", "开源"],
]);
const aiTopics = new Set(["artificial-intelligence", "ai-agents", "llms", "ai-chatbots", "generative-ai"]);
const query = `query Rank($start: DateTime!, $end: DateTime!, $after: String) {
  posts(first: 40, after: $after, featured: true, order: FEATURED_AT, postedAfter: $start, postedBefore: $end) {
    totalCount
    pageInfo { hasNextPage endCursor }
    nodes { id name url dailyRank featuredAt votesCount topics(first: 10) { nodes { name slug } } }
  }
}`;

function pacificParts(date) {
  const p = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

function shift(date, days) {
  const base = new Date(`${date}T00:00:00Z`);
  if (!DATE.test(date) || Number.isNaN(+base) || base.toISOString().slice(0, 10) !== date) throw new Error("无效的美西榜期");
  return new Date(+base + days * DAY).toISOString().slice(0, 10);
}

function pacificMidnight(date) {
  const utc = Date.parse(`${date}T00:00:00Z`);
  for (const hour of [7, 8]) {
    const local = pacificParts(new Date(utc + hour * HOUR));
    if (local.date === date && local.hour === 0) return new Date(utc + hour * HOUR).toISOString();
  }
  throw new Error("无法确定美西榜期边界");
}

export function pacificWindow(date) {
  const next = shift(date, 1);
  return [pacificMidnight(date), pacificMidnight(next)];
}

export function latestSettledDay(now) {
  const pt = pacificParts(now);
  // 避开平台新榜开始后的票数隐藏时段；夏令时由 ICU 处理。
  return shift(pt.date, pt.hour < 4 ? -2 : -1);
}

function cleanProductUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || !["www.producthunt.com", "producthunt.com"].includes(url.hostname) || url.port || url.username || url.password || !/^\/(?:products|posts)\/[a-z0-9-]+(?:\/launches\/[a-z0-9-]+)?\/?$/i.test(url.pathname)) {
    throw new Error("Product Hunt 产品链接无效");
  }
  return `https://www.producthunt.com${url.pathname}`;
}

function normalize(node) {
  if (typeof node.name !== "string" || !node.name.trim() || !Array.isArray(node.topics?.nodes)) throw new Error("Product Hunt 产品字段无效");
  if (node.votesCount !== null && (!Number.isInteger(node.votesCount) || node.votesCount < 0)) throw new Error("Product Hunt 票数字段无效");
  const topics = node.topics.nodes.filter((t) => typeof t?.name === "string" && typeof t.slug === "string" && t.name.trim());
  return {
    rank: node.dailyRank, name: node.name.trim(), votes: node.votesCount, url: cleanProductUrl(node.url),
    tags: [...new Set(topics.map(({ name, slug }) => localized.get(slug) ?? name.trim()))],
    ai: topics.some(({ slug }) => aiTopics.has(slug)),
  };
}

export async function fetchRankDay(date, { token, now, fetcher = fetch }) {
  const [start, end] = pacificWindow(date);
  const products = [];
  const seen = new Set();
  const cursors = new Set();
  let totalCount;
  let highestRank = 0;
  let after = null;
  for (let page = 0; page < 8; page++) {
    let response;
    try {
      response = await fetcher(API, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ query, variables: { start: new Date(Date.parse(start) - 1000).toISOString(), end, after } }),
      });
    } catch { throw new Error("Product Hunt API 网络请求失败"); }
    if (!response.ok) throw new Error(`Product Hunt API HTTP ${response.status}`);
    const json = await response.json().catch(() => { throw new Error("Product Hunt API 未返回有效 JSON"); });
    if (json?.errors?.length) throw new Error("Product Hunt GraphQL 返回错误");
    const posts = json?.data?.posts;
    if (!Array.isArray(posts?.nodes) || typeof posts.pageInfo?.hasNextPage !== "boolean" || !Number.isInteger(posts.totalCount) || posts.totalCount < 0) throw new Error("Product Hunt 分页响应无效");
    totalCount ??= posts.totalCount;
    if (totalCount !== posts.totalCount) throw new Error("Product Hunt 分页总数变化");
    for (const node of posts.nodes) {
      const id = node?.id;
      const validId = (typeof id === "string" && id.length > 0) || (Number.isSafeInteger(id) && id > 0);
      if (!validId || seen.has(String(id)) || !Number.isFinite(Date.parse(node.featuredAt))) throw new Error("Product Hunt 分页含缺失或重复记录");
      seen.add(String(id));
      const featured = new Date(node.featuredAt).toISOString();
      if (featured < start || featured >= end || node.dailyRank === null || node.dailyRank === 0) continue;
      if (!Number.isInteger(node.dailyRank) || node.dailyRank < 1) throw new Error("Product Hunt 排名字段无效");
      highestRank = Math.max(highestRank, node.dailyRank);
      if (node.dailyRank <= TOP) products.push(normalize(node));
    }
    if (!posts.pageInfo.hasNextPage) {
      if (seen.size !== totalCount) throw new Error("Product Hunt 分页不完整");
      products.sort((a, b) => a.rank - b.rank);
      if (!products.length || products.length !== Math.min(TOP, highestRank) || products.some((p, i) => p.rank !== i + 1)) throw new Error("Product Hunt 榜单为空或排名不连续");
      return { date, asOf: now.toISOString(), products };
    }
    after = posts.pageInfo.endCursor;
    if (!posts.nodes.length || typeof after !== "string" || !after || cursors.has(after)) throw new Error("Product Hunt 分页游标无效");
    cursors.add(after);
  }
  throw new Error("Product Hunt 分页超出上限");
}

export async function loadRankDays(target = TARGET) {
  try {
    const data = JSON.parse(await readFile(target, "utf8"));
    if (data.version !== 1 || !Array.isArray(data.days)) throw new Error("榜单快照格式无效");
    return data.days;
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export async function syncRank({ enabled, token, target = TARGET, now = new Date(), fetcher = fetch } = {}) {
  if (!enabled) return false;
  if (!token?.trim()) return false;
  const days = await loadRankDays(target);
  const latest = latestSettledDay(now);
  const oldest = days.at(-1)?.date ?? latest;
  const dates = [latest, shift(latest, -1), shift(latest, -2)].filter((date) => date >= oldest && !days.some((day) => day.date === date));
  const failures = [];
  const incoming = [];
  for (const date of dates) {
    try { incoming.push(await fetchRankDay(date, { token, now, fetcher })); }
    catch (error) { failures.push(`${date}：${error.message}`); }
  }
  if (!incoming.length && failures.length) throw new Error(failures.join("；"));
  if (!incoming.length) return false;
  const next = [...days, ...incoming].sort((a, b) => b.date.localeCompare(a.date)).slice(0, HISTORY);
  const temporary = `${target}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify({ version: 1, days: next }, null, 2)}\n`);
    await rename(temporary, target);
  } finally {
    await unlink(temporary).catch((error) => { if (error.code !== "ENOENT") throw error; });
  }
  if (failures.length) console.warn(`::warning::${failures.join("；")}`);
  console.log(`Product Hunt 已保存 ${incoming.map((day) => day.date).join("、")}`);
  return true;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const enabled = process.env.PRODUCT_HUNT_PUBLISH_ENABLED === "true";
  const token = process.env.PRODUCT_HUNT_API_TOKEN;
  if (enabled && !token?.trim()) console.warn("::warning::未配置 PRODUCT_HUNT_API_TOKEN；不采集、不覆盖旧榜单。");
  syncRank({ enabled, token }).catch((error) => {
    console.warn(`::warning::${error.message}；保留上次成功榜单。`);
    process.exitCode = 1;
  });
}
