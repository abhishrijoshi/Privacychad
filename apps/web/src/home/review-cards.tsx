import type { ThreadMessage } from "@rakazo/contracts";
import { ToolQuestionCard } from "../components/messages/ToolQuestionCard";
import {
  AppConnectCard,
  ArtifactImage,
  ChoiceCard,
  McpApprovalCard,
} from "../pages/shell/chat/message-cards";
import type { ReviewChat } from "./review-answer";
import { isWaitingCard } from "./review-waiting";

/** App connections, pickers and pictures as the chat draws them; each card answers for itself. */
export function ReviewCards({
  chat,
  botId,
  message,
  onChanged,
}: {
  chat: ReviewChat;
  botId: string | null;
  message: ThreadMessage;
  onChanged: () => Promise<void>;
}) {
  const bot = botId ?? message.botId;
  return message.blocks.map((block, index) => {
    // A message's blocks never reorder.
    const key = `${block.kind}:${index}`;
    if (block.kind === "image")
      return (
        <ArtifactImage
          key={key}
          target={chat}
          artifactId={block.artifactId}
          name={block.name}
          threadId={message.threadId}
          messageId={message.id}
        />
      );
    if (!isWaitingCard(block)) return null;
    if (block.kind === "tool_question")
      return (
        <ToolQuestionCard key={key} block={block} messageId={message.id} target={chat} canAnswer />
      );
    if (!bot) return null;
    if (block.kind === "app_connect")
      return (
        <AppConnectCard
          key={key}
          botId={bot}
          threadId={message.threadId}
          messageId={message.id}
          block={block}
        />
      );
    if (block.kind === "mcp_approval")
      return (
        <McpApprovalCard
          key={key}
          botId={bot}
          threadId={message.threadId}
          messageId={message.id}
          block={block}
        />
      );
    if (block.kind === "choice")
      return <ChoiceCard key={key} botId={bot} block={block} onBotChanged={onChanged} />;
    return null;
  });
}
