import { useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { ThreadMessage } from "@rakazo/contracts";
import type { AskBlock, HomeTask } from "@rakazo/core";
import { homeReview, isPendingTakeoverComputer, pendingAsk } from "@rakazo/core";
import { BotAvatar, SectionHeading } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Suspense, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ComputerCard } from "../components/computers/ComputerCard";
import { ErrorBoundary, SectionLoadFailed } from "../components/ErrorBoundary";
import { ArtifactFileCard } from "../components/messages/ArtifactFileCard";
import { AskCard } from "../components/messages/AskCard";
import { Notice } from "../components/Notice";
import { botComputerPath } from "../lib/computers/open-browser";
import { lazyComponent } from "../lib/platform/preload-recovery";
import { useSpaceQueries } from "../lib/query/query";
import { useSpaceRpc } from "../lib/query/space-rpc";
import { errorText } from "../lib/query/user-error";
import type { ReviewChat } from "./review-answer";
import { chatPath, reviewChat, useAnswer, useOnce, waitingPage } from "./review-answer";
import { ReviewPay } from "./review-pay";
import { ReviewSend } from "./review-send";
import { ReviewTask } from "./review-task";
import { isWaitingCard } from "./review-waiting";
import "./parts.css";

const ReviewCards = lazyComponent(() =>
  import("./review-cards").then((module) => module.ReviewCards),
);

type Props = { task: HomeTask; onDone: () => void };

/** Drawn beside the list on Today and inside a dialog elsewhere; it brings no frame of its own. */
export function ReviewPanel({ task, onDone }: Props) {
  // Edits, a half-typed answer and the pressed button belong to one card and never to the next.
  return <Review key={`${task.key}:${task.waitingMessageId ?? ""}`} task={task} onDone={onDone} />;
}

function Review({ task, onDone }: Props) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const bot = useQuery(queries.bots.list.queryOptions()).data?.find(({ id }) => id === task.botId);
  const agentName = bot?.name ?? task.botName ?? t`Your agent`;
  const chat = reviewChat(task);
  const { title, waitingMessageId } = task;
  return (
    <section
      aria-label={title || t`${agentName} needs you`}
      className="hp-review flex min-h-full min-w-0 shrink-0 flex-col"
    >
      <header className="flex items-center gap-3">
        {bot ? (
          <span aria-hidden="true" className="shrink-0">
            <BotAvatar
              avatarSet={bot.avatarSet}
              color={bot.color}
              identity={bot.id}
              size={44}
              activity="idle"
            />
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="wrap-anywhere text-heading3 font-semibold">
            {waitingMessageId ? t`${agentName} is asking` : agentName}
          </p>
          {waitingMessageId && title ? (
            <p className="h-soft line-clamp-2 wrap-anywhere text-body-lg">
              {task.ticketId ? t`For your task, ${title}` : t`From your chat, ${title}`}
            </p>
          ) : null}
        </div>
        {chat ? (
          <Link
            to={chatPath(chat, waitingMessageId)}
            className="hp-link h-soft shrink-0 px-1 text-body-lg"
          >
            <MessageCircle size={18} aria-hidden="true" />
            {t`Open chat`}
          </Link>
        ) : null}
      </header>
      {waitingMessageId && chat ? (
        <WaitingCard
          task={task}
          chat={chat}
          messageId={waitingMessageId}
          agentName={agentName}
          onDone={onDone}
        />
      ) : task.ticketId ? (
        <ReviewTask task={task} ticketId={task.ticketId} agentName={agentName} onDone={onDone} />
      ) : (
        <Said title={title || t`${agentName} needs you`}>
          {t`${agentName} is waiting for you in the chat.`}
        </Said>
      )}
    </section>
  );
}

function Said({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <SectionHeading
        as="h2"
        className="mt-4 mb-2 wrap-anywhere text-heading1 font-semibold text-inherit"
        dir="auto"
      >
        {title}
      </SectionHeading>
      <p className="h-soft text-body-lg">{children}</p>
    </>
  );
}

function WaitingCard({
  task,
  chat,
  messageId,
  agentName,
  onDone,
}: {
  task: HomeTask;
  chat: ReviewChat;
  messageId: string;
  agentName: string;
  onDone: () => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const page = useQuery({
    ...queries.threads.messages.queryOptions({ input: waitingPage(chat, messageId) }),
    refetchOnWindowFocus: "always",
  });
  const { refetch } = page;
  // The list hears about the card first, as when it is answered on another device.
  const { updatedAt } = task;
  useEffect(() => {
    void refetch();
  }, [updatedAt, refetch]);
  const message = page.data?.messages.find(({ id }) => id === messageId);

  if (page.isPending)
    return (
      <div className="mt-5 grid gap-3" role="status" aria-label={t`Loading`}>
        <span className="hp-blank h-8 w-3/4" />
        <span className="hp-blank h-5 w-1/2" />
        <span className="hp-blank h-36" />
      </div>
    );
  if (!page.data)
    return (
      <div className="mt-5 grid justify-items-start gap-3">
        <Notice tone="error">{errorText(page.error, t`Could not load what it asked.`)}</Notice>
        <button
          type="button"
          className="hp-button text-body-lg"
          data-size="small"
          disabled={page.isFetching}
          onClick={() => void refetch()}
        >
          {t`Try again`}
        </button>
      </div>
    );

  const ask = message && pendingAsk(message.blocks);
  const takeover = message?.blocks.find(isPendingTakeoverComputer);
  const others = message?.blocks.some(isWaitingCard);
  if (!message || (!ask && !takeover && !others)) return <Settled message={message} />;

  const extras = (
    <Extras chat={chat} task={task} message={message} onChanged={async () => void refetch()} />
  );
  if (ask && !message.runId) return <Settled message={message} />;
  if (ask)
    return (
      <Ask chat={chat} message={message} block={ask} agentName={agentName} onDone={onDone}>
        {extras}
      </Ask>
    );
  return (
    <div className="mt-4 grid gap-3">
      {takeover?.kind === "computer" ? (
        <Takeover
          block={takeover}
          botId={task.botId ?? message.botId}
          runId={message.runId}
          onDone={onDone}
        />
      ) : null}
      {extras}
    </div>
  );
}

/** The card stopped waiting before the person got to it; say how it ended. */
function Settled({ message }: { message: ThreadMessage | undefined }) {
  const { t } = useLingui();
  const asks = message?.blocks.filter((block) => block.kind === "ask") ?? [];
  if (asks.some((block) => block.expired))
    return (
      <Said title={t`This request expired`}>
        {t`Nobody answered in time, so it was not done. Ask again in the chat if you still want it.`}
      </Said>
    );
  if (asks.some((block) => block.status === "answered"))
    return <Said title={t`Already answered`}>{t`There is nothing left for you to do here.`}</Said>;
  return (
    <Said
      title={t`No longer waiting`}
    >{t`This does not need you any more. The chat has the rest.`}</Said>
  );
}

function Ask({
  chat,
  message,
  block,
  agentName,
  onDone,
  children,
}: {
  chat: ReviewChat;
  message: ThreadMessage;
  block: AskBlock;
  agentName: string;
  onDone: () => void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const answer = useAnswer({ chat, message, block, onDone });
  const review = homeReview(block);
  if (review.kind === "send" && block.outgoingDraft)
    return (
      <ReviewSend block={block} draft={block.outgoingDraft} agentName={agentName} answer={answer}>
        {children}
      </ReviewSend>
    );
  if (review.kind === "pay" && block.receipt)
    return (
      <ReviewPay
        block={block}
        review={review}
        receipt={block.receipt}
        agentName={agentName}
        answer={answer}
      >
        {children}
      </ReviewPay>
    );
  if (review.kind === "secret")
    return (
      <>
        <SectionHeading
          as="h2"
          className="mt-4 mb-2 text-heading1 font-semibold text-inherit"
        >{t`Something private is needed`}</SectionHeading>
        <div className="wrap-anywhere text-body-lg">
          <ChatMarkdown>{block.text}</ChatMarkdown>
        </div>
        <p className="h-soft mt-3 flex items-start gap-2 text-body-lg">
          <ShieldCheck size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
          {t`Passwords and codes are only typed on the secure card in the chat.`}
        </p>
        <div className="mt-auto pt-6">
          <Link
            to={chatPath(chat, message.id)}
            className="hp-button w-full text-heading3"
            data-tone="strong"
          >
            {t`Open the secure card`}
          </Link>
        </div>
      </>
    );
  return (
    <div className="mt-4 grid gap-3">
      {children}
      <AskCard
        block={block}
        canAnswer
        canDismiss={false}
        inReview
        onAnswer={(text) => answer(text)}
        onDismiss={async () => undefined}
      />
    </div>
  );
}

function Takeover({
  block,
  botId,
  runId,
  onDone,
}: {
  block: Parameters<typeof ComputerCard>[0]["block"];
  botId: string | undefined;
  runId: string | undefined;
  onDone: () => void;
}) {
  const navigate = useNavigate();
  const rpc = useSpaceRpc();
  const once = useOnce(onDone);
  return (
    <ComputerCard
      block={block}
      botId={botId}
      runId={runId}
      canRelease={Boolean(runId)}
      onOpen={(id) => {
        if (id) void navigate(botComputerPath(id));
      }}
      onRelease={(id, run, reason) =>
        once(() => rpc.computer.release({ botId: id, runId: run, reason }))
      }
    />
  );
}

/** What the agent wrote and attached beside its question. */
function Extras({
  chat,
  task,
  message,
  onChanged,
}: {
  chat: ReviewChat;
  task: HomeTask;
  message: ThreadMessage;
  onChanged: () => Promise<void>;
}) {
  const { blocks } = message;
  const text = blocks.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("\n\n");
  const files = blocks.flatMap((block) => (block.kind === "file" ? [block] : []));
  const cards = blocks.some((block) => block.kind === "image" || isWaitingCard(block));
  if (!text.trim() && !files.length && !cards) return null;
  return (
    <div className="mt-3 grid min-w-0 gap-3 text-body-lg">
      {text.trim() ? (
        <div className="wrap-anywhere">
          <ChatMarkdown>{text}</ChatMarkdown>
        </div>
      ) : null}
      {files.map((file) => (
        <div key={file.artifactId} className="hp-line min-w-0 overflow-hidden rounded-2xl border">
          <ArtifactFileCard
            target={chat}
            artifactId={file.artifactId}
            name={file.name}
            mimeType={file.mimeType}
            size={file.size}
          />
        </div>
      ))}
      {cards ? (
        <ErrorBoundary fallback={<SectionLoadFailed />}>
          <Suspense fallback={<span className="hp-blank h-24" />}>
            <ReviewCards chat={chat} botId={task.botId} message={message} onChanged={onChanged} />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </div>
  );
}
