import type { AssistantMessage, AssistantMessageEvent, Context } from "@earendil-works/pi-ai";
import { AssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";
import { describe, expect, it, vi } from "vitest";
import { routedStepStream, takesToolStep } from "./pi-step-router.js";

const usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};
function reply(model: string, content: AssistantMessage["content"]): AssistantMessage {
  return {
    role: "assistant",
    content,
    api: "anthropic-messages",
    provider: "anthropic",
    model,
    usage,
    stopReason: content.some((part) => part.type === "toolCall") ? "toolUse" : "stop",
    timestamp: 0,
  };
}
function streamOf(events: AssistantMessageEvent[]) {
  const stream = new AssistantMessageEventStream();
  queueMicrotask(() => {
    for (const event of events) stream.push(event);
    stream.end();
  });
  return stream;
}
const toolStep = (model: string) => {
  const message = reply(model, [
    {
      type: "toolCall",
      id: "call-1",
      name: "web_fetch",
      arguments: { url: "https://example.com" },
    },
  ]);
  return streamOf([
    { type: "start", partial: message },
    { type: "done", reason: "toolUse", message },
  ]);
};
const answer = (model: string, text: string) => {
  const message = reply(model, [{ type: "text", text }]);
  return streamOf([
    { type: "start", partial: message },
    { type: "text_start", contentIndex: 0, partial: message },
    { type: "text_delta", contentIndex: 0, delta: text, partial: message },
    { type: "done", reason: "stop", message },
  ]);
};
async function finished(stream: AssistantMessageEventStream) {
  const events: AssistantMessageEvent[] = [];
  for await (const event of stream) events.push(event);
  return { events, message: await stream.result() };
}

describe("takesToolStep", () => {
  const toolResult: Context["messages"][number] = {
    role: "toolResult",
    toolCallId: "call-1",
    toolName: "web_fetch",
    content: [{ type: "text", text: "page" }],
    isError: false,
    timestamp: 0,
  };
  const user: Context["messages"][number] = { role: "user", content: "hi", timestamp: 0 };

  const call = {
    role: "assistant",
    content: [{ type: "toolCall", id: "call-1", name: "web_fetch", arguments: {} }],
  } as unknown as Context["messages"][number];
  const loop = [user, call, toolResult, call, toolResult];

  it("takes a call that continues a tool loop and fits the steps model", () => {
    expect(takesToolStep({ messages: loop }, 1_000, 200_000)).toBe(true);
    // A message that arrives mid-run, such as a finished command, does not start the count again.
    expect(takesToolStep({ messages: [...loop, user, call, toolResult] }, 1_000, 200_000)).toBe(
      true,
    );
  });

  it("leaves the call after the first tool step to main, whatever earlier turns did", () => {
    expect(takesToolStep({ messages: [user, call, toolResult] }, 1_000, 200_000)).toBe(false);
    const earlier = [user, call, toolResult, call, toolResult].map((message) => ({
      ...message,
      rakazoHistory: true,
    })) as Context["messages"];
    expect(takesToolStep({ messages: [...earlier, user, call, toolResult] }, 1_000, 200_000)).toBe(
      false,
    );
  });

  it("takes over after the first step on a page, but never from earlier turns", () => {
    const page = { ...toolResult, toolName: "browser_navigate" };
    expect(takesToolStep({ messages: [user, call, page] }, 1_000, 200_000)).toBe(true);
    const earlier = [user, call, page].map((message) => ({
      ...message,
      rakazoHistory: true,
    })) as Context["messages"];
    expect(takesToolStep({ messages: earlier }, 1_000, 200_000)).toBe(false);
  });

  it("leaves the first call after a user or steering message, and an oversized one, to main", () => {
    expect(takesToolStep({ messages: [user] }, 1_000, 200_000)).toBe(false);
    expect(takesToolStep({ messages: [...loop, user] }, 1_000, 200_000)).toBe(false);
    expect(takesToolStep({ messages: loop }, 150_000, 200_000)).toBe(false);
  });
});

describe("routedStepStream", () => {
  const live = new AbortController().signal;

  it("passes on a steps call that calls tools, without asking the main model", async () => {
    const main = vi.fn(() => answer("main", "unused"));
    const { message } = await finished(routedStepStream(() => toolStep("fast"), main, live));
    expect(message.model).toBe("fast");
    expect(message.content[0]).toMatchObject({ type: "toolCall", name: "web_fetch" });
    expect(main).not.toHaveBeenCalled();
  });

  it("hands a steps call that would answer to the main model, showing none of its text", async () => {
    const { events, message } = await finished(
      routedStepStream(
        () => answer("fast", "fast words"),
        () => answer("main", "main words"),
        live,
      ),
    );
    expect(message).toMatchObject({ model: "main", content: [{ text: "main words" }] });
    expect(JSON.stringify(events)).not.toContain("fast words");
  });

  it("hands a failed steps call to the main model", async () => {
    const failed = reply("fast", []);
    const { message } = await finished(
      routedStepStream(
        () => streamOf([{ type: "error", reason: "error", error: failed }]),
        () => toolStep("main"),
        live,
      ),
    );
    expect(message.model).toBe("main");
    const thrown = await finished(
      routedStepStream(
        () => {
          throw new Error("no key");
        },
        () => toolStep("main"),
        live,
      ),
    );
    expect(thrown.message.model).toBe("main");
  });

  it("ends a stopped run with the steps model's end, without asking the main model", async () => {
    const stop = new AbortController();
    stop.abort();
    const main = vi.fn(() => answer("main", "unused"));
    const aborted = { ...reply("fast", []), stopReason: "aborted" as const };
    const { message } = await finished(
      routedStepStream(
        () => streamOf([{ type: "error", reason: "aborted", error: aborted }]),
        main,
        stop.signal,
      ),
    );
    expect(message.stopReason).toBe("aborted");
    expect(main).not.toHaveBeenCalled();
  });

  it("stops the steps model once it starts answering and asks the main model at once", async () => {
    let handOver: AbortSignal | undefined;
    const main = vi.fn(() => answer("main", "The answer"));
    const { message } = await finished(
      routedStepStream(
        (signal) => {
          handOver = signal;
          return answer("fast", "x".repeat(400));
        },
        main,
        new AbortController().signal,
      ),
    );
    expect(handOver?.aborted).toBe(true);
    expect(main).toHaveBeenCalledOnce();
    expect(message.model).toBe("main");
  });

  it("keeps a step that writes a short line before its tool call", async () => {
    const message = reply("fast", [
      { type: "text", text: "Checking." },
      {
        type: "toolCall",
        id: "call-1",
        name: "web_fetch",
        arguments: { url: "https://example.com" },
      },
    ]);
    const main = vi.fn(() => answer("main", "unused"));
    const result = await finished(
      routedStepStream(
        () =>
          streamOf([
            { type: "start", partial: message },
            { type: "text_delta", contentIndex: 0, delta: "Checking.", partial: message },
            { type: "done", reason: "toolUse", message },
          ]),
        main,
        new AbortController().signal,
      ),
    );
    expect(main).not.toHaveBeenCalled();
    expect(result.message.model).toBe("fast");
  });
});
