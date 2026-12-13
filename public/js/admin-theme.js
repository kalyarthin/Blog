(function () {
  try {
    var saved = localStorage.getItem("admin_console_theme_v1");
    var prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    var theme = saved === "dark" || saved === "light" ? saved : (prefersDark ? "dark" : "light");
    document.documentElement.setAttribute("data-admin-theme", theme);
    document.documentElement.setAttribute("data-bs-theme", theme);
  } catch (e) {}
})();
