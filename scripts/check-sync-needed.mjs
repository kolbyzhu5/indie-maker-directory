// CI 自愈门：判断「是否需要同步上游数据」。
// stdout 只输出 true / false（供 workflow 的 $GITHUB_OUTPUT 使用），诊断信息走 stderr。
//
// 判定优先级：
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

let needs = true;
try {
  const data = JSON.parse(await readFile(path.join(ROOT, "data/projects.json"), "utf8"));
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
} catch (err) {
  console.error(`[sync-check] 读取 projects.json 失败（${err.message}）→ 保守执行同步`);
  needs = true;
}
process.stdout.write(`${needs}\n`);
