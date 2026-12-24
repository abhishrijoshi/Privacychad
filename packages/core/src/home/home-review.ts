import type { MessageBlock } from "@rakazo/contracts";
import { isSecretAskBlock } from "../asks/ask-kind.js";
import { CARD_TITLE_ESCAPED_CHARACTERS } from "../runs/action-approval.js";
import { emailApprovalContent } from "../runs/approval/settled-approval.js";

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
      /** Where `total` was read: the pay button itself, or the page's own total. */
      totalFrom: "button" | "page";
      /** The page's total, when the button names a different amount. */
      pageTotal: string | null;
      items: { name: string; amount: string }[];
      /** Order lines the card leaves out; `atLeast` when the page may list even more. */
      more: { count: number; atLeast: boolean } | null;
      button: string | null;
    }
  /** A password, login or code: always answered on the chat's own secure card. */
  | { kind: "secret" }
  | { kind: "question"; text: string; detail: string | null };

const ESCAPED = new RegExp(`\\\\(${CARD_TITLE_ESCAPED_CHARACTERS})`, "g");

/**
 * The site a payment card names. The server writes it only in the card's title, always last:
 * "Pay on shop.example?" or "Pay with Visa on shop.example?".
 */
function paidSite(title: string): string | null {
  return / on (\S+)\?$/.exec(title.replace(ESCAPED, "$1"))?.[1] ?? null;
}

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
  if (block.emailEnvelope) {
    const { to, cc } = block.emailEnvelope;
    const { subject, body } = emailApprovalContent(block.detail ?? "", true);
    return {
      kind: "send",
      via: "email",
      channel: "email",
      to: [...to, ...cc].join(", ") || null,
      subject,
      body,
    };
  }
  if (block.receipt) {
    const { amount, amountSource, total, items, more, button } = block.receipt;
    return {
      kind: "pay",
      site: block.site ?? paidSite(block.text),
      total: amount ?? total ?? null,
      totalFrom: amount ? amountSource : "page",
      pageTotal: amount && total && total !== amount ? total : null,
      items,
      more: more ?? null,
      button: button ?? null,
    };
  }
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

/** How a card that no longer waits ended, or null while it waits or when there is no card. */
export type AskOutcome = "approved" | "denied" | "answered" | "dismissed" | "expired";

export function askOutcome(blocks: readonly MessageBlock[]): AskOutcome | null {
  if (pendingAsk(blocks)) return null;
  const block = blocks.findLast((entry): entry is AskBlock => entry.kind === "ask");
  if (!block) return null;
  if (block.expired) return "expired";
  if (block.dismissed) return "dismissed";
  if (!block.approvalEffectId) return "answered";
  return block.answer === "deny" ? "denied" : "approved";
}
