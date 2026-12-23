# 独立制造所 · 上线部署手册

> 记录本项目从「GitHub Pages 裸站」到「主域名 EdgeOne Makers + GitHub Pages 镜像自动发布」的上线路径。部署现状核对时间：2026-11-30。
>
> §1–§4、§7、§9 保留 2026-09 上线时的备案与平台配置记录，供追溯；**当前发布形态以 §0、§5、§6、§8、§10 为准**。

- 主站（正式域名）：https://indiemaker.cn/ ，由 EdgeOne Makers 承载
- `www.indiemaker.cn`：301 跳转到主站（`edgeone.json`）
- GitHub Pages 镜像：https://kolbyzhu5.github.io/indie-maker-directory/ （未绑定自定义域名，不参与主域名解析）
- 仓库：https://github.com/kolbyzhu5/indie-maker-directory

---

## 0. 部署架构一览（当前）

```
                用户访问 indiemaker.cn / www.indiemaker.cn
                              │
                              ▼
                 EdgeOne Makers（主站，dist/）
                 www → 主域 301（edgeone.json）
                              ▲
                              │ 同一次 CI 发布
┌─────────────────────────────────────────────────────────┐
│ GitHub Actions（update-and-deploy.yml）                 │
│ 测试 → 同步 → 翻译 → build.mjs --sync-dist             │
│ → COS 快照 → EdgeOne 部署 → SEO 推送 → Pages 部署      │
└──────────────┬──────────────────────────┬──────────────┘
               ▼                          ▼
    ┌────────────────────┐      ┌────────────────────────┐
    │ EdgeOne Makers     │      │ GitHub Pages           │
    │ indiemaker.cn      │      │ github.io 镜像          │
    └────────────────────┘      └────────────────────────┘
```

- **主站**：EdgeOne Makers 承载 `https://indiemaker.cn/`，线上响应头为 `edgeone makers`。
- **镜像**：GitHub Pages 只发布到 `kolbyzhu5.github.io/indie-maker-directory/`，Pages `cname` 为空、仓库无 `CNAME` 文件。
- **一致性**：两端都由同一次 CI 生成的 `dist/` 发布，天然一致。
- **容灾边界**：仓库侧没有找到按线路智能分流或故障自动切换的配置；是否已在 DNS 平台侧生效需单独确认。主域名故障时不能依赖 Pages 自动接管，`github.io` 镜像需人工访问或人工切换 DNS。

---

## 1. 前置准备

| 项 | 说明 |
|---|---|
| GitHub 仓库 | 已含完整源码 + GitHub Actions 每日同步 |
| 数据兜底 | 站点同包 `data/projects.json` 为主源，腾讯云 COS（`indie-maker-data-1300618702`）保存同版快照，详见 `ARCHITECTURE.md` |
| 域名 | 在 DNSPod / 腾讯云购买（本项目：`indiemaker.cn`） |
| 主体信息 | 个人备案需本人身份证 + 手机号 + 人脸认证 |

> 注意：备案主体信息（姓名/证件号）与后续公安备案、域名实名必须**完全一致**。

---

## 2. 域名购买与实名

1. DNSPod / 腾讯云购买域名（`.cn` 需实名认证）
2. 完成域名实名（个人：身份证 + 人脸；通常 1 个工作日内通过）
3. 记下**域名注册服务商 + 所属地区**（公安备案要用，可从 whois 查）

---

## 3. ICP 备案（工信部）

> 法定期限：网站开通前必须完成。`.cn` 域名备案在腾讯云走。

1. 腾讯云控制台 → 备案 → 开始备案
2. 需绑定一个**云资源**（CVM / 轻量应用服务器，最便宜档即可"占坑"）
3. 填写：主办者（个人）、网站名称、域名、接入信息
4. 提交 → 管局审核（约 1–3 周）→ 下发 **ICP 备案号**

本项目 ICP 备案号：`湘ICP备2026036319号`

> ⚠️ **网站名称一旦填定，公安备案、页脚展示都要一字不差沿用**（本项目为"独立制造所"）。

---

## 4. 公安联网备案

> 法定期限：网站开通后 30 天内。入口 `https://beian.mps.gov.cn`（**不是** `gaj.beian.mps.gov.cn`，后者已失效）。

1. 注册/登录（个人 → 扫码下载「公安一网通办」App 实人认证）
2. 新办网站申请 → 填 4 步：开办主体 → 网站基本信息 → 网站负责人 → 提示说明

### 4.1 关键字段填写（踩坑点）

| 字段 | 填什么 | 说明 |
|---|---|---|
| **IP** | 域名**实际解析到**的 IP | 不是备案时买的 CVM IP！见下方说明 |
| 接入商名称 | 腾讯云计算（北京）有限责任公司 | 下拉选择 |
| 网站接入方式 | 租赁虚拟空间 | EdgeOne Pages 算"虚拟空间" |
| 网站类型 | **Z（其他）** | 导航/目录站选 Z，**别选 E（信息咨询）或 G（计算机应用）**，会触发额外审核 |
| 是否提供互联网交互服务 | **否** | 只读静态站选否；选"是"会触发 UGC 审核 |
| 是否涉及管制物品 / 前置许可 | 否 | 默认 |
| 域名服务商 | 按 whois 实际结果填 | 填错直接打回 |

**IP 字段说明**：公安备案要的是"网站真实接入的 IP"，即 `dig` 你的域名看到的 IP。EdgeOne Pages 没有传统服务器，`dig` 出来的是边缘节点 IP（2026-11-30 实测主域为 `113.240.66.67`，边缘节点 IP 可能随地区/时间变化）。ICP 备案时买的 CVM 只是"占坑资源"，网站没跑在上面，**填它反而算接入信息不实**。

查当前实际 IP：
```bash
dig +short www.indiemaker.cn A
```

### 4.2 提交与结果

- 提交后送属地公安网监大队审核（本项目：湖南省长沙市岳麓区）
- 1–3 个工作日出结果，短信通知
- 通过后查 `beian.mps.gov.cn/#/query/webSearch` 得**公安备案号**（本项目为 `湘公网安备43010402003127号`）

---

## 5. 当前发布流程（CI 自动，2026-11-30 核对）

1. `push` 到 `main` / `master`、每天北京时间 01:13 的 `schedule`，或手动 `workflow_dispatch` 触发 `.github/workflows/update-and-deploy.yml`。
2. `npm test` → `sync-data.mjs --no-upload` → 新增项英文翻译 → `build.mjs --sync-dist` 生成 `dist/`。
3. 把 `data/projects.json` 与生成页回写 `main`，再用 `--upload-only` 上传 COS 同版快照（失败不阻断部署）。
4. `edgeone makers deploy dist/ -n indie-maker-directory --json`（使用 `EDGEONE_PAGES_API_TOKEN`）发布主域名。
5. IndexNow / 百度推送后，`actions/deploy-pages@v4` 把同一份 `dist/` 发布到 GitHub Pages 镜像。

手动触发：

```bash
gh workflow run update-and-deploy.yml --repo kolbyzhu5/indie-maker-directory
```

> ⚠️ 旧版「本地 connector 部署 + 手工 `cp` 到 `dist/`」的做法已废弃；现在不需要也不应该在本地直接部署。仅修改 `paths-ignore` 列表中的生成物（`index.html`、`data/projects.json`、`sitemap.xml` 等）不会触发 CI，需手动触发上面的命令。

### 5.1 目录型 URL（尾斜杠）不需要 rewrites

线上曾经出现 `/c/`、`/best/`、`/github/` 全部 404，一度以为是 EdgeOne 不把
`/c/` 映射到 `c/index.html`，于是在 `edgeone.json` 里加了 8 条
`{ "source": "/c/", "destination": "/c/index.html" }` 精确重写。**这个判断是错的，
而且这 8 条配置会让部署直接失败**（EdgeOne 返回 `Deployment failed with status: Failed`，
upload 成功但 CreatePagesDeployment 处理阶段报错，CI 里表现为 `exit code 1`）。

两件事分别验证过：

1. **EdgeOne Pages 本来就支持目录索引**。旧版本（`edgeone.json` 里没有任何 rewrites）
   线上 `/weekly/` 返回 200，且返回的是真正的周报归档页（`<title>全网独立开发者及OPC周报归档</title>`），
   不是首页副本。所以只要有 `weekly/index.html` 这个文件，`/weekly/` 就能命中。
2. **404 的真实原因是文件不在产物里**。`c/`、`best/`、`en/c/`、`en/best/` 由
   `scripts/build-nav-pages.mjs` 生成、`github/` 由 `scripts/github-hub/render.mjs` 生成，
   这些目录都被 `.gitignore` 排除（纯生成物不入库），一旦 CI 里对应步骤没跑，
   产物就缺这些 `index.html`，部署上去就是 404。

结论：**不要往 `edgeone.json` 加目录 rewrites**。修复方向永远是让产物里有那个文件。
CI 的 Build 步骤末尾现在有逐文件的存在性门禁（`c/index.html`、`best/index.html`、
`en/c/index.html`、`en/best/index.html`、`github/index.html`），缺一个就红，
不会再出现「数量门禁全绿但上线 404」。

---

## 6. 自定义域名与跳转（当前状态）

- 主域名 `https://indiemaker.cn/` 由 EdgeOne Makers 承载，线上响应头 `edgeone makers`。
- `https://www.indiemaker.cn/` → 主域名，301，由 `edgeone.json` 的 `$wwwhost → $host` 规则实现。
- GitHub Pages 仅发布到 `kolbyzhu5.github.io/indie-maker-directory/`，未绑定自定义域名；Pages `cname` 为空，仓库也没有 `CNAME` 文件。
- 备案已完成：ICP `湘ICP备2026036319号`、公安 `湘公网安备43010402003127号`，由 `build.mjs` 的 `injectBeian()` 注入全站页脚。

> 原「添加 `www` 自定义域名 + TXT 验证 + CNAME 到 `www.indiemaker.cn.pages.dnsoe5.com`」是 2026-09 上线时的历史步骤，已不再是当前发布依据，故从本手册移除。

---

## 7. HTTPS 与安全配置

| 项 | 值 | 说明 |
|---|---|---|
| 证书 | 免费证书（EdgeOne 自动签发） | 几分钟下证 |
| HTTP→HTTPS 跳转 | **301**（不是 302） | 永久重定向，SEO 权重完全转移 |
| 强制 HTTPS | 开 | HTTP 自动跳 HTTPS |
| HSTS | 缓存 365 天（平台上限），**包含子域名开**，**预加载关** | 预加载几乎不可撤回，新站先别开 |
| OCSP 装订 | 开 | 减少 TLS 握手延迟 |

---

## 8. DNS 与故障切换（当前状态）

实测（2026-11-30）：

| 地址 | 结果 |
|---|---|
| `https://indiemaker.cn/` | 200，响应头 `edgeone makers` |
| `https://www.indiemaker.cn/` | 301 → `https://indiemaker.cn/` |
| `https://kolbyzhu5.github.io/indie-maker-directory/` | 200，Pages 镜像 |

- 原「国内 → EdgeOne / 境外 → GitHub Pages」的 DNSPod 智能解析分流是早期规划，仓库侧没有对应配置，也未验证落地。
- 仓库侧没有配置主域故障时自动切到 Pages；是否已在 DNS 平台侧配置切换策略需单独确认，不能把 `github.io` 镜像当作自动容灾。

---

## 9. 备案号挂载到页脚

站点页脚（`build.mjs` 全站注入）依次展示：

```
独立制造所 · 让认真做出来的东西被看见
湘ICP备2026036319号              ← ICP（链接 https://beian.miit.gov.cn/）
湘公网安备43010402003127号       ← 公安（链接 beian.mps.gov.cn，带图标）
反馈建议：kolbyzhu5@gmail.com
```

- ICP 号是硬编码中文（合规要求，海外也保留）
- 公安备案已于 2026-09-21 通过，备案号与 `/mps-beian.png` 图标由 `build.mjs` 的 `injectBeian()` 全站注入

---

## 10. 常见问题排查

| 现象 | 原因 | 处理 |
|---|---|---|
| 浏览器显示证书不匹配（⚠️） | 证书未配置或 DNS 未生效 | EdgeOne「配置」→ 免费证书，等几分钟 |
| 访问 `indiemaker.cn` 打不开 | EdgeOne 部署或主域 DNS 异常 | 先查 Actions 最近一次运行与 EdgeOne 部署日志 |
| 改代码后线上没变 | 只改了 `paths-ignore` 中的生成物，CI 未触发 | 带一个非忽略文件一起提交，或 `gh workflow run update-and-deploy.yml --repo kolbyzhu5/indie-maker-directory` |
| 公安备案打回 | 主体不一致 / 网站打不开 / 网站类型选错 | 见 §4.1 逐项核对 |
| `gaj.beian.mps.gov.cn` 解析不到 | 该子域名已失效 | 用主站 `beian.mps.gov.cn` |

---

## 11. 上线后状态与待办清单

- [x] 公安备案通过 → 挂公安备案号 + 图标到页脚 ✅ 2026-09-21
      （湘公网安备43010402003127号 · 官方徽标本地托管为 `/mps-beian.png` ·
      由 `build.mjs` 的 `injectBeian()` 全站注入）
- [x] 主域名 EdgeOne Makers + GitHub Pages 镜像，由同一次 CI 自动部署 ✅ 2026-11-30 核对
- [x] 内容 SEO：分类独立页（87 个分类页，2026-09-15）
- [ ] DNS 智能分流 / 主域故障自动切到 Pages（仓库侧未配置，需评估/确认）
- [ ] "提交收录"前端表单
- [ ] 变化统计展示
