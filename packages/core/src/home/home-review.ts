import type { MessageBlock } from "@rakazo/contracts";
import { isSecretAskBlock } from "../asks/ask-kind.js";

export type AskBlock = Extract<MessageBlock, { kind: "ask" }>;

/**
 * What a waiting card asks, in the shape Review draws. A `send` always carries who it goes to and
 * a `pay` its total as the page shows it; when either is unknown it stays null and the card says so.
 */
export type HomeReview =
  | {
      kind: "send";
      via: string;
      channel: "email" | "message" | "post";
      to: string | null;
      subject: string | null;
      body: string;
    }
  | {
      kind: "pay";
      /** The site paid, when known. */
      site: string | null;
      total: string | null;
      items: { name: string; amount: string }[];
      button: string | null;
    }
  /** A password, login or code: always answered on the chat's own secure card. */
  | { kind: "secret" }
  | { kind: "question"; text: string; detail: string | null };

export function homeReview(block: AskBlock): HomeReview {
  if (isSecretAskBlock(block)) return { kind: "secret" };
  if (block.outgoingDraft) {
    const { source, values } = block.outgoingDraft;
    return {
      kind: "send",
      via: source,
      channel: values.kind,
      to: values.kind === "post" ? null : values.to,
      subject: values.kind === "email" ? values.subject : null,
      body: values.body,
    };
  }
  if (block.receipt)
    return {
      kind: "pay",
      site: block.site ?? null,
      total: block.receipt.amount ?? block.receipt.total ?? null,
      items: block.receipt.items,
      button: block.receipt.button ?? null,
    };
  return { kind: "question", text: block.text, detail: block.detail ?? null };
}

export function pendingAsk(blocks: readonly MessageBlock[]): AskBlock | null {
  return (
    blocks.find(
      (block): block is AskBlock =>
        block.kind === "ask" && block.status !== "answered" && !block.expired && !block.dismissed,
    ) ?? null
  );
}
