import { useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/web";
import { TICKET_COMMENT_MAX_LENGTH } from "@rakazo/contracts";
import type { HomeTask } from "@rakazo/core";
import { newClientId } from "@rakazo/core";
import { Label, SectionHeading, Textarea, toast } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { Notice } from "../components/Notice";
import { formatRelativeTime } from "../lib/locale/relative-time";
import { useSave, useSpaceQueries } from "../lib/query/query";
import type { RpcClient } from "../lib/query/rpc";
import { errorText } from "../lib/query/user-error";
import { useOnce } from "./review-answer";

type Sent = { note: string; nonce: string; steps: number };

/** A finished or stuck task that asks for a look, with no card to answer. */
export function ReviewTask({
  task,
  ticketId,
  agentName,
  onDone,
}: {
  task: HomeTask;
  ticketId: string;
  agentName: string;
  onDone: () => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const ticketQuery = useQuery({
    ...queries.tickets.get.queryOptions({ input: { id: ticketId } }),
    refetchOnWindowFocus: "always",
  });
  const commentsQuery = useQuery({
    ...queries.tickets.comments.queryOptions({ input: { ticketId } }),
    refetchOnWindowFocus: "always",
  });
  const ticket = ticketQuery.data;
  const comments = commentsQuery.data ?? [];
  const once = useOnce(onDone);
  const noteId = useId();
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  // A retry goes on where the last try stopped, so the note is never left twice.
  const sent = useRef<Sent | null>(null);

  async function sendBack(text: string, rpc: RpcClient) {
    if (!ticket || !task.botId) return;
    if (sent.current?.note !== text) sent.current = { note: text, nonce: newClientId(), steps: 0 };
    const progress = sent.current;
    if (progress.steps < 1) {
      await rpc.tickets.comment({ ticketId, body: text });
      progress.steps = 1;
    }
    if (progress.steps < 2) {
      await rpc.tickets.update({ id: ticketId, status: "todo" });
      progress.steps = 2;
    }
    // A comment alone does not wake the agent; a message in its chat does.
    const { ref, title } = ticket;
    await rpc.threads.send({
      botId: task.botId,
      text: t`About ${ref}, “${title}”: ${text}`,
      clientNonce: progress.nonce,
    });
    toast.success(t`${agentName} has your note.`);
  }

  const act = useSave({
    save: (input: { back: string } | "done", rpc) =>
      once(async () => {
        if (input !== "done") return sendBack(input.back, rpc);
        await rpc.tickets.update({ id: ticketId, status: "done" });
        toast.success(t`Marked as done.`);
      }),
    closesScreen: true,
  });
  const text = note.trim();

  return (
    <>
      <SectionHeading
        as="h2"
        className="mt-4 wrap-anywhere text-heading1 font-semibold text-inherit"
        dir="auto"
      >
        {ticket?.title ?? task.title}
      </SectionHeading>
      {ticketQuery.error && !ticket ? (
        <Notice tone="error" className="mt-3">
          {errorText(ticketQuery.error, t`Could not load this task.`)}
        </Notice>
      ) : null}
      {ticket?.description ? (
        <div className="mt-3 wrap-anywhere text-body-lg">
          <ChatMarkdown>{ticket.description}</ChatMarkdown>
        </div>
      ) : null}
      {commentsQuery.isPending ? (
        <div className="mt-4 grid gap-2" aria-busy="true">
          <span className="hp-blank h-5 w-2/3" />
          <span className="hp-blank h-16" />
        </div>
      ) : commentsQuery.error && !commentsQuery.data ? (
        <Notice tone="error" className="mt-3">
          {errorText(commentsQuery.error, t`Could not load the notes.`)}
        </Notice>
      ) : comments.length ? (
        <section className="mt-5" aria-label={t`Notes`}>
          <ul className="grid gap-2.5">
            {comments.map((comment) => (
              <li key={comment.id} className="h-letter hp-letter px-4 py-3">
                <p className="h-soft flex flex-wrap gap-x-2 text-body">
                  <b className="font-semibold">{comment.authorName ?? t`Someone`}</b>
                  <time dateTime={comment.createdAt}>{formatRelativeTime(comment.createdAt)}</time>
                </p>
                <div className="mt-1 wrap-anywhere text-body-lg">
                  <ChatMarkdown>{comment.body}</ChatMarkdown>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className="mt-auto pt-6">
        {act.error ? (
          <Notice tone="error" className="mb-3">
            {errorText(act.error, t`That did not go through. Try again.`)}
          </Notice>
        ) : null}
        {writing ? (
          <>
            <Label htmlFor={noteId} className="mb-2 text-body-lg font-semibold text-inherit">
              {t`What should change?`}
            </Label>
            <Textarea
              id={noteId}
              autoFocus
              rows={3}
              dir="auto"
              maxLength={TICKET_COMMENT_MAX_LENGTH}
              value={note}
              disabled={act.pending}
              onChange={(event) => {
                act.reset();
                setNote(event.target.value);
              }}
              className="hp-field hp-page-field mb-3 border-transparent px-4 py-3 text-body-lg md:text-body-lg"
            />
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                className="hp-button flex-[1_1_9rem] text-heading3"
                disabled={act.pending}
                onClick={() => setWriting(false)}
              >
                {t`Cancel`}
              </button>
              <button
                type="button"
                className="hp-button flex-[1.3_1_9rem] text-heading3"
                data-tone="strong"
                disabled={act.pending || !text || !ticket}
                onClick={() => act.run({ back: text })}
              >
                {act.pending ? t`Sending…` : t`Send it back`}
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap gap-2.5">
            {task.botId ? (
              <button
                type="button"
                className="hp-button flex-[1_1_9rem] text-heading3"
                disabled={act.pending}
                onClick={() => setWriting(true)}
              >
                {t`Send it back`}
              </button>
            ) : null}
            <button
              type="button"
              className="hp-button flex-[1.3_1_9rem] text-heading3"
              data-tone="strong"
              disabled={act.pending}
              onClick={() => act.run("done")}
            >
              {act.pending ? t`Saving…` : t`Mark as done`}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
