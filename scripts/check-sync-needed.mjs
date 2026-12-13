// CI 自愈门：判断「是否需要同步上游数据」。
// stdout 只输出 true / false（供 workflow 的 $GITHUB_OUTPUT 使用），诊断信息走 stderr。
//
// 判定优先级：
//   0. 人工收录源（data/custom-projects.json）里有尚未合入 projects.json 的条目 ——
//      submit-review.yml 审核通过后只写 custom-projects.json，真正的合并发生在
//      sync-data.mjs。若门只看上游指纹，上游不变就永远跳过 sync → 审核通过却不上架
//      （2026-12-09 #12 实例）。这里必须优先放行，否则整条收录链路断在最后一步。
//   1. 上游内容指纹（projects.json.upstreamHash vs 实时抓取的 4 个 README）——
//      上游一有改动就同步，不管几点、不管当天是否已经同步过。
//      上游更新时间横跨北京 1–22 时，旧版「按日期」判断会漏傍晚/夜里更新（12/2 实例）。
//   2. 兜底：指纹拿不到（网络故障/旧数据无该字段）时保守返回 true 再拉一次。
//      绝不能退回「当天是否同步过」的日期判断——上游傍晚更新时那样会漏（12/2 实例）。
// 任何异常都保守返回 true（宁可多同步一次，不可漏同步）。
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { upstreamFingerprint } from "./sync-data.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// sync-data.mjs 的合入口径：先上游后 custom，去重 key 是 url.toLowerCase()。
// 因此这里把 projects.json 里已有 URL 全部视为「已合入」，避免 custom 与上游重名时
// 被误判为待合入，导致每次 cron 都重复放行重步骤、白烧 Actions 额度。
export function pendingCustomProjects(projectsData, customData) {
  const known = new Set(
    (Array.isArray(projectsData?.projects) ? projectsData.projects : [])
      .map((p) => String(p?.url || "").trim().toLowerCase())
      .filter(Boolean)
  );
  // 已下架（delisted: true，2026-12-13 收录风控回查引入）的条目：反过来，只要它还以 custom 身份留在
  // projects.json 里，就算「待同步」，让下一轮 sync 把它移除；移除后不再触发。
  const liveCustom = new Set(
    (Array.isArray(projectsData?.projects) ? projectsData.projects : [])
      .filter((p) => p?.source === "custom")
      .map((p) => String(p?.url || "").trim().toLowerCase())
      .filter(Boolean)
  );
  return (Array.isArray(customData?.projects) ? customData.projects : [])
    .filter((p) => {
      const url = String(p?.url || "").trim().toLowerCase();
      if (!url) return false;
      return p?.delisted ? liveCustom.has(url) : !known.has(url);
    })
    .map((p) => p.name || p.url);
}

async function readJson(file) {
  return JSON.parse(await readFile(path.join(ROOT, "data", file), "utf8"));
}

async function main() {
  let needs = true;
  try {
    const data = await readJson("projects.json");
    let custom = { projects: [] };
    try { custom = await readJson("custom-projects.json"); } catch { /* 无人工收录源时视为空 */ }

    const pending = pendingCustomProjects(data, custom);
    if (pending.length) {
      needs = true;
      console.error(`[sync-check] 人工收录源有 ${pending.length} 条尚未合入（${pending.slice(0, 3).join("、")}）→ 需要同步`);
    } else {
      let liveHash = null;
      try {
        liveHash = await upstreamFingerprint();
      } catch (err) {
        console.error(`[sync-check] 取上游指纹失败（${err.message}）→ 退回日期判断`);
      }
      if (data.upstreamHash && liveHash) {
        needs = data.upstreamHash !== liveHash;
        console.error(`[sync-check] 上游指纹 本地=${data.upstreamHash.slice(0, 12)} 实时=${liveHash.slice(0, 12)} → ${needs ? "上游有更新，需要同步" : "指纹一致，跳过 sync"}`);
      } else {
        needs = true;
        console.error(`[sync-check] 无指纹可比（网络故障或旧数据）→ 保守同步`);
      }
    }
  } catch (err) {
    console.error(`[sync-check] 读取 projects.json 失败（${err.message}）→ 保守执行同步`);
    needs = true;
  }
  process.stdout.write(`${needs}\n`);
}

// 被测试导入时不执行 main，避免 stdout 污染测试输出。
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}