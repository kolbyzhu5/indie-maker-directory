import { escapeMarkup as esc } from "../discover-ui.js";
import { TASK_INTENTS } from "../task-search.js";

function httpsUrl(value, field, id) {
  let url;
  try { url = new URL(value); } catch { throw new Error(`Affiliate ${id}: invalid ${field}`); }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error(`Affiliate ${id}: ${field} must be HTTPS without credentials`);
  }
  return url.href;
}

export function validateAffiliates(entries) {
  if (!Array.isArray(entries)) throw new Error("Affiliate configuration must be an array");
  const ids = new Set();
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || typeof entry.id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.id) || ids.has(entry.id)) {
      throw new Error("Affiliate IDs must be unique kebab-case strings");
    }
    ids.add(entry.id);
    if (typeof entry.enabled !== "boolean" || !["zh", "en"].includes(entry.locale)) throw new Error(`Affiliate ${entry.id}: invalid enabled or locale`);
    for (const key of ["name", "category", "description"]) {
      if (typeof entry[key] !== "string" || !entry[key].trim()) throw new Error(`Affiliate ${entry.id}: missing ${key}`);
    }
    if (entry.tasks != null && (!Array.isArray(entry.tasks) || new Set(entry.tasks).size !== entry.tasks.length || entry.tasks.some((task) => task === "other" || !TASK_INTENTS.includes(task)))) throw new Error(`Affiliate ${entry.id}: invalid tasks`);
    httpsUrl(entry.officialUrl, "officialUrl", entry.id);
    if (entry.affiliateUrl != null) httpsUrl(entry.affiliateUrl, "affiliateUrl", entry.id);
    if (entry.coverUrl != null) httpsUrl(entry.coverUrl, "coverUrl", entry.id);
  }
  return entries;
}

export function renderAffiliates(entries, locale) {
  const picks = entries.filter((entry) => entry.enabled && entry.locale === locale);
  if (!picks.length) return "";
  const en = locale === "en";
  const tx = en
    ? { title: "Featured picks", go: "Visit", prev: "Previous", next: "Next", pause: "Pause auto-scroll", play: "Start auto-scroll", slide: "of" }
    : { title: "精选专题", go: "去看看", prev: "上一组", next: "下一组", pause: "暂停自动轮播", play: "开始自动轮播", slide: "/" };

  const tones = ["tone-mint", "tone-blue", "tone-sand", "tone-rose", "tone-violet"];
  const card = (p, i) => {
    const url = p.affiliateUrl ? httpsUrl(p.affiliateUrl, "affiliateUrl", p.id) : httpsUrl(p.officialUrl, "officialUrl", p.id);
    // 与 .project 同构：16/9 图位 + 首字母色块兜底 + 文字主体；入口文案与目录卡「去看看 ↗」一致。
    // rel="sponsored" 保留：对用户不可见，只告诉搜索引擎这是推广链接，不传递权重。
    const tone = tones[[...p.id].reduce((n, c) => n + c.charCodeAt(0), 0) % tones.length];
    const shot = `<span class="sponsor-shot ${tone}" aria-hidden="true"><span class="shot-fallback">${esc([...p.name].slice(0, 2).join(""))}</span>${p.coverUrl ? `<img src="${esc(httpsUrl(p.coverUrl, "coverUrl", p.id))}" alt="" loading="lazy" decoding="async">` : ""}</span>`;
    return `<article class="sponsorlink" aria-roledescription="slide" aria-label="${i + 1} ${tx.slide} ${picks.length}" data-tasks="${(p.tasks || []).join(" ")}" data-commission="${Boolean(p.affiliateUrl)}">
        ${shot}<div class="sponsor-body"><span class="promotion-category">${esc(p.category)}</span><h3>${esc(p.name)}</h3><p>${esc(p.description)}</p>
        <a href="${esc(url)}" target="_blank" rel="${p.affiliateUrl ? "sponsored " : ""}noopener" aria-describedby="recommendationsTitle" data-umami-event="recommendation-click|${p.id}|${p.affiliateUrl ? "affiliate" : "official"}">${tx.go} <span aria-hidden="true">↗</span></a></div>
      </article>`;
  };
  const icon = (d) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  // 控件默认 hidden：没有 JS 时轨道仍可横向滑动 / 键盘 Tab 逐张到达，不会出现点了没反应的按钮。
  const controls = picks.length > 1 ? `<div class="featured-controls" hidden>
      <span class="featured-count" aria-hidden="true"></span>
      <button type="button" class="featured-btn featured-toggle" aria-label="${tx.pause}" data-pause-label="${tx.pause}" data-play-label="${tx.play}">${icon("M9 6v12M15 6v12")}${icon("M8 5.5v13l10.5-6.5z")}</button>
      <button type="button" class="featured-btn featured-prev" aria-label="${tx.prev}" aria-controls="featuredTrack">${icon("m15 6-6 6 6 6")}</button>
      <button type="button" class="featured-btn featured-next" aria-label="${tx.next}" aria-controls="featuredTrack">${icon("m9 6 6 6-6 6")}</button>
    </div>` : "";

  return `<section class="sponsor featured" id="recommendations" lang="${en ? "en" : "zh-CN"}" data-affiliate-locale="${locale}" aria-roledescription="carousel" aria-labelledby="recommendationsTitle">
    <div class="section-heading"><div><h2 id="recommendationsTitle">${tx.title}</h2></div>${controls}</div>
    <div class="featured-track" id="featuredTrack" aria-live="off">${picks.map(card).join("")}</div>
  </section>`;
}
