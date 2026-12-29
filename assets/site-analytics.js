(() => {
  const host = location.hostname;
  if (host !== "indiemaker.cn" && host !== "www.indiemaker.cn") return;
  // Keep this a regex literal so GitHub Pages won't rewrite it as an asset path.
  if (/^\/indie-maker-directory-/.test(location.pathname)) return;
  const script = document.createElement("script");
  script.defer = true;
  script.src = "https://cloud.umami.is/script.js";
  script.setAttribute("data-website-id", "6febe922-9c29-4dfc-a426-81d6d8bcdb69");
  document.head.appendChild(script);
})();
