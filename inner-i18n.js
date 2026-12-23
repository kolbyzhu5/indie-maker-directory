  import { t, setLocale, getCurrentLocale, getSavedLocale, browserLocale, detectLocaleByIP, categoryName } from "/i18n.js";
  const saved = getSavedLocale();
  // 404 兜底页由 EdgeOne / GitHub Pages 全站共用一份，不能靠 localStorage 或 IP 猜语言。
  // 英文路径下按请求路径强制英文，兼容境外镜像的项目子路径 /indie-maker-directory/en/...。
  const en404 = /(?:^|\/)en(?:\/|$)/.test(location.pathname) && !!document.querySelector(".nf-hero");
  setLocale(en404 ? "en" : (saved || browserLocale()));
  // 页面级英文跳转：body[data-en-redirect="/en/..."] 存在且当前为英文时整页跳转
  //（目前仅 about 页使用 → /en/about.html；英文版是英文原创内容，比 JS 逐段替换更完整）
  const enRedirect = document.body ? document.body.dataset.enRedirect : null;
  const redirectEnglish = () => {
    if (getCurrentLocale() !== "en") return;
    const altEn = document.querySelector('link[rel="alternate"][hreflang="en"]');
    if (altEn) {
      const target = new URL(altEn.getAttribute("href"), location.href);
      // 英文页自身的 hreflang="en" 是自引用，必须排除，否则会无限重载。
      if (target.pathname !== location.pathname) { location.replace(target.pathname + target.search + location.hash); return; }
    }
    if (enRedirect) location.replace(enRedirect);
  };
  redirectEnglish();
  // 手动点语言胶囊 = 明确选择，写进 localStorage，压过下一页的自动英文跳转，
  // 否则「英文页 → 点中文 → 中文页又自动弹回英文」会来回打转。
  // 脚本在 <head> 里执行，body 还没解析，必须用 document 上的事件委托。
  document.addEventListener("click", (ev) => {
    const a = ev.target.closest?.("a.detail-lang");
    if (!a) return;
    try { localStorage.setItem("imd.locale", a.getAttribute("hreflang") === "zh-CN" ? "zh" : "en"); } catch {}
  });
  const applyInnerI18n = () => {
    const zh = getCurrentLocale() === "zh";
    document.documentElement.lang = zh ? "zh-CN" : "en";
    if (zh) return;
    const EN_HREFS = { "/c/": "/en/c/", "/best/": "/en/best/", "/topic/pdf.html": "/en/topic/pdf.html", "/weekly.html": "/en/weekly.html", "/submit.html": "/submit.html?lang=en" };
    document.querySelectorAll(".site-header a[href]").forEach((a) => {
      const u = a.getAttribute("href").split("?")[0];
      if (EN_HREFS[u]) a.setAttribute("href", EN_HREFS[u]);
    });
    // 英文路径的 404：同一份 HTML 也要给出英文元信息、英文语言胶囊和英文站内入口，
    // 否则 /en/p/no-such.html 会落到「页面走丢了」中文页（QA BUG-005）。
    if (en404) {
      document.title = "Page not found | Indie Maker";
      document.querySelector('meta[name="description"]')?.setAttribute("content", "This URL doesn't exist — the product may have been removed. Here are a few ways to keep browsing.");
      document.querySelector('meta[property="og:title"]')?.setAttribute("content", "Page not found");
      document.querySelector('meta[property="og:locale"]')?.setAttribute("content", "en_US");
      const pill = document.querySelector("a.detail-lang");
      if (pill) { pill.setAttribute("href", "/?lang=zh"); pill.setAttribute("hreflang", "zh-CN"); pill.setAttribute("lang", "zh-CN"); pill.textContent = "中文"; }
      const enLink = (href) => {
        if (href.startsWith("/en/") || href.startsWith("/github/") || href.startsWith("/api/")) return href;
        if (href === "/" || href.startsWith("/#")) return "/en/";
        if (href.startsWith("/c/") || href.startsWith("/p/") || href.startsWith("/topic/") || href.startsWith("/best/")) return "/en" + href;
        if (/^\/best-[a-z0-9-]+\\.html/.test(href)) return "/en" + href;
        if (["/weekly.html", "/local-first.html", "/indie-report.html", "/about.html"].includes(href)) return "/en" + href;
        if (href === "/submit.html") return "/submit.html?lang=en";
        return href;
      };
      document.querySelectorAll('a[href^="/"]').forEach((a) => a.setAttribute("href", enLink(a.getAttribute("href"))));
    }
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      const argAttr = el.getAttribute("data-i18n-arg");
      const val = argAttr ? t(key, ...argAttr.split("|")) : t(key);
      if (val !== undefined && val !== null && val !== key) el.textContent = val;
    });
    document.querySelectorAll("[data-i18n-cat]").forEach((el) => {
      el.textContent = categoryName(el.getAttribute("data-i18n-cat"));
    });
  };
  applyInnerI18n();
  if (!saved && !en404) {
    detectLocaleByIP().then((loc) => {
      if (loc && loc !== getCurrentLocale()) { setLocale(loc); applyInnerI18n(); redirectEnglish(); }
    }).catch(() => {});
  }
