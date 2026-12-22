import type { BotBrowser, SpaceBot } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import { captureApiRequestContext, rpc } from "../api/api";
import type { MobileBot } from "../api/mobile-types";

type BrowserBot = MobileBot | SpaceBot;
export type AgentBrowser = { spaceId: string; bot: BrowserBot; browser: BotBrowser };

/**
 * The browsers of every bot in these Spaces, in the inbox's order. Each Space is asked by itself,
 * because the server only ever answers for the Space a request names; one that fails is left out.
 */
export async function loadSpaceBrowsers(
  spaces: readonly { id: string; bots: readonly BrowserBot[] }[],
  signal?: AbortSignal,
): Promise<AgentBrowser[]> {
  const context = await captureApiRequestContext();
  const answers = await Promise.allSettled(
    spaces
      .filter((space) => space.bots.length > 0)
      .map(async (space) => {
        const browsers = await rpc("computer/browsers", undefined, {
          signal,
          skipSpaceAuthRecovery: true,
          requestContext: {
            ...context,
            headers: { ...context.headers, "x-rakazo-space-id": space.id },
          },
        });
        const bots = new Map(space.bots.map((bot) => [bot.id, bot]));
        return browsers.flatMap((browser) => {
          const bot = bots.get(browser.botId);
          return bot ? [{ spaceId: space.id, bot, browser }] : [];
        });
      }),
  );
  const failed = answers.find((answer) => answer.status === "rejected");
  if (failed && answers.every((answer) => answer.status === "rejected")) throw failed.reason;
  return answers.flatMap((answer) => (answer.status === "fulfilled" ? answer.value : []));
}

/** The same for a screen of its own, which has no inbox to take the bots from. */
export async function loadAllBrowsers(organizationId?: string): Promise<AgentBrowser[]> {
  const { spaces } = await rpc("spaces/list", { inbox: true });
  return loadSpaceBrowsers(
    organizationId
      ? spaces.filter(
          (space) => (space.inboxOrganizationId ?? space.inboxOrganization?.id) === organizationId,
        )
      : spaces,
  );
}

/** Puts an open tab in front; a bot at work keeps the one it is on. The Space must be selected. */
export async function bringTabForward(botId: string, tabId: string): Promise<void> {
  await bestEffort(
    "open a tab from All browsers",
    rpc("computer/openBrowserTab", { botId, tabId }),
  );
}
