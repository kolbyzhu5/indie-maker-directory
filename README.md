# AI 独立制造所 · 独立开发者 AI 工具导航

> AI 独立制造所（Indie Maker，https://indiemaker.cn）是一个目录站 / 导航站：每日同步开源仓库 chinese-independent-developer，把全网独立开发者及 OPC 的作品整理成可检索、可筛选的目录。本站不开发、不托管、不代理任何产品，全站免费、无会员、无竞价排名。

🔗 线上地址：**https://indiemaker.cn/**

---

## 系统介绍

独立开发者的产品散落在 GitHub、官网、应用商店各处，而原数据源 [`1c7/chinese-independent-developer`](https://github.com/1c7/chinese-independent-developer) 是一份持续维护的 Markdown 清单——内容很棒，但**长列表不便浏览和搜索**。

「AI 独立制造所」把这份清单做成了一个现代化导航站：

- 自动解析上游三个版面（主版 / 程序员版 / 游戏版）的全部项目
- 每天定时同步一次，数据自动保持最新
- 纯静态站，由 GitHub Actions 构建 `dist/`，自动发布到 **EdgeOne Makers（主域名）** 与 **GitHub Pages（github.io 镜像）**，零第三方依赖

当前收录 **2,370+ 个独立开发者产品**，涵盖 AI 工具、音视频、文档办公、效率工具、开发工具、浏览器插件、独立游戏等类别。

## 用途

| 场景 | 说明 |
|---|---|
| 🧭 发现好产品 | 按分类浏览，找到国内独立开发者做的小而美的工具 |
| 💡 找创业灵感 | 看别人在做什么、什么产品已上线，寻找产品方向和商业化思路 |
| 📖 学习参考 | 从产品介绍、技术栈和形态中了解独立开发者的玩法 |
| 🔍 精准搜索 | 全文搜索产品名、介绍、开发者、城市，秒出结果 |
| 🕗 状态识别 | 开发中 / 已上线 / 已关闭一目了然，避免浪费时间在停更产品上 |

## 功能特性

- ✅ **全文搜索**：产品名称、一句话介绍、开发者、城市均可搜索
- ✅ **三版切换**：普通版 / 程序员版 / 游戏版一键切换
- ✅ **多维度筛选**：按状态（开发中 / 已上线 / 已关闭）、热门分类筛选
- ✅ **排序**：最近收录、名称、开发者
- ✅ **渐进加载**：数千条数据分批渲染，不卡顿
- ✅ **响应式**：桌面端、手机端自适应
- ✅ **URL 可分享**：搜索和筛选条件写入地址栏，复制链接即分享当前视图
- ✅ **每日自动更新**：GitHub Actions 每天（北京时间 01:13）同步上游数据并重新部署
- ✅ **数据保护**：上游格式异常时不会用空数据覆盖现有内容

## 系统截图

**桌面端**

![桌面端截图](docs/screenshots/desktop.png)

**移动端**

![移动端截图](docs/screenshots/mobile.png)

## 快速开始

直接访问线上地址即可，无需安装：

```
https://indiemaker.cn/
```

GitHub Pages 镜像（未绑定自定义域名）：https://kolbyzhu5.github.io/indie-maker-directory/

📐 完整系统设计见 [系统架构设计文档](docs/ARCHITECTURE.md)（数据同步机制、COS 快照兜底、多源合并、人工收录、前端 i18n、SEO、部署运维）。

### 本地运行

```bash
git clone https://github.com/kolbyzhu5/indie-maker-directory.git
cd indie-maker-directory

# 1. 重新抓取并解析上游数据（生成 data/projects.json；本地无 COS 凭据时自动跳过上传）
npm run sync

# 2. 本地预览
npm run serve
# 浏览器打开 http://127.0.0.1:4173

# 需要预览与线上一致的 dist/ 时（会写回 index.html / sitemap.xml 等生成物）：
# node scripts/build.mjs --sync-dist
```

> 仓库已自带 `data/projects.json`，只想预览现有页面时可直接从「本地预览」开始。

### 运行测试

```bash
npm test
```

## 技术架构

```
┌─────────────────────────────────────────────┐
│  上游数据源                                 │
│  1c7/chinese-independent-developer (3 版面) │
└──────────────────┬──────────────────────────┘
                   │ 每日 01:13（北京时间，UTC 17:13）/ push / 手动
                   ▼
┌─────────────────────────────────────────────┐
│  GitHub Actions (update-and-deploy.yml)     │
│  ① npm test  ② 同步+校验  ③ 翻译           │
│  ④ build.mjs --sync-dist 生成 dist/         │
│  ⑤ 提交生成物  ⑥ COS 快照  ⑦ 双平台部署   │
└──────────────────┬──────────────────────────┘
                   ▼
┌─────────────────────────────────────────────┐
│  发布目标                                   │
│  EdgeOne Makers → https://indiemaker.cn/    │
│  GitHub Pages  → github.io 镜像             │
│  静态站：index.html + styles.css + app.js   │
│  data/projects.json（主源）→ COS（兜底）    │
└─────────────────────────────────────────────┘
```

| 模块 | 技术 |
|---|---|
| 前端 | 原生 HTML / CSS / JavaScript，零第三方依赖 |
| 数据脚本 | Node.js（无第三方依赖），Markdown → JSON |
| 测试 | Node.js 内置 test runner |
| 部署产物 | `dist/`（`scripts/build.mjs --sync-dist` 生成） |
| 数据 | 站点同包 `data/projects.json`（主源）+ COS 快照（兜底） |
| CI/CD | GitHub Actions → EdgeOne Makers（主域名）+ GitHub Pages（镜像） |

### 部署与发布

发布由 `.github/workflows/update-and-deploy.yml` 完成：`main` 分支 push、每天北京时间 01:13 的定时任务，或手动 `workflow_dispatch` 都会构建 `dist/`，再发布到 EdgeOne Makers（`indiemaker.cn`）与 GitHub Pages（`github.io` 镜像）；`www` 通过 `edgeone.json` 301 跳转到主域名。

注意：workflow 的 `paths-ignore` 包含 `index.html`、`data/projects.json`、`sitemap.xml`、`robots.txt`、`llms*.txt`、`docs/**`、`README.md` 等生成物/文档。只改这些文件不会触发 CI，需要同时改一个非忽略文件，或手动触发：

```bash
gh workflow run update-and-deploy.yml --repo kolbyzhu5/indie-maker-directory
```

## 数据来源

- 上游清单：[`1c7/chinese-independent-developer`](https://github.com/1c7/chinese-independent-developer)（感谢维护者的持续更新）
- 本项目每天自动同步上游，不手动干预
- 收录标准、项目状态标记（🕗 开发中 / ✅ 已上线 / ❌ 已关闭）遵循上游规则

## 贡献

- 想收录自己的产品？请先向上游仓库 [`1c7/chinese-independent-developer`](https://github.com/1c7/chinese-independent-developer) 提交，本站在次日自动同步
- 想改进本站？欢迎提交 Issue 或 Pull Request（搜索体验、视觉设计、新筛选维度等）

## License

本项目代码部分为 MIT License。收录的产品信息版权归各自作者所有，数据以[上游仓库](https://github.com/1c7/chinese-independent-developer)为准。
