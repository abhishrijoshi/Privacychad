import type { AssistantMessageEvent, Context } from "@earendil-works/pi-ai";
import { AssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";

/** The share of the steps model's window a step may fill, leaving room for its output. */
const STEPS_WINDOW_SHARE = 0.7;

/** Tool steps the main model takes first. */
const MAIN_TOOL_STEPS = 2;
/** The same when the last step was on a page or screen, where one step is almost never the last. */
const MAIN_PAGE_STEPS = 1;
const PAGE_TOOLS = new Set([
  "browser_navigate",
  "browser_snapshot",
  "browser_act",
  "browser_run",
  "computer_observe",
  "computer_act",
]);

/** Whether this run, not its replayed history, already made enough tool steps to be a loop. */
function inToolLoop(context: Context): boolean {
  const last = context.messages.at(-1);
  const mainSteps =
    last?.role === "toolResult" && PAGE_TOOLS.has(last.toolName)
      ? MAIN_PAGE_STEPS
      : MAIN_TOOL_STEPS;
  let steps = 0;
  for (const message of context.messages)
    if (
      message.role === "assistant" &&
      !("rakazoHistory" in message) &&
      message.content.some((part) => part.type === "toolCall") &&
      ++steps >= mainSteps
    )
      return true;
  return false;
}

/**
 * Whether the steps model may take this call: one that continues a tool loop (the last message is
 * a tool result, and the run made at least two tool steps, or one on a page) and fits its window.
 * Many replies need one tool call: there the steps model would read the whole prompt uncached only
 * for its answer to be dropped, while the main model's prompt is still cached. The first call after
 * a user or steering message, and every call that may write the reply, stay with the main model.
 */
export function takesToolStep(
  context: Context,
  estimatedTokens: number,
  stepsContextWindow: number,
): boolean {
  return (
    context.messages.at(-1)?.role === "toolResult" &&
    inToolLoop(context) &&
    estimatedTokens <= stepsContextWindow * STEPS_WINDOW_SHARE
  );
}

/** Text the steps model may write before a tool call (a short "Let me check…") and still keep the step. */
const STEPS_TEXT_BEFORE_TOOL = 300;

/**
 * The steps model's call, held back until it finishes. One that calls tools is passed on as it
 * came; one that would answer, or fails, is dropped and the main model takes the call instead, so
 * the user only ever reads the main model's words.
 *
 * An answer is spotted as it starts, not when it ends: once the steps model has written more text
 * than a step needs without calling a tool, its call is stopped and the main model is asked at
 * once. The last step of every task would otherwise be paid for twice, the steps model's whole
 * answer and then the main model's.
 */
export function routedStepStream(
  steps: (handOver: AbortSignal) => AssistantMessageEventStream,
  main: () => AssistantMessageEventStream,
  runSignal: AbortSignal,
): AssistantMessageEventStream {
  const output = new AssistantMessageEventStream();
  void (async () => {
    const held: AssistantMessageEvent[] = [];
    const handOver = new AbortController();
    let callsTools = false;
    let calling = false;
    let written = 0;
    try {
      for await (const event of steps(handOver.signal)) {
        held.push(event);
        if (event.type.startsWith("toolcall")) calling = true;
        if (event.type === "text_delta" && !calling) {
          written += (event as { delta?: string }).delta?.length ?? 0;
          if (written > STEPS_TEXT_BEFORE_TOOL) {
            handOver.abort();
            break;
          }
        }
        if (event.type === "done")
          callsTools =
            event.reason === "toolUse" &&
            event.message.content.some((part) => part.type === "toolCall");
      }
    } catch {
      callsTools = false;
    }
    if (handOver.signal.aborted) callsTools = false;
    // A stopped run ends with how the steps model ended; the main model is not asked.
    const ended = held.some((event) => event.type === "done" || event.type === "error");
    const source = callsTools || (runSignal.aborted && ended) ? held : main();
    for await (const event of source) output.push(event);
    output.end();
  })();
  return output;
}
