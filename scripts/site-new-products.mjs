const beijing = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", dateStyle: "short" });
const byName = new Intl.Collator("zh-CN", { numeric: true });

export function directoryDay(now = new Date()) {
  return beijing.format(now);
}

export function directoryRankDays(projects, slugMap, today = directoryDay()) {
  const base = new Date(`${today}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || !Number.isFinite(+base) || base.toISOString().slice(0, 10) !== today) {
    throw new Error("本站新品榜日期无效");
  }
  const days = Array.from({ length: 14 }, (_, offset) => {
    const date = new Date(base);
    date.setUTCDate(date.getUTCDate() - offset);
    return { date: date.toISOString().slice(0, 10), products: [] };
  });
  const byDay = new Map(days.map((day) => [day.date, day.products]));
  const ordered = [...projects].sort((a, b) => byName.compare(a.name, b.name) || a.id.localeCompare(b.id));
  for (const p of ordered) {
    const products = byDay.get(p.addedAt);
    const slug = slugMap.get(p.id);
    if (!products || !slug || p.status !== "online") continue;
    const tags = [...new Set(p.categories ?? [])];
    products.push({ name: p.name, summary: p.description ?? "", url: `/p/${slug}.html`, tags, ai: tags.includes("AI 工具") });
  }
  return days;
}
