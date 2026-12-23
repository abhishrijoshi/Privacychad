import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import type { HomeTask } from "@rakazo/core";
import { BotAvatar, defaultBotAvatarValue, SectionHeading } from "@rakazo/ui-web";
import { ArrowUp, ListTodo } from "lucide-react";
import type { ReactNode } from "react";
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { useAskSummary } from "./today-ask";

/** A day can finish dozens of small things; the rest waits behind one button. */
const LINES_SHOWN = 5;
/** Cards that say who a message goes to or what a payment comes to; Review has it for all. */
const ASKS_READ = 5;

type BotsById = ReadonlyMap<string, Bot>;

/** The chat a task lives in, at the card that waits when one does. */
function taskPath(task: HomeTask): string {
  const chat = task.groupId
    ? `/app/g/${encodeURIComponent(task.groupId)}`
    : task.botId
      ? `/app/${encodeURIComponent(task.botId)}`
      : null;
  if (!chat) return "/app/board";
  return task.waitingMessageId ? `${chat}?m=${encodeURIComponent(task.waitingMessageId)}` : chat;
}

function TaskFace({ task, bots, size }: { task: HomeTask; bots: BotsById; size: number }) {
  const bot = task.botId ? bots.get(task.botId) : undefined;
  return (
    <span aria-hidden="true" className="h-face shrink-0">
      {bot ? (
        <BotAvatar
          color={bot.color}
          avatarSet={bot.avatarSet}
          identity={bot.id}
          size={size}
          activity="idle"
        />
      ) : task.botId ? (
        <BotAvatar
          color={defaultBotAvatarValue("")}
          identity={task.botId}
          size={size}
          activity="idle"
        />
      ) : (
        <span
          className="h-quiet grid place-items-center rounded-full"
          style={{ width: size, height: size }}
        >
          <ListTodo size={size / 2} strokeWidth={1.9} />
        </span>
      )}
    </span>
  );
}

/** A task from a chat can wait with no words of its own; then its agent's name says it. */
function useTaskTitle() {
  const { t } = useLingui();
  return (task: HomeTask) => {
    const name = task.botName;
    return task.title || (name ? t`${name} needs your answer` : t`Something needs your answer`);
  };
}

function TaskTitle({ className, children }: { className: string; children: string }) {
  return (
    <SectionHeading
      as="h2"
      variant="heading"
      dir="auto"
      className={`font-semibold break-words text-inherit ${className}`}
    >
      {children}
    </SectionHeading>
  );
}

function UrgentMark({ task }: { task: HomeTask }) {
  if (task.priority !== "urgent") return null;
  return (
    <span className="flex shrink-0 items-center gap-1 text-body font-semibold">
      <ArrowUp size={15} strokeWidth={2.6} aria-hidden="true" />
      <Trans>Urgent</Trans>
    </span>
  );
}

/** Everything that waits for the person: the first one filled, the rest as plain cards. */
export function NeedsYouCards({
  tasks,
  bots,
  reviewingKey,
  onReview,
}: {
  tasks: readonly HomeTask[];
  bots: BotsById;
  /** The task whose review is open beside the list. */
  reviewingKey: string | null;
  onReview: (task: HomeTask) => void;
}) {
  const { t } = useLingui();
  return (
    <ul aria-label={t`Needs you`} className="grid gap-2.5">
      {tasks.map((task, index) => (
        <NeedsYouCard
          key={task.key}
          task={task}
          bots={bots}
          first={index === 0}
          detailed={index < ASKS_READ}
          reviewing={reviewingKey === task.key}
          onReview={() => onReview(task)}
        />
      ))}
    </ul>
  );
}

function NeedsYouCard({
  task,
  bots,
  first,
  detailed,
  reviewing,
  onReview,
}: {
  task: HomeTask;
  bots: BotsById;
  first: boolean;
  detailed: boolean;
  reviewing: boolean;
  onReview: () => void;
}) {
  const { t } = useLingui();
  const title = useTaskTitle()(task);
  const ask = useAskSummary(task, detailed);
  const amount = ask.amount ? (
    <span className="shrink-0 text-body-lg font-semibold tabular-nums" dir="auto">
      {ask.amount}
    </span>
  ) : null;
  const review = (
    <button
      type="button"
      onClick={onReview}
      aria-label={t`Review: ${title}`}
      aria-pressed={reviewing}
      className={`h-button text-body-lg font-semibold ${first ? "w-full" : "h-button-strong shrink-0"}`}
    >
      <Trans>Review</Trans>
    </button>
  );
  if (first)
    return (
      <li className="h-hero grid gap-1 px-4.5 pt-4 pb-4">
        <div className="flex min-w-0 items-center gap-2.5 pb-1">
          <TaskFace task={task} bots={bots} size={28} />
          <span className="min-w-0 flex-1 truncate text-body-lg font-medium">{task.botName}</span>
          <UrgentMark task={task} />
          <span className="h-hero-chip shrink-0 px-2.5 py-0.5 text-body-sm font-semibold">
            <Trans>Needs you</Trans>
          </span>
        </div>
        <div className="flex min-w-0 items-baseline justify-between gap-4">
          <TaskTitle className="line-clamp-3 min-w-0">{title}</TaskTitle>
          {amount}
        </div>
        {ask.loading || ask.detail ? (
          // Its line is kept while it loads, so the button never moves under a press.
          <div className="min-h-5 truncate text-body text-(--h-hero-soft)" dir="auto">
            {ask.detail}
          </div>
        ) : null}
        <div className="pt-2.5">{review}</div>
      </li>
    );
  return (
    <li className="h-card flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 py-3 ps-4.5 pe-3">
      <TaskFace task={task} bots={bots} size={36} />
      <div className="min-w-0 flex-1 basis-36">
        <TaskTitle className="line-clamp-2">{title}</TaskTitle>
        {task.title && (task.botName || ask.detail) ? (
          <div className="h-soft flex min-w-0 gap-1.5 text-body">
            <span className="max-w-full shrink-0 truncate">{task.botName}</span>
            {ask.detail ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="min-w-0 truncate" dir="auto">
                  {ask.detail}
                </span>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
      <UrgentMark task={task} />
      {amount}
      {review}
    </li>
  );
}

/** One quiet part of the list: Working on it, Not started yet or Done. */
export function TaskLines({
  heading,
  tasks,
  bots,
  done = false,
}: {
  heading: ReactNode;
  tasks: readonly HomeTask[];
  bots: BotsById;
  done?: boolean;
}) {
  const { t } = useLingui();
  const headingId = useId();
  const [all, setAll] = useState(false);
  if (tasks.length === 0) return null;
  const shown = all ? tasks : tasks.slice(0, LINES_SHOWN);
  const more = tasks.length - shown.length;
  return (
    <section aria-labelledby={headingId} className="min-w-0">
      <SectionHeading as="h2" id={headingId} className="px-2.5 pb-1 font-semibold text-(--h-ink)">
        {heading}
      </SectionHeading>
      <ul>
        {shown.map((task) => {
          const { progress } = task;
          const detail =
            progress === null ? (task.botName ?? t`No agent picked yet`) : t`${progress}% done`;
          return (
            <li key={task.key}>
              <Link to={taskPath(task)} className={`h-line ${done ? "h-done" : ""}`}>
                <TaskFace task={task} bots={bots} size={36} />
                <span className="min-w-0 flex-1">
                  <span
                    dir="auto"
                    className={`line-clamp-2 text-body-lg break-words ${done ? "" : "font-medium"}`}
                  >
                    {task.title}
                  </span>
                  <span className={`block truncate text-body ${done ? "" : "h-soft"}`}>
                    {detail}
                  </span>
                </span>
                {done ? null : <UrgentMark task={task} />}
              </Link>
            </li>
          );
        })}
      </ul>
      {more > 0 ? (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="h-soft min-h-11 rounded-xl px-2.5 text-body font-medium hover:text-(--h-ink)"
        >
          <Trans>Show {more} more</Trans>
        </button>
      ) : null}
    </section>
  );
}
