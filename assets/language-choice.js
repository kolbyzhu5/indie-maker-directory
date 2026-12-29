// Record an explicit language choice before following the original link.
document.addEventListener("click", (event) => {
  const link = event.target.closest?.("a.detail-lang");
  if (!link) return;
  try {
    localStorage.setItem("imd.locale", link.getAttribute("hreflang") === "zh-CN" ? "zh" : "en");
  } catch {}
});
