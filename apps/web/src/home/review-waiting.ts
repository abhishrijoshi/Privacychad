import type { MessageBlock } from "@rakazo/contracts";

/** Whether a card the chat draws itself, other than a question, still waits in this message. */
export function isWaitingCard(block: MessageBlock): boolean {
  switch (block.kind) {
    case "app_connect":
    case "tool_question":
      return block.status === "pending";
    case "mcp_approval":
      // Blocks saved before the status field existed have none and count as pending.
      return (block.status ?? "pending") === "pending";
    case "choice":
      return !block.answerId;
    default:
      return false;
  }
}
