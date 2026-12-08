// shot-url.mjs — 封面图对外地址的唯一定义源
//
// 为什么图片不再跟着站点一起部署：
//   EdgeOne Pages 生产环境的部署包有体积上限（实测 ~244M 的包稳定
//   `Deployment failed with status: Failed`，而 195M 的包能成功；文件数 11657
//   远低于官方 20000 上限、单文件最大 2.9M 远低于 25MB，排除文件数/单文件因素）。
//   2555 张封面图占 49M / 2555 个文件，是把包从 195M 顶到 244M 的唯一变量：
//   把它们移出部署包后包回到 195M，生产部署恢复。
//
// 为什么用 jsDelivr 而不是自建 COS/CDN：
//   图片本来就已经提交在 GitHub 仓库里（shots/ 目录，73MB 仓库、单张最大 75KB，
//   都远低于 jsDelivr 的 500MB 仓库 / 20MB 单文件限制），
//   jsDelivr 直接回源 GitHub 提供全球加速，不需要额外的桶、域名、证书与运维。
//
// 换 CDN 怎么办：设环境变量 SHOT_CDN_BASE 即可，例如
//   SHOT_CDN_BASE=https://img.indiemaker.cn node scripts/build.mjs
// 前提是那个域名下能按 /shots/xxx.png 的路径取到同一批文件。
//
// 注意：@main 是分支引用，jsDelivr 对已存在文件有较长缓存（新增文件会回源）。
// 图片文件名由 slug 决定、内容基本不变，所以走 @main 足够；
// 若某张图画错了要换，需要去 jsDelivr 控制台 purge 对应 URL。

export const SHOT_CDN_BASE =
  process.env.SHOT_CDN_BASE || "https://cdn.jsdelivr.net/gh/kolbyzhu5/indie-maker-directory@main";

// f 形如 "shots/xyutil.png"（data/shots.json 里的相对仓库根路径）
export function shotUrl(f) {
  return f ? `${SHOT_CDN_BASE.replace(/\/+$/, "")}/${String(f).replace(/^\/+/, "")}` : "";
}
