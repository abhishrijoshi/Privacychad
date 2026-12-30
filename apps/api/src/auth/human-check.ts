import { randomBytes } from "node:crypto";
import type { HumanCheckProvider } from "@rakazo/adapter-kit";
import { TurnstileHumanCheck } from "@rakazo/adapters";
import { HUMAN_CHECK_PATH } from "@rakazo/contracts";
import type { Hono } from "hono";
import type { AppEnv } from "../env.js";

/** The configured human check, or none: sign-up then works as it did without one. */
export function configuredHumanCheck(
  env: Pick<AppEnv, "turnstile" | "webOrigin" | "authUrl">,
): HumanCheckProvider | undefined {
  if (!env.turnstile) return undefined;
  const hosts = [env.webOrigin, env.authUrl].map((url) => new URL(url).hostname);
  return new TurnstileHumanCheck(env.turnstile, [...new Set(hosts)]);
}

/**
 * The page that runs the check. It has its own policy, so the app's own stays as strict as it was,
 * and it hands the token only to this origin's app or to the phone app's web view.
 */
export function mountHumanCheck(app: Hono, provider: HumanCheckProvider | undefined) {
  if (!provider) return;
  app.get(HUMAN_CHECK_PATH, (c) => {
    const theme = c.req.query("theme") === "dark" ? "dark" : "light";
    const asked = c.req.query("locale") ?? "";
    const locale = /^[A-Za-z]{2,3}(-[A-Za-z]{2,4})?$/.test(asked) ? asked : "auto";
    const page = provider.page({ theme, locale });
    const nonce = randomBytes(16).toString("base64");
    const origins = page.origins.join(" ");
    return c.html(
      `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="${theme}">
<title>privacychad</title>
<style>html, body { margin: 0; background: transparent; }</style>
</head>
<body>
<div id="check"></div>
<script nonce="${nonce}">
const tell = (message) => {
  const value = { source: "human-check", ...message };
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(value));
  else if (window.parent !== window) window.parent.postMessage(value, window.location.origin);
};
const passed = (token) => tell({ state: "passed", token });
const failed = () => tell({ state: "failed" });
const show = () => tell({ state: "shown" });
const hide = () => tell({ state: "hidden" });
const script = document.createElement("script");
script.src = ${JSON.stringify(page.scriptUrl)};
script.onerror = failed;
script.onload = () => {
  try {
    ${page.setup}
  } catch {
    failed();
  }
};
document.head.append(script);
</script>
</body>
</html>`,
      200,
      {
        "cache-control": "no-store",
        "content-security-policy": [
          "default-src 'none'",
          `script-src 'nonce-${nonce}' ${origins}`,
          `frame-src ${origins}`,
          `connect-src ${origins}`,
          "style-src 'unsafe-inline'",
          "img-src data:",
          "base-uri 'none'",
          "form-action 'none'",
          "frame-ancestors 'self'",
        ].join("; "),
        "referrer-policy": "strict-origin-when-cross-origin",
        "x-content-type-options": "nosniff",
      },
    );
  });
}
