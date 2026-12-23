// Runs before first paint, as a file because the app's CSP blocks inline scripts.
(() => {
  const saved = (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const root = document.documentElement;
  // The page colour of each theme, light then dark, for the browser's own bars.
  const pages = {
    default: ["#f7f6f3", "#1a1918"],
    green: ["#e8ece2", "#000000"],
    midnight: ["#f2f3f5", "#000000"],
    paper: ["#f3eee4", "#1c1915"],
    contrast: ["#ffffff", "#000000"],
    forest: ["#f4f2ec", "#151a14"],
  };
  // The same rules as ui-design.ts: the desktop app keeps the old design, and each design has its
  // own saved theme and light or dark choice.
  const desktop = typeof window === "object" && Boolean(window.rakazoDesktop);
  const home = !desktop && saved("rakazo.uiDesign") !== "classic";
  const suffix = home ? ".home" : "";
  const choice = saved(`rakazo.uiAppearance${suffix}`);
  const preference =
    choice === "system" || choice === "light" || choice === "dark"
      ? choice
      : choice === null && home
        ? "light"
        : "system";
  const systemLight =
    typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches;
  const theme = preference === "system" ? (systemLight ? "light" : "dark") : preference;
  const color = saved(`rakazo.uiColorTheme${suffix}`);
  const colorTheme = Object.keys(pages).includes(color) ? color : home ? "green" : "default";
  root.dataset.theme = theme;
  root.dataset.colorTheme = colorTheme;
  root.dataset.design = home ? "home" : "classic";
  root.dataset.glass = home && saved("rakazo.uiGlass") === "on" ? "on" : "off";
  root.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", pages[colorTheme][theme === "light" ? 0 : 1]);
  // macOS draws regular text at 420 (see --font-weight-normal); iPads report a Mac platform too.
  const nav = typeof navigator === "object" ? navigator : undefined;
  if (nav && /^Mac/.test(nav.platform || "") && !(nav.maxTouchPoints > 1)) {
    root.dataset.os = "mac";
  }
})();
