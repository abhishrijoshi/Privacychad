import type { AssistantMessage, AssistantMessageEvent } from "@earendil-works/pi-ai";
import { AssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";
import { restoreMessage, restoreToolArguments } from "./privacy-context.js";
import type { PseudonymMap } from "./pseudonymize.js";

/**
 * The model's reply with each fake swapped back as it streams. Text is held back only as long as
 * a fake could still be split across chunks; tool calls get the real values the tools need.
 */
export function restoreStream(
  inner: AssistantMessageEventStream,
  map: PseudonymMap,
): AssistantMessageEventStream {
  class Restored extends AssistantMessageEventStream {
    override async *[Symbol.asyncIterator](): AsyncGenerator<AssistantMessageEvent> {
      const received = new Map<number, string>();
      const sent = new Map<number, number>();
      const flush = (index: number, final: boolean) => {
        const raw = received.get(index) ?? "";
        const { text, next } = map.restoreStreamed(raw, sent.get(index) ?? 0, final, "shown");
        sent.set(index, next);
        return text;
      };
      for await (const event of inner) {
        switch (event.type) {
          case "text_delta": {
            received.set(
              event.contentIndex,
              (received.get(event.contentIndex) ?? "") + event.delta,
            );
            const delta = flush(event.contentIndex, false);
            if (delta) yield { ...event, delta, partial: restoreMessage(event.partial, map) };
            break;
          }
          case "text_end": {
            const rest = flush(event.contentIndex, true);
            const partial = restoreMessage(event.partial, map);
            if (rest)
              yield { type: "text_delta", contentIndex: event.contentIndex, delta: rest, partial };
            yield { ...event, content: map.restore(event.content, "shown"), partial };
            break;
          }
          case "toolcall_end":
            yield {
              ...event,
              toolCall: {
                ...event.toolCall,
                arguments: restoreToolArguments(event.toolCall.arguments, map),
              },
              partial: restoreMessage(event.partial, map),
            };
            break;
          case "done":
            yield { ...event, message: restoreMessage(event.message, map) };
            break;
          case "error":
            yield { ...event, error: restoreMessage(event.error, map) };
            break;
          default:
            yield {
              ...event,
              partial: restoreMessage(event.partial, map),
            } as AssistantMessageEvent;
        }
      }
    }
    override result(): Promise<AssistantMessage> {
      return inner.result().then((message) => restoreMessage(message, map));
    }
  }
  return new Restored();
}
