import { botTabImage, listBotBrowsers, openBotTab } from "../computers/bot-browsers.js";
import type { RouterContext } from "./context.js";

/** The All browsers page: every bot's tabs, a small picture of one, and bringing one forward. */
export function botBrowserRoutes({ authed, deps }: RouterContext) {
  return {
    browsers: authed.computer.browsers.handler(({ context }) =>
      listBotBrowsers(deps, context.actor),
    ),
    browserTabImage: authed.computer.browserTabImage.handler(({ context, input }) =>
      botTabImage(deps, context.actor, input),
    ),
    openBrowserTab: authed.computer.openBrowserTab.handler(({ context, input }) =>
      openBotTab(deps, context.actor, input),
    ),
  };
}
