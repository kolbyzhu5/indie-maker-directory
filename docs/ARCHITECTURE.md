# 独立制造所 · 系统架构设计文档

> 中国独立开发者产品导航站。数据每日自动同步，双语展示；站点部署包内的 `data/projects.json` 为主源，COS 保存同版快照作兜底与归档。

- 主站（正式域名）：https://indiemaker.cn/ ，由 EdgeOne Makers 承载；备案已完成，ICP/公安备案号由 `build.mjs` 注入页脚
- `www.indiemaker.cn`：301 跳转到主域（`edgeone.json`）
- GitHub Pages 镜像：https://kolbyzhu5.github.io/indie-maker-directory/ （未绑定自定义域名，仓库无 `CNAME` 文件）
- 仓库：https://github.com/kolbyzhu5/indie-maker-directory
- 部署现状核对时间：2026-11-30

---

## 1. 总体架构

```
┌─────────────────────────────────────────────────────┐
│ 数据源层                                             │
│  ① 上游 GitHub README（1c7/chinese-independent-     │
│     developer，主版/程序员版/游戏版 3 个版面）        │
│  ② 人工收录 custom-projects.json（独立文件）          │
└──────────────────────┬──────────────────────────────┘
                       │ 每天 01:13（北京时间）/ push / 手动触发
                       ▼
┌─────────────────────────────────────────────────────┐
│ GitHub Actions（update-and-deploy.yml）              │
│  测试 → 同步/校验 → 翻译 → build.mjs --sync-dist    │
│  → 提交生成物 → COS 快照 → 双平台部署 → SEO 推送   │
└──────────────┬──────────────────────┬───────────────┘
               ▼                      ▼
┌────────────────────────┐  ┌────────────────────────┐
│ EdgeOne Makers（主站） │  │ GitHub Pages（镜像）    │
│ dist/ → indiemaker.cn  │  │ dist/ → github.io       │
│ www 301 → 主域         │  │ 未绑定自定义域名       │
└────────────────────────┘  └────────────────────────┘
               │
               ▼
┌─────────────────────────────────────────────────────┐
│ 浏览器：先读同包 data/projects.json（主源）          │
│        失败才回退 COS 快照（app.js DATA_URLS）       │
│  双语切换 / 搜索筛选 / JSON-LD + sitemap + OG         │
└─────────────────────────────────────────────────────┘
```

**设计原则**：
- 数据源可插拔：加一个源 = 加一个适配器，合并管道不变
- 源数据 vs 产物分离：用户/渠道数据是"源"（永不覆盖），合并结果是"产物"（每次重建）
- 数据与产物分层：部署包内 `data/projects.json` 是主源；COS 保存同版快照与历史归档作兜底；GitHub 仓库保存可重建的生成物与源码

## 2. 数据同步机制

### 2.1 触发方式（三种）

| 方式 | 时机 | 说明 |
|---|---|---|
| 定时任务 | 每天 01:13 北京时间 | GitHub Actions `cron "13 17 * * *"`（UTC 17:13）；高峰期可能延迟 |
| 代码推送 | push 到 `main` / `master` | 立即重新同步 + 部署；仅改动 `paths-ignore` 列表内的文件不触发 |
| 手动触发 | 随时 | Actions 页 Run workflow，或 `gh workflow run update-and-deploy.yml --repo kolbyzhu5/indie-maker-directory` |

### 2.2 流水线（数分钟，视上游抓取、翻译与 COS 网络而定）

1. **单元测试**：`npm test`（解析器 / diff 计算 / custom 兼容 / COS 跳过），失败即中止
2. **同步**：`sync-data.mjs --no-upload` 抓取上游 4 个 Markdown 源（3 个版面，含旧项目页），上游不可用时用 `/tmp/cid-*.md` 本地缓存兜底
3. **解析/合并/校验**：Markdown → 结构化数据，合并 `custom-projects.json`，按 URL 去重；总数 <500、任一版面 <20，或骤降 >100 条且 >5% 时拒绝覆盖
4. **翻译**（`continue-on-error`）：新增产品名 / 描述 / 作者名补英文映射，失败不影响发布
5. **构建**：`build.mjs --sync-dist` 生成 `index.html`、`sitemap.xml`、`robots.txt`、`llms*.txt`、详情页/分类页，并同步出 `dist/`
6. **提交生成物**：把 `data/projects.json` 与生成页回写 `main`（带 rebase 防并发冲突）
7. **COS 快照**（`continue-on-error` + 3 次重试）：上传与站点同版的数据，失败不阻断部署
8. **部署**：`edgeone makers deploy dist/ -n indie-maker-directory` 发布主域名，随后 `actions/deploy-pages@v4` 把同一份 `dist/` 发布到 GitHub Pages 镜像
9. **SEO 推送**（`continue-on-error`）：IndexNow + 百度主动推送

### 2.3 容灾

| 故障 | 兜底 |
|---|---|
| 上游仓库挂了 | 本地缓存文件（`/tmp/cid-*.md`），不中断；抓取与回退都失败会让 CI 失败 |
| 数据异常（校验不过） | 拒绝覆盖，网站展示上次正常数据 |
| GitHub 平台挂了 | 主站是已发布到 EdgeOne 的静态包，访问不受影响；但 Pages 镜像与自动更新中断 |
| COS 挂了 | 站点默认读同包 `data/projects.json`，不受影响；COS 上传步骤失败也不阻断部署 |
| EdgeOne 主域名故障 | 可手动访问 `github.io` 镜像；仓库侧未配置 DNS 智能分流或自动故障切换，是否已在 DNS 平台侧生效需单独确认 |

## 3. COS 快照与归档（兜底）

- 定位：**不是站点主数据源**。`app.js` 的 `DATA_URLS` 先读同包 `data/projects.json`，失败才回退 COS；CI 在构建与提交生成物后用 `--upload-only` 上传同版快照，再部署两端，避免 COS 超前于站点导致详情页 404。
- 存储桶：`indie-maker-data-1300618702`（ap-guangzhou，公有读私有写，单 AZ）
- 访问密钥：GitHub Actions Secrets（COS_SECRET_ID / COS_SECRET_KEY / COS_BUCKET / COS_REGION）
- 签名：Node 内置 crypto 手写 COS V5 签名（零依赖）
- CORS：Origin `*`，GET/HEAD（供前端兜底读取）
- 上传步骤：`continue-on-error` + 3 次重试，失败只影响快照新鲜度，不阻断部署

### 3.1 目录结构

```
indie-maker-data-1300618702/
├── data/projects.json          ← 最新全量（覆盖写，站点兜底读取）
├── history/YYYY-MM-DD.json     ← 每日快照（永久保留，可回溯）
├── changes/YYYY-MM-DD.json     ← 每日变化 diff（新增/更新/移除）
└── sources/custom/YYYY-MM-DD.json ← 人工收录源（各渠道数据归档）
```

### 3.2 增量归档

- 每次同步：覆盖 `data/projects.json`（最新）+ 追加 `history/当天.json`（快照）+ 生成 `changes/当天.json`（diff）
- diff 计算：以 URL 为键，对比前一天快照（无历史时对比当前最新全量）
- 数据量：约 1MB/天，一年 ~365MB，成本几元/年
- 用途：历史回溯、变化统计（未来可做"今日新增 X 个产品"展示）

## 4. 多数据源与人工收录

### 4.1 数据源抽象

每个源 = 一个适配器，统一输出格式：
```js
{ id, edition, addedAt, maker, city, name, url, status, description, categories, source }
```
- `source` 字段标识来源（`upstream` / `custom` / 未来渠道名）
- 合并管道（去重/校验/发布）对源无感知

### 4.2 人工收录机制

- 文件：`data/custom-projects.json`（git 跟踪，独立存储）
- 原则：**custom 是"源"不是"产物"**——全量同步只覆盖合并结果，custom 文件只被读取，永不被覆盖
- 流程：发现项目 → 加一条 → 触发同步 → 自动合并上线
- 去重：URL 与上游重复自动跳过（保留上游版本）
- 格式：
```json
{ "projects": [ { "name": "...", "url": "...", "description": "...", "maker": "...", "status": "online", "categories": ["效率工具"] } ] }
```

## 5. 前端设计

- **形态**：静态站 + SSG；`scripts/build.mjs` 生成 `dist/`、详情页、分类页与 SEO 文件，源码零第三方依赖
- **数据读取**：`DATA_URLS` 顺序——同包 `data/projects.json`（主源）→ COS 快照（兜底，console 有降级日志）；同包数据与 `/p/` 详情页在同一次构建产物里，slug 一致
- **双语 i18n**：`i18n.js` 模块（zh/en 字典 + 动态函数）
  - 决策优先级：用户手动选择（localStorage 持久化）> 浏览器语言（zh* → zh，其他 → en）> IP 增强（api.country.is，失败降级）
  - 切换时同步更新 title / meta description / OG 标签
  - 卡片内产品名/介绍保留原样（来源数据，不翻译）
- **交互**：全文搜索、版面/状态/分类筛选、排序、渐进加载、URL 状态保留（可分享）
- **SEO**：
  - JSON-LD：WebSite（head 静态）+ ItemList（前 10 项目，动态注入）
  - meta / canonical / OG / Twitter 标签（双语切换同步更新）
  - `sitemap.xml` + `robots.txt` + `llms*.txt`（`build.mjs` 生成，`SITE_URL` 一处可改）

## 6. 部署与运维（截至 2026-11-30 核对）

| 环节 | 方案 |
|---|---|
| CI/CD | GitHub Actions（`update-and-deploy.yml`）：测试 → 同步 → 翻译 → 构建 `dist/` → 提交生成物 → COS 快照 → EdgeOne 部署 → SEO 推送 → Pages 部署 |
| 主站托管 | EdgeOne Makers，部署 `dist/`，项目名 `indie-maker-directory`，主域名 `https://indiemaker.cn/`（线上响应头 `edgeone makers`） |
| 镜像托管 | GitHub Pages（`build_type=workflow`），同一份 `dist/` 发布到 `https://kolbyzhu5.github.io/indie-maker-directory/`；未绑定自定义域名，Pages `cname` 为空、仓库无 `CNAME` 文件 |
| 域名与跳转 | `www.indiemaker.cn` → 主域 301（`edgeone.json` 的 `$wwwhost → $host`）；备案已完成，ICP/公安备案号由 `build.mjs` 注入页脚 |
| 数据 | 站点同包 `data/projects.json`（主源）+ COS 同版快照（兜底/归档）+ GitHub 仓库（源码与可重建生成物） |
| 更新 | 全自动；`push`、每日定时或 `workflow_dispatch` 均可触发 |

### 6.1 发布触发与注意事项

- `push` 到 `main` / `master`、每天北京时间 01:13（`cron "13 17 * * *"`）或手动 `workflow_dispatch` 都会触发。
- `paths-ignore` 包含 `index.html`、`data/projects.json`、`sitemap.xml`、`robots.txt`、`llms*.txt`、`docs/**`、`README.md`、`*.zip`。这些多为 `build.mjs` 写回的生成物；**只改这些文件不会触发 CI**，需在同一 commit 带上非忽略文件，或手动触发：
  ```bash
  gh workflow run update-and-deploy.yml --repo kolbyzhu5/indie-maker-directory
  ```
- 仓库侧未找到按线路智能分流或故障自动切换的配置；是否已在 DNS 平台侧生效需单独确认，不能把 `github.io` 镜像当作自动容灾。

### 6.2 GitHub Actions Secrets

| Secret | 用途 |
|---|---|
| COS_SECRET_ID / COS_SECRET_KEY | COS 上传签名 |
| COS_BUCKET | 存储桶名（含 APPID 后缀） |
| COS_REGION | 地域（ap-guangzhou） |
| EDGEONE_PAGES_API_TOKEN | `edgeone makers deploy` 部署主域名 |
| BAIDU_PUSH_TOKEN | 百度主动推送；未配置时脚本自动跳过 |

> `BAIDU_PUSH_SITE` 为可选项，脚本默认 `https://indiemaker.cn`；当前仓库未设置任何 Actions Variables。

## 7. 当前状态与路线图

### 已完成

- [x] 三版面数据每日自动同步（2,300+ 项目）
- [x] 中英双语切换 + 浏览器语言智能默认
- [x] 站点同包数据为主源 + COS 快照兜底/增量归档
- [x] 人工收录机制（custom-projects.json）
- [x] `build.mjs` SSG：`dist/`、详情页、分类页、英文页与 SEO 文件
- [x] 技术 SEO（sitemap / robots / llms / JSON-LD / OG）
- [x] 主域名 EdgeOne Makers + GitHub Pages 镜像，由同一次 CI 自动部署
- [x] ICP 备案 + 公安备案，页脚由 `build.mjs` 注入
- [x] 页脚反馈邮箱

### 待办

- [ ] DNS 智能分流 / 主域故障自动切到 Pages（仓库侧未配置，需评估/确认）
- [ ] 内容 SEO：分类独立页（已有 `/c/*.html`，可继续做长尾内容）
- [ ] "提交收录"前端表单（邮件/Issue → 审核 → 入库）
- [ ] 变化统计展示（"今日新增/更新"基于 changes/ 数据）
- [ ] 商业化（L2 置顶/赞助、L3 数据 API）——按用户反馈推进

## 8. 技术栈

| 模块 | 技术 |
|---|---|
| 前端 | 原生 HTML / CSS / JavaScript（ES Modules） |
| 数据脚本 | Node.js（零第三方依赖，内置 fetch/crypto） |
| 数据存储 | 同包 `data/projects.json`（主源）+ 腾讯云 COS（快照/兜底） |
| 测试 | Node 内置 test runner（5 个用例） |
| CI/CD | GitHub Actions + EdgeOne Makers（主域名）+ GitHub Pages（镜像） |
| 部署产物 | `dist/`（`build.mjs --sync-dist` 生成） |
| 上游数据 | 1c7/chinese-independent-developer（MIT 精神的开源清单） |
