/**
 * 英文场景专题页（/en/topic/*.html）的版面层。
 * [2026-12-13 全站统一] 与中文 /topic/*.html 共用同一套 tp-* 卡片与 rk-* 版式，
 * 差别只有文案语言与链接前缀。旧版编号列表（best-list）与全站脱节，已下线。
 */
const THEMES_EN = {
  pdf: {
    title: "PDF work, without the desktop install",
    subtitle: "Convert, generate in bulk, merge, compress, compare or OCR — pick the job you actually have.",
    hint: "Search tools: merge, compress, OCR, Excel to PDF",
    quick: ["merge", "compress", "OCR", "batch"],
    icon: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h4"/>',
  },
  translate: {
    title: "Translation tools, sorted by what you translate",
    subtitle: "Whole documents, video subtitles, words you highlight while reading, or live conversation.",
    hint: "Search tools: documents, subtitles, select-to-translate",
    quick: ["documents", "subtitles", "selection", "live"],
    icon: '<path d="M4 5h9M8.5 3v2M6 5c.6 3 2.6 5.6 5.5 7M11 5c-.8 3.6-3.4 6.6-7 8"/><path d="m13 21 4-9 4 9M14.4 18h5.2"/>',
  },
};

const COPY = {
  home: "Directory", topics: "Topics", updated: "Updated", search: "Find tools", searchLabel: "Search this page",
  try: "Try:", tools: "tools", scenes: "use cases", noBid: "No paid ranking",
  sceneTitle: "What are you working on?", sceneHint: "Pick a job to jump to its tools",
  all: "All", filters: "Only:", local: "Local processing", free: "Marked free",
  oss: "Open source", ext: "Browser extension", clear: "Clear filters",
  searchHint: "Search names or features", searchAria: "Search names or features",
  mobileAria: "Search this page", matched: "Matching", products: "tools", by: "By", view: "View",
  intro: "How this page is organised", groupNote: "Grouped by job · original selection order",
  tagNote: "Tags are inferred from product descriptions, not independent reviews. Check each tool's official site for pricing and file-handling details.",
  emptyTitle: "No matching tools found", emptyHint: "Try another keyword, or clear the filters and browse again.",
  emptyClear: "Clear all filters", faq: "Frequently asked questions", faqHint: "Using the tools, pricing and file privacy",
  more: "More topics", moreHint: "Keep browsing by task", viewList: "View page",
  pdf: "PDF tools", translate: "Translation tools", localFirst: "Local-first tools",
};

export function renderEnglishScenarioPage(args) {
  const { cfg, slug, groups, total, today, slugMap, escapeHTML: E, thumb, tags: tagsFor, tagChips, shield, search, chevron, faqHTML, sourceNote, otherScenarios = [] } = args;
  const c = COPY;
  // 分组名在榜单里叫 group、在专题里叫 name，这里一次性兼容，避免各处各写一遍兜底。
  const gname = (g) => String(g.group ?? g.name ?? g.label ?? "");
  const t = THEMES_EN[slug] || { title: cfg.h1, subtitle: cfg.navLabel, hint: c.searchHint, quick: [], icon: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>' };
  const prefix = "/en";
  const pos = [[250, 110, "#dbf0ab", "#103832"], [276, 168, "#ffffff", "#103832"], [258, 226, "#123f37", "#dbf0ab"], [22, 236, "#ffffff", "#103832"]];
  const artChips = groups.slice(0, 4).map((g, i) => { const label = gname(g); const [x, y, bg, fg] = pos[i]; const w = 28 + E(label).length * 7.2; return `<rect x="${x}" y="${y}" width="${w}" height="36" rx="18" fill="${bg}"${i === 2 ? ' stroke="rgba(219,240,171,.5)"' : ""}/><text x="${x + w / 2}" y="${y + 23}" text-anchor="middle" fill="${fg}" font-size="12" font-weight="700">${E(label)}</text>`; }).join("");
  const heroArt = `<svg viewBox="0 0 420 360" fill="none" aria-hidden="true"><rect x="118" y="36" width="190" height="250" rx="14" fill="#174a41" stroke="rgba(219,240,171,.25)"/><rect x="98" y="54" width="190" height="250" rx="14" fill="#1b5247" stroke="rgba(219,240,171,.3)"/><rect x="78" y="72" width="190" height="250" rx="14" fill="#f6f8f6"/><path d="M228 72h26l14 14v26" fill="#dbf0ab"/><rect x="100" y="98" width="${20 + cfg.navLabel.length * 8}" height="22" rx="6" fill="#103832"/><text x="${110 + cfg.navLabel.length * 4}" y="113" text-anchor="middle" font-size="11" font-weight="800" fill="#dbf0ab">${E(cfg.navLabel)}</text><rect x="100" y="140" width="146" height="8" rx="4" fill="#c9d7ce"/><rect x="100" y="158" width="120" height="8" rx="4" fill="#dce5df"/><rect x="100" y="204" width="146" height="64" rx="8" fill="#e9f2eb"/><path d="M112 254l22-22 16 14 18-20 26 28" stroke="#145747" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><rect x="100" y="282" width="90" height="8" rx="4" fill="#dce5df"/><g font-family="Avenir Next,system-ui,sans-serif">${artChips}</g><g transform="translate(36 120)"><circle r="22" fill="#dbf0ab"/><path d="M0-10-8-6.5v6C-8 5-4.6 9.4 0 11c4.6-1.6 8-6 8-11.5v-6z" fill="#103832"/></g><text x="36" y="160" text-anchor="middle" font-size="10" fill="#b5c9bf" font-family="Avenir Next,system-ui,sans-serif">Local</text></svg>`;
  const items = groups.flatMap((g) => g.items);
  const counts = Object.fromEntries(["local", "free", "oss", "ext"].map((k) => [k, items.filter((p) => tagsFor(p).includes(k)).length]));
  const label = { local: c.local, free: "Free", oss: c.oss, ext: c.ext, desk: "Desktop app", paid: "Paid options" };
  const chips = tagChips || ((tags) => tags.slice(0, 3).map((k) => `<span class="tp-tag tp-tag-${k}">${k === "local" ? shield : ""}${label[k]}</span>`).join(""));

  const scenes = groups.map((g, i) => `<a href="#sp-g-${i}"><span>${E(gname(g))}</span><b>${g.items.length}</b>${chevron}</a>`).join("");
  const tabs = `<button type="button" class="tp-tab is-on" data-tab="all" aria-pressed="true">${c.all}<b>${total}</b></button>` +
    groups.map((g, i) => `<button type="button" class="tp-tab" data-tab="${i}" aria-pressed="false">${E(gname(g))}<b>${g.items.length}</b></button>`).join("");
  const filters = ["local", "free", "oss", "ext"].map((k) => `<button type="button" class="tp-fchip" data-f="${k}" aria-pressed="false"${counts[k] ? "" : " disabled"}>${k === "local" ? shield : ""}${c[k]} <b>${counts[k]}</b></button>`).join("");
  const cards = groups.map((g, i) => `<section class="tp-group" id="sp-g-${i}" data-gi="${i}"><header class="tp-group-head"><span class="tp-gicon"><svg viewBox="0 0 24 24" aria-hidden="true">${t.icon}</svg></span><div><h2>${E(gname(g))} <span class="tp-gcount">${g.items.length}</span></h2><p>${c.groupNote}</p></div></header><ol class="tp-grid">${g.items.map((p) => `<li class="tp-card" data-tags="${tagsFor(p).join(" ")}"><a class="tp-card-link" href="${prefix}/p/${slugMap.get(p.id)}.html">${thumb(p, slugMap.get(p.id))}<div class="tp-card-body"><h3 class="tp-card-name">${E(p.name)}</h3><p class="tp-card-desc">${E(p.description || "")}</p><div class="tp-card-tags">${chips(tagsFor(p))}</div></div><div class="tp-card-foot"><span class="tp-maker">${c.by} ${E(p.maker || "")}${p.city ? " · " + E(p.city) : ""}</span><span class="tp-go" aria-hidden="true">${c.view}<svg viewBox="0 0 16 16"><path d="M5 3l5 5-5 5"/></svg></span></div></a></li>`).join("")}</ol></section>`).join("");
  const faq = faqHTML.replaceAll('class="faq-item"', 'class="tp-faq"').replaceAll("</summary>", chevron + "</summary>");
  const moreLinks = otherScenarios.map((s) => `<a class="rk-related-card" href="${prefix}/topic/${s.slug}.html"><span class="rk-related-label">${E(s.navLabel)}</span><span class="rk-related-title">${E(s.title)}</span><span class="rk-related-go" aria-hidden="true">${c.viewList} <svg viewBox="0 0 16 16"><path d="m6 3 5 5-5 5"/></svg></span></a>`).join("");

  return `<section class="tp-hero rk-hero"><div class="tp-shell rk-hero-in"><div class="rk-hero-copy">
<nav class="breadcrumb tp-crumb" aria-label="Breadcrumb"><a href="${prefix}/">${c.home}</a><span class="sep">›</span><a href="${prefix}/">${c.topics}</a><span class="sep">›</span><span class="current">${E(cfg.navLabel)}</span></nav>
<p class="rk-edition">${E(cfg.navLabel)} · ${c.updated} ${today}</p>
<h1 class="rk-seo-title">${E(cfg.h1)}</h1>
<h2 class="rk-headline">${E(t.title)}</h2>
<p class="tp-lede">${E(t.subtitle)}</p>
<label class="tp-search" for="sp-q-hero">${search}<input id="sp-q-hero" type="search" aria-label="${c.searchLabel}" placeholder="${E(t.hint)}" autocomplete="off"><button type="button" id="sp-go">${c.search}</button></label>
<div class="tp-quick"><span>${c.try}</span>${t.quick.map((q) => `<button type="button" data-q="${E(q)}">${E(q)}</button>`).join("")}</div>
<p class="rk-hero-meta"><span><b>${total}</b> ${c.tools}</span><span>${groups.length} ${c.scenes}</span><span>${c.noBid}</span></p>
</div><div class="tp-hero-art">${heroArt}</div><aside class="rk-scenes" aria-label="Browse by job"><div class="rk-scenes-head"><svg viewBox="0 0 24 24" aria-hidden="true">${t.icon}</svg><div><h2>${c.sceneTitle}</h2><p>${c.sceneHint}</p></div></div>${scenes}</aside></div></section>
<main class="tp-main"><section class="tp-shell rk-intro"><h2>${c.intro}</h2><p>${cfg.intro.replaceAll("{n}", String(total))}</p><p class="rk-tag-note">${c.tagNote}</p>${sourceNote ? `<p class="rk-source-note">${E(sourceNote)}</p>` : ""}</section>
<div class="tp-toolbar" id="sp-browse"><div class="tp-shell tp-toolbar-in"><div class="tp-tb-row"><div class="tp-tabs" role="toolbar" aria-label="Filter by job">${tabs}</div><label class="tp-tb-search" for="sp-q">${search}<input id="sp-q" type="search" placeholder="${c.searchHint}" aria-label="${c.searchAria}" autocomplete="off"><kbd>/</kbd></label></div><div class="tp-filters"><span class="tp-flabel">${c.filters}</span>${filters}<button type="button" class="tp-clear" id="sp-clear" hidden>${c.clear}</button><span class="tp-result" aria-live="polite">${c.matched} <b id="sp-count">${total}</b> / ${total} ${c.products}</span></div><label class="rk-mobile-search" for="sp-q-mobile">${search}<input id="sp-q-mobile" type="search" aria-label="${c.mobileAria}" placeholder="${c.searchHint}" autocomplete="off"></label></div></div>
<div class="tp-shell" id="sp-list">${cards}<div class="tp-empty" id="sp-empty" hidden><h3>${c.emptyTitle}</h3><p>${c.emptyHint}</p><button type="button" id="sp-empty-clear">${c.emptyClear}</button></div></div>
<section class="tp-sec tp-shell"><div class="tp-sec-head"><h2>${c.faq}</h2><p>${c.faqHint}</p></div><div class="tp-faqs">${faq}</div></section>
<section class="tp-sec tp-shell rk-more-section"><div class="tp-sec-head"><h2>${c.more}</h2><p>${c.moreHint}</p></div><div class="rk-related">${moreLinks}</div><div class="rk-topic-links"><a href="${prefix}/topic/pdf.html">${c.pdf}</a><a href="${prefix}/topic/translate.html">${c.translate}</a><a href="${prefix}/local-first.html">${c.localFirst}</a></div></section></main>${SCENARIO_BROWSER_SCRIPT}`;
}

export const SCENARIO_BROWSER_SCRIPT = `<script>
(function(){
  var state={tab:"all",tags:[],q:""};
  var groups=Array.prototype.slice.call(document.querySelectorAll(".tp-group"));
  var inputs=["sp-q","sp-q-hero","sp-q-mobile"].map(function(id){return document.getElementById(id);}).filter(Boolean);
  var bar=document.getElementById("sp-browse");
  var reduce=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll(".tp-card").forEach(function(c){
    c._q=(c.querySelector(".tp-card-body").textContent+" "+c.querySelector(".tp-card-foot").textContent).toLowerCase();
    c._tags=(c.getAttribute("data-tags")||"").split(" ");
  });
  function apply(){
    var count=0,words=state.q.split(/\s+/).filter(Boolean);
    groups.forEach(function(g){
      var matched=0;
      Array.prototype.forEach.call(g.querySelectorAll(".tp-card"),function(c){
        var ok=(state.tab==="all"||state.tab===g.getAttribute("data-gi"))&&state.tags.every(function(t){return c._tags.indexOf(t)>=0;})&&words.every(function(w){return c._q.indexOf(w)>=0;});
        c.hidden=!ok;if(ok){matched++;count++;}
      });
      g.hidden=!matched;
    });
    document.getElementById("sp-count").textContent=count;
    document.getElementById("sp-empty").hidden=count!==0;
    document.getElementById("sp-clear").hidden=!state.q&&!state.tags.length&&state.tab==="all";
  }
  function go(){if(bar)bar.scrollIntoView({behavior:reduce?"auto":"smooth",block:"start"});}
  function setQ(v,src){state.q=String(v).trim().toLowerCase();inputs.forEach(function(i){if(i!==src)i.value=v;});apply();}
  inputs.forEach(function(i){i.addEventListener("input",function(){setQ(i.value,i);});i.addEventListener("keydown",function(e){if(e.key==="Enter")go();});});
  var goBtn=document.getElementById("sp-go");if(goBtn)goBtn.addEventListener("click",go);
  document.querySelectorAll(".tp-quick button").forEach(function(b){b.addEventListener("click",function(){setQ(b.getAttribute("data-q"));go();});});
  function tab(v){state.tab=v;document.querySelectorAll(".tp-tab").forEach(function(b){var on=b.getAttribute("data-tab")===v;b.classList.toggle("is-on",on);b.setAttribute("aria-pressed",String(on));});}
  document.querySelectorAll(".tp-tab").forEach(function(b){b.addEventListener("click",function(){tab(b.getAttribute("data-tab"));apply();go();});});
  document.querySelectorAll(".tp-fchip").forEach(function(b){b.addEventListener("click",function(){var f=b.getAttribute("data-f"),i=state.tags.indexOf(f);if(i<0)state.tags.push(f);else state.tags.splice(i,1);b.setAttribute("aria-pressed",String(i<0));apply();});});
  function clear(){state.tags=[];tab("all");document.querySelectorAll(".tp-fchip").forEach(function(b){b.setAttribute("aria-pressed","false");});setQ("");}
  document.getElementById("sp-clear").addEventListener("click",clear);
  document.getElementById("sp-empty-clear").addEventListener("click",clear);
  apply();
})();
</script>`;