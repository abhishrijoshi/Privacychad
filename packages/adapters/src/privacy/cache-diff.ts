import { createHash } from "node:crypto";
import type { Context } from "@earendil-works/pi-ai";

/** PRIVACY_CACHE_DEBUG=true prints where each request first differs from the chat's last one. */
export function cacheDebug(source: NodeJS.ProcessEnv = process.env): boolean {
  const value = source.PRIVACY_CACHE_DEBUG?.trim().toLowerCase();
  if (!value || value === "false") return false;
  if (value === "true") return true;
  throw new Error(`PRIVACY_CACHE_DEBUG must be true or false, not "${value}"`);
}

const hash = (value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(value) ?? "")
    .digest("hex")
    .slice(0, 16);

/** One hash per cached part, in the order providers cache them: tools, system, then messages. */
function contextParts(context: Context): string[] {
  return [
    hash(context.tools ?? []),
    hash(context.systemPrompt ?? ""),
    ...context.messages.map((message) => hash(message)),
  ];
}

/** The first part that differs, or undefined when `next` only adds to the end of `previous`. */
export function firstChange(previous: string[], next: string[]): number | undefined {
  const shared = Math.min(previous.length, next.length);
  for (let index = 0; index < shared; index += 1) if (previous[index] !== next[index]) return index;
  return next.length < previous.length ? next.length : undefined;
}

export const partName = (index: number | undefined) =>
  index === undefined
    ? "none"
    : index === 0
      ? "tools"
      : index === 1
        ? "system"
        : `message ${index - 2}`;

const MAX_CHATS = 64;
const lastSent = new Map<string, { input: string[]; sent: string[] }>();

/**
 * Report, with no content, the first part of this request that differs from the chat's last
 * one, before and after the guard. A change only after it means the guard broke the cache.
 */
export function reportCacheChange(key: string, input: Context, sent: Context): void {
  const next = { input: contextParts(input), sent: contextParts(sent) };
  const previous = lastSent.get(key);
  lastSent.delete(key);
  lastSent.set(key, next);
  if (lastSent.size > MAX_CHATS) lastSent.delete(lastSent.keys().next().value!);
  if (!previous) return;
  const before = firstChange(previous.input, next.input);
  const after = firstChange(previous.sent, next.sent);
  if (after === undefined) return;
  const byGuard = before === undefined || before > after;
  process.stderr.write(
    `[privacy cache] ${hash(key).slice(0, 8)}: request changed at ${partName(after)} ` +
      `(of ${next.sent.length - 2} messages), caused by ` +
      `${byGuard ? `the privacy guard (before it: ${partName(before)})` : "the request itself"}\n`,
  );
}
