import type { AssistantMessage, Context, Message } from "@earendil-works/pi-ai";
import type { PiiKind } from "./pii-detect.js";
import type { PseudonymMap, RestoreScope } from "./pseudonymize.js";

function mapStrings(value: unknown, map: (text: string) => string): unknown {
  if (typeof value === "string") return map(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, map));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [key, mapStrings(nested, map)]),
    );
  }
  return value;
}

type Block = { type: string; text?: string; arguments?: Record<string, unknown> };

function mapBlocks<T extends Block>(
  blocks: readonly T[],
  text: (value: string) => string,
  args: (value: string) => string,
): T[] {
  return blocks.map((block) => {
    if (block.type === "text" && typeof block.text === "string") {
      return { ...block, text: text(block.text) };
    }
    if (block.type === "toolCall" && block.arguments) {
      return { ...block, arguments: mapStrings(block.arguments, args) as Record<string, unknown> };
    }
    // Thinking stays as sent: providers sign it, and it already holds only fakes.
    return block;
  });
}

/** What people wrote in `context`: the instructions and every user message, not tool results. */
export function authoredTexts(context: Context): string[] {
  const texts = context.systemPrompt ? [context.systemPrompt] : [];
  for (const message of context.messages) {
    if (message.role !== "user") continue;
    if (typeof message.content === "string") texts.push(message.content);
    else
      for (const block of message.content)
        if (block.type === "text" && typeof block.text === "string") texts.push(block.text);
  }
  return texts;
}

/**
 * A copy of `context` with personal details and secrets swapped for fakes. The agent keeps its
 * own messages untouched, so what it stores and shows keeps the real values.
 */
export function pseudonymizeContext(
  context: Context,
  map: PseudonymMap,
  counts: Map<PiiKind, number>,
  used?: Set<string>,
): Context {
  const swap = (text: string) => map.pseudonymize(text, counts, used);
  const messages = context.messages.map((message): Message => {
    if (typeof message.content === "string") {
      return { ...message, content: swap(message.content) } as Message;
    }
    return {
      ...message,
      content: mapBlocks(message.content as Block[], swap, swap),
    } as Message;
  });
  return {
    ...context,
    ...(context.systemPrompt === undefined ? {} : { systemPrompt: swap(context.systemPrompt) }),
    messages,
  };
}

/** A model reply with fakes swapped back: real details in text, and real secrets only in tool calls. */
export function restoreMessage(message: AssistantMessage, map: PseudonymMap): AssistantMessage {
  const restore = (scope: RestoreScope) => (text: string) => map.restore(text, scope);
  return {
    ...message,
    content: mapBlocks(
      message.content as Block[],
      restore("shown"),
      restore("tool"),
    ) as AssistantMessage["content"],
    ...(message.errorMessage ? { errorMessage: map.restore(message.errorMessage, "shown") } : {}),
  };
}

export function restoreToolArguments<T>(value: T, map: PseudonymMap): T {
  return mapStrings(value, (text) => map.restore(text, "tool")) as T;
}
