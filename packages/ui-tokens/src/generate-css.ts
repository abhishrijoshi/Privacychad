import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderTokensCss, webDarkTokens, webLightTokens } from "./index.js";
import { renderThemesCss } from "./themes.js";

writeFileSync(fileURLToPath(new URL("./tokens.css", import.meta.url)), renderTokensCss());
writeFileSync(
  fileURLToPath(new URL("./themes.css", import.meta.url)),
  renderThemesCss({ dark: webDarkTokens, light: webLightTokens }),
);
