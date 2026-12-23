import path from "node:path";
import type { AdapterContext, BrowserLookCommand, PageBrowserResult } from "@rakazo/adapter-kit";
import {
  anotherPersonHoldsControl,
  memberComputerFor,
  sandboxKindCapabilities,
  toComputerRef,
  unwrapObjectAgentHomeStore,
} from "@rakazo/adapters";
import type { Actor, BotBrowser } from "@rakazo/contracts";
import { BotBrowserSchema } from "@rakazo/contracts";
import { deadlineSignal, withAbort } from "@rakazo/core";
import { browserProfilePathForScreen } from "@rakazo/core/node/desktop-runtime";
import type { Computer } from "@rakazo/db";
import { isSpaceOwner, visibleBotWhere } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import * as z from "zod";
import type { RouterDeps } from "../router.js";
import { computerContext } from "../routes/shared.js";
import { getComputerBot } from "./computer-control.js";
import { resolveComputerWork } from "./computer-status.js";

/** A person waits on this, and a browser that is only busy lists the tabs its bot last left. */
const LOOK_TIMEOUT_MS = 10_000;
/** The page browser keeps a closed browser's tabs here, inside its profile (see rakazo-page-browser). */
const LAST_TABS_FILE = "rakazo-last-tabs.json";
const LAST_TABS_MAX_BYTES = 64 * 1024;
const TAB_IMAGE_MAX_CHARS = 256 * 1024;

type LookDeps = Pick<RouterDeps, "prisma" | "sandbox" | "home">;

const tabSchema = BotBrowserSchema.shape.tabs.element;
const listedSchema = z.array(
  z.object({
    open: z.boolean(),
    unread: z.boolean().optional(),
    tabs: z.array(tabSchema.partial({ id: true })).max(40),
  }),
);
const lastTabsSchema = z.object({ tabs: z.array(tabSchema.omit({ id: true })).max(40) });

/** Only what the caller can already open: computers on a person's own machine have no bot browsers. */
function hasBotBrowsers(computer: Computer): boolean {
  const { runsOnUserMachine, unavailable } = sandboxKindCapabilities(computer.kind);
  return !runsOnUserMachine && !unavailable;
}

/** Null for a computer that is asleep, whose browsers are closed. */
type Look = { result: PageBrowserResult } | { unread: NonNullable<BotBrowser["unread"]> } | null;

/**
 * Asks a computer that is already running. It keeps no record of the look, so a computer still goes
 * to sleep on time, and it never logs a failure's message: the text could be a page's.
 */
async function look(
  deps: LookDeps,
  computer: Computer,
  request: BrowserLookCommand,
  context: AdapterContext,
): Promise<Look> {
  if (computer.state !== "running" || !computer.providerRef || computer.maintenanceId) return null;
  if (!deps.sandbox.pageBrowser) return { unread: "busy" };
  const signal = deadlineSignal(LOOK_TIMEOUT_MS, context.signal);
  const bounded = { ...context, signal };
  const ref = toComputerRef(computer);
  try {
    // A provider that bills by the minute may resume a paused computer when a command reaches it.
    if (
      deps.sandbox.billsWhileRunning?.(computer) &&
      !(await withAbort(deps.sandbox.isRunning?.(ref, bounded) ?? Promise.resolve(false), signal))
    )
      return null;
    const result = await withAbort(deps.sandbox.pageBrowser(ref, request, bounded), signal);
    if (result.ok) return { result };
    if (result.reason === "asleep") return null;
    // A tab or a page that is gone is an answer, not a fault.
    if (result.reason !== "gone" && result.reason !== "not_drawn")
      getLogger().warn("computer.browser_look_failed", {
        "computer.id": computer.id,
        command: request.command,
        reason:
          result.reason === "old_image" || result.reason === "out_of_memory"
            ? result.reason
            : "refused",
      });
    return { unread: result.reason === "old_image" ? "old_computer" : "busy" };
  } catch (error) {
    context.signal.throwIfAborted();
    getLogger().warn("computer.browser_look_failed", {
      "computer.id": computer.id,
      command: request.command,
      reason: error instanceof Error ? error.name : "unknown",
    });
    return { unread: "busy" };
  }
}

/** A page of thumbnails asks for many at once, and each draws a page: a computer draws a few at a time. */
const DRAWN_AT_ONCE = 3;
const DRAWS_WAITING_MAX = 60;
const draws = new Map<string, { running: number; waiting: Array<() => void> }>();

async function inTurn<T>(computerId: string, draw: () => Promise<T>): Promise<T | null> {
  const queue = draws.get(computerId) ?? { running: 0, waiting: [] };
  draws.set(computerId, queue);
  if (queue.running >= DRAWN_AT_ONCE) {
    if (queue.waiting.length >= DRAWS_WAITING_MAX) return null;
    // The draw that ends hands over its place, so the count stays as it is.
    await new Promise<void>((resolve) => queue.waiting.push(resolve));
  } else queue.running += 1;
  try {
    return await draw();
  } finally {
    const next = queue.waiting.shift();
    if (next) next();
    else {
      queue.running -= 1;
      if (queue.running === 0) draws.delete(computerId);
    }
  }
}

/** The tabs a bot last left open, read from its profile in the saved home. */
async function lastTabs(
  deps: LookDeps,
  computer: Computer,
  botId: string,
  context: AdapterContext,
): Promise<BotBrowser["tabs"]> {
  // A home in object storage would be downloaded whole to read one small file.
  if (unwrapObjectAgentHomeStore(deps.home)) return [];
  const profile = path.posix.basename(browserProfilePathForScreen(botId));
  try {
    const saved = await deps.home.readFile(
      computer.homeKey,
      `.browser-profiles/${profile}/${LAST_TABS_FILE}`,
      context,
      { maxBytes: LAST_TABS_MAX_BYTES },
    );
    return lastTabsSchema.parse(JSON.parse(saved)).tabs.map((tab) => ({ id: null, ...tab }));
  } catch {
    // Most bots have none: no browser yet, or one that Disposable browser emptied.
    return [];
  }
}

async function visibleBotComputers(deps: LookDeps, actor: Actor) {
  const bots = await deps.prisma.bot.findMany({
    where: {
      spaceId: actor.spaceId,
      archivedAt: null,
      AND: [visibleBotWhere(actor.userId, await isSpaceOwner(deps.prisma, actor))],
    },
    select: { id: true, spaceId: true, conversationMode: true, computer: true },
    orderBy: [{ pinned: "desc" }, { position: "asc" }, { createdAt: "asc" }],
  });
  const own = await Promise.all(
    bots.map(async (bot) => {
      if (!bot.computer || !hasBotBrowsers(bot.computer)) return null;
      // On a private bot this is the caller's own computer, never the bot's or another member's.
      const { computer } = await memberComputerFor(deps.prisma, bot, actor.userId);
      return computer ? { botId: bot.id, computer } : null;
    }),
  );
  return own.filter((bot) => bot !== null);
}

export async function listBotBrowsers(deps: LookDeps, actor: Actor): Promise<BotBrowser[]> {
  const bots = await visibleBotComputers(deps, actor);
  const byComputer = new Map<string, typeof bots>();
  for (const bot of bots) {
    const group = byComputer.get(bot.computer.id);
    if (group) group.push(bot);
    else byComputer.set(bot.computer.id, [bot]);
  }
  const answers = await Promise.all(
    [...byComputer.values()].map(async (group) => {
      const { computer } = group[0]!;
      const context = computerContext(actor, computer.homeKey, "browsers");
      const seen = await look(
        deps,
        computer,
        { command: "tabs", screens: group.map((bot) => bot.botId) },
        context,
      );
      const listed = listedSchema.safeParse(seen && "result" in seen ? seen.result.browsers : null);
      return Promise.all(
        group.map(async ({ botId }, index): Promise<BotBrowser> => {
          const answer = listed.success ? listed.data[index] : undefined;
          if (!answer)
            return {
              botId,
              open: false,
              ...(seen ? { unread: "unread" in seen ? seen.unread : "busy" } : {}),
              tabs: await lastTabs(deps, computer, botId, context),
            };
          return {
            botId,
            open: answer.open,
            ...(answer.unread ? { unread: "busy" } : {}),
            tabs: answer.tabs.map((tab) => ({ ...tab, id: answer.open ? (tab.id ?? null) : null })),
          };
        }),
      );
    }),
  );
  const byBot = new Map(answers.flat().map((browser) => [browser.botId, browser]));
  return bots.map((bot) => byBot.get(bot.botId)!);
}

export async function botTabImage(
  deps: LookDeps,
  actor: Actor,
  input: { botId: string; tabId: string },
): Promise<{ image: string | null }> {
  const { computer } = await getComputerBot(deps, actor, input.botId);
  if (!computer || !hasBotBrowsers(computer)) return { image: null };
  const seen = await inTurn(computer.id, () =>
    look(
      deps,
      computer,
      { command: "tab_image", screen: input.botId, tab: input.tabId },
      computerContext(actor, input.botId, "browser-tab-image"),
    ),
  );
  const image = z
    .string()
    .max(TAB_IMAGE_MAX_CHARS)
    // Every JPEG starts with these bytes.
    .regex(/^\/9j\/[A-Za-z0-9+/]+={0,2}$/)
    .safeParse(seen && "result" in seen ? seen.result.image : null);
  return { image: image.success ? `data:image/jpeg;base64,${image.data}` : null };
}

/**
 * A bot's page tools act on the tab in front, and so does the person driving the browser: switching it
 * under either would send a click to the wrong page. The person then sees the browser as it is.
 */
export async function openBotTab(
  deps: LookDeps,
  actor: Actor,
  input: { botId: string; tabId: string },
): Promise<{ opened: boolean }> {
  const bot = await getComputerBot(deps, actor, input.botId);
  const { computer } = bot;
  if (!computer || !hasBotBrowsers(computer)) return { opened: false };
  if (anotherPersonHoldsControl(computer, actor.userId)) return { opened: false };
  const work = await resolveComputerWork(deps.prisma, {
    computer,
    botId: bot.id,
    botName: bot.name,
  });
  if (work.busyBotName) return { opened: false };
  const seen = await look(
    deps,
    computer,
    { command: "tab_open", screen: input.botId, tab: input.tabId },
    computerContext(actor, input.botId, "browser-tab-open"),
  );
  return { opened: Boolean(seen && "result" in seen) };
}
