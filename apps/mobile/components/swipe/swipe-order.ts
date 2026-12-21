import type { Bot } from "@rakazo/contracts";
import type { MobileMessage } from "../../lib/api/mobile-types";
import { blockText } from "../../lib/api/mobile-types";

/** Where a bot stands, as the swipe feed shows it. */
export type Mood = "needs_you" | "working" | "stopped" | "done";

/** The fields every inbox bot carries, in a Space or not. */
export type SwipeBot = Pick<
  Bot,
  "id" | "name" | "preview" | "color" | "threadStatus" | "updatedAt"
> &
  Partial<Pick<Bot, "threadId" | "archivedAt">>;

const MOOD_ORDER: Record<Mood, number> = { needs_you: 0, working: 1, stopped: 2, done: 3 };

export function botMood(bot: Pick<SwipeBot, "threadStatus">): Mood {
  switch (bot.threadStatus) {
    case "waiting_input":
    case "waiting_takeover":
      return "needs_you";
    case "queued":
    case "leased":
    case "running":
      return "working";
    case "failed":
    case "cancelled":
      return "stopped";
    default:
      return "done";
  }
}

/** Bots waiting on the person first, then those working, then the most recently active. */
export function swipeOrder<T extends SwipeBot>(bots: readonly T[]): T[] {
  return bots
    .filter((bot) => !bot.archivedAt)
    .sort(
      (a, b) =>
        MOOD_ORDER[botMood(a)] - MOOD_ORDER[botMood(b)] ||
        String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")),
    );
}

export type Latest = { asked?: string; answer?: string; steps: string[] };

/** The last thing the person asked, the bot's answer after it, and the steps it took since. */
export function latestExchange(messages: readonly MobileMessage[]): Latest {
  const lastUser = messages.map((message) => message.role).lastIndexOf("user");
  const after = lastUser >= 0 ? messages.slice(lastUser + 1) : messages;
  const replies = after.filter((message) => message.role === "bot");
  const steps = replies.flatMap((message) =>
    message.blocks.flatMap((block) =>
      block.kind === "steps"
        ? block.steps.map((step) => (step.count > 1 ? `${step.label} ×${step.count}` : step.label))
        : [],
    ),
  );
  const asked = lastUser >= 0 ? messages[lastUser] : undefined;
  // The answer is what the bot wrote; its steps already have their own sheet.
  const answers = replies
    .map((message) => blockText({ ...message, blocks: message.blocks.filter(notSteps) }).trim())
    .filter(Boolean);
  return {
    ...(asked ? { asked: blockText(asked).trim() || undefined } : {}),
    ...(answers.length ? { answer: answers[answers.length - 1] } : {}),
    steps,
  };
}

function notSteps(block: MobileMessage["blocks"][number]) {
  return block.kind !== "steps";
}
