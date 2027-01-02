// i18n 模块：双语字典 + 智能默认 + 切换
// 数据（产品名/介绍）不在字典中，由源仓库提供，保持原样。

const DISCOVER = {
  zh: {
    discoverSkip: "跳到正文", discoverNav: "主要导航", discoverBrandSub: "Indie Maker",
    navSubmit: "免费收录", navSubmitShort: "收录", navSubmitAria: "免费提交产品收录申请", footerSubmit: "免费收录",
    navCategories: "分类", navRankings: "榜单", navTopics: "专题", navWeekly: "周报", navGithub: "开源", navStrip: "栏目导航",
    discoverCategoriesShort: "分类", discoverDirectory: "产品目录", discoverCollections: "专题合集", discoverPicks: "精选专题",
    discoverCount: "件独立作品", discoverHeadline: "从眼前任务出发", discoverHeadlineMid: "", discoverHeadlineEnd: "找到适合的产品或资源",
    discoverDeck: "5627 件独立作品，说名字或说任务都行。",
    discoverPlaceholder: "说产品名，或直接说你想做什么", discoverSearch: "搜索",
    discoverFindTools: "找工具", discoverKeywordOnly: "仅按关键词",
    discoverExplainEdit: "改一下", discoverExplainPrefix: "我理解成：",
    discoverAiKeywords: "已根据 AI 提取的关键词筛选站内目录。", discoverKeywordSearch: "关键词",
    discoverRouteTitle: "你想做什么？", discoverRouteDesc: "从手头的任务出发。",
    discoverTaskPdf: "处理 PDF", discoverTaskBrowser: "扩展浏览器", discoverTaskLocal: "不上传文件", discoverTaskGames: "玩独立游戏",
    discoverCategories: "按分类找工具", discoverCategoriesDesc: "从你需要的工具类型开始。",
    discoverLatest: "最近收录", discoverResults: "筛选结果", discoverDirectoryDesc: "按版面、分类和项目状态缩小范围。",
    discoverCollectionDesc: "按任务整理的工具清单。", discoverCollectionPdf: "在线 PDF 工具",
    discoverCollectionPdfDesc: "转换、合并、压缩或识别 PDF。", discoverCollectionLocal: "本地处理工具",
    discoverCollectionLocalDesc: "让文件留在自己的设备上。", discoverCollectionGamesDesc: "找独立开发者制作的游戏。",
    discoverMoreCollections: "查看全部专题", discoverTry: "试试这些关键词",
    discoverQueryPdf: "PDF", discoverQueryImage: "抠图", discoverQueryVideo: "视频转文字", discoverQueryMac: "macOS",
    discoverAi: "AI 找工具", discoverAiPending: "正在识别任务，先为你显示站内搜索结果。",
    discoverAiMatched: "AI 识别的任务：", discoverAiLocal: "AI 暂不可用，已回退到站内搜索。", discoverAiNoMatch: "AI 没有识别出明确任务，已显示站内搜索结果。",
    discoverAiPicks: "任务相关推荐", discoverAiOfficial: "推广专区", discoverAiAd: "广告", discoverAiCommission: "本站可能从符合条件的购买获得佣金，不影响目录排序。", discoverAiNoCommission: "直达官网，不产生联盟佣金。",
    discoverTryTask: "试着让 AI 找工具", discoverTaskPptExample: "我想制作 PPT", discoverTaskImageExample: "我要处理图片", discoverTaskResumeExample: "帮我做一份简历",
    discoverFriends: "友情专区", discoverFriendsDesc: "看看其他独立开发者维护的网站。", discoverFriendName: "造梦橱窗", discoverFriendDesc: "独立开发者作品收录榜，免费投稿。", discoverFriendsApply: "申请友链",
    friendDescProductHunt: "每日新品发布榜，独立产品首发地。", friendDescTrustmrr: "已验证收入的独立项目数据库。",
    friendDescCakegrowth: "面向 AI 产品的联盟营销平台。", friendDescW2solo: "中文独立开发者社区与作品广场。",
    friendDescAibot: "中文 AI 工具导航与资讯站。", friendDescOpenfuture: "免费提交的 AI 工具目录。",
    friendDescFuturetools: "人工策展的 AI 工具精选。", friendDescToolpilot: "带对比与评价的工具目录。",
    discoverMoreCats: "查看全部分类", discoverFewerCats: "收起分类", categoryAll: "全部分类", discoverOpenCollection: "查看专题"
  },
  en: {
    discoverSkip: "Skip to content", discoverNav: "Main navigation", discoverBrandSub: "Independent tool directory",
    navSubmit: "Get listed", navSubmitShort: "Submit", navSubmitAria: "Submit your product for free", footerSubmit: "Get listed free",
    navCategories: "Categories", navRankings: "Rankings", navTopics: "Topics", navWeekly: "Weekly", navGithub: "Open source", navStrip: "Section navigation",
    discoverCategoriesShort: "Categories", discoverDirectory: "Directory", discoverCollections: "Collections", discoverPicks: "Featured picks",
    discoverCount: "indie products", discoverHeadline: "Start with the task at hand", discoverHeadlineMid: "", discoverHeadlineEnd: "find the right product.",
    discoverDeck: "5,627 indie products. Search by name or by what you need to get done.",
    discoverPlaceholder: "Name a product, or say what you need", discoverSearch: "Search",
    discoverFindTools: "Find tools", discoverKeywordOnly: "Keyword only",
    discoverExplainEdit: "Edit", discoverExplainPrefix: "I read this as:",
    discoverAiKeywords: "Showing directory results based on AI-extracted keywords.", discoverKeywordSearch: "Keyword",
    discoverRouteTitle: "What are you here to do?", discoverRouteDesc: "Start with a task.",
    discoverTaskPdf: "Work with PDFs", discoverTaskBrowser: "Extend your browser", discoverTaskLocal: "Keep files on your device", discoverTaskGames: "Play an indie game",
    discoverCategories: "Browse by category", discoverCategoriesDesc: "Go straight to the tools you need.",
    discoverLatest: "Recently added", discoverResults: "Filtered results", discoverDirectoryDesc: "Filter by product type, category, or project status.",
    discoverCollectionDesc: "Shortlists for common tasks.", discoverCollectionPdf: "PDF tools",
    discoverCollectionPdfDesc: "Convert, merge, compress or OCR PDFs.", discoverCollectionLocal: "Local-first tools",
    discoverCollectionLocalDesc: "Work on files without uploading them.", discoverCollectionGamesDesc: "Discover games by independent developers.",
    discoverMoreCollections: "Browse all collections", discoverTry: "Try searching for",
    discoverQueryPdf: "PDF", discoverQueryImage: "Remove background", discoverQueryVideo: "Transcribe video", discoverQueryMac: "macOS",
    discoverAi: "Find with AI", discoverAiPending: "Reading your task. Showing directory results in the meantime.",
    discoverAiMatched: "Task identified:", discoverAiLocal: "AI search is unavailable. Showing directory results instead.", discoverAiNoMatch: "AI could not identify a clear task. Showing directory results instead.",
    discoverAiPicks: "Related picks", discoverAiOfficial: "Promoted picks", discoverAiAd: "Advertisement", discoverAiCommission: "We may earn a commission on qualifying purchases. Directory rankings are unaffected.", discoverAiNoCommission: "Direct links to official sites. We earn no commission.",
    discoverTryTask: "Try a task with AI", discoverTaskPptExample: "I want to make a slide deck", discoverTaskImageExample: "I need to edit a photo", discoverTaskResumeExample: "Help me write a résumé",
    discoverFriends: "Friends of Indie Maker", discoverFriendsDesc: "Explore other sites built by indie developers.", discoverFriendName: "Dream Window", discoverFriendDesc: "An indie product showcase with free submissions.", discoverFriendsApply: "Request a link exchange",
    friendDescProductHunt: "Daily launch leaderboard for new products.", friendDescTrustmrr: "Verified-revenue database for indie projects.",
    friendDescCakegrowth: "Affiliate marketing platform for AI products.", friendDescW2solo: "Chinese indie maker community and showcase.",
    friendDescAibot: "Chinese AI tools directory and news hub.", friendDescOpenfuture: "Free-submission AI tools directory.",
    friendDescFuturetools: "Hand-curated AI tools collection.", friendDescToolpilot: "Tool directory with comparisons and reviews.",
    discoverMoreCats: "Show all categories", discoverFewerCats: "Show fewer", categoryAll: "All categories", discoverOpenCollection: "View collection"
  }
};

export const LOCALES = {
  zh: {
    code: "zh",
    // lang 切换按钮显示：点击切到英文时显示 "EN"
    langToggleLabel: "EN",
    // brand
    brandTitle: "AI 独立制造所",
    brandSubtitle: "独立开发者 · AI 工具导航",
    // nav
    navBrowse: "逛产品",
    navBestAI: "AI 工具精选",
    navBestGames: "独立游戏精选",
    navCategories: "分类", navRankings: "榜单", navTopics: "专题", navWeekly: "周报", navGithub: "开源", navStrip: "栏目导航",
    // hero
    heroEyebrow: "每日从 GitHub 自动整理",
    heroTitle1: "好产品，",
    heroTitleEm: "不该埋在",
    heroTitle2: "几千行 README 里。",
    heroDesc: "收录全网独立开发者及OPC创造的 AI 工具、网站、应用与游戏的目录站：不开发、不托管、不代理任何产品，只做索引与导航。全站免费，无竞价排名。",
    heroToday: "今日馆藏",
    heroUnit: "件独立作品",
    heroLoading: "正在读取...",
    // search
    searchPlaceholder: "试试：抠图、视频转文字、去 AI 味…也能搜产品名和开发者",
    searchClear: "清空",
    smartSceneTitle: "可以这样找",
    smartSuggestTitle: "按回车搜索，或点下面直接看",
    smartSceneBadge: "任务",
    smartSuggestBadge: "产品",
    smartPlainHint: "可以直接说你要做什么",
    smartUnderstand: "我理解成：", smartUnderstandEdit: "改一下",
    smartGroupUnderstand: "理解", smartGroupOpen: "直接打开", smartGroupTasks: "相关任务", smartGroupCategories: "分类入口",
    smartHot: "常用", smartEnter: "↵", smartCount: "{0} 件",
    smartLiveUnderstood: "我理解成：{0}", smartLiveFallback: "AI 暂不可用，已用站内结果",
    smartEmptyHint: "换个说法试试，或", smartSubmitLink: "提交收录",
    // filter
    filterTitle: "浏览目录",
    filterReset: "重置",
    editionLegend: "作品版面",
    editionAll: "全部作品",
    editionMain: "大众产品",
    editionProgrammer: "程序员版",
    editionGame: "独立游戏",
    statusLegend: "项目状态",
    statusOnline: "已上线",
    statusDeveloping: "开发中",
    statusInactive: "已停止",
    sourceNote: "数据来自开源社区，项目状态及描述以原仓库为准。",
    // results
    sortLabel: "排序",
    sortNewest: "最近收录",
    sortRelevance: "最相关",
    askKicker: "AI 找工具", askHeadline: "说说你要做什么",
    askDeck: "从独立开发者作品里挑出适合你的工具，并说明推荐理由。知道名字也可以直接搜。",
    askPlaceholder: "比如：把会议录音转成文字稿，最好不用上传",
    askSubmit: "AI 帮我挑", askOpen: "查看详情", askConditions: "搜索条件",
    askOptional: "可选条件", askDetected: "识别到的条件可取消", askMore: "更多条件", askLess: "收起",
    askExamplesTitle: "这样说就行", askExamplesHint: "点一句，看看 AI 会挑出什么。", askTry: "试试这个任务",
    askPreview: "先看初步匹配", askPreviewHint: "按回车或点「AI 帮我挑」，再为你推荐。",
    askComparing: "AI 正在比较相关工具", askComparingHint: "下面是初步匹配，可以先点开看。",
    askResultTitle: "AI 推荐", askOther: "查看其他相关工具", askAll: "查看完整结果", askRetry: "再试一次",
    askMentioned: "简介提到：", askTagged: "分类标注：", askUnconfirmed: "未确认：",
    aiPicksNote: "AI 根据收录的产品简介推荐，功能和价格以产品官网为准。本站无付费排名。",
    aiPicksRefine: "还想要", aiPicksVisit: "访问", aiPicksDetail: "详情",
    aiConstraintsLabel: "你的要求", aiConstraintOff: "去掉这个要求",
    aiPicksError: "AI 暂时没响应，下面是按相关度排好的站内结果。",
    aiPicksEmpty: "AI 没找到特别对口的产品，下面是按相关度排好的站内结果。",
    aiFuzzy: "没有完全命中的作品，下面按相关度列出最接近的。",
    smartAiThinking: "AI 正在理解你的需求…", smartAiUnderstand: "AI 理解：", smartAiGroup: "AI 推荐",
    smartAiEnter: "按回车，让 AI 帮你挑", smartExamples: "也可以直接说", smartExampleBadge: "说法",
    smartAiBadge: "AI",
    sortName: "名称 A–Z",
    sortMaker: "开发者",
    resultsLoading: "正在装订目录…",
    resultsEmptyTitle: "没找到相符的作品",
    resultsEmptyDesc: "换个关键词，或者减少筛选条件试试。",
    resultsEmptyAction: "查看全部作品",
    resultsLoadMore: "加载更多",
    // footer
    footerSlogan: "AI 独立制造所 · 让认真做出来的东西被看见",
    footerBrand: "AI 独立制造所",
    footerTagline: "让认真做出来的东西被看见",
    footerContact: "联系与反馈",
    footerSupport: "支持本站",
    footerFriends: "友好链接",
    a11yFooterLinks: "页脚导航",
    footerDef: "本站为独立开发者产品目录站，不开发、不托管、不代理任何产品；全站免费，无竞价排名。",
    footerFeedback: "反馈建议",
    // 首页频道入口（导流区）。榜单与分类的名称不走这里，走 CATEGORY_I18N。
    hubTitle: "不知道从哪逛？",
    hubNote: "下面这些入口，比翻列表快",
    hubGroupRank: "精选榜单",
    hubGroupDeep: "深度内容",
    hubLocalFirst: "不上传文件的工具",
    hubReport: "独立开发者存活报告",
    hubWeekly: "本周新收录",
    hubPdf: "在线 PDF 工具",
    hubTranslate: "在线翻译工具",
    // 全站页脚分类导航
    footerCatsLabel: "分类",
    a11yFooterCats: "按分类浏览",
    // a11y
    a11yHome: "AI 独立制造所首页",
    a11ySearch: "搜索产品、开发者或介绍",
    a11yFilters: "筛选条件",
    a11yResults: "产品列表",
    a11yClearSearch: "清空搜索",
    a11yQuickTags: "热门分类",
    a11yLangToggle: "切换语言",
    // ── 内页界面文案（详情页 / 分类页 / 榜单页）──
    cardDetail: "详情",
    backHome: "首页",
    relatedTitle: "同分类推荐",
    paginationPrev: "← 上一页",
    paginationNext: "下一页 →",
    detailVisitSite: "访问官网",
    detailMoreLikeThis: "看同类产品 ↓",
    detailMakerLabel: "开发者",
    detailStatusLabel: "状态",
    dataSourceTitle: "数据来源",
    detailBoundaryLabel: "关于产品信息",
    detailBoundaryText: "以上名称、介绍与开发者信息来自上游开源仓库，本站原样同步、不做改写。文中提到的价格、会员、套餐、高级功能等，均为该产品自身的商业模式，与本目录站无关——本站不开发、不托管、不代理任何产品，全站免费且无会员。",
    sameBatchTitle: "同一批被收录的还有",
    catStatTotal: "共收录",
    catStatOnline: "已上线",
    catStatDeveloping: "开发中",
    catStatInactive: "已停更",
    moreRankingsTitle: "更多精选榜单",
    faqTitle: "常见问题",
    aboutLink: "关于本站",
    privacyLink: "隐私政策",
    contactLink: "联系我们",
    catCountLabel: "共收录",
    catCountUnit: "个产品",
    aboutBreadcrumb: "关于",
    weeklyBreadcrumb: "本周新收录",
    // 404 页
    notFoundTitle: "页面走丢了",
    notFoundDesc: "这个地址不存在，也可能是那个产品已经被移除了。下面这些入口也许能帮到你。",
    notFoundEntries: "换个入口逛逛",
    notFoundCategories: "热门分类",
    notFoundLatest: "最新收录",
    // 首页站点定义（GEO：给 AI 搜索一个明确可引用的自我描述）
    siteDefTitle: "AI 独立制造所是什么？",
    siteDefLead: "收录全网独立开发者及OPC创造的 AI 工具、网站、应用与游戏的目录站，不是工具站：本站不开发、不托管、不代理任何产品，只做索引与导航。",
    siteDefFree: "全站免费，无会员无付费",
    siteDefNoRank: "无竞价排名，浏览按收录时间、搜索按相关度",
    siteDefBoundary: "描述中的价格与会员属产品自身，与本站无关"
  },
  en: {
    code: "en",
    // lang 切换按钮显示：点击切到中文时显示 "中"
    langToggleLabel: "中",
    brandTitle: "Indie Maker",
    brandSubtitle: "Indie developers · AI tools directory",
    navBrowse: "Browse",
    navBestAI: "AI Tools Picks",
    navBestGames: "Indie Games",
    navCategories: "Categories", navRankings: "Rankings", navTopics: "Topics", navWeekly: "Weekly", navGithub: "Open source", navStrip: "Section navigation",
    heroEyebrow: "Curated daily from GitHub",
    heroTitle1: "Great products, ",
    heroTitleEm: "shouldn't be buried",
    heroTitle2: "in thousands of lines of README.",
    heroDesc: "A directory of AI tools, websites, apps and games created by indie developers and OPCs worldwide: we don't build, host or resell any product — we only index and navigate. Entirely free, no paid rankings.",
    heroToday: "Today's collection",
    heroUnit: "independent works",
    heroLoading: "Loading...",
    searchPlaceholder: "Try: remove background, video to text, humanize AI… or a product name",
    searchClear: "Clear",
    smartSceneTitle: "Try searching for",
    smartSuggestTitle: "Press Enter, or tap a suggestion",
    smartSceneBadge: "Task",
    smartSuggestBadge: "Product",
    smartPlainHint: "Or just say what you need to get done",
    smartUnderstand: "I read this as:", smartUnderstandEdit: "Edit",
    smartGroupUnderstand: "Understood", smartGroupOpen: "Open directly", smartGroupTasks: "Related tasks", smartGroupCategories: "Categories",
    smartHot: "Common", smartEnter: "↵", smartCount: "{0} works",
    smartLiveUnderstood: "I read this as: {0}", smartLiveFallback: "AI unavailable, showing directory results",
    smartEmptyHint: "Try another phrasing, or", smartSubmitLink: "submit a product",
    filterTitle: "Browse directory",
    filterReset: "Reset",
    editionLegend: "Edition",
    editionAll: "All",
    editionMain: "Main",
    editionProgrammer: "Programmer",
    editionGame: "Games",
    statusLegend: "Status",
    statusOnline: "Online",
    statusDeveloping: "In development",
    statusInactive: "Discontinued",
    sourceNote: "Data from the open-source community. Status and descriptions per upstream repository.",
    sortLabel: "Sort",
    sortNewest: "Recently added",
    sortRelevance: "Most relevant",
    askKicker: "AI tool finder", askHeadline: "What do you want to do?",
    askDeck: "Get recommendations from the indie directory and see why each tool fits. You can also search by name.",
    askPlaceholder: "Example: Transcribe a meeting recording without uploading it",
    askSubmit: "Find with AI", askOpen: "Open details", askConditions: "Search requirements",
    askOptional: "Optional requirements", askDetected: "Toggle detected requirements", askMore: "More", askLess: "Show less",
    askExamplesTitle: "Try asking like this", askExamplesHint: "Pick an example to see what AI finds.", askTry: "Try this task",
    askPreview: "Early matches", askPreviewHint: "Press Enter or choose Find with AI for recommendations.",
    askComparing: "AI is comparing relevant tools", askComparingHint: "You can open an early match while you wait.",
    askResultTitle: "AI picks", askOther: "See other related tools", askAll: "View all results", askRetry: "Try again",
    askMentioned: "Listed: ", askTagged: "Tagged: ", askUnconfirmed: "Not confirmed: ",
    aiPicksNote: "AI uses directory descriptions. Check the product site for features and pricing. No paid rankings.",
    aiPicksRefine: "Narrow it down", aiPicksVisit: "Visit", aiPicksDetail: "Details",
    aiConstraintsLabel: "Your requirements", aiConstraintOff: "Remove this requirement",
    aiPicksError: "AI didn't respond in time. Showing directory results ranked by relevance.",
    aiPicksEmpty: "AI found no close match. Showing directory results ranked by relevance.",
    aiFuzzy: "No exact match. Showing the closest results by relevance.",
    smartAiThinking: "AI is reading your request…", smartAiUnderstand: "AI understood:", smartAiGroup: "AI picks",
    smartAiEnter: "Press Enter to let AI pick", smartExamples: "Or just say", smartExampleBadge: "Try",
    smartAiBadge: "AI",
    sortName: "Name A–Z",
    sortMaker: "Maker",
    resultsLoading: "Loading directory…",
    resultsEmptyTitle: "No matches found",
    resultsEmptyDesc: "Try different keywords or relax your filters.",
    resultsEmptyAction: "View all",
    resultsLoadMore: "Load more",
    footerSlogan: "AI Indie Maker · Making sure good work gets seen",
    footerBrand: "AI Indie Maker",
    footerTagline: "Making sure good work gets seen",
    footerContact: "Contact & Feedback",
    footerSupport: "Support this site",
    footerFriends: "Friendly links",
    a11yFooterLinks: "Footer navigation",
    footerDef: "A directory of works by indie developers and OPCs worldwide. We don't build, host or resell any product — entirely free, no paid rankings.",
    footerFeedback: "Feedback",
    // Homepage channel hub. Ranking/category labels come from CATEGORY_I18N instead.
    hubTitle: "Not sure where to start?",
    hubNote: "These entries get you there faster than scrolling",
    hubGroupRank: "Curated lists",
    hubGroupDeep: "Deep dives",
    hubLocalFirst: "Tools that never upload your files",
    hubReport: "Survival data report",
    hubWeekly: "Added this week",
    hubPdf: "Online PDF tools",
    hubTranslate: "Online translation tools",
    // Site-wide footer category nav
    footerCatsLabel: "Categories",
    a11yFooterCats: "Browse by category",
    a11yHome: "Indie Maker home",
    a11ySearch: "Search products, makers or descriptions",
    a11yFilters: "Filters",
    a11yResults: "Product list",
    a11yClearSearch: "Clear search",
    a11yQuickTags: "Popular categories",
    a11yLangToggle: "Toggle language",
    // ── Inner pages (detail / category / ranking) ──
    cardDetail: "Details",
    backHome: "Home",
    relatedTitle: "More in this category",
    paginationPrev: "← Previous",
    paginationNext: "Next →",
    detailVisitSite: "Visit site",
    detailMoreLikeThis: "Similar products ↓",
    detailMakerLabel: "Maker",
    detailStatusLabel: "Status",
    dataSourceTitle: "Data source",
    detailBoundaryLabel: "About this product's info",
    detailBoundaryText: "The name, description and maker info above come from an upstream open-source repository and are synced as-is. Any pricing, membership, plans or premium features mentioned belong to that product itself, not to this directory site — we don't build, host or resell any product, and this site is entirely free with no membership.",
    sameBatchTitle: "Also added in the same batch",
    catStatTotal: "Total",
    catStatOnline: "Online",
    catStatDeveloping: "In development",
    catStatInactive: "Discontinued",
    moreRankingsTitle: "More curated lists",
    faqTitle: "FAQ",
    aboutLink: "About",
    privacyLink: "Privacy",
    contactLink: "Contact",
    catCountLabel: "Contains",
    catCountUnit: "products",
    aboutBreadcrumb: "About",
    weeklyBreadcrumb: "This week",
    // 404 页
    notFoundTitle: "Page not found",
    notFoundDesc: "This URL doesn't exist — the product may have been removed. Here are a few ways to keep browsing.",
    notFoundEntries: "Try another entry",
    notFoundCategories: "Popular categories",
    notFoundLatest: "Recently added",
    // Homepage site definition (GEO: a quotable self-description for AI search)
    siteDefTitle: "What is Indie Maker?",
    siteDefLead: "A directory of AI tools, websites, apps and games created by indie developers and OPCs worldwide — not a tool site. We don't build, host or resell any product; we only index and navigate.",
    siteDefFree: "Entirely free — no membership, no paid features",
    siteDefNoRank: "No paid ranking — browse by date added, search by relevance",
    siteDefBoundary: "Pricing & membership in a description belong to that product, not to us"
  }
};

// 动态函数：依赖当前 locale
const DYNAMIC = {
  askPicked: (n) => currentLocale === "zh" ? `为你挑了 ${n} 个工具` : `Found ${n} ${n === 1 ? "tool" : "tools"} for you`,
  aiPicksTitle: (n, task) => (currentLocale === "zh"
    ? `AI 为你挑了 ${n} 个${task ? `：${task}` : ""}`
    : `AI picked ${n} for you${task ? `: ${task}` : ""}`),
  aiPending: (n) => (currentLocale === "zh"
    ? `AI 正在从 ${n.toLocaleString("zh-CN")} 个相关作品里挑选，先看站内结果…`
    : `AI is picking from ${n.toLocaleString("en")} related works. Directory results first…`),
  explainReordered: (n) => (currentLocale === "zh" ? `已按任务重排 ${n.toLocaleString("zh-CN")} 件作品` : `Reordered ${n.toLocaleString("en")} works for this task`),
  syncTime: (date) => {
    // 界面只到天；统一北京时间避免海外用户差一天。后台 generatedAt 仍保留完整时分秒。
    const opt = { timeZone: "Asia/Shanghai" };
    if (currentLocale === "zh") return `更新于 ${date.toLocaleDateString("zh-CN", opt)}`;
    return `Updated ${date.toLocaleDateString("en", opt)}`;
  },
  resultsCount: (n) => {
    if (currentLocale === "zh") return `找到 ${n.toLocaleString("zh-CN")} 件作品`;
    return `${n.toLocaleString("en")} works found`;
  },
  resultsLoadMoreCount: (n) => {
    if (currentLocale === "zh") return `加载更多 · ${n} 个产品`;
    return `Load more · ${n} ${n === 1 ? "product" : "products"}`;
  },
  errorBody: (msg) => {
    if (currentLocale === "zh") return `${msg}，请稍后刷新。`;
    return `${msg}. Please refresh later.`;
  },
  // 卡片状态映射
  projectStatus: (key) => {
    const map = {
      online: { zh: "已上线", en: "Online" },
      developing: { zh: "开发中", en: "In development" },
      inactive: { zh: "已停止", en: "Discontinued" }
    };
    return (map[key] && map[key][currentLocale]) || key;
  },
  // 卡片"去看看"按钮
  cardVisit: () => (currentLocale === "zh" ? "去看看 ↗" : "Visit ↗"),
  // ── 内页参数化文案 ──
  detailAddedAt: (date) => (currentLocale === "zh" ? `${date} 收录` : `Added ${date}`),
  sameMakerTitle: (maker) => (currentLocale === "zh" ? `「${maker}」还做了这些` : `More by ${maker}`),
  sameBatchNote: (date, n) => (currentLocale === "zh" ? `本批（${date}）共收录 ${n} 个作品` : `${n} works in the same batch (${date})`),
  catInsightTitle: (cat) => (currentLocale === "zh" ? `关于「${cat}」分类` : `About ${CATEGORY_I18N[cat] || cat}`),
  browseAllInCat: (cat) => (currentLocale === "zh" ? `浏览「${cat}」全部产品 →` : `Browse all ${CATEGORY_I18N[cat] || cat} →`),
  paginationInfo: (page, total) => (currentLocale === "zh" ? `第 ${page} / ${total} 页` : `Page ${page} of ${total}`),
  catCount: (n) => (currentLocale === "zh" ? `共收录 ${n} 个产品` : `${n} products`),
  catIdxNote: (idx, pct) => (currentLocale === "zh"
    ? `本产品是该分类按收录时间排序的 第 ${idx} 个 作品；该分类中约 ${pct}% 的作品已停更。`
    : `Ranked #${idx} by addition time in this category; about ${pct}% of it is discontinued.`)
};

let currentLocale = "zh";

export function getCurrentLocale() {
  return currentLocale;
}

export function localeText(locale, key) {
  return DISCOVER[locale]?.[key] ?? LOCALES[locale]?.[key] ?? key;
}

export function t(key, ...args) {
  if (DYNAMIC[key]) return DYNAMIC[key](...args);
  return localeText(currentLocale, key);
}

export function setLocale(locale, persist = true) {
  if (!LOCALES[locale]) return;
  currentLocale = locale;
  if (!persist) return;
  try {
    localStorage.setItem("imd.locale", locale);
  } catch {}
}

const STORAGE_KEY = "imd.locale";

export function getSavedLocale() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && LOCALES[saved]) return saved;
  } catch {}
  return null;
}

export function browserLocale() {
  const lang = (navigator.language || "").toLowerCase();
  if (lang.startsWith("zh")) return "zh";
  return "en";
}

// IP 地理位置检测（异步、不阻塞首屏、不影响主流程）
// 策略：浏览器语言已经 95% 准，IP 仅在用户未手动选择时作为增强。
// 失败/被限流/超时时返回 null，自动降级到浏览器语言。
// 2026-12-09：api.country.is 实测 1.83s 且无超时，会拖住 init 尾部；
// 现有 800ms 硬超时 + 会话级缓存，同会话后续访问不再外呼。
export async function detectLocaleByIP() {
  try {
    const cached = sessionStorage.getItem("imd.ipLocale");
    if (cached === "zh" || cached === "en") return cached;
  } catch { /* 隐私模式下 sessionStorage 不可用，继续走网络 */ }
  // 优先：country.is（极简 CORS 友好）。外部接口必须带超时，挂起不能拖累主流程。
  try {
    const res = await fetch("https://api.country.is/", { signal: AbortSignal.timeout(800) });
    if (res.ok) {
      const data = await res.json();
      if (data && data.country) {
        const locale = data.country === "CN" ? "zh" : "en";
        try { sessionStorage.setItem("imd.ipLocale", locale); } catch {}
        return locale;
      }
    }
  } catch { /* 超时 / 被限流 / 网络错误一律降级到浏览器语言 */ }
  return null;
}

// ── 中文界面标签 → 英文映射（分类名 + 榜单页导航名）──────────────
// 数据源（上游仓库）的分类名是中文，英文界面下需要映射。
// 注意：这些是「界面标签」，不影响 URL slug（/c/ai-tools.html 等保持英文 kebab-case）。
const CATEGORY_I18N = {
  "AI 工具": "AI Tools",
  "音视频": "Audio & Video",
  "生活服务": "Lifestyle",
  "游戏娱乐": "Games",
  "免费工具": "Free Tools",
  "效率工具": "Productivity",
  "浏览器扩展": "Browser Extensions",
  "社交社区": "Social",
  "开发工具": "Dev Tools",
  "教育学习": "Education",
  "文档办公": "Docs & Office",
  "图片工具": "Image Tools",
  "未分类": "Uncategorized",
  // 榜单页面包屑导航名
  "AI 工具精选": "AI Tools Picks",
  "独立游戏精选": "Indie Games",
  "免费工具精选": "Free Tools",
  "开发者工具精选": "Dev Tools",
  "效率工具精选": "Productivity",
  "浏览器扩展精选": "Browser Extensions"
};

// 把中文分类名按当前 locale 渲染；中文 locale 原样返回，未知分类原样返回
export function categoryName(name) {
  if (currentLocale === "zh") return name;
  return CATEGORY_I18N[name] || name;
}
