import type { Context, Message } from "@earendil-works/pi-ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EntityDetector } from "./pii-model.js";
import { privacyGuard } from "./privacy-guard.js";

const KEY = "ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
const BOOKING = `I'm Priya Sharma, phone 98765 43210, priya.sharma@example.org. Use token ${KEY}.`;
const user = (content: string, timestamp: number): Message => ({
  role: "user",
  content,
  timestamp,
});
const page = (text: string): Message =>
  ({
    role: "toolResult",
    toolCallId: "call-1",
    toolName: "browser_snapshot",
    content: [{ type: "text", text }],
    isError: false,
    timestamp: 3,
  }) as Message;

/** A detector that knows only the names it is given. */
const detector = (names: string[]): EntityDetector => ({
  find: async (texts) =>
    names
      .filter((name) => texts.some((text) => text.includes(name)))
      .map((value) => ({ kind: "name" as const, value })),
});

let runs = 0;
async function send(chatId: string | undefined, context: Context, names: string[] = []) {
  runs += 1;
  const guard = privacyGuard(`stand-ins-run-${runs}`, { secrets: [KEY], chatId }, detector(names));
  return guard!.context(context);
}
const texts = (context: Context) => JSON.stringify(context.messages);

beforeEach(() => {
  vi.stubEnv("PRIVACY_GUARD", "redact");
  vi.stubEnv("BETTER_AUTH_SECRET", "test-only-secret-not-real-0123456789abcdef");
});
afterEach(() => vi.unstubAllEnvs());

describe("stand-ins within a chat", () => {
  it("sends the same text in every run of a chat, whatever order details are met in", async () => {
    const first = await send("chat-a", { systemPrompt: "Help.", messages: [user(BOOKING, 1)] }, [
      "Priya Sharma",
    ]);
    // A later run meets another person and another number before the booking.
    const second = await send(
      "chat-a",
      {
        systemPrompt: "Help.",
        messages: [user("Rahul Verma called from 91234 56780.", 0), user(BOOKING, 1)],
      },
      ["Rahul Verma", "Priya Sharma"],
    );
    expect(second.messages[1]).toEqual(first.messages[0]);
    expect(texts(second)).not.toMatch(/Priya|Sharma|98765|43210|AbCdEfGh|Rahul|Verma|91234/);
  });

  it("gives another chat unrelated stand-ins", async () => {
    const context = { systemPrompt: "Help.", messages: [user(BOOKING, 1)] };
    const a = texts(await send("chat-a", context, ["Priya Sharma"]));
    const b = texts(await send("chat-b", context, ["Priya Sharma"]));
    const fakeKey = (text: string) => /ghp_FAKE\w+/.exec(text)?.[0];
    const fakePhone = (text: string) => /\d{5} \d{5}/.exec(text)?.[0];
    expect(fakeKey(a)).toBeDefined();
    expect(fakeKey(a)).not.toBe(fakeKey(b));
    expect(fakePhone(a)).not.toBe(fakePhone(b));
  });

  it("picks other stand-ins under another server secret", async () => {
    const context = { systemPrompt: "Help.", messages: [user(BOOKING, 1)] };
    const before = texts(await send("chat-a", context));
    vi.stubEnv("BETTER_AUTH_SECRET", "another-test-only-secret-0123456789abcdef");
    expect(texts(await send("chat-a", context))).not.toBe(before);
  });

  it("hides a name learned mid-run in the messages already sent", async () => {
    const guard = privacyGuard("run-learns", { chatId: "chat-a" }, detector(["Meera Iyer"]));
    const earlier = [page("Passenger: Meera Iyer, seat 12A")];
    const sent = await guard!.context({ systemPrompt: "Help.", messages: earlier });
    expect(texts(sent)).toContain("Meera Iyer");
    // The user then names her, so the detector learns the name.
    const next = await guard!.context({
      systemPrompt: "Help.",
      messages: [...earlier, user("Book for Meera Iyer too.", 4)],
    });
    expect(texts(next)).not.toContain("Meera");
  });
});
