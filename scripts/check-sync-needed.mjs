// CI 自愈门：判断「北京时间今天是否已经同步过上游数据」。
// stdout 只输出 true / false（供 workflow 的 $GITHUB_OUTPUT 使用），诊断信息走 stderr。
// true  = 今天还没同步 → 执行完整 sync + 全链路
// false = 今天已同步   → 跳过 sync，但 build/deploy 照常（保证前端改动能上线）
// 任何异常都保守返回 true（宁可多同步一次，不可漏同步）。
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});

let needs = true;
try {
  const data = JSON.parse(await readFile(path.join(ROOT, "data/projects.json"), "utf8"));
  const today = fmt.format(new Date());
  const last = fmt.format(new Date(data.generatedAt));
  needs = today !== last;
  console.error(`[sync-check] 北京时间今天=${today} 数据最后同步=${last} → ${needs ? "需要同步" : "已同步，跳过 sync"}`);
} catch (err) {
  console.error(`[sync-check] 读取 generatedAt 失败（${err.message}）→ 保守执行同步`);
  needs = true;
}
process.stdout.write(`${needs}\n`);
