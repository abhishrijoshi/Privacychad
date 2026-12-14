import type { AssistantMessageEvent, Context } from "@earendil-works/pi-ai";
import { AssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";

/** The share of the steps model's window a step may fill, leaving room for its output. */
const STEPS_WINDOW_SHARE = 0.7;

/**
 * Whether the steps model may take this call: one that continues a tool loop (the last message is
 * a tool result) and fits its window. The first call after a user or steering message, and every
 * call that may write the reply, stay with the main model.
 */
export function takesToolStep(
  context: Context,
  estimatedTokens: number,
  stepsContextWindow: number,
): boolean {
  return (
    context.messages.at(-1)?.role === "toolResult" &&
    estimatedTokens <= stepsContextWindow * STEPS_WINDOW_SHARE
  );
}

/**
 * The steps model's call, held back until it finishes. One that calls tools is passed on as it
 * came; one that would answer, or fails, is dropped and the main model takes the call instead, so
 * the user only ever reads the main model's words.
 */
export function routedStepStream(
  steps: () => AssistantMessageEventStream,
  main: () => AssistantMessageEventStream,
  runSignal: AbortSignal,
): AssistantMessageEventStream {
  const output = new AssistantMessageEventStream();
  void (async () => {
    const held: AssistantMessageEvent[] = [];
    let callsTools = false;
    try {
      for await (const event of steps()) {
        held.push(event);
        if (event.type === "done")
          callsTools =
            event.reason === "toolUse" &&
            event.message.content.some((part) => part.type === "toolCall");
      }
    } catch {
      callsTools = false;
    }
    // A stopped run ends with how the steps model ended; the main model is not asked.
    const ended = held.some((event) => event.type === "done" || event.type === "error");
    const source = callsTools || (runSignal.aborted && ended) ? held : main();
    for await (const event of source) output.push(event);
    output.end();
  })();
  return output;
}
