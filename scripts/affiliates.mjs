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

// 首屏只放一行（3 列），其余收进原生 details，不用轮播，也不需要 JS。
// 小屏单列时 3 张卡约占 0.7 屏，不会把「最近收录」推到两屏之外。
const VISIBLE_PICKS = 3;

export function renderAffiliates(entries, locale) {
  const picks = entries.filter((entry) => entry.enabled && entry.locale === locale);
  if (!picks.length) return "";
  const en = locale === "en";
  const hasAffiliate = picks.some((p) => p.affiliateUrl);
  const badge = en ? (hasAffiliate ? "Advertisement" : "Promoted picks") : (hasAffiliate ? "广告" : "推广专区");

  const tones = ["tone-mint", "tone-blue", "tone-sand", "tone-rose", "tone-violet"];
  const card = (p) => {
    const url = p.affiliateUrl ? httpsUrl(p.affiliateUrl, "affiliateUrl", p.id) : httpsUrl(p.officialUrl, "officialUrl", p.id);
    const label = en ? (p.affiliateUrl ? "Affiliate link" : "Visit site") : (p.affiliateUrl ? "联盟链接" : "访问官网");
    // 与 .project 同构：16/9 图位 + 首字母色块兜底 + 文字主体。
    // 联盟没给封面 / 图挂了时色块仍在，网格不会参差；图片一律懒加载。
    const tone = tones[[...p.id].reduce((n, c) => n + c.charCodeAt(0), 0) % tones.length];
    const shot = `<span class="sponsor-shot ${tone}" aria-hidden="true"><span class="shot-fallback">${esc([...p.name].slice(0, 2).join(""))}</span>${p.coverUrl ? `<img src="${esc(httpsUrl(p.coverUrl, "coverUrl", p.id))}" alt="" loading="lazy" decoding="async">` : ""}</span>`;
    return `<article class="sponsorlink" data-tasks="${(p.tasks || []).join(" ")}" data-commission="${Boolean(p.affiliateUrl)}">
        ${shot}<div class="sponsor-body"><span class="promotion-category">${esc(p.category)}</span><h3>${esc(p.name)}</h3><p>${esc(p.description)}</p>
        <a href="${esc(url)}" target="_blank" rel="${p.affiliateUrl ? "sponsored " : ""}noopener" aria-describedby="recommendationsTitle" data-umami-event="recommendation-click|${p.id}|${p.affiliateUrl ? "affiliate" : "official"}">${label} <span aria-hidden="true">↗</span></a></div>
      </article>`;
  };
  const grid = (list, cls = "sponsorlinks") => `<div class="${cls}">${list.map(card).join("")}</div>`;
  // 原生 details：键盘可达、无 JS、无自动动效；展开是读者主动行为，不算广告打扰。
  const more = picks.length > VISIBLE_PICKS ? `<details class="sponsor-more">
      <summary><span class="more-label">${en ? `Show all ${picks.length} picks` : `查看全部 ${picks.length} 个推荐`}</span><span class="less-label">${en ? "Show fewer" : "收起推荐"}</span><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
      ${grid(picks.slice(VISIBLE_PICKS), "sponsorlinks sponsorlinks-rest")}
    </details>` : "";

  return `<section class="sponsor" id="recommendations" lang="${en ? "en" : "zh-CN"}" data-affiliate-locale="${locale}" aria-labelledby="recommendationsTitle">
    <div class="section-heading"><div><h2 id="recommendationsTitle">${en ? "Featured picks" : "精选专题"}</h2></div><span class="ad-badge">${badge}</span></div>
    ${grid(picks.slice(0, VISIBLE_PICKS))}
    ${more}
  </section>`;
}
