// 五个中文精选榜单的展示层。精选名单、组内顺序、SEO 仍由 build.mjs 管理。
export const RANKING_V2_SLUGS = new Set([
  "best-indie-games", "best-free-tools", "best-dev-tools", "best-productivity-tools", "best-browser-extensions",
]);
const THEMES = {
  "best-indie-games": { title: "给今天留一点好玩的时间", subtitle: "休闲小游戏、朋友联机、音乐创作与沙盒建造，按想玩的方式挑。", hint: "搜游戏名，或试试：联机、音乐、沙盒", icon: '<path d="M7 7h10l3 9a3 3 0 0 1-5 3l-2-2h-2l-2 2a3 3 0 0 1-5-3z"/><path d="M7 11v4m-2-2h4M16 11h.01M18 14h.01"/>', quick: ["联机", "音乐", "沙盒", "免费"] },
  "best-free-tools": { title: "随手处理小事，不必先装软件", subtitle: "图片、PDF、音视频、格式转换和设备检测，找到就能去试。", hint: "搜工具名，或试试：PDF、图片、视频", icon: '<path d="m14 4 6 6-9 9-6 1 1-6zM12 6l6 6M4 4l2 2M20 20l-2-2"/>', quick: ["PDF", "图片", "视频", "本地"] },
  "best-dev-tools": { title: "从写代码，到把产品做出来", subtitle: "AI 编程、模型 API、市场调研、安全与开发辅助，按工作环节找。", hint: "搜工具名，或试试：Agent、API、开源", icon: '<path d="m8 6-6 6 6 6m8-12 6 6-6 6M14 4l-4 16"/>', quick: ["Agent", "API", "开源", "自托管"] },
  "best-productivity-tools": { title: "把工具用在真正费时间的地方", subtitle: "管理 AI 用量、保持专注、整理知识、做内容，挑适合你的那一类。", hint: "搜工具名，或试试：笔记、专注、翻译", icon: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 2h6v4H9zM9 11l2 2 4-4M9 17h6"/>', quick: ["笔记", "专注", "翻译", "用量"] },
  "best-browser-extensions": { title: "让常用的浏览器，更顺手一点", subtitle: "整理标签和书签、保存网页内容、辅助阅读，也有打开即用的小工具。", hint: "搜扩展名，或试试：Chrome、书签、开源", icon: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01M8 14h8"/>', quick: ["Chrome", "书签", "开源", "免注册"] },
};

const THEMES_EN = {
  "best-indie-games": {title:"Make a little room for play",subtitle:"Casual games, multiplayer, music toys and sandbox worlds. Pick the way you want to play.",hint:"Search games, multiplayer, music or sandbox",quick:["multiplayer","music","sandbox","free"]},
  "best-free-tools": {title:"Small jobs, without another install",subtitle:"Images, PDFs, audio, video and device checks. Find a browser tool for the task at hand.",hint:"Search tools, PDF, images or video",quick:["PDF","image","video","local"]},
  "best-dev-tools": {title:"From writing code to shipping a product",subtitle:"AI coding, model APIs, research, security and developer utilities. Browse by workflow.",hint:"Search tools, agents, APIs or open source",quick:["agent","API","open source","self-host"]},
  "best-productivity-tools": {title:"Use tools where time actually goes",subtitle:"Track AI usage, stay focused, organise knowledge and create content. Start with your task.",hint:"Search tools, notes, focus or translation",quick:["notes","focus","translation","usage"]},
  "best-browser-extensions": {title:"Make your everyday browser work better",subtitle:"Manage tabs and bookmarks, save web content and read more easily. Extensions and browser-native tools.",hint:"Search extensions, Chrome or bookmarks",quick:["Chrome","bookmark","open source","no signup"]},
};
export const RANKING_COPY = {
  zh:{home:"首页",updated:"更新于",search:"找工具",searchLabel:"搜索本页精选工具",try:"试试：",picks:"个精选作品",scenes:"个使用场景",noBid:"无竞价排名",sceneTitle:"你想找哪一类？",sceneHint:"点一下，直接看对应作品",sceneAria:"按用途直接浏览",all:"全部",filters:"只看：",filterAria:"按用途筛选",local:"本地处理",free:"标注免费",oss:"开源",ext:"浏览器插件",clear:"清除筛选",searchHint:"搜索名称或功能",searchAria:"搜索名称或功能",mobileAria:"搜索当前榜单",matched:"匹配",products:"个作品",by:"开发者",view:"查看",intro:"这份榜单怎么选",tagNote:"属性标签按产品描述自动识别，不代表独立测评；是否免费、是否上传文件，请以工具官网和实际使用为准。",groupNote:"按用途精选 · 保留原榜单顺序",emptyTitle:"没有找到匹配的作品",emptyHint:"换个关键词，或清除筛选后重新看看。",emptyClear:"清除全部筛选",faq:"常见问题",faqHint:"关于使用方式、费用和文件隐私",more:"更多精选榜单",moreHint:"换一个场景，继续找合适的作品",viewList:"查看榜单",pdf:"PDF 处理专题",translate:"翻译工具专题",localFirst:"不上传文件的工具",untranslated:"英文译文暂缺，请查看原文。"},
  en:{home:"Directory",updated:"Updated",search:"Find tools",searchLabel:"Search this curated list",try:"Try:",picks:"curated picks",scenes:"use cases",noBid:"No paid ranking",sceneTitle:"What do you want to do?",sceneHint:"Choose a use case to see its picks",sceneAria:"Browse directly by use case",all:"All",filters:"Only:",filterAria:"Filter by use case",local:"Local processing",free:"Marked free",oss:"Open source",ext:"Browser extension",clear:"Clear filters",searchHint:"Search names or features",searchAria:"Search names or features",mobileAria:"Search this list",matched:"Matching",products:"picks",by:"By",view:"View",intro:"How this list is selected",tagNote:"Tags are inferred from product descriptions, not independent reviews. Check each tool's official site for pricing and file-handling details.",groupNote:"Curated by use case · Original list order",emptyTitle:"No matching tools found",emptyHint:"Try another keyword, or clear the filters and browse again.",emptyClear:"Clear all filters",faq:"Frequently asked questions",faqHint:"Using the tools, pricing and file privacy",more:"More curated lists",moreHint:"Explore another use case",viewList:"View list",pdf:"PDF tools",translate:"Translation tools",localFirst:"Local-first tools",untranslated:"English description unavailable; original text shown."},
};
export function rankingTags(p){
  const d=p.description||"";
  return [["local",/本地|不上传|离线|零上传|不出浏览器|WebAssembly|无需联网/],["free",/免费/],["oss",/开源|MIT|GitHub|Apache/],["ext",/插件|扩展|Chrome|Edge|Firefox/],["desk",/Windows|macOS|Mac |Linux|桌面/],["paid",/\$|¥|会员|订阅|Pro 版|付费|解锁/]].filter(([,re])=>re.test(d)).map(([key])=>key);
}
export function renderRankingLinks(rankings,E,lang="zh"){
  const c=RANKING_COPY[lang];const prefix=lang==="en"?"/en":"";
  return '<div class="rk-related">'+rankings.map(r=>`<a class="rk-related-card" href="${prefix}/${r.slug}.html"><span class="rk-related-label">${E(r.navLabel)}</span><span class="rk-related-title">${E(r.title)}</span><span class="rk-related-go" aria-hidden="true">${c.viewList} <svg viewBox="0 0 16 16"><path d="m6 3 5 5-5 5"/></svg></span></a>`).join("")+'</div>';
}
export function renderRankingExperience(args){
  const {cfg,groups,total,today,rankings,slugMap,escapeHTML:E,thumb,tags:tagsFor,shield,search,chevron,faqHTML,lang="zh"}=args;
  if(!RANKING_V2_SLUGS.has(cfg.slug))return "";
  const c=RANKING_COPY[lang];const prefix=lang==="en"?"/en":"";
  const t={...THEMES[cfg.slug],...(lang==="en"?THEMES_EN[cfg.slug]:{})};
  const labels=lang==="en"?{local:c.local,free:"Free",oss:c.oss,ext:c.ext,desk:"Desktop",paid:"Paid options"}:null;
  const tagChips=args.tagChips||((tags)=>tags.slice(0,3).map(key=>`<span class="tp-tag tp-tag-${key}">${key==="local"?shield:""}${labels[key]}</span>`).join(""));
  const items=groups.flatMap(g=>g.items);const counts=Object.fromEntries(["local","free","oss","ext"].map(key=>[key,items.filter(p=>tagsFor(p).includes(key)).length]));
  const scenes=groups.map((g,i)=>`<a href="#rk-g-${i}"><span>${E(g.group)}</span><b>${g.items.length}</b>${chevron}</a>`).join("");
  const tabs=`<button type="button" class="tp-tab is-on" data-tab="all" aria-pressed="true">${c.all}<b>${total}</b></button>`+groups.map((g,i)=>`<button type="button" class="tp-tab" data-tab="${i}" aria-pressed="false">${E(g.group)}<b>${g.items.length}</b></button>`).join("");
  const filters=["local","free","oss","ext"].map(key=>`<button type="button" class="tp-fchip" data-f="${key}" aria-pressed="false"${counts[key]?"":" disabled"}>${key==="local"?shield:""}${c[key]} <b>${counts[key]}</b></button>`).join("");
  const cards=groups.map((g,i)=>`<section class="tp-group" id="rk-g-${i}" data-gi="${i}"><header class="tp-group-head"><span class="tp-gicon"><svg viewBox="0 0 24 24" aria-hidden="true">${t.icon}</svg></span><div><h2>${E(g.group)} <span class="tp-gcount">${g.items.length}</span></h2><p>${c.groupNote}</p></div></header><ol class="tp-grid">${g.items.map(p=>`<li class="tp-card" data-tags="${tagsFor(p).join(" ")}"><a class="tp-card-link" href="${prefix}/p/${slugMap.get(p.id)}.html">${thumb(p,slugMap.get(p.id))}<div class="tp-card-body"><h3 class="tp-card-name">${E(p.name)}</h3><p class="tp-card-desc">${E(p.description||"")}</p>${p.translationMissing?`<p class="rk-translation-note">${c.untranslated}</p>`:""}<div class="tp-card-tags">${tagChips(tagsFor(p))}</div></div><div class="tp-card-foot"><span class="tp-maker">${c.by} ${E(p.maker||"")}${p.city?" · "+E(p.city):""}</span><span class="tp-go" aria-hidden="true">${c.view}<svg viewBox="0 0 16 16"><path d="M5 3l5 5-5 5"/></svg></span></div></a></li>`).join("")}</ol></section>`).join("");
  const faq=faqHTML.replaceAll('class="faq-item"','class="tp-faq"').replaceAll('</summary>',chevron+'</summary>');
  return `<section class="tp-hero rk-hero"><div class="tp-shell rk-hero-in"><div class="rk-hero-copy"><nav class="breadcrumb tp-crumb" aria-label="${lang==="en"?"Breadcrumb":"面包屑"}"><a href="${prefix}/">${c.home}</a><span class="sep">›</span><span class="current">${E(cfg.navLabel)}</span></nav><p class="rk-edition">${E(cfg.navLabel)} · ${c.updated} ${today}</p><h1 class="rk-seo-title">${E(cfg.title)}</h1><h2 class="rk-headline">${E(t.title)}</h2><p class="tp-lede">${E(t.subtitle)}</p><label class="tp-search" for="rk-q-hero">${search}<input id="rk-q-hero" type="search" aria-label="${c.searchLabel}" placeholder="${E(t.hint)}" autocomplete="off"><button type="button" id="rk-go">${c.search}</button></label><div class="tp-quick"><span>${c.try}</span>${t.quick.map(q=>`<button type="button" data-q="${E(q)}">${E(q)}</button>`).join("")}</div><p class="rk-hero-meta"><b>${total}</b> ${c.picks}<span>${groups.length} ${c.scenes}</span><span>${c.noBid}</span></p></div><aside class="rk-scenes" aria-label="${c.sceneAria}"><div class="rk-scenes-head"><svg viewBox="0 0 24 24" aria-hidden="true">${t.icon}</svg><div><h2>${c.sceneTitle}</h2><p>${c.sceneHint}</p></div></div>${scenes}</aside></div></section>
<main class="tp-main"><section class="tp-shell rk-intro"><h2>${c.intro}</h2><p>${cfg.intro}</p><p class="rk-tag-note">${c.tagNote}</p>${cfg.sourceNote?`<p class="rk-source-note">${E(cfg.sourceNote)}</p>`:""}</section>
<div class="tp-toolbar" id="rk-browse"><div class="tp-shell tp-toolbar-in"><div class="tp-tb-row"><div class="tp-tabs" role="toolbar" aria-label="${c.filterAria}">${tabs}</div><label class="tp-tb-search" for="rk-q">${search}<input id="rk-q" type="search" placeholder="${c.searchHint}" aria-label="${c.searchAria}" autocomplete="off"><kbd>/</kbd></label></div><div class="tp-filters"><span class="tp-flabel">${c.filters}</span>${filters}<button type="button" class="tp-clear" id="rk-clear" hidden>${c.clear}</button><span class="tp-result" aria-live="polite">${c.matched} <b id="rk-count">${total}</b> / ${total} ${c.products}</span></div><label class="rk-mobile-search" for="rk-q-mobile">${search}<input id="rk-q-mobile" type="search" aria-label="${c.mobileAria}" placeholder="${c.searchHint}" autocomplete="off"></label></div></div>
<div class="tp-shell" id="rk-list">${cards}<div class="tp-empty" id="rk-empty" hidden><h3>${c.emptyTitle}</h3><p>${c.emptyHint}</p><button type="button" id="rk-empty-clear">${c.emptyClear}</button></div></div>
<section class="tp-sec tp-shell"><div class="tp-sec-head"><h2>${c.faq}</h2><p>${c.faqHint}</p></div><div class="tp-faqs">${faq}</div></section>
<section class="tp-sec tp-shell rk-more-section"><div class="tp-sec-head"><h2>${c.more}</h2><p>${c.moreHint}</p></div>${renderRankingLinks(rankings.filter(r=>r.slug!==cfg.slug),E,lang)}<div class="rk-topic-links"><a href="${prefix}/topic/pdf.html">${c.pdf}</a><a href="${prefix}/topic/translate.html">${c.translate}</a><a href="${prefix}/local-first.html">${c.localFirst}</a></div></section></main>${RANKING_BROWSER_SCRIPT}`;
}
export const RANKING_BROWSER_SCRIPT = String.raw`<script>
(function(){
  var state={tab:"all",tags:[],q:""};
  var groups=Array.from(document.querySelectorAll(".rank-v2 .tp-group"));
  var inputs=["rk-q","rk-q-hero","rk-q-mobile"].map(function(id){return document.getElementById(id);});
  var bar=document.getElementById("rk-browse");
  document.querySelectorAll(".rank-v2 .tp-card").forEach(function(c){c._q=(c.querySelector(".tp-card-body").textContent+" "+c.querySelector(".tp-maker").textContent).toLowerCase();c._tags=(c.getAttribute("data-tags")||"").split(" ");});
  function apply(){
    var count=0;var words=state.q.split(/\s+/).filter(Boolean);
    groups.forEach(function(g){var matched=0;
      g.querySelectorAll(".tp-card").forEach(function(c){var ok=(state.tab==="all"||state.tab===g.dataset.gi)&&state.tags.every(function(t){return c._tags.includes(t);})&&words.every(function(w){return c._q.includes(w);});c.hidden=!ok;if(ok){matched++;count++;}});
      g.hidden=!matched;
    });
    document.getElementById("rk-count").textContent=count;
    document.getElementById("rk-empty").hidden=count!==0;
    document.getElementById("rk-clear").hidden=!state.q&&!state.tags.length&&state.tab==="all";
  }
  function go(){bar.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"start"});}
  function setQ(value,source){state.q=value.trim().toLowerCase();inputs.forEach(function(input){if(input!==source)input.value=value;});apply();}
  inputs.forEach(function(input){input.addEventListener("input",function(){setQ(input.value,input);});input.addEventListener("keydown",function(e){if(e.key==="Enter")go();});});
  document.getElementById("rk-go").addEventListener("click",go);
  document.querySelectorAll(".rank-v2 .tp-quick button").forEach(function(b){b.addEventListener("click",function(){setQ(b.dataset.q);go();});});
  function tab(value){state.tab=value;document.querySelectorAll(".rank-v2 .tp-tab").forEach(function(b){var on=b.dataset.tab===value;b.classList.toggle("is-on",on);b.setAttribute("aria-pressed",String(on));});}
  document.querySelectorAll(".rank-v2 .tp-tab").forEach(function(b){b.addEventListener("click",function(){tab(b.dataset.tab);apply();go();});});
  document.querySelectorAll(".rank-v2 .tp-fchip").forEach(function(b){b.addEventListener("click",function(){var i=state.tags.indexOf(b.dataset.f);if(i<0)state.tags.push(b.dataset.f);else state.tags.splice(i,1);b.setAttribute("aria-pressed",String(i<0));apply();});});
  function clear(){state.tags=[];tab("all");document.querySelectorAll(".rank-v2 .tp-fchip").forEach(function(b){b.setAttribute("aria-pressed","false");});setQ("");}
  document.getElementById("rk-clear").addEventListener("click",clear);document.getElementById("rk-empty-clear").addEventListener("click",clear);
  document.querySelectorAll(".rk-scenes a").forEach(function(a){a.addEventListener("click",function(e){e.preventDefault();clear();var target=document.querySelector(a.getAttribute("href"));target.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"start"});});});
  document.addEventListener("keydown",function(e){var a=document.activeElement;if(e.key==="/"&&!(a&&(a.matches("input,textarea")||a.isContentEditable))){e.preventDefault();(inputs[0].offsetParent?inputs[0]:inputs[2]).focus();}});
  apply();
})();
</script>`;


export const RANKING_ICONS = {
  shield: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 3 3.6v3.9c0 3.1 2.1 5.9 5 7 2.9-1.1 5-3.9 5-7V3.6z"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  chevron: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>',
};
