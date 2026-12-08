# github-trending/v1 字段字典

单一数据文件：`<站点>/data/github-trending.json`。所有渲染脚本只认这里定义的字段。

## 顶层

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `schema` | string | 固定 `github-trending/v1` |
| `generatedAt` | ISO 8601 | 归一化时间 |
| `source` | string | 数据来源说明，展示在页脚 |
| `weeks` | Week[] | 周报归档，按 date 倒序 |
| `daily` | Item[] | 当日 Trending 快照（日榜用），可为空 |
| `dailyDate` | YYYY-MM-DD | `daily` 对应采集日，用于日榜区标注「采集于」 |

## Week

`week` (YYYY-Www，ISO 周) · `date` (YYYY-MM-DD) · `range` (展示用日期区间) ·
`theme` (本周主题句) · `totalGain` (本周新增星合计，number) · `count` (上榜项目数) ·
`items` (Item[]) · `insights` (string[]，去掉 HTML 标签) ·
`distributions` (`{ theme: Bar[], language: Bar[] }`)，`Bar = { label, value }`

## Item（卡片字段，与周报一一对应）

| 字段 | 来源 | 说明 |
| --- | --- | --- |
| `rank` | `.rank` | 本周榜内名次，number |
| `repo` | `.card-title > a` 文本 | `owner/repo` |
| `url` | 同上 href | GitHub 仓库地址 |
| `period` | `.src` class | `daily` / `weekly` / `monthly`，决定徽标文案 |
| `stars` | `.stars` | 总星数，number |
| `gain` | `.stars` | 本周期新增星，number；榜单排序键 |
| `oneLiner` | `.pos` | 一句话定位 |
| `language` | `.chip-lang` | 语言，可能为 `—` |
| `launch` | `.chip-launch` | 启动方式，如 `桌面客户端` / `AI Skill` |
| `model` | `.chip-model` | 模型依赖，如 `免费：自备 Key` |
| `demoPrompt` | `.prompt code` | 示范 Prompt |
| `scenarios` | `.scenes li` | 落地场景，string[] |
| `theme` | 主题分布推断 | 主题分类，如 `Agent 技能包`；历史数据可为空 |
| `week` | 所属周 | `YYYY-Www`，用于详情页溯源 |

## 去重与降级

- 去重键：`repo + period + week`；同一仓库在不同周期/不同周视为不同记录
- 任一字段缺失写 `null` 或空数组 **不编造**，渲染时跳过该行，不显示占位假数据
- 采集失败保留上一版 `generatedAt` 并在页面标注「数据截至 …」，不做静默清空
- `theme` 只用于子榜与分布统计，不参与主榜排名

## 页面与 URL 约定

`/github/` · `/github/weekly/` · `/github/weekly/<week>.html` ·
`/github/repo/<owner>-<repo>.html` · `/github/skills/` · `/github/feed.xml`

`repo` 详情页文件名用 `owner-repo` 并把 `/` 以外的非法字符替换为 `-`。
