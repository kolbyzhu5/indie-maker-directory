// Preview fixtures only. Numbers and names in the ranking are fictional; evidence links are editorial selections.
export const ISSUE = {
  label: "样刊 · 2026 年第 51 周",
  coverage: "案例采样：2026.12.16",
  headline: "表单显示成功，邮件真的发出去了吗？",
  summary: "AI 可以把功能上线。对开发者来说，更难的是证明它真的生效。一次真实到件，比一个绿色勾更能说明问题。",
};

export const SOURCES = {
  form: { title: "部署后，表单悄悄失灵怎么发现？", url: "https://www.producthunt.com/p/vibecoding/how-do-you-notice-when-a-form-quietly-stops-sending-after-a-deploy" },
  apps: { title: "用 AI Agent 发布 App Store 应用，哪些环节容易翻车？", url: "https://www.producthunt.com/p/vibecoding/shipping-real-app-store-apps-with-ai-agents-what-s-worked-and-what-hasn-t" },
  approval: { title: "Agent 该自己做决定，还是停下来等人审批？", url: "https://www.producthunt.com/p/general/where-do-you-draw-the-line-between-ai-agent-autonomy-and-human-approval" },
  trust: { title: "什么情况下，你会把客户数据交给 AI 工具？", url: "https://www.producthunt.com/p/general/what-makes-you-trust-an-ai-tool-with-customer-data" },
  zots: { title: "Zots 发布页及产品评论", url: "https://www.producthunt.com/products/zots" },
  tempo: { title: "Tempo 发布页", url: "https://www.producthunt.com/products/tempo-labs" },
  paradev: { title: "Paradev Cloud 发布页", url: "https://www.producthunt.com/products/paradev-cloud" },
};

export const CLUSTERS = [
  { id: "verify", title: "部署后怎么证明功能真的生效？", audience: "用 AI 搭站、没有专职 QA 的独立开发者", area: "部署验证", signal: "社区案例＋产品对照", pain: "页面提示已提交，但邮件服务没有收到任何东西。", existing: "视觉回归能检查界面变了什么，不能证明邮件送达。", caveat: "单个表单案例不足以判断需求规模；也可能只需要配置现成监控。", experiment: "先只支持联系表单：用唯一编号发一封测试邮件，对账真实到件并记录耗时。", refs: ["form", "apps", "tempo"] },
  { id: "approve", title: "两个 Agent 都要改同一处，谁拍板？", audience: "同时使用多个编码 Agent 的小团队", area: "Agent 协作", signal: "社区案例＋产品对照", pain: "两个会话共享文件或提交状态，交付时容易把对方未完成的改动一起带走。", existing: "独立工作区解决一部分互相覆盖；已有产品把批准权留给人。", caveat: "单人串行工作未必需要额外的审批界面。", experiment: "用一个共享仓库模拟两项冲突的变更，只让第二项进入人工确认，观察误合并率。", refs: ["approval", "apps", "zots", "paradev"] },
  { id: "data", title: "客户数据交给 AI 前，能不能先看清去向？", audience: "给小团队接入 AI 客服或内部助手的负责人", area: "数据治理", signal: "论坛线索 · 待验证", pain: "负责人很难回答：哪些字段会发给模型，处理之后还会留在哪里？", existing: "隐私说明可以解释政策，但未必展示某次操作实际传了什么。", caveat: "目前只有定性线索，未验证采购意愿。", experiment: "用脱敏样例做一张数据流预览，请 5 位维护者指出看不懂的字段和审批点。", refs: ["trust", "approval"] },
  { id: "integration", title: "集成看起来正常，谁来检查最后一跳？", audience: "负责网站表单和轻量自动化的维护者", area: "集成监测", signal: "单个案例 · 待复核", pain: "上游响应正常，不代表下游真正收到并处理了请求。", existing: "常规可用性监控更擅长检查站点是否能访问。", caveat: "与部署验证高度重叠；暂不建议单独做成产品。", experiment: "对两个集成绘制端到端检查清单，记录现有服务是否已能覆盖。", refs: ["form"] },
  { id: "isolate", title: "并行做任务时，怎样避免把变更互相覆盖？", audience: "在同一代码库并行使用多个 Agent 的团队", area: "开发环境", signal: "产品对照 · 竞争验证", pain: "冲突经常到提交或合并时才暴露。", existing: "独立分支和工作区已经有明确产品形态，不宜直接复刻。", caveat: "单做工作区可能和成熟编排、版本控制方案正面竞争。", experiment: "先验证是否有人愿意为冲突预警付费，而不是再买一个工作区。", refs: ["apps", "paradev"] },
];

export const DISCUSSIONS = [
  { id: "form", type: "forum", topic: "部署验证", date: "2026-12-16", summary: "站点上线后仍显示提交成功，但邮件没有投递。维护者改成每次发布后都提交一封测试表单，并等邮件真正到达。", takeaway: "验收用真实到件，不用成功弹窗当凭据。" },
  { id: "apps", type: "forum", topic: "部署验证", date: "2026-12-16", summary: "开发者交流 AI 生成应用的上线经验：看起来完整的实现，有时只有占位逻辑；并行改动也可能让提交混入不相关文件。", takeaway: "把代码审阅和独立验收当成两道门。" },
  { id: "approval", type: "forum", topic: "Agent 协作", date: "2026-12-16", summary: "讨论关注哪些动作可以放给 Agent，哪些应该由人确认。判断依据涉及动作影响范围和能否撤回。", takeaway: "让高影响动作先停下来，而不是在执行后才提醒。" },
  { id: "trust", type: "forum", topic: "数据治理", date: "2026-12-16", summary: "原帖询问开发者信任 AI 工具处理客户数据的条件。把数据去向、可见角色和保留规则作为待验证问题。", takeaway: "这是需要补访谈的早期线索，不是已验证需求。" },
  { id: "zots", type: "launch", topic: "Agent 协作", date: "2026-12-16", summary: "产品评论围绕多个 Agent 意见冲突时谁拍板展开。产品侧的设计是让 Agent 提出方案，由人决定是否执行。", takeaway: "可把建议权和批准权做成两个不同的产品动作。" },
];

// Synthetic names and numbers demonstrate date filtering, overlapping categories and undisclosed votes.
export const RANK_DAYS = [
  { date: "2026-12-15", state: "结榜样例", asOf: "2026-12-16 17:00", products: [
    { name: "Proof Inbox", summary: "验证表单提交后测试邮件是否真实送达。", tags: ["开发工具", "效率"], ai: true, votes: 124 },
    { name: "Branch Desk", summary: "给并行开发任务分配独立分支和工作区。", tags: ["开发工具", "协作"], ai: true, votes: 96 },
    { name: "Plain Relay", summary: "记录自动化任务从触发到交付的每一个步骤。", tags: ["效率"], ai: false, votes: 74 },
    { name: "Review Gate", summary: "将高影响操作整理成审批清单。", tags: ["协作"], ai: true, votes: 53 },
    { name: "Source Notes", summary: "把访谈摘记和来源链接保存在同一处。", tags: ["效率"], ai: false, votes: null },
  ] },
  { date: "2026-12-14", state: "结榜样例", asOf: "2026-12-15 17:00", products: [
    { name: "Trace Leaf", summary: "把部署后验收做成团队共享清单。", tags: ["开发工具", "协作"], ai: false, votes: 118 },
    { name: "Field Ledger", summary: "在调用模型之前预览要传输的数据字段。", tags: ["效率"], ai: true, votes: 82 },
    { name: "Task Merge", summary: "对照多个 Agent 提交的任务计划。", tags: ["协作"], ai: true, votes: 61 },
  ] },
];

export const TRENDS = [
  { title: "已有产品开始给 Agent 划分权限", text: "让 Agent 先提交方案、由人批准，至少解决了‘两个都建议时听谁的’这一层；还不能据此证明执行不会越权。", refs: ["approval", "zots"] },
  { title: "工作区隔离已经有产品，别从零抄一遍", text: "独立分支与工作区已经有对应供给。值得再验证的是：发生冲突前能不能把审批交给对的人。", refs: ["paradev", "apps"] },
  { title: "从‘画面没坏’走向‘结果已发生’", text: "视觉回归与端到端验收检查的是不同的事。首个切入场景可以缩到联系表单是否真实到件。", refs: ["tempo", "form"] },
];

export const SENTIMENTS = [
  { title: "不信成功提示，愿意看真实结果", text: "人工检查邮件到达，是已有行为，并不只是产品设想。", refs: ["form"] },
  { title: "接受自动起草，不愿放掉高影响动作的审批权", text: "社区在讨论哪些动作可撤回、何时应由人拍板。这比泛讲‘信任 AI’更适合做用户访谈。", refs: ["approval"] },
];

export const MATCHES = [
  { demand: "证明表单真实投递", supply: "视觉回归能检验界面变化", gap: "缺一次真实投递回执", verdict: "样本内未覆盖", ref: "verify" },
  { demand: "多 Agent 冲突谁拍板", supply: "已有人工审批和工作区隔离", gap: "跨工具冲突时，审批归谁？", verdict: "部分覆盖", ref: "approve" },
  { demand: "客户字段会被发到哪里", supply: "本期没有足够证据判断", gap: "先访谈使用者和审批者", verdict: "证据不足", ref: "data" },
];
